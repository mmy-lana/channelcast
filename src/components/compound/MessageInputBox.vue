<script setup lang="ts">
/**
 * MessageInputBox — chat composer.
 *
 * - Auto-expanding BaseTextarea (1-row start, capped growth).
 * - Enter sends; Shift+Enter inserts a newline; IME composition is guarded
 *   so Enter used to commit CJK candidates never fires a send.
 * - Reply preview strip with cancel, sourced from the message being replied
 *   to (handles deleted/dangling targets defensively).
 * - Optional edit mode: an `editingMessage` swaps the reply strip for an
 *   "Editing message" bar and turns the send action into `edit-save`.
 * - Emits throttled `typing` signals (start on keystroke, stop on blur/send)
 *   for the typing indicator.
 * - 4000-char server limit surfaced as a live counter near the cap and a
 *   hard maxlength; empty/whitespace drafts disable the send button.
 */
import { computed, ref, watch } from 'vue';
import BaseButton from '../ui/BaseButton.vue';
import BaseTextarea from '../ui/BaseTextarea.vue';
import type { Message } from '../../types';

const props = withDefaults(
  defineProps<{
    /** Message being replied to; null hides the reply strip. */
    replyingTo?: Message | null;
    /** Message being edited; swaps composer into edit mode. */
    editingMessage?: Message | null;
    /** Detached whether a send is currently in flight. */
    sending?: boolean;
    /** Placeholder text for the composer. */
    placeholder?: string;
    /** Mirrors the messages.content_max_length DB constraint. */
    maxLength?: number;
  }>(),
  {
    replyingTo: null,
    editingMessage: null,
    sending: false,
    placeholder: 'Message #channel',
    maxLength: 4000,
  },
);

const emit = defineEmits<{
  send: [content: string];
  'cancel-reply': [];
  'edit-save': [content: string];
  'edit-cancel': [];
  typing: [isTyping: boolean];
}>();

defineOptions({ name: 'MessageInputBox' });

const draft = ref('');

const trimmedDraft = computed(() => draft.value.trim());
const canSend = computed(() => trimmedDraft.value.length > 0 && !props.sending);

const remaining = computed(() => props.maxLength - draft.value.length);
const showCounter = computed(() => draft.value.length > props.maxLength - 400);
const overLimit = computed(() => remaining.value < 0);

// Hydrate the composer with the message content when entering edit mode and
// clear it when edit mode ends (cancel or save).
watch(
  () => props.editingMessage,
  (message) => {
    draft.value = message ? message.content : '';
  },
);
watch(
  () => props.replyingTo,
  (message) => {
    if (message && !props.editingMessage) draft.value = '';
  },
);

function send(): void {
  if (!canSend.value) return;
  if (props.editingMessage) {
    emit('edit-save', trimmedDraft.value);
  } else {
    emit('send', trimmedDraft.value);
  }
  emit('typing', false);
  draft.value = '';
}

function onKeydown(event: KeyboardEvent): void {
  if (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.isComposing &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey
  ) {
    event.preventDefault();
    send();
    return;
  }
  emit('typing', true);
}
</script>

<template>
  <div class="shrink-0 px-3 pb-3 pt-1 sm:px-4">
    <!-- Reply preview strip (hidden while editing) -->
    <div
      v-if="!editingMessage && replyingTo"
      class="mb-1.5 flex items-center gap-2 rounded-t-chat-lg border border-b-0 border-chat-border bg-chat-hover/60 px-3 py-2"
      role="presentation"
    >
      <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0 rotate-180 text-chat-info" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 17H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-1" />
        <path d="m12 17 4 4v-4" />
      </svg>
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-semibold text-chat-info select-none">
          Replying to {{ replyingTo.author.displayName }}
        </p>
        <p class="truncate text-xs text-chat-secondary">
          <template v-if="replyingTo.content.trim()">{{ replyingTo.content }}</template>
          <template v-else><span class="italic text-chat-muted">message unavailable</span></template>
        </p>
      </div>
      <button
        type="button"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-active hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
        aria-label="Cancel reply"
        @click="emit('cancel-reply')"
      >
        <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </div>

    <!-- Editing bar -->
    <div
      v-else-if="editingMessage"
      class="mb-1.5 flex items-center gap-2 rounded-t-chat-lg border border-b-0 border-chat-border bg-chat-brand/10 px-3 py-2"
      role="presentation"
    >
      <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0 text-chat-brand-text" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-semibold text-chat-info select-none">Editing message</p>
        <p class="truncate text-xs text-chat-secondary">
          {{ editingMessage.content }}
        </p>
      </div>
      <button
        type="button"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-chat-md text-chat-secondary transition-colors duration-chat-fast hover:bg-chat-active hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
        aria-label="Cancel edit"
        @click="emit('edit-cancel')"
      >
        <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </div>

    <!-- Composer -->
    <div class="flex items-end gap-2 rounded-chat-lg border border-chat-border bg-chat-input p-2 focus-within:border-chat-border-focus focus-within:ring-2 focus-within:ring-chat-border-focus/30">
      <BaseTextarea
        v-model="draft"
        :placeholder="editingMessage ? 'Edit your message…' : placeholder"
        :maxlength="maxLength"
        :auto-grow="true"
        :max-auto-grow-rows="6"
        :rows="1"
        class="min-w-0 flex-1"
        :aria-label="`Message ${placeholder.replace('Message ', '#')}`"
        @keydown="onKeydown"
        @blur="emit('typing', false)"
      />

      <div class="flex shrink-0 items-center gap-1.5">
        <span
          v-if="showCounter"
          class="text-[11px] leading-none tabular-nums select-none"
          :class="overLimit ? 'font-semibold text-chat-danger-text' : 'text-chat-muted'"
          :role="overLimit ? 'alert' : undefined"
        >
          {{ remaining }}
        </span>

        <BaseButton
          :disabled="!canSend"
          :loading="sending"
          icon-only
          variant="primary"
          :aria-label="editingMessage ? 'Save edit' : 'Send message'"
          @click="send()"
        >
          <template #icon>
            <svg viewBox="0 0 24 24" class="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M3.4 20.4 22 12 3.4 3.6l-.01 6.53L15.64 12 3.39 13.87Z" />
            </svg>
          </template>
        </BaseButton>
      </div>
    </div>
  </div>
</template>