<script setup lang="ts">
/**
 * BaseDialog — accessible modal primitive.
 *
 * - Teleports to <body> with fade/scale transitions.
 * - Backdrop tap-to-dismiss (click.self on the overlay, so drags that end on
 *   the overlay do not fire) and ESC-to-dismiss, both opt-out via props.
 * - Moves focus to the panel on open, traps Tab within the panel, and
 *   restores focus to the previously focused element on close.
 * - Locks body scroll while open and restores it on close/unmount.
 */
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';

export type DialogCloseReason = 'backdrop' | 'escape' | 'close-button';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    title?: string;
    description?: string;
    ariaLabel?: string;
    /** CSS max-width for the panel, e.g. '480px'. */
    maxWidth?: string;
    closeOnBackdrop?: boolean;
    closeOnEscape?: boolean;
    /** Renders the X close button. */
    dismissible?: boolean;
    restoresFocus?: boolean;
  }>(),
  {
    title: undefined,
    description: undefined,
    ariaLabel: undefined,
    maxWidth: '480px',
    closeOnBackdrop: true,
    closeOnEscape: true,
    dismissible: true,
    restoresFocus: true,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  close: [reason: DialogCloseReason];
}>();

defineOptions({ name: 'BaseDialog' });

const uid = useId();
const titleId = computed(() => `${uid}-title`);
const descriptionId = computed(() => `${uid}-description`);

const panelRef = ref<HTMLElement | null>(null);

let previouslyFocused: HTMLElement | null = null;
let previousOverflow = '';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function lockScroll(): void {
  previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
}

function restoreScroll(): void {
  document.body.style.overflow = previousOverflow;
}

function open(): void {
  previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  lockScroll();
  window.addEventListener('keydown', onWindowKeydown);
  void nextTick(() => {
    panelRef.value?.focus({ preventScroll: true });
  });
}

function close(reason: DialogCloseReason): void {
  restoreScroll();
  window.removeEventListener('keydown', onWindowKeydown);
  emit('update:modelValue', false);
  emit('close', reason);
  if (props.restoresFocus) {
    previouslyFocused?.focus({ preventScroll: true });
  }
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.closeOnEscape) {
    event.stopPropagation();
    close('escape');
  }
}

/** Loops Tab / Shift+Tab within the panel. */
function onPanelKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || !panelRef.value) return;
  const focusables = Array.from(
    panelRef.value.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);

  if (focusables.length === 0) {
    event.preventDefault();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

watch(
  () => props.modelValue,
  (isOpen) => {
    if (isOpen) {
      open();
    } else {
      restoreScroll();
      window.removeEventListener('keydown', onWindowKeydown);
    }
  },
);

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown);
  restoreScroll();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog-overlay">
      <div
        v-if="modelValue"
        class="dialog-overlay"
        @click.self="closeOnBackdrop && close('backdrop')"
      >
        <Transition name="dialog-panel" appear>
          <div
            ref="panelRef"
            :class="[
              'dialog-panel',
              'flex max-h-[90dvh] w-full flex-col overflow-hidden',
              'rounded-chat-lg border border-chat-border bg-chat-elevated',
              'shadow-chat-lg focus:outline-none',
            ]"
            :style="{ maxWidth }"
            role="dialog"
            aria-modal="true"
            :aria-label="ariaLabel"
            :aria-labelledby="title ? titleId : undefined"
            :aria-describedby="description ? descriptionId : undefined"
            tabindex="-1"
            @keydown="onPanelKeydown"
          >
            <header
              v-if="title"
              class="flex items-start justify-between gap-4 px-6 pt-5"
            >
              <div class="min-w-0">
                <h2 :id="titleId" class="text-lg font-semibold leading-snug text-chat-primary">
                  {{ title }}
                </h2>
                <p
                  v-if="description"
                  :id="descriptionId"
                  class="mt-1 text-sm leading-snug text-chat-secondary"
                >
                  {{ description }}
                </p>
              </div>

              <button
                v-if="dismissible"
                type="button"
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
                aria-label="Close dialog"
                @click="close('close-button')"
              >
                <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </header>

            <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              <slot />
            </div>

            <footer
              v-if="$slots.footer"
              class="flex flex-wrap items-center justify-end gap-3 border-t border-chat-border bg-chat-rail/40 px-6 py-4"
            >
              <slot name="footer" />
            </footer>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-chat-dialog);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background-color: var(--color-chat-overlay);
}

.dialog-panel {
  position: relative;
}

.dialog-overlay-enter-active,
.dialog-overlay-leave-active {
  transition: opacity var(--duration-chat-base) var(--ease-chat-standard);
}

.dialog-overlay-enter-from,
.dialog-overlay-leave-to {
  opacity: 0;
}

.dialog-panel-enter-active {
  transition:
    transform var(--duration-chat-base) var(--ease-chat-emphasized),
    opacity var(--duration-chat-base) var(--ease-chat-standard);
}

.dialog-panel-enter-from {
  opacity: 0;
  transform: translateY(16px) scale(0.98);
}
</style>