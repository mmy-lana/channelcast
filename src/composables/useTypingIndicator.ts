import { ref } from 'vue';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import type { TypingBroadcastPayload, UUID } from '../types';

export interface UseTypingIndicatorOptions {
  channelId: () => UUID;
  userId: () => UUID;
  displayName: () => string;
}

export interface TypingUser {
  id: UUID;
  displayName: string;
}

const PULSE_INTERVAL_MS = 3000;
const EXPIRE_AFTER_MS = 4500;

/**
 * useTypingIndicator — broadcasts typing activity and tracks peers.
 *
 * `startTyping` re-broadcasts at most every PULSE_INTERVAL_MS to avoid
 * flooding the realtime channel; peers are auto-expired after
 * EXPIRE_AFTER_MS of silence.
 */
export function useTypingIndicator(options: UseTypingIndicatorOptions) {
  const typingUsers = ref<TypingUser[]>([]);

  let channel: RealtimeChannel | null = null;
  let pulseTimer: number | undefined;
  let lastPulseAt = 0;
  let stopped = true;
  let isSubscribed = false;

  const typers = new Map<UUID, { displayName: string; timer: number }>();

  function sendMessage(isTyping: boolean): void {
    if (!channel || !isSubscribed) return;
    const payload: TypingBroadcastPayload = {
      userId: options.userId(),
      displayName: options.displayName(),
      isTyping,
    };
    void channel
      .send({ type: 'broadcast', event: 'typing', payload })
      .catch(() => undefined);
  }

  function expireUser(userId: UUID): void {
    const existing = typers.get(userId);
    if (!existing) return;
    window.clearTimeout(existing.timer);
    typers.delete(userId);
    syncList();
  }

  function syncList(): void {
    typingUsers.value = Array.from(typers.entries()).map(([id, user]) => ({
      id,
      displayName: user.displayName,
    }));
  }

  function setup(): void {
    teardown();

    channel = supabase.channel(`typing:${options.channelId()}`);

    channel.on('broadcast', { event: 'typing' }, (payload) => {
      const incoming = payload.payload as TypingBroadcastPayload | undefined;
      if (!incoming || incoming.userId === options.userId()) return;

      if (!incoming.isTyping) {
        expireUser(incoming.userId);
        return;
      }

      const existing = typers.get(incoming.userId);
      if (existing) window.clearTimeout(existing.timer);

      typers.set(incoming.userId, {
        displayName: incoming.displayName || 'Someone',
        timer: window.setTimeout(() => expireUser(incoming.userId), EXPIRE_AFTER_MS),
      });
      syncList();
    });

    channel.subscribe((status) => {
      isSubscribed = status === 'SUBSCRIBED';
    });
  }

  function teardown(): void {
    stopTyping();
    isSubscribed = false;
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
    typers.clear();
    syncList();
  }

  function startTyping(): void {
    if (!channel) return;
    stopped = false;
    const now = Date.now();
    if (now - lastPulseAt >= PULSE_INTERVAL_MS) {
      lastPulseAt = now;
      sendMessage(true);
    }
    if (pulseTimer !== undefined) window.clearInterval(pulseTimer);
    pulseTimer = window.setInterval(() => {
      lastPulseAt = Date.now();
      sendMessage(true);
    }, PULSE_INTERVAL_MS);
  }

  function stopTyping(): void {
    if (stopped) return;
    stopped = true;
    if (pulseTimer !== undefined) {
      window.clearInterval(pulseTimer);
      pulseTimer = undefined;
    }
    sendMessage(false);
  }

  return {
    typingUsers,
    setup,
    teardown,
    startTyping,
    stopTyping,
  };
}