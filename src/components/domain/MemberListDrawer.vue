<script setup lang="ts">
/**
 * MemberListDrawer — online / offline member panes.
 *
 * Groups known members by live presence state: users present in the
 * realtime presence channel under "Online", everyone else under "Offline".
 * Known-but-offline members are supplied via `offlineUsers` (e.g. the
 * channel creator and the current profile); with no known offline members
 * the Offline section collapses instead of rendering empty.
 */
import { computed } from 'vue';
import UserPresenceBadge from '../compound/UserPresenceBadge.vue';
import type { PresencePayload, Profile, UUID } from '../../types';

const props = withDefaults(
  defineProps<{
    onlineUsers: PresencePayload[];
    offlineUsers?: Profile[];
    currentUserId: UUID;
    isLoading?: boolean;
  }>(),
  {
    offlineUsers: () => [],
    isLoading: false,
  },
);

defineOptions({ name: 'MemberListDrawer' });

const onlineExcludingSelf = computed(() =>
  props.onlineUsers.filter((presence) => presence.userId !== props.currentUserId),
);

/** Self is implicitly online when present; exclude from offline list. */
const offlineMembers = computed(() =>
  props.offlineUsers.filter(
    (profile) =>
      profile.id !== props.currentUserId &&
      !props.onlineUsers.some((presence) => presence.userId === profile.id),
  ),
);
</script>

<template>
  <div class="flex h-full w-full flex-col overflow-hidden bg-chat-sidebar">
    <div class="flex h-12 shrink-0 items-center border-b border-chat-border px-4 select-none">
      <h2 class="text-sm font-bold text-chat-primary">Members</h2>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
      <p v-if="isLoading" class="px-2 py-3 text-center text-xs text-chat-muted" role="status">
        Loading members…
      </p>

      <template v-else>
        <section aria-labelledby="online-members-header">
          <h3
            id="online-members-header"
            class="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-chat-secondary select-none"
          >
            Online — {{ onlineExcludingSelf.length + 1 }}
          </h3>
          <ul v-if="onlineExcludingSelf.length > 0" class="flex flex-col gap-0.5">
            <li v-for="presence in onlineExcludingSelf" :key="presence.userId">
              <UserPresenceBadge
                :profile="{
                  id: presence.userId,
                  username: offlineUsers.find((p) => p.id === presence.userId)?.username || presence.displayName.toLowerCase().replace(/\s+/g, '_'),
                  displayName: presence.displayName,
                  avatarUrl: presence.avatarUrl,
                  statusMessage: '',
                  createdAt: presence.onlineAt,
                  updatedAt: presence.onlineAt,
                }"
                :presence="presence"
              />
            </li>
          </ul>
          <p v-else class="px-2 pb-1 text-xs text-chat-muted">No other members online.</p>
        </section>

        <section
          v-if="offlineMembers.length > 0"
          aria-labelledby="offline-members-header"
          class="mt-2"
        >
          <h3
            id="offline-members-header"
            class="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-chat-secondary select-none"
          >
            Offline — {{ offlineMembers.length }}
          </h3>
          <ul class="flex flex-col gap-0.5">
            <li v-for="profile in offlineMembers" :key="profile.id">
              <UserPresenceBadge :profile="profile" :presence="null" />
            </li>
          </ul>
        </section>
      </template>
    </div>
  </div>
</template>