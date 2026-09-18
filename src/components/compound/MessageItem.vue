<script setup lang="ts">
/**
 * MessageItem — single chat message.
 *
 * - Touch suppression: the card uses `.message-bubble` (no native callout),
 *   while selectable text uses `.message-bubble-content` (plan.md §4.2).
 * - Sync states: `pending` shows a "Sending…" spinner, `failed` shows a
 *   "Failed to send" banner with a Retry action, `synced` renders clean.
 * - Dangling reply rules (plan.md §4.3):
 *     replyToId !== null && replySnapshot !== null → clickable jump-to-parent
 *     replyToId === null && replySnapshot !== null → "(original message
 *     deleted)" snapshot, pointer-events disabled.
 * - Consecutive messages from the same author drop the avatar/header
 *   (Discord-style grouping) via `showAuthor`.
 */
import { computed } from 'vue';
import BaseAvatar from '../ui/BaseAvatar.vue';
import MessageActionMenu from './MessageActionMenu.vue';
import MessageReactionGroup from './MessageReactionGroup.vue';
import { formatMessageHeader } from '../../utils/date';
import type { Message } from '../../types';

const props = withDefaults(
  defineProps<{
    message: Message;
    currentUserId: string;
    /** Render author identity / timestamp block (false groups a run). */
    showAuthor?: boolean;
    /** Render the author avatar (false groups a run). */
    showAvatar?: boolean;
    disableActions?: boolean;
    disableReactions?: boolean;
  }>(),
  {
    showAuthor: true,
    showAvatar: true,
    disableActions: false,
    disableReactions: false,
  },
);

const emit = defineEmits<{
  'jump-to': [messageId: string];
  reply: [];
  react: [];
  edit: [];
  delete: [];
  'retry-send': [];
  'react-toggle': [code: string];
}>();

defineOptions({ name: 'MessageItem' });

const isOwn = computed(() => props.message.userId === props.currentUserId);
const canEdit = computed(() => isOwn.value && !props.message.syncStatus);
const canDelete = computed(() => isOwn.value);

/** §4.3 branch 1: live parent — clickable preview strip. */
const hasLiveReply = computed(
  () => props.message.replyToId !== null && props.message.replySnapshot !== null,
);

/** §4.3 branch 2: dangling reply — non-interactive deleted-parent snapshot. */
const hasOrphanedReply = computed(
  () => props.message.replyToId === null && props.message.replySnapshot !== null,
);

const replySnapshot = computed(() => props.message.replySnapshot);

const syncStatusMeta = computed(() => {
  switch (props.message.syncStatus) {
    case 'pending':
      return { label: 'Sending…', tone: 'warning' as const };
    case 'failed':
      return { label: 'Failed to send', tone: 'danger' as const };
    case 'synced':
    case undefined:
      return null;
  }
});
</script>

