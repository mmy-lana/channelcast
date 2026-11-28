<script setup lang="ts">
/**
 * ChatMessageFeed — scrollable message list.
 *
 * - Stick-to-bottom: when the user is within STICK_THRESHOLD_PX of the
 *   bottom (or has never scrolled up), new messages auto-scroll into view.
 * - Reverse-scroll pagination: an IntersectionObserver sentinel at the top
 *   fires `load-older` when scrolled into view; the scroll position is
 *   preserved by offsetting by the height of prepended content.
 * - `scrollToMessage(id)` centers and briefly highlights a message (jump to
 *   reply parent). Loading, error, and empty states are fully rendered.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import MessageItem from '../compound/MessageItem.vue';
import type { Message } from '../../types';

const STICK_THRESHOLD_PX = 160;

const props = withDefaults(
  defineProps<{
    messages: Message[];
    currentUserId: string;
    hasMore?: boolean;
    isLoadingOlder?: boolean;
    isLoadingInitial?: boolean;
    error?: string | null;
    emptyTitle?: string;
    emptyDescription?: string;
  }>(),
  {
    hasMore: false,
    isLoadingOlder: false,
    isLoadingInitial: false,
    error: null,
    emptyTitle: 'No messages yet',
    emptyDescription: 'Be the first to break the silence.',
  },
);

const emit = defineEmits<{
  'load-older': [];
  'jump-to': [messageId: string];
  reply: [message: Message];
  edit: [message: Message];
  delete: [message: Message];
  'retry-send': [message: Message];
  'react-toggle': [code: string, message: Message];
}>();

defineOptions({ name: 'ChatMessageFeed' });

const scrollerRef = ref<HTMLElement | null>(null);
const sentinelRef = ref<HTMLElement | null>(null);

const pinnedToBottom = ref(true);
const flashMessageId = ref<string | null>(null);
let flashTimer: number | undefined;
let olderScrollHeight = 0;
let intersectionObserver: IntersectionObserver | null = null;
const liveAnnouncement = ref('');

const canLoadOlder = computed(
  () => props.hasMore && !props.isLoadingOlder && !props.isLoadingInitial,
);

function scroller(): HTMLElement | null {
  return scrollerRef.value;
}

function updatePinState(): void {
  const el = scroller();
  if (!el) return;
  const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
  pinnedToBottom.value = distance < STICK_THRESHOLD_PX;
}

function scrollToBottom(): void {
  const el = scroller();
  if (el) el.scrollTop = el.scrollHeight;
}

function onScroll(): void {
  updatePinState();
}

function handleLoadOlder(): void {
  if (!canLoadOlder.value) return;
  const el = scroller();
  olderScrollHeight = el ? el.scrollHeight : 0;
  emit('load-older');
}

function initObserver(): void {
  const sentinel = sentinelRef.value;
  if (!sentinel || typeof IntersectionObserver === 'undefined') return;
  intersectionObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) handleLoadOlder();
    },
    { root: scrollerRef.value, rootMargin: '64px 0px 0px 0px' },
  );
  intersectionObserver.observe(sentinel);
}

function scrollToMessage(messageId: string): void {
  const target = scroller()?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`);
  if (!target) return;
  target.scrollIntoView({ block: 'center', behavior: 'auto' });
  updatePinState();
  flashMessageId.value = messageId;
  if (flashTimer !== undefined) window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => {
    flashMessageId.value = null;
  }, 2000);
}

watch(
  () => props.messages.length,
  (newCount, oldCount) => {
    if (newCount > oldCount && props.messages.length > 0) {
      const latest = props.messages[props.messages.length - 1];
      liveAnnouncement.value = `New message from ${latest.author.displayName}: ${latest.content.slice(0, 100)}`;
    }

    const el = scroller();
    if (!el) return;
    void nextTick(() => {
      if (pinnedToBottom.value) {
        scrollToBottom();
        return;
      }
      // Preserve viewport position after older messages are prepended.
      if (olderScrollHeight > 0) {
        const delta = el.scrollHeight - olderScrollHeight;
        if (delta > 0) el.scrollTop += delta;
        olderScrollHeight = 0;
      }
    });
  },
);

// On the initial load, snap to the newest message.
watch(
  () => props.isLoadingInitial,
  (loading) => {
    if (!loading) void nextTick(scrollToBottom);
  },
);

onMounted(() => {
  updatePinState();
  initObserver();
});

onBeforeUnmount(() => {
  intersectionObserver?.disconnect();
  if (flashTimer !== undefined) window.clearTimeout(flashTimer);
});

defineExpose({ scrollToMessage });
</script>

<template>
  <div
    ref="scrollerRef"
    class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    @scroll.passive="onScroll"
  >
    <!-- Screen reader live announcement log -->
    <div class="sr-only" role="log" aria-live="polite" aria-atomic="false">
      <span v-if="liveAnnouncement">{{ liveAnnouncement }}</span>
    </div>

    <!-- Older-messages sentinel -->
    <div ref="sentinelRef" class="flex h-8 shrink-0 items-center justify-center" aria-hidden="true">
      <template v-if="isLoadingOlder">
        <span
          class="h-4 w-4 animate-spin rounded-chat-full border-2 border-chat-secondary border-t-transparent"
        />
      </template>
      <span v-else-if="!hasMore && messages.length > 0" class="text-[11px] text-chat-muted select-none">
        You've reached the beginning
      </span>
    </div>

    <!-- Initial load -->
    <div
      v-if="isLoadingInitial"
      class="flex flex-col items-center gap-3 px-4 py-16"
      role="status"
      aria-label="Loading messages"
    >
      <span class="h-6 w-6 animate-spin rounded-chat-full border-2 border-chat-brand border-t-transparent" />
      <p class="text-sm text-chat-secondary">Loading messages…</p>
    </div>

    <!-- Hard error -->
    <div
      v-else-if="error"
      class="mx-4 mt-8 rounded-chat-lg border border-chat-danger/40 bg-chat-danger/10 p-4"
      role="alert"
    >
      <p class="text-sm font-semibold text-chat-danger-text">Could not load messages</p>
      <p class="mt-1 text-xs text-chat-secondary">{{ error }}</p>
    </div>

    <!-- Empty state -->
    <div
      v-else-if="messages.length === 0"
      class="flex flex-col items-center gap-1 px-4 py-16 text-center"
    >
      <p class="text-base font-semibold text-chat-primary select-none">{{ emptyTitle }}</p>
      <p class="text-sm text-chat-secondary select-none">{{ emptyDescription }}</p>
    </div>

    <!-- Messages -->
    <div v-else class="flex flex-col pb-3">
      <MessageItem
        v-for="(message, index) in messages"
        :key="message.id"
        :message="message"
        :current-user-id="currentUserId"
        :show-author="index === 0 || messages[index - 1].userId !== message.userId"
        :show-avatar="index === 0 || messages[index - 1].userId !== message.userId"
        :class="flashMessageId === message.id ? 'flash-highlight' : ''"
        :data-message-id="message.id"
        @jump-to="emit('jump-to', $event)"
        @reply="emit('reply', message)"
        @edit="emit('edit', message)"
        @delete="emit('delete', message)"
        @retry-send="emit('retry-send', message)"
        @react-toggle="emit('react-toggle', $event, message)"
      />
    </div>
  </div>
</template>

<style scoped>
.flash-highlight {
  background-color: color-mix(in srgb, var(--color-chat-brand) 14%, transparent);
}
</style>