import { ref } from 'vue';
import type { RealtimeChannel, RealtimePresenceState } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import type { PresencePayload, UUID } from '../types';

interface PresenceTrackPayload {
  userId: UUID;
  displayName: string;
  avatarUrl: string | null;
  status: PresencePayload['status'];
  onlineAt: string;
}

export interface UsePresenceOptions {
  channelId: () => UUID;
  currentUser: () => Pick<PresencePayload, 'userId' | 'displayName' | 'avatarUrl'> | null;
}

/**
 * usePresence — ephemeral online-membership tracking per channel.
 *
 * Joins a Supabase realtime presence channel keyed by presence key = userId
 * (one entry per user even across tabs), tracks the aggregated presence
 * payload on the 'sync' event, and cleans up on leave.
 */
export function usePresence(options: UsePresenceOptions) {
  const presences = ref<PresencePayload[]>([]);
  const isJoined = ref<boolean>(false);

  let channel: RealtimeChannel | null = null;

  function normalize(
    state: RealtimePresenceState<Record<string, unknown>>,
  ): PresencePayload[] {
    const seen = new Map<UUID, PresencePayload>();
    for (const entries of Object.values(state)) {
      for (const entry of entries as unknown as PresenceTrackPayload[]) {
        const userId = entry?.userId;
        if (!userId || seen.has(userId)) continue;
        seen.set(userId, {
          userId: entry.userId,
          displayName: entry.displayName || 'User',
          avatarUrl: entry.avatarUrl ?? null,
          status: entry.status === 'idle' ? 'idle' : entry.status === 'offline' ? 'offline' : 'online',
          onlineAt: entry.onlineAt,
        });
      }
    }
    return Array.from(seen.values());
  }

  async function join(): Promise<void> {
    leave();

    const me = options.currentUser();
    if (!me) return;

    channel = supabase.channel(`presence:${options.channelId()}`, {
      config: { presence: { key: me.userId } },
    });

    channel.on('presence', { event: 'sync' }, () => {
      presences.value = channel ? normalize(channel.presenceState()) : [];
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        isJoined.value = true;
        await channel?.track({
          userId: me.userId,
          displayName: me.displayName,
          avatarUrl: me.avatarUrl,
          status: 'online',
          onlineAt: new Date().toISOString(),
        } satisfies PresenceTrackPayload);
      }
    });
  }

  function leave(): void {
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
    presences.value = [];
    isJoined.value = false;
  }

  return {
    presences,
    isJoined,
    join,
    leave,
  };
}