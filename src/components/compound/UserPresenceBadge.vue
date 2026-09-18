<script setup lang="ts">
/**
 * UserPresenceBadge — presence-aware member row.
 *
 * Combines BaseAvatar (with presence status dot), the member's display name,
 * and a secondary line: the custom status message when set, otherwise the
 * localized presence state. Fully presentational; emits click for consumers
 * that want an interactive row.
 */
import { computed } from 'vue';
import BaseAvatar from '../ui/BaseAvatar.vue';
import type { PresencePayload, Profile } from '../../types';

const props = withDefaults(
  defineProps<{
    profile: Profile;
    /** Live presence payload; null/undefined renders the offline state. */
    presence?: PresencePayload | null;
    /** Whether the row is interactive (cursor + hover state). */
    interactive?: boolean;
    /** Shows only the avatar + name, no secondary line. */
    compact?: boolean;
  }>(),
  {
    presence: null,
    interactive: false,
    compact: false,
  },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
}>();

defineOptions({ name: 'UserPresenceBadge' });

const STATUS_LABELS: Record<PresencePayload['status'], string> = {
  online: 'Online',
  idle: 'Idle',
  offline: 'Offline',
};

const presenceStatus = computed<PresencePayload['status']>(
  () => props.presence?.status ?? 'offline',
);

const secondaryLine = computed(() => {
  if (props.profile.statusMessage.trim()) return props.profile.statusMessage;
  return STATUS_LABELS[presenceStatus.value];
});
</script>

<template>
  <div
    class="flex min-h-[44px] w-full items-center gap-3 rounded-chat-md px-2 py-1.5"
    :class="interactive ? 'cursor-pointer transition-colors duration-chat-fast hover:bg-chat-hover' : ''"
    @click="interactive && emit('click', $event)"
  >
    <BaseAvatar :src="profile.avatarUrl" :name="profile.displayName" size="sm" :status="presenceStatus" />

    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium leading-tight text-chat-primary">
        {{ profile.displayName }}
      </p>
      <p v-if="!compact" class="truncate text-xs leading-tight text-chat-secondary">
        {{ secondaryLine }}
      </p>
    </div>
  </div>
</template>