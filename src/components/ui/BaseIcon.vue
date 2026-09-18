<script setup lang="ts">
/**
 * BaseIcon — accessible dynamic SVG wrapper.
 *
 * Renders a 24×24 stroke-based icon surface; content is provided through
 * the default slot (paths, circles, etc.). When a `label` is supplied the
 * icon is named for assistive technology (role="img" + <title>); without a
 * label it is purely decorative and hidden from the accessibility tree.
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    /** Accessible name; omit for purely decorative icons. */
    label?: string;
    /** Pixel size applied to both width and height. */
    size?: number;
    strokeWidth?: number;
    filled?: boolean;
  }>(),
  {
    label: undefined,
    size: 20,
    strokeWidth: 2,
    filled: false,
  },
);

defineOptions({ name: 'BaseIcon' });

const isDecorative = computed(() => !props.label);
const dimension = computed(() => `${props.size}px`);
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    :width="dimension"
    :height="dimension"
    :fill="filled ? 'currentColor' : 'none'"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    :role="isDecorative ? undefined : 'img'"
    :aria-hidden="isDecorative ? 'true' : undefined"
    :aria-label="label"
  >
    <title v-if="label">{{ label }}</title>
    <slot />
  </svg>
</template>