<script setup lang="ts">
/**
 * MessageReactionGroup — aggregated reaction pills for a message.
 *
 * Each pill shows the emoji code and running count, highlights when the
 * current user has reacted, and toggles on tap. Pills honor the 44px minimum
 * touch target (plan.md §4.2). Renders nothing when the message has no
 * reactions and `showAddButton` is disabled.
 */
import type { ReactionAggregated } from '../../types';

const props = withDefaults(
  defineProps<{
    reactions: ReactionAggregated[];
    /** Renders a trailing "+" picker trigger. */
    showAddButton?: boolean;
    disabled?: boolean;
  }>(),
  {
    showAddButton: false,
    disabled: false,
  },
);

const emit = defineEmits<{
  toggle: [code: string];
  add: [];
}>();

defineOptions({ name: 'MessageReactionGroup' });

function toggle(code: string): void {
  if (props.disabled) return;
  emit('toggle', code);
}
</script>

<template>
  <div
    v-if="reactions.length > 0 || showAddButton"
    class="flex flex-wrap items-center gap-1 pt-1.5"
    role="group"
    aria-label="Message reactions"
  >
    <button
      v-for="reaction in reactions"
      :key="reaction.code"
      type="button"
      class="flex h-11 min-h-11 items-center gap-1.5 rounded-chat-full border px-2.5 text-sm font-medium leading-none transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      :class="
        reaction.hasReacted
          ? 'border-chat-brand bg-chat-brand/15 text-chat-primary'
          : 'border-chat-border bg-chat-hover/60 text-chat-secondary hover:border-chat-border-focus hover:text-chat-primary'
      "
      :aria-pressed="reaction.hasReacted ? 'true' : 'false'"
      :aria-label="`Reaction ${reaction.code}, ${reaction.count} total`"
      @click="toggle(reaction.code)"
    >
      <span aria-hidden="true">{{ reaction.code }}</span>
      <span class="tabular-nums">{{ reaction.count }}</span>
    </button>

    <button
      v-if="showAddButton"
      type="button"
      class="flex h-11 min-h-11 items-center justify-center rounded-chat-full border border-chat-border bg-transparent px-2.5 text-lg leading-none text-chat-secondary transition-colors duration-chat-fast hover:border-chat-border-focus hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      aria-label="Add a reaction"
      @click="emit('add')"
    >
      <span aria-hidden="true">+</span>
    </button>
  </div>
</template>