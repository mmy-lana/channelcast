<script setup lang="ts">
/**
 * BaseButton — atomic button primitive.
 *
 * Enforces the plan.md §4.2 minimum touch target of 44×44px on every size.
 * Supports icon + label composition, a loading state (spinner + aria-busy),
 * and every variant the dark theme needs. Native attributes (aria-label,
 * data-testid, ...) fall through to the underlying <button>.
 */
import { computed } from 'vue';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    type?: 'button' | 'submit' | 'reset';
    loading?: boolean;
    disabled?: boolean;
    fullWidth?: boolean;
    iconOnly?: boolean;
    ariaLabel?: string;
  }>(),
  {
    variant: 'primary',
    size: 'md',
    type: 'button',
    loading: false,
    disabled: false,
    fullWidth: false,
    iconOnly: false,
    ariaLabel: undefined,
  },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
}>();

defineOptions({ name: 'BaseButton' });

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-chat-brand text-white hover:bg-chat-brand-hover active:bg-chat-brand-active',
  secondary:
    'bg-chat-active text-chat-primary hover:bg-chat-hover active:bg-chat-active',
  tertiary: 'bg-transparent text-chat-primary hover:bg-chat-hover active:bg-chat-active',
  danger:
    'bg-chat-danger text-white hover:bg-chat-danger-hover active:bg-chat-danger',
  success:
    'bg-chat-success text-white hover:bg-chat-success-hover active:bg-chat-success',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'px-3 text-sm',
  md: 'px-4 text-sm',
  lg: 'px-5 text-base',
};

const isDisabled = computed(() => props.disabled || props.loading);

const buttonClasses = computed(() =>
  [
    'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-chat-md',
    'border border-transparent font-medium leading-none',
    'transition-colors duration-chat-fast',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus',
    'focus-visible:ring-offset-2 focus-visible:ring-offset-chat-canvas',
    'disabled:cursor-not-allowed disabled:opacity-50',
    variantClasses[props.variant],
    sizeClasses[props.size],
    props.iconOnly ? 'shrink-0 px-0' : '',
    props.fullWidth ? 'w-full' : '',
  ].join(' '),
);

function handleClick(event: MouseEvent): void {
  if (props.disabled || props.loading) return;
  emit('click', event);
}
</script>

<template>
  <button
    :type="props.type"
    :disabled="isDisabled"
    :class="buttonClasses"
    :aria-label="ariaLabel"
    :aria-busy="loading ? 'true' : undefined"
    @click="handleClick"
  >
    <span
      v-if="loading"
      class="h-4 w-4 shrink-0 animate-spin rounded-chat-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
    <span
      v-else-if="$slots.icon"
      class="flex shrink-0 items-center"
      aria-hidden="true"
    >
      <slot name="icon" />
    </span>
    <span v-if="$slots.default" class="truncate"><slot /></span>
  </button>
</template>