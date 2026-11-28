<script setup lang="ts">
/**
 * BaseInput — atomic text input primitive.
 *
 * Ships WCAG-friendly scaffolding out of the box: a real <label>, a
 * `hint`/`error` description wired through aria-describedby, aria-invalid on
 * error, and a visible focus ring. Model is controlled via v-model
 * (`update:modelValue` emits the raw input string).
 */
import { computed, ref, useId } from 'vue';

export type InputType =
  | 'text'
  | 'email'
  | 'password'
  | 'search'
  | 'url'
  | 'tel'
  | 'number';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    id?: string;
    name?: string;
    label?: string;
    hint?: string;
    error?: string | null;
    type?: InputType;
    placeholder?: string;
    autocomplete?: string;
    inputmode?: 'text' | 'email' | 'numeric' | 'tel' | 'search' | 'url' | 'decimal' | 'none';
    maxlength?: number;
    minlength?: number;
    required?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    spellcheck?: boolean;
    autoFocus?: boolean;
    /** Landmark label for the native control (wrapper roots block fallthrough). */
    ariaLabel?: string;
  }>(),
  {
    id: undefined,
    name: undefined,
    label: undefined,
    hint: undefined,
    error: null,
    type: 'text',
    placeholder: undefined,
    autocomplete: undefined,
    inputmode: undefined,
    maxlength: undefined,
    minlength: undefined,
    required: false,
    disabled: false,
    readonly: false,
    spellcheck: false,
    autoFocus: false,
    ariaLabel: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  focus: [event: FocusEvent];
  blur: [event: FocusEvent];
  enter: [event: KeyboardEvent];
}>();

defineOptions({ name: 'BaseInput' });

const uid = useId();
const inputId = computed(() => props.id ?? `input-${uid}`);
const descriptionId = computed(() =>
  props.hint || props.error ? `${inputId.value}-desc` : undefined,
);

/**
 * Password reveal state + derived type. Users on mobile keyboards need to
 * verify what they typed; the toggle swaps type between password and text.
 */
const showPassword = ref(false);
const computedType = computed(() => {
  if (props.type === 'password') {
    return showPassword.value ? 'text' : 'password';
  }
  return props.type;
});

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') emit('enter', event);
}

/**
 * Programmatic focus, so a form can move the caret to the field its own
 * validation rejected instead of only painting a message next to it.
 */
const inputEl = ref<HTMLInputElement | null>(null);

defineExpose({
  focus: () => inputEl.value?.focus(),
});
</script>

<template>
  <div class="flex w-full flex-col gap-1.5">
    <label v-if="label" :for="inputId" class="text-xs font-medium text-chat-secondary">
      {{ label }}
      <span v-if="required" class="text-chat-danger-text" aria-hidden="true"> *</span>
    </label>

    <div class="relative w-full">
      <input
        ref="inputEl"
        :id="inputId"
        :name="name"
        :type="computedType"
        :value="modelValue"
        :placeholder="placeholder"
        :autocomplete="autocomplete"
        :inputmode="inputmode"
        :maxlength="maxlength"
        :minlength="minlength"
        :required="required"
        :disabled="disabled"
        :readonly="readonly"
        :spellcheck="spellcheck"
        :autofocus="autoFocus"
        :aria-label="ariaLabel"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="descriptionId"
        :class="[
          'h-11 min-w-0 w-full rounded-chat-md border bg-chat-input px-3.5 text-sm text-chat-primary',
          type === 'password' ? 'pr-12' : '',
          'placeholder:text-chat-muted',
          'transition-colors duration-chat-fast',
          'focus:outline-none focus:ring-2',
          error
            ? 'border-chat-danger focus:border-chat-danger focus:ring-chat-danger/30'
            : 'border-chat-border focus:border-chat-border-focus focus:ring-chat-border-focus/30',
          disabled ? 'cursor-not-allowed opacity-50' : 'read-only:opacity-70',
        ]"
        @input="onInput"
        @keydown="onKeydown"
        @focus="emit('focus', $event)"
        @blur="emit('blur', $event)"
      />

      <button
        v-if="type === 'password'"
        type="button"
        tabindex="-1"
        class="absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full text-chat-muted hover:text-chat-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
        :aria-label="showPassword ? 'Hide password' : 'Show password'"
        @click="showPassword = !showPassword"
      >
        <svg v-if="!showPassword" viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <svg v-else viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
          <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
          <line x1="2" y1="2" x2="22" y2="22" />
        </svg>
      </button>
    </div>

    <p
      v-if="error"
      :id="descriptionId"
      role="alert"
      class="text-xs leading-snug text-chat-danger-text"
    >
      {{ error }}
    </p>
    <p v-else-if="hint" :id="descriptionId" class="text-xs leading-snug text-chat-secondary">
      {{ hint }}
    </p>
  </div>
</template>