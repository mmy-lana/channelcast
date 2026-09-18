<script setup lang="ts">
/**
 * ChannelHeader — the chat pane's top bar.
 *
 * Shows a mobile hamburger to open the channels drawer and a members toggle
 * (right pane on desktop, slide-in drawer on mobile), the truncated channel
 * name, and the channel topic. Drawer state comes from the ChatLayout
 * provide/inject contract (useChatLayout), defaulting to no-op when the
 * header is rendered outside a layout.
 */
import { useChatLayout } from '../../composables/useResponsiveLayout';
import type { Channel } from '../../types';

const props = withDefaults(
  defineProps<{
    channel: Channel | null;
    /** Show the mobile channels-drawer hamburger. */
    showChannelsToggle?: boolean;
  }>(),
  {
    channel: null,
    showChannelsToggle: true,
  },
);

defineOptions({ name: 'ChannelHeader' });

const layout = useChatLayout();

function toggleMembers(): void {
  layout?.toggleMembersDrawer();
}

function toggleChannels(): void {
  layout?.toggleChannelsDrawer();
}
</script>

<template>
  <header
    class="flex h-12 shrink-0 items-center gap-1 border-b border-chat-border bg-chat-canvas px-2 sm:px-4"
  >
    <button
      v-if="showChannelsToggle && !layout?.isDesktop.value"
      type="button"
      class="flex h-11 w-11 shrink-0 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      aria-label="Channels"
      aria-expanded="true"
      @click="toggleChannels"
    >
      <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <path d="M4 6h16" />
        <path d="M4 12h16" />
        <path d="M4 18h16" />
      </svg>
    </button>

    <div class="flex min-w-0 flex-1 items-center gap-2">
      <span class="select-none text-xl leading-none text-chat-secondary" aria-hidden="true">#</span>
      <h1 class="truncate text-sm font-semibold text-chat-primary select-none" :title="channel?.name">
        {{ channel?.name ?? 'Channel' }}
      </h1>
      <p
        v-if="channel?.topic"
        class="hidden min-w-0 truncate text-xs text-chat-muted sm:block select-none"
        :title="channel?.topic"
      >
        {{ channel.topic }}
      </p>
    </div>

    <button
      type="button"
      class="flex h-11 w-11 shrink-0 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      aria-label="Toggle members"
      @click="toggleMembers"
    >
      <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    </button>
  </header>
</template>