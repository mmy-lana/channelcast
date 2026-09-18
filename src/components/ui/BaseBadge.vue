<script setup lang="ts">
/**
 * BaseBadge — compact counter / dot indicator for unread counts and
 * notification markers. Numbers above `max` collapse into a "max+" form
 * (e.g. 99+). Renders nothing when there is nothing to show.
 */
import { computed } from 'vue';

export type BadgeVariant = 'default' | 'primary' | 'danger' | 'success';

const props = withDefaults(
  defineProps<{
    /** Numeric payload; null hides the badge entirely. */
    count?: number | null;
    /** Values above this render as `${max}+`. */
    max?: number;
    /** Dot-only indicator, ignores `count`. */
    dot?: boolean;
    /** Whether a count of 0 still renders. */
    showZero?: boolean;
    variant?: BadgeVariant;
    /** Accessible label; when omitted the visible count is announced. */
    ariaLabel?: string;
  }>(),
  {
    count: null,
    max: 99,
    dot: false,
    showZero: false,
    variant: 'danger',
    ariaLabel: undefined,
  },
);

defineOptions({ name: 'BaseBadge' });

const pillClasses: Record<BadgeVariant, string> = {
  default: 'bg-chat-active text-chat-primary',
  primary: 'bg-chat-brand text-white',
  danger: 'bg-chat-danger text-white',
  success: 'bg-chat-success text-white',
};

const dotClasses: Record<BadgeVariant, string> = {
  default: 'bg-chat-secondary',
  primary: 'bg-chat-brand',
  danger: 'bg-chat-danger',
  success: 'bg-chat-success',
};

const displayText = computed(() => {
  if (props.count === null) return '';
  return props.count > props.max ? `${props.max}+` : String(props.count);
});

const visible = computed(() => {
  if (props.dot) return true;
  if (props.count === null) return false;
  return props.showZero || props.count > 0;
});

const resolvedAriaLabel = computed(
  () => props.ariaLabel ?? (props.count !== null ? `${displayText.value} unread items` : 'indicator'),
);
</script>

<template>
  <span
    v-if="visible"
    :class="[
      'inline-flex shrink-0 items-center justify-center',
      dot
        ? ['h-2.5 w-2.5 rounded-chat-full', dotClasses[variant]]
        : ['h-5 min-w-5 rounded-chat-full px-1.5 text-xs font-semibold leading-none', pillClasses[variant]],
    ]"
    :aria-label="resolvedAriaLabel"
    role="status"
  >
    <template v-if="!dot">
      <slot>{{ displayText }}</slot>
    </template>
  </span>
</template>