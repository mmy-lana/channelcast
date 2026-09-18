<script setup lang="ts">
/**
 * BaseTooltip — lightweight tooltip primitive.
 *
 * Hover/focus triggers on fine-pointer devices (with an optional show delay),
 * and a tap-toggle interaction on coarse-pointer (touch) devices: the first
 * tap shows the tooltip, the next tap or any tap outside hides it. ESC also
 * dismisses. Positioning is absolute against the trigger wrapper.
 */
import { onBeforeUnmount, onMounted, ref, useId } from 'vue';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

const props = withDefaults(
  defineProps<{
    /** Static tooltip text; alternatively use the `content` slot. */
    text?: string;
    placement?: TooltipPlacement;
    disabled?: boolean;
    /** Open delay for hover/focus on fine-pointer devices (ms). */
    delay?: number;
    /** Accessible label for the wrapper container. */
    ariaLabel?: string;
  }>(),
  {
    text: undefined,
    placement: 'top',
    disabled: false,
    delay: 250,
    ariaLabel: undefined,
  },
);

defineOptions({ name: 'BaseTooltip' });

const tooltipId = `tooltip-${useId()}`;
const wrapperRef = ref<HTMLElement | null>(null);
const visible = ref(false);
const isCoarsePointer = ref(false);

let showTimer: number | undefined;
let hideTimer: number | undefined;

const placementClasses: Record<TooltipPlacement, string> = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  left: 'right-full top-1/2 mr-2 -translate-y-1/2',
  right: 'left-full top-1/2 ml-2 -translate-y-1/2',
};

const arrowClasses: Record<TooltipPlacement, string> = {
  top: 'bottom-[-4px] left-1/2 -translate-x-1/2',
  bottom: 'top-[-4px] left-1/2 -translate-x-1/2',
  left: 'right-[-4px] top-1/2 -translate-y-1/2',
  right: 'left-[-4px] top-1/2 -translate-y-1/2',
};

function clearTimers(): void {
  if (showTimer !== undefined) window.clearTimeout(showTimer);
  if (hideTimer !== undefined) window.clearTimeout(hideTimer);
  showTimer = undefined;
  hideTimer = undefined;
}

function show(): void {
  if (props.disabled) return;
  clearTimers();
  showTimer = window.setTimeout(() => {
    visible.value = true;
  }, isCoarsePointer.value ? 0 : props.delay);
}

function hide(): void {
  clearTimers();
  hideTimer = window.setTimeout(() => {
    visible.value = false;
  }, isCoarsePointer.value ? 0 : 80);
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!wrapperRef.value?.contains(event.target as Node)) {
    hide();
  }
}

function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') hide();
}

function handleTriggerClick(): void {
  if (props.disabled || !isCoarsePointer.value) return;
  if (visible.value) {
    hide();
  } else {
    visible.value = true;
  }
}

onMounted(() => {
  isCoarsePointer.value = window.matchMedia('(pointer: coarse)').matches;
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('keydown', onEscape);
});

onBeforeUnmount(() => {
  clearTimers();
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('keydown', onEscape);
});
</script>

<template>
  <span
    ref="wrapperRef"
    class="relative inline-flex"
    :aria-label="ariaLabel"
    :aria-describedby="visible ? tooltipId : undefined"
    @pointerenter="!isCoarsePointer && show()"
    @pointerleave="!isCoarsePointer && hide()"
    @focusin="!isCoarsePointer && show()"
    @focusout="!isCoarsePointer && hide()"
    @click="handleTriggerClick"
  >
    <slot />

    <Transition name="tooltip">
      <span
        v-show="visible"
        :id="tooltipId"
        class="pointer-events-none absolute z-[var(--z-chat-tooltip)] max-w-[240px] select-none rounded-chat-md bg-chat-rail px-2.5 py-1.5 text-xs font-medium leading-snug text-chat-primary shadow-chat-md"
        :class="placementClasses[placement]"
      >
        <span
          class="absolute h-2 w-2 rotate-45 bg-chat-rail"
          :class="arrowClasses[placement]"
          aria-hidden="true"
        />
        <span class="relative block whitespace-normal break-words">
          <slot name="content">{{ text }}</slot>
        </span>
      </span>
    </Transition>
  </span>
</template>

<style scoped>
.tooltip-enter-active,
.tooltip-leave-active {
  transition:
    opacity var(--duration-chat-fast) var(--ease-chat-standard),
    transform var(--duration-chat-fast) var(--ease-chat-standard);
}

.tooltip-enter-from,
.tooltip-leave-to {
  opacity: 0;
  transform: scale(0.96);
}
</style>