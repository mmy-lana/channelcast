import { ref, computed } from 'vue';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import { generateUUID } from '../utils/crypto';
import { maskProfanity } from '../utils/text';
import type { Json } from '../types/database';
import type { Message, ReactionAggregated, ReplySnapshot, UUID, Profile } from '../types';

/**
 * useChatMessages — per-channel message state and realtime orchestration.
 *
 * - client_nonce deduplication: optimistic sends are matched against
 *   incoming INSERT payloads by nonce, so a message is never duplicated.
 * - Dual Postgres realtime subscriptions (messages + reactions) on one
 *   channel keyed by channel id.
 * - Denormalized reply_snapshot processing and aggregation of reactions.
 *
 * The exposed `messages` list is chronologically ordered (oldest first);
 * `rawDescendingMessages` holds the newest-first source of truth.
 */
export function useChatMessages(channelId: () => UUID) {
  const messages = ref<Message[]>([]);
  const isLoadingHistory = ref<boolean>(false);
  const hasMoreHistory = ref<boolean>(true);
  // Deliberately a plain variable, not a ref: Vue's ref typing unwraps the
  // RealtimeChannel class type through UnwrapRef and breaks its members.
  let activeSubscription: RealtimeChannel | null = null;
  const PAGE_LIMIT = 50;
  // Query sequence counter: monotonic per issued fetch, so a slow response for
  // a previously-selected channel can be discarded when the user switches.
  let currentQueryId = 0;

  function aggregateReactions(
    raw: Array<{ reaction_code: string; user_id: string }>,
    currentUserId: string,
  ): ReactionAggregated[] {
    const map = new Map<
      string,
      { count: number; userIds: string[]; hasReacted: boolean }
    >();
    for (const r of raw) {
      const group =
        map.get(r.reaction_code) ?? { count: 0, userIds: [], hasReacted: false };
      group.count += 1;
      group.userIds.push(r.user_id);
      if (r.user_id === currentUserId) group.hasReacted = true;
      map.set(r.reaction_code, group);
    }
    return Array.from(map.entries()).map(([code, data]) => ({
      code,
      count: data.count,
      hasReacted: data.hasReacted,
      userIds: data.userIds,
    }));
  }

  async function fetchMessages(
    currentUserId: string,
    beforeTimestamp?: string,
  ): Promise<void> {
    if (isLoadingHistory.value) return;
    isLoadingHistory.value = true;
    const queryId = ++currentQueryId;

    try {
      let query = supabase
        .from('messages')
        .select(
          `
          id,
          client_nonce,
          channel_id,
          user_id,
          content,
          reply_to_id,
          reply_snapshot,
          is_edited,
          created_at,
          updated_at,
          author:profiles(id, username, display_name, avatar_url, status_message, created_at, updated_at),
          reactions(reaction_code, user_id)
        `,
        )
        .eq('channel_id', channelId())
        .order('created_at', { ascending: false })
        .limit(PAGE_LIMIT);

      if (beforeTimestamp) {
        query = query.lt('created_at', beforeTimestamp);
      }

      const { data, error } = await query;
      if (error) throw error;

      if (queryId !== currentQueryId) return; // Discard stale response from prior channel

      if (!data || data.length < PAGE_LIMIT) {
        hasMoreHistory.value = false;
      }

      const parsed: Message[] = (data || []).map((row) => ({
        id: row.id,
        clientNonce: row.client_nonce,
        channelId: row.channel_id,
        userId: row.user_id,
        content: row.content,
        replyToId: row.reply_to_id,
        replySnapshot: (row.reply_snapshot as unknown as ReplySnapshot) || null,
        isEdited: row.is_edited,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        author: {
          id: row.author.id,
          username: row.author.username,
          displayName: row.author.display_name,
          avatarUrl: row.author.avatar_url,
          statusMessage: row.author.status_message,
          createdAt: row.author.created_at,
          updatedAt: row.author.updated_at,
        },
        reactions: aggregateReactions(row.reactions || [], currentUserId),
        syncStatus: 'synced',
      }));

      if (beforeTimestamp) {
        messages.value = [...messages.value, ...parsed];
      } else {
        messages.value = parsed;
      }
    } finally {
      isLoadingHistory.value = false;
    }
  }

  async function sendMessage(
    content: string,
    replyMessage: Message | null,
    currentAuthor: Profile,
  ): Promise<void> {
    // SEC-01: mask profanity once at the send boundary so the optimistic
    // card and the persisted row are always identical and sanitized.
    const sanitizedContent = maskProfanity(content);
    const nonce = generateUUID();
    const tempId = 'temp-' + nonce;

    const replySnapshot: ReplySnapshot | null = replyMessage
      ? {
          id: replyMessage.id,
          content: maskProfanity(replyMessage.content).slice(0, 150),
          authorUsername: replyMessage.author.username,
          authorDisplayName: replyMessage.author.displayName,
        }
      : null;

    const optimisticMessage: Message = {
      id: tempId,
      clientNonce: nonce,
      channelId: channelId(),
      userId: currentAuthor.id,
      content: sanitizedContent,
      replyToId: replyMessage?.id ?? null,
      replySnapshot,
      isEdited: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      author: currentAuthor,
      reactions: [],
      syncStatus: 'pending',
    };

    messages.value = [optimisticMessage, ...messages.value];

    await persistInsert(
      nonce,
      sanitizedContent,
      replyMessage?.id ?? null,
      replySnapshot,
      currentAuthor.id,
    );
  }

  /** Shared insert path for first send and retries (idempotent via nonce). */
  async function persistInsert(
    nonce: string,
    content: string,
    replyToId: string | null,
    replySnapshot: ReplySnapshot | null,
    authorId: string,
  ): Promise<void> {
    const { data, error } = await supabase
      .from('messages')
      .insert({
        client_nonce: nonce,
        channel_id: channelId(),
        user_id: authorId,
        content,
        reply_to_id: replyToId,
        reply_snapshot: replySnapshot as unknown as Json | null,
      })
      .select('id, created_at, updated_at')
      .single();

    if (error) {
      // Idempotent retry: a dropped first response can leave the record in
      // PostgreSQL while the optimistic card is still marked failed. The
      // UNIQUE constraint on client_nonce then surfaces as 23505 on retry;
      // treat it as success by reconciling with the existing row.
      if (error.code === '23505') {
        const { data: existing } = await supabase
          .from('messages')
          .select('id, created_at, updated_at')
          .eq('client_nonce', nonce)
          .maybeSingle();

        if (existing) {
          const idx = messages.value.findIndex((m) => m.clientNonce === nonce);
          if (idx !== -1) {
            messages.value[idx].id = existing.id;
            messages.value[idx].createdAt = existing.created_at;
            messages.value[idx].updatedAt = existing.updated_at;
            messages.value[idx].syncStatus = 'synced';
          }
          return;
        }
      }

      const idx = messages.value.findIndex((m) => m.clientNonce === nonce);
      if (idx !== -1 && messages.value[idx].syncStatus === 'pending') {
        messages.value[idx].syncStatus = 'failed';
      }
      return;
    }

    const idx = messages.value.findIndex((m) => m.clientNonce === nonce);
    if (idx !== -1) {
      messages.value[idx].id = data.id;
      messages.value[idx].createdAt = data.created_at;
      messages.value[idx].updatedAt = data.updated_at;
      messages.value[idx].syncStatus = 'synced';
    }
  }

  async function retryMessage(message: Message): Promise<void> {
    const idx = messages.value.findIndex((m) => m.clientNonce === message.clientNonce);
    if (idx === -1) return;
    messages.value[idx].syncStatus = 'pending';
    await persistInsert(
      message.clientNonce,
      message.content,
      message.replyToId,
      message.replySnapshot,
      message.userId,
    );
  }

  async function editMessage(messageId: UUID, content: string): Promise<boolean> {
    // Edits are a content write path too: sanitize before compare+publish so
    // masked language can't be reintroduced by editing.
    const sanitized = maskProfanity(content.trim());
    if (!sanitized) return false;

    const target = messages.value.find((m) => m.id === messageId);
    if (target && sanitized === target.content) return true;

    const { error } = await supabase
      .from('messages')
      .update({ content: sanitized })
      .eq('id', messageId);

    if (error) return false;

    // Realtime UPDATE will also patch state; apply locally for immediacy.
    if (target) {
      target.content = sanitized;
      target.isEdited = true;
      target.updatedAt = new Date().toISOString();
    }
    return true;
  }

  async function deleteMessage(messageId: UUID): Promise<boolean> {
    const { error } = await supabase.from('messages').delete().eq('id', messageId);
    if (error) return false;

    // Realtime DELETE will also remove it; drop locally for immediacy.
    messages.value = messages.value.filter((m) => m.id !== messageId);
    return true;
  }

  function setupRealtimeListeners(currentUserId: string): void {
    teardownRealtime();

    const channel = supabase.channel(`chatroom:${channelId()}`);
    activeSubscription = channel;

    // Messages stream
    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId()}`,
        },
        async (payload) => {
          const row = payload.new as {
            id: string;
            client_nonce: string;
            channel_id: string;
            user_id: string;
            content: string;
            reply_to_id: string | null;
            reply_snapshot: unknown;
            is_edited: boolean;
            created_at: string;
            updated_at: string;
          };
          const matchIndex = messages.value.findIndex(
            (m) => m.clientNonce === row.client_nonce,
          );

          if (matchIndex !== -1) {
            messages.value[matchIndex].id = row.id;
            messages.value[matchIndex].createdAt = row.created_at;
            messages.value[matchIndex].updatedAt = row.updated_at;
            messages.value[matchIndex].syncStatus = 'synced';
            return;
          }

          if (messages.value.some((m) => m.id === row.id)) return;

          let authorData = null;
          try {
            const res = await supabase
              .from('profiles')
              .select('*')
              .eq('id', row.user_id)
              .maybeSingle();
            authorData = res.data;
          } catch {
            authorData = null;
          }

          const incoming: Message = {
            id: row.id,
            clientNonce: row.client_nonce,
            channelId: row.channel_id,
            userId: row.user_id,
            content: row.content,
            replyToId: row.reply_to_id,
            replySnapshot: (row.reply_snapshot as ReplySnapshot | null) ?? null,
            isEdited: row.is_edited,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            author: authorData
              ? {
                  id: authorData.id,
                  username: authorData.username,
                  displayName: authorData.display_name,
                  avatarUrl: authorData.avatar_url,
                  statusMessage: authorData.status_message,
                  createdAt: authorData.created_at,
                  updatedAt: authorData.updated_at,
                }
              : {
                  id: row.user_id,
                  username: 'user',
                  displayName: 'User',
                  avatarUrl: null,
                  statusMessage: '',
                  createdAt: row.created_at,
                  updatedAt: row.updated_at,
                },
            reactions: [],
            syncStatus: 'synced',
          };

          messages.value = [incoming, ...messages.value];
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId()}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string;
            content: string;
            is_edited: boolean;
            updated_at: string;
          };
          const target = messages.value.find((m) => m.id === row.id);
          if (target) {
            target.content = row.content;
            target.isEdited = row.is_edited;
            target.updatedAt = row.updated_at;
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId()}`,
        },
        (payload) => {
          const old = payload.old as { id: string };
          messages.value = messages.value.filter((m) => m.id !== old.id);
        },
      );

    // Reactions stream — INSERT and DELETE together, so a reaction added by
    // anyone (including the person clicking) appears without a refetch. Only
    // DELETEs used to be subscribed, which meant the button acknowledged the
    // RPC and then showed no change.
      channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'reactions' },
        (payload) => {
          const row = payload.new as {
            message_id: string;
            user_id: string;
            reaction_code: string;
          };
          const message = messages.value.find((m) => m.id === row.message_id);
          if (!message) return;

          const group = message.reactions.find((g) => g.code === row.reaction_code);
          if (group) {
            if (group.userIds.includes(row.user_id)) return;
            group.count += 1;
            group.userIds.push(row.user_id);
            if (row.user_id === currentUserId) group.hasReacted = true;
          } else {
            message.reactions.push({
              code: row.reaction_code,
              count: 1,
              hasReacted: row.user_id === currentUserId,
              userIds: [row.user_id],
            });
          }

          message.reactions.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'reactions' },
        (payload) => {
          const row = payload.old as {
            message_id: string;
            user_id: string;
            reaction_code: string;
          };
          for (const msg of messages.value) {
            for (let i = 0; i < msg.reactions.length; i++) {
              const group = msg.reactions[i];
              const userIdx = group.userIds.indexOf(row.user_id);
              if (userIdx !== -1) {
                group.userIds.splice(userIdx, 1);
                group.count -= 1;
                if (row.user_id === currentUserId) group.hasReacted = false;
                if (group.count <= 0) {
                  msg.reactions.splice(i, 1);
                }
                return;
              }
            }
          }
        },
      )
      .subscribe((status, err) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error(`Realtime message subscription failed: ${status}`, err);
        }
      });
  }

  function teardownRealtime(): void {
    if (activeSubscription) {
      supabase.removeChannel(activeSubscription);
      activeSubscription = null;
    }
  }

  /** Clears local state when switching channels. */
  function reset(): void {
    messages.value = [];
    hasMoreHistory.value = true;
  }

  const chronologicalMessages = computed(() => [...messages.value].reverse());

  return {
    messages: chronologicalMessages,
    rawDescendingMessages: messages,
    isLoadingHistory,
    hasMoreHistory,
    fetchMessages,
    sendMessage,
    retryMessage,
    editMessage,
    deleteMessage,
    setupRealtimeListeners,
    teardownRealtime,
    reset,
  };
}