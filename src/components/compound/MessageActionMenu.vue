<script setup lang="ts">
/**
 * MessageActionMenu — per-message action surface.
 *
 * Desktop (md+): a floating hover bar, revealed on message hover/focus, with
 * 44px-hit-area icon buttons for Reply / React / Copy / Edit / Delete.
 * Mobile (<md): a single ⋯ button that opens a bottom-sheet action menu;
 * the sheet is a modal dialog (backdrop tap, ESC, focus management, scroll
 * lock).
 *
 * Copy is handled internally with a clipboard fallback and transient
 * "Copied" feedback; everything else is delegated via events.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    /** Message content used by the Copy action. */
    messagePreview: string;
    canEdit?: boolean;
    canDelete?: boolean;
    disabled?: boolean;
    /** Accessible label for the icon-only buttons. */
    actionLabel?: string;
  }>(),
  {
    canEdit: false,
    canDelete: false,
    disabled: false,
    actionLabel: 'Message actions',
  },
);

const emit = defineEmits<{
  reply: [];
  react: [];
  edit: [];
  delete: [];
}>();

defineOptions({ name: 'MessageActionMenu' });

const sheetOpen = ref(false);
const copyState = ref<'idle' | 'copied' | 'failed'>('idle');
const sheetPanelRef = ref<HTMLElement | null>(null);
const previousOverflow = ref('');

let copyTimer: number | undefined;
let previousFocus: HTMLElement | null = null;

const copyLabel = computed(() => {
  if (copyState.value === 'copied') return 'Copied';
  if (copyState.value === 'failed') return 'Copy failed';
  return 'Copy text';
});

function openSheet(): void {
  if (props.disabled) return;
  sheetOpen.value = true;
  previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  previousOverflow.value = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  void nextTick(() => {
    sheetPanelRef.value?.querySelector<HTMLElement>('[data-sheet-action]')?.focus();
  });
}

function closeSheet(): void {
  if (!sheetOpen.value) return;
  sheetOpen.value = false;
  document.body.style.overflow = previousOverflow.value;
  previousFocus?.focus({ preventScroll: true });
}

async function copyMessage(): Promise<void> {
  if (props.disabled || !props.messagePreview) return;
  try {
    await navigator.clipboard.writeText(props.messagePreview);
    copyState.value = 'copied';
  } catch {
    // Fallback for non-secure contexts / older WebViews.
    const textarea = document.createElement('textarea');
    textarea.value = props.messagePreview;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      copyState.value = 'copied';
    } catch {
      copyState.value = 'failed';
    }
    document.body.removeChild(textarea);
  }

  if (copyTimer !== undefined) window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => {
    copyState.value = 'idle';
  }, 2000);
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && sheetOpen.value) {
    closeSheet();
  }
}

/** Standard focusable-element selector (A11Y-01 focus containment). */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Traps Tab/Shift+Tab inside the open bottom sheet: focus cycles between
 * the first and last focusable element so keyboard / assistive-technology
 * users can never tab out to the background DOM behind the modal overlay.
 */
function onSheetKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Tab') return;
  const panel = sheetPanelRef.value;
  if (!panel) return;

  const focusables = Array.from(
    panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);

  if (focusables.length === 0) {
    event.preventDefault();
    panel.focus();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;

  if (event.shiftKey && (active === first || active === panel)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onWindowKeydown);
});

watch(sheetOpen, (isOpen) => {
  if (!isOpen) {
    document.body.style.overflow = previousOverflow.value;
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown);
  if (copyTimer !== undefined) window.clearTimeout(copyTimer);
  if (sheetOpen.value) document.body.style.overflow = previousOverflow.value;
});
</script>

