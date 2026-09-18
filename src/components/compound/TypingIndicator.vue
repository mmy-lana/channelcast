<script setup lang="ts">
/**
 * TypingIndicator — "X is typing…" line with animated dots.
 *
 * Composes a natural-language sentence for 1, 2, or 3+ typing users and
 * renders nothing when the list is empty. Announced politely to screen
 * readers (aria-live), with the dots stripped from the accessible name.
 */
import { computed } from 'vue';
import type { UUID } from '../../types';

const props = withDefaults(
  defineProps<{
    /** Currently typing users, pre-filtered to active typers. */
    typingUsers?: Array<{ id: UUID; displayName: string }>;
  }>(),
  {
    typingUsers: () => [],
  },
);

defineOptions({ name: 'TypingIndicator' });

const sentence = computed(() => {
  const names = props.typingUsers.map((user) => user.displayName).filter(Boolean);
  if (names.length === 1) return `${names[0]} is typing`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]} are typing`;
  if (names.length > 3) return 'Several people are typing';
  return '';
});

const accessibleLabel = computed(() => (sentence.value ? `${sentence.value}…` : ''));
</script>

<template>
  <div
    v-if="typingUsers.length > 0"
    class="flex items-center gap-1.5 px-4 py-1 text-xs text-chat-secondary select-none"
    role="status"
    :aria-label="accessibleLabel"
  >
    <span aria-hidden="true">
      {{ sentence }}
    </span>
    <span class="inline-flex gap-0.5" aria-hidden="true">
      <span class="typing-dot" />
      <span class="typing-dot typing-dot--delay-1" />
      <span class="typing-dot typing-dot--delay-2" />
    </span>
  </div>
</template>

<style scoped>
.typing-dot {
  display: inline-block;
  width: 4px;
  height: 4px;
  border-radius: var(--radius-chat-full);
  background-color: var(--color-chat-secondary);
  animation: typing-bounce 1.2s var(--ease-chat-standard) infinite;
}

.typing-dot--delay-1 {
  animation-delay: 0.15s;
}

.typing-dot--delay-2 {
  animation-delay: 0.3s;
}

@keyframes typing-bounce {
  0%,
  60%,
  100% {
    transform: translateY(0);
    opacity: 0.45;
  }

  30% {
    transform: translateY(-3px);
    opacity: 1;
  }
}
</style>