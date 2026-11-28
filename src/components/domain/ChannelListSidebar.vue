<script setup lang="ts">
/**
 * ChannelListSidebar — the server/channel pane.
 *
 * Channel search?, no — stays focused: category divider, the channel list
 * with 44px-touch rows (ChannelListItem), loading/error/empty states, and a
 * bottom user control panel with avatar, identity, and sign-out.
 */
import { computed, ref } from 'vue';
import BaseAvatar from '../ui/BaseAvatar.vue';
import BaseButton from '../ui/BaseButton.vue';
import ChannelListItem from '../compound/ChannelListItem.vue';
import type { Channel, Profile } from '../../types';

const props = withDefaults(
  defineProps<{
    channels: Channel[];
    currentUser: Profile | null;
    activeSlug: string | null;
    isLoading?: boolean;
    error?: string | null;
    /** Collapse the pane to just the add-channel button (mobile drawers). */
    compact?: boolean;
  }>(),
  {
    currentUser: null,
    isLoading: false,
    error: null,
    compact: false,
  },
);

const emit = defineEmits<{
  select: [channel: Channel];
  create: [];
  logout: [];
  retry: [];
}>();

defineOptions({ name: 'ChannelListSidebar' });

const query = ref('');

const visibleChannels = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return props.channels;
  return props.channels.filter(
    (c) => c.name.toLowerCase().includes(q) || c.slug.includes(q),
  );
});
</script>

<template>
  <div class="flex h-full w-full flex-col overflow-hidden bg-chat-sidebar">
    <!-- Server header -->
    <div class="flex h-12 shrink-0 items-center justify-between border-b border-chat-border px-4">
      <h2 class="truncate text-sm font-bold text-chat-primary select-none">Channelcast</h2>
      <button
        type="button"
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
        aria-label="Create channel"
        title="Create channel"
        @click="emit('create')"
      >
        <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
      </button>
    </div>

    <!-- Search -->
    <div class="shrink-0 px-3 pt-3" v-if="!compact">
      <div class="relative">
        <svg
          viewBox="0 0 24 24"
          class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-chat-muted"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m21 21-4-4" />
        </svg>
        <input
          v-model="query"
          type="search"
          placeholder="Find a channel"
          class="h-9 w-full rounded-chat-md border border-transparent bg-chat-rail px-3 pl-9 text-sm text-chat-primary placeholder:text-chat-muted focus:border-chat-border-focus focus:outline-none focus:ring-2 focus:ring-chat-border-focus/30"
          aria-label="Find a channel"
        />
      </div>
    </div>

    <!-- Category -->
    <div class="flex items-center gap-2 px-4 pb-1 pt-4 select-none">
      <span class="text-xs font-semibold uppercase tracking-wide text-chat-secondary">Text channels</span>
      <span class="text-xs text-chat-muted" aria-hidden="true">·</span>
      <span class="text-xs tabular-nums text-chat-muted">{{ visibleChannels.length }}</span>
    </div>

    <!-- List -->
    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      <p v-if="isLoading" class="px-2 py-3 text-center text-xs text-chat-muted" role="status">
        Loading channels…
      </p>

      <div
        v-else-if="error"
        class="mx-1 mt-2 rounded-chat-md border border-chat-danger/40 bg-chat-danger/10 px-3 py-2.5"
        role="alert"
      >
        <p class="text-xs font-medium text-chat-danger-text">Could not load channels</p>
        <button
          type="button"
          class="mt-1 text-xs font-semibold text-chat-secondary underline underline-offset-2 hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
          @click="emit('retry')"
        >
          Try again
        </button>
      </div>

      <p
        v-else-if="visibleChannels.length === 0"
        class="px-2 py-3 text-center text-xs text-chat-muted"
      >
        {{ channels.length === 0 ? 'No channels yet — create the first one.' : 'No channels match your search.' }}
      </p>

      <ul
        v-else
        class="flex flex-col gap-0.5"
        :aria-label="`${visibleChannels.length} channels`"
      >
        <ChannelListItem
          v-for="channel in visibleChannels"
          :key="channel.id"
          :channel="channel"
          :active="channel.slug === activeSlug"
          @select="emit('select', $event)"
        />
      </ul>
    </div>

    <!-- User panel -->
    <div class="shrink-0 border-t border-chat-border bg-chat-rail/60 p-2">
      <div v-if="currentUser" class="flex min-h-[44px] items-center gap-2 rounded-chat-md px-2">
        <BaseAvatar :src="currentUser.avatarUrl" :name="currentUser.displayName" size="sm" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold leading-tight text-chat-primary select-none">
            {{ currentUser.displayName }}
          </p>
          <p class="truncate text-xs leading-tight text-chat-secondary select-none">
            @{{ currentUser.username }}
          </p>
        </div>
        <BaseButton
          variant="tertiary"
          size="sm"
          icon-only
          aria-label="Sign out"
          title="Sign out"
          @click="emit('logout')"
        >
          <template #icon>
            <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <path d="m16 17 5-5-5-5" />
              <path d="M21 12H9" />
            </svg>
          </template>
        </BaseButton>
      </div>
      <p v-else class="px-2 py-2 text-xs text-chat-muted">Signing in…</p>
    </div>
  </div>
</template>