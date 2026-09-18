<script setup lang="ts">
/**
 * BaseInput — atomic text input primitive.
 *
 * Ships WCAG-friendly scaffolding out of the box: a real <label>, a
 * `hint`/`error` description wired through aria-describedby, aria-invalid on
 * error, and a visible focus ring. Model is controlled via v-model
 * (`update:modelValue` emits the raw input string).
 */
import { computed, useId } from 'vue';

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

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') emit('enter', event);
}
</script>

<template>
  <div class="flex w-full flex-col gap-1.5">
    <label v-if="label" :for="inputId" class="text-xs font-medium text-chat-secondary">
      {{ label }}
      <span v-if="required" class="text-chat-danger" aria-hidden="true"> *</span>
    </label>

    <input
      :id="inputId"
      :name="name"
      :type="type"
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

    <p
      v-if="error"
      :id="descriptionId"
      role="alert"
      class="text-xs leading-snug text-chat-danger"
    >
      {{ error }}
    </p>
    <p v-else-if="hint" :id="descriptionId" class="text-xs leading-snug text-chat-secondary">
      {{ hint }}
    </p>
  </div>
</template>