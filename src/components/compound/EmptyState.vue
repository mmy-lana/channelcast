<script setup lang="ts">
/**
 * EmptyState — reusable empty/placeholder view.
 *
 * Centered title + description with an optional `action` slot for a single
 * call to action (e.g. "Create the first channel"). Additional content can
 * be passed through the default slot. Used for feeds, member lists, search
 * results, and onboarding placeholders.
 */
withDefaults(
  defineProps<{
    title: string;
    description?: string;
    /** Compact inline variant; off by default (fills the available height). */
    compact?: boolean;
  }>(),
  {
    description: undefined,
    compact: false,
  },
);

defineOptions({ name: 'EmptyState' });
</script>

<template>
  <div
    class="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center"
    :class="compact ? 'min-h-0' : 'min-h-full flex-1'"
    role="status"
  >
    <div class="space-y-1">
      <p class="text-base font-semibold text-chat-primary select-none">{{ title }}</p>
      <p v-if="description" class="max-w-sm text-sm leading-relaxed text-chat-secondary">
        {{ description }}
      </p>
    </div>

    <div v-if="$slots.action" class="mt-2">
      <slot name="action" />
    </div>

    <slot />
  </div>
</template>