<template>
  <!-- Desktop hover/focus bar -->
  <div
    class="hidden items-center gap-0.5 rounded-chat-md border border-chat-border bg-chat-elevated p-0.5 shadow-chat-md md:invisible md:group-hover:visible md:group-focus-within:visible md:flex"
    :aria-label="actionLabel"
    role="toolbar"
  >
    <button
      type="button"
      class="flex h-8 w-8 items-center justify-center rounded-chat-sm text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      aria-label="Reply"
      title="Reply"
      @click="emit('reply')"
    >
      <svg viewBox="0 0 24 24" class="h-4.5 w-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 17H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-1" />
        <path d="m12 17 4 4v-4" />
      </svg>
    </button>

    <button
      type="button"
      class="flex h-8 w-8 items-center justify-center rounded-chat-sm text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      aria-label="Add reaction"
      title="Add reaction"
      @click="emit('react')"
    >
      <svg viewBox="0 0 24 24" class="h-4.5 w-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M8.5 14.5a4 4 0 0 0 7 0" />
        <path d="M9 10h.01" />
        <path d="M15 10h.01" />
      </svg>
    </button>

    <button
      type="button"
      class="flex h-8 w-8 items-center justify-center rounded-chat-sm text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
      :aria-label="copyLabel"
      :title="copyLabel"
      @click="copyMessage"
    >
      <svg
        v-if="copyState === 'copied'"
        viewBox="0 0 24 24"
        class="h-4.5 w-4.5 text-chat-success-text"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m5 13 4 4L19 7" />
      </svg>
      <svg
        v-else
        viewBox="0 0 24 24"
        class="h-4.5 w-4.5"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <rect x="9" y="9" width="12" height="12" rx="2" />
        <path d="M5 15V5a2 2 0 0 1 2-2h10" />
      </svg>
    </button>

    <template v-if="canEdit">
      <span class="mx-0.5 h-4 w-px bg-chat-border" aria-hidden="true" />
      <button
        type="button"
        class="flex h-8 w-8 items-center justify-center rounded-chat-sm text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
        aria-label="Edit message"
        title="Edit message"
        @click="emit('edit')"
      >
        <svg viewBox="0 0 24 24" class="h-4.5 w-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </template>

    <template v-if="canDelete">
      <button
        type="button"
        class="flex h-8 w-8 items-center justify-center rounded-chat-sm text-chat-danger-text transition-colors duration-chat-fast hover:bg-chat-danger hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-danger"
        aria-label="Delete message"
        title="Delete message"
        @click="emit('delete')"
      >
        <svg viewBox="0 0 24 24" class="h-4.5 w-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
        </svg>
      </button>
    </template>
  </div>

  <!-- Mobile ⋯ trigger -->
  <button
    type="button"
    class="flex h-11 w-11 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus md:hidden"
    :aria-label="actionLabel"
    :aria-expanded="sheetOpen ? 'true' : 'false'"
    @click="openSheet"
  >
    <svg viewBox="0 0 24 24" class="h-5 w-5" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  </button>

  <!-- Mobile bottom sheet -->
  <Teleport to="body">
    <Transition name="sheet">
      <div
        v-if="sheetOpen"
        class="fixed inset-0 z-[var(--z-chat-dialog)] flex items-end justify-center bg-chat-overlay"
        @click.self="closeSheet"
      >
        <div
          ref="sheetPanelRef"
          class="sheet-panel w-full max-w-lg rounded-t-chat-xl border-t border-x border-chat-border bg-chat-elevated pb-[env(safe-area-inset-bottom)] shadow-chat-lg focus:outline-none"
          role="dialog"
          aria-modal="true"
          :aria-label="actionLabel"
          tabindex="-1"
          @keydown="onSheetKeydown"
        >
          <div class="flex items-center justify-between px-5 pt-4 pb-2">
            <h3 class="text-sm font-semibold text-chat-primary">Message actions</h3>
            <button
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-hover hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
              aria-label="Close menu"
              @click="closeSheet"
            >
              <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          <div class="px-2 pb-3">
            <button
              v-for="action in [
                { key: 'reply', label: 'Reply', visible: true, danger: false, run: () => emit('reply') },
                { key: 'react', label: 'Add reaction', visible: true, danger: false, run: () => emit('react') },
                { key: 'copy', label: copyLabel, visible: true, danger: false, run: copyMessage },
                { key: 'edit', label: 'Edit message', visible: canEdit, danger: false, run: () => emit('edit') },
                { key: 'delete', label: 'Delete message', visible: canDelete, danger: true, run: () => emit('delete') },
              ].filter((a) => a.visible)"
              :key="action.key"
              type="button"
              data-sheet-action
              class="flex min-h-[44px] w-full items-center gap-3 rounded-chat-md px-3 text-left text-sm font-medium transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
              :class="
                action.danger
                  ? 'text-chat-danger-text hover:bg-chat-danger/10'
                  : 'text-chat-primary hover:bg-chat-hover'
              "
              @click="action.run(); closeSheet();"
            >
              <span class="flex items-center justify-center" aria-hidden="true">
                <svg
                  v-if="action.key === 'copy' && copyState === 'copied'"
                  viewBox="0 0 24 24"
                  class="h-4 w-4 text-chat-success-text"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="m5 13 4 4L19 7" />
                </svg>
              </span>
              {{ action.label }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sheet-enter-active,
.sheet-leave-active {
  transition: opacity var(--duration-chat-base) var(--ease-chat-standard);
}

.sheet-enter-active .sheet-panel,
.sheet-leave-active .sheet-panel {
  transition: transform var(--duration-chat-base) var(--ease-chat-emphasized);
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}

.sheet-enter-from .sheet-panel,
.sheet-leave-to .sheet-panel {
  transform: translateY(100%);
}
</style>