<template>
  <article
    class="message-bubble group relative flex gap-3 px-4 py-1.5 pr-0 hover:bg-chat-hover/40 transition-colors duration-chat-fast select-none"
    :class="{ 'mt-0.5': !showAuthor }"
  >
    <!-- Avatar (hidden when grouped) -->
    <div
      v-if="showAvatar"
      class="w-10 shrink-0 pt-0.5 select-none"
      aria-hidden="true"
    >
      <BaseAvatar :src="message.author.avatarUrl" :name="message.author.displayName" size="lg" />
    </div>

    <!-- Body -->
    <div class="min-w-0 flex-1">
      <!-- Header / sync -->
      <!-- pr-12 reserves the 44px action trigger (absolute right-3 top-2) on
           mobile so author name / timestamp never underlap it; md:pr-0
           restores the full width on desktop. -->
      <div class="flex items-baseline gap-2 pr-12 md:pr-0">
        <template v-if="showAuthor">
          <span class="text-sm font-semibold text-chat-primary select-none">
            {{ message.author.displayName }}
          </span>
          <time
            class="text-xs text-chat-muted select-none"
            :datetime="message.createdAt"
            :title="new Date(message.createdAt).toLocaleString()"
          >
            {{ formatMessageHeader(message.createdAt) }}
          </time>
          <span v-if="message.isEdited" class="text-xs italic text-chat-muted select-none">
            (edited)
          </span>
        </template>
        <span
          v-else-if="message.isEdited"
          class="text-xs italic text-chat-muted select-none"
        >
          (edited)
        </span>

        <span v-if="syncStatusMeta" class="ml-auto flex shrink-0 items-center gap-1.5">
          <span
            v-if="message.syncStatus === 'pending'"
            class="h-3 w-3 animate-spin rounded-chat-full border-2 border-chat-warning border-t-transparent"
            aria-hidden="true"
          />
          <span
            class="inline-flex items-center gap-1.5 rounded-chat-full border px-2 py-0.5 text-[11px] font-medium leading-none"
            :class="
              syncStatusMeta.tone === 'danger'
                ? 'border-chat-danger/50 bg-chat-danger/10 text-chat-danger'
                : 'border-chat-warning/50 bg-chat-warning/10 text-chat-warning'
            "
            :role="syncStatusMeta.tone === 'danger' ? 'alert' : 'status'"
          >
            {{ syncStatusMeta.label }}
            <button
              v-if="message.syncStatus === 'failed'"
              type="button"
              class="font-semibold underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-danger"
              aria-label="Retry sending this message"
              @click="emit('retry-send')"
            >
              Retry
            </button>
          </span>
        </span>
      </div>

      <!-- Reply preview strip -->
      <button
        v-if="hasLiveReply && replySnapshot"
        type="button"
        class="message-bubble-content mt-1 flex max-w-full items-baseline gap-1.5 truncate rounded-chat-sm px-1 hover:bg-chat-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus transition-colors duration-chat-fast"
        :aria-label="`Jump to message by ${replySnapshot.authorDisplayName}`"
        @click="hasLiveReply && replySnapshot && emit('jump-to', replySnapshot.id)"
      >
        <span class="text-xs font-semibold text-chat-info select-none">
          {{ replySnapshot.authorDisplayName }}
        </span>
        <span class="truncate text-xs italic text-chat-secondary">
          {{ replySnapshot.content }}
        </span>
      </button>

      <!-- Orphaned reply snapshot (original deleted) -->
      <div
        v-else-if="hasOrphanedReply && replySnapshot"
        class="mt-1 flex max-w-full items-baseline gap-1.5 truncate rounded-chat-sm px-1 opacity-70 pointer-events-none select-none"
        aria-label="Original message deleted"
      >
        <span class="text-xs font-semibold text-chat-muted">
          {{ replySnapshot.authorDisplayName }}
        </span>
        <span class="truncate text-xs text-chat-muted">
          {{ replySnapshot.content }}
        </span>
        <span class="text-xs italic text-chat-muted">(original message deleted)</span>
      </div>

      <!-- Content -->
      <p
        class="message-bubble-content mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-snug text-chat-primary"
      >
        {{ message.content }}
      </p>

      <!-- Reactions -->
      <MessageReactionGroup
        v-if="!disableReactions"
        :reactions="message.reactions"
        :show-add-button="message.reactions.length > 0"
        :disabled="message.syncStatus === 'failed'"
        @toggle="emit('react-toggle', $event)"
      />
    </div>

    <!-- Action surface -->
    <div
      v-if="!disableActions && message.syncStatus !== 'pending' && message.syncStatus !== 'failed'"
      class="absolute right-3 top-2 z-[var(--z-chat-sticky)]"
    >
      <MessageActionMenu
        :message-preview="message.content"
        :can-edit="canEdit"
        :can-delete="canDelete"
        @reply="emit('reply')"
        @react="emit('react')"
        @edit="emit('edit')"
        @delete="emit('delete')"
      />
    </div>
  </article>
</template>