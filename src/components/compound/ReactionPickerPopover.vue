<script setup lang="ts">
/**
 * ReactionPickerPopover — emoji reaction picker for messages.
 *
 * Trigger is the slot content; clicking it toggles the popover. The popover
 * closes on outside tap (pointerdown), on ESC, and after a reaction is
 * selected. Every selection target is a minimum 44×44px touch target per
 * plan.md §4.2.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    /** Reaction codes offered in the grid. */
    codes?: string[];
    disabled?: boolean;
    /** Accessible label for the trigger toggle. */
    ariaLabel?: string;
  }>(),
  {
    codes: () => ['👍', '❤️', '😂', '🔥', '🎉', '😮', '😢', '👏', '🙏', '🎯', '🚀', '💯'],
    disabled: false,
    ariaLabel: 'Open reaction picker',
  },
);

const emit = defineEmits<{
  select: [code: string];
  toggle: [open: boolean];
}>();

defineOptions({ name: 'ReactionPickerPopover' });

const wrapperRef = ref<HTMLElement | null>(null);
const open = ref(false);

function close(): void {
  if (!open.value) return;
  open.value = false;
  emit('toggle', false);
}

function toggle(): void {
  if (props.disabled) return;
  open.value = !open.value;
  emit('toggle', open.value);
}

function select(code: string): void {
  emit('select', code);
  close();
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (open.value && !wrapperRef.value?.contains(event.target as Node)) {
    close();
  }
}

function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') close();
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('keydown', onEscape);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('keydown', onEscape);
});
</script>

<template>
  <span
    ref="wrapperRef"
    class="relative inline-flex"
    :aria-expanded="open ? 'true' : 'false'"
  >
    <span class="inline-flex" @click="toggle">
      <slot />
    </span>

    <Transition name="picker">
      <div
        v-show="open"
        class="absolute right-0 top-full z-[var(--z-chat-dropdown)] mt-2 w-max max-w-[248px] rounded-chat-lg border border-chat-border bg-chat-elevated p-2 shadow-chat-lg"
        role="dialog"
        aria-label="Choose a reaction"
      >
        <div class="grid grid-cols-6 gap-0.5">
          <button
            v-for="code in codes"
            :key="code"
            type="button"
            class="flex h-11 min-h-11 w-11 min-w-11 items-center justify-center rounded-chat-md text-xl leading-none transition-colors duration-chat-fast hover:bg-chat-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
            :aria-label="`Add reaction ${code}`"
            @click="select(code)"
          >
            <span aria-hidden="true">{{ code }}</span>
          </button>
        </div>
      </div>
    </Transition>
  </span>
</template>

<style scoped>
.picker-enter-active,
.picker-leave-active {
  transition:
    opacity var(--duration-chat-fast) var(--ease-chat-standard),
    transform var(--duration-chat-fast) var(--ease-chat-standard);
}

.picker-enter-from,
.picker-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}
</style>