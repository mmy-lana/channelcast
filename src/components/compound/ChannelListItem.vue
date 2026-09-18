<script setup lang="ts">
/**
 * ChannelListItem — a single channel row in the sidebar.
 *
 * Honors the plan.md §4.2 minimum 44px touch target, shows the unread badge
 * and archived lock state, truncates long names, and highlights the active
 * channel. Pure presentational: navigation is delegated via `select`.
 */
import { computed } from 'vue';
import BaseBadge from '../ui/BaseBadge.vue';
import type { Channel } from '../../types';

const props = withDefaults(
  defineProps<{
    channel: Channel;
    active?: boolean;
    unreadCount?: number;
  }>(),
  {
    active: false,
    unreadCount: 0,
  },
);

const emit = defineEmits<{
  select: [channel: Channel];
}>();

defineOptions({ name: 'ChannelListItem' });

const hasUnread = computed(() => props.unreadCount > 0);
</script>

<template>
  <li class="flex w-full">
    <button
      type="button"
      class="group flex h-11 min-h-[44px] w-full items-center gap-2.5 rounded-chat-md px-2.5 text-left transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      :class="
        active
          ? 'bg-chat-active text-chat-primary'
          : 'text-chat-secondary hover:bg-chat-hover hover:text-chat-primary'
      "
      :aria-current="active ? 'true' : undefined"
      :title="channel.name"
      @click="emit('select', channel)"
    >
      <span
        class="flex w-5 shrink-0 items-center justify-center text-lg leading-none select-none"
        :class="channel.isArchived ? 'text-chat-muted' : 'text-chat-info/80 group-hover:text-chat-info'"
        aria-hidden="true"
      >
        <svg
          v-if="channel.isArchived"
          viewBox="0 0 24 24"
          class="h-4 w-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
        <span v-else>#</span>
      </span>

      <span class="min-w-0 flex-1 truncate text-sm font-medium select-none">
        {{ channel.name }}
      </span>

      <BaseBadge
        v-if="hasUnread"
        :count="unreadCount"
        variant="danger"
        :aria-label="`${unreadCount} unread messages in ${channel.name}`"
      />
    </button>
  </li>
</template>