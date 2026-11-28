<script setup lang="ts">
/**
 * BaseTextarea — atomic multi-line text primitive.
 *
 * Same label/hint/error/aria contract as BaseInput, plus an optional
 * `autoGrow` mode that expands the element up to `maxAutoGrowRows` as the
 * user types. Ctrl/Cmd+Enter is emitted as the `enter` event for chat-box
 * semantics; the raw `keydown` event is also re-emitted for advanced use.
 */
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    id?: string;
    name?: string;
    label?: string;
    hint?: string;
    error?: string | null;
    placeholder?: string;
    rows?: number;
    maxlength?: number;
    required?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    autoGrow?: boolean;
    maxAutoGrowRows?: number;
    /** Tailwind max-height class applied when autoGrow is enabled. */
    maxAutoGrowClass?: string;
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
    placeholder: undefined,
    rows: 3,
    maxlength: undefined,
    required: false,
    disabled: false,
    readonly: false,
    autoGrow: false,
    maxAutoGrowRows: 8,
    maxAutoGrowClass: 'max-h-64',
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
  keydown: [event: KeyboardEvent];
}>();

defineOptions({ name: 'BaseTextarea' });

const uid = useId();
const textareaId = computed(() => props.id ?? `textarea-${uid}`);
const descriptionId = computed(() =>
  props.hint || props.error ? `${textareaId.value}-desc` : undefined,
);

const textareaRef = ref<HTMLTextAreaElement | null>(null);

function resize(): void {
  const el = textareaRef.value;
  if (!el || !props.autoGrow) return;
  el.style.height = 'auto';
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight || '20px');
  const maxHeight = props.maxAutoGrowRows * lineHeight;
  el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
}

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value);
}

function onKeydown(event: KeyboardEvent): void {
  emit('keydown', event);
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    emit('enter', event);
  }
}

watch(() => props.modelValue, () => nextTick(resize));
onMounted(resize);
</script>

<template>
  <div class="flex w-full flex-col gap-1.5">
    <label v-if="label" :for="textareaId" class="text-xs font-medium text-chat-secondary">
      {{ label }}
      <span v-if="required" class="text-chat-danger-text" aria-hidden="true"> *</span>
    </label>

    <textarea
      :id="textareaId"
      :name="name"
      :value="modelValue"
      :placeholder="placeholder"
      :rows="rows"
      :maxlength="maxlength"
      :required="required"
      :disabled="disabled"
      :readonly="readonly"
      :spellcheck="spellcheck"
      :autofocus="autoFocus"
      :aria-label="ariaLabel"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="descriptionId"
      ref="textareaRef"
      :class="[
        'min-h-[44px] w-full resize-y rounded-chat-md border bg-chat-input px-3.5 py-2.5 text-sm text-chat-primary',
        'placeholder:text-chat-muted',
        'transition-colors duration-chat-fast',
        'focus:outline-none focus:ring-2',
        autoGrow ? `resize-none overflow-y-auto ${maxAutoGrowClass}` : '',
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
      class="text-xs leading-snug text-chat-danger-text"
    >
      {{ error }}
    </p>
    <p v-else-if="hint" :id="descriptionId" class="text-xs leading-snug text-chat-secondary">
      {{ hint }}
    </p>
  </div>
</template>