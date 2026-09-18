<script setup lang="ts">
/**
 * BaseAvatar — avatar with monogram fallback and presence status dot.
 *
 * Renders the image when `src` resolves and the image loads; falls back to a
 * deterministic monogram (first letters of up to two words, hashed into a
 * pleasant background palette) on missing src or image error. The optional
 * `status` prop draws a colored status dot in the bottom-right corner with a
 * canvas-colored ring so it reads on any background.
 */
import { computed, ref, watch } from 'vue';

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const props = withDefaults(
  defineProps<{
    /** Avatar image URL; when null/empty the monogram fallback renders. */
    src?: string | null;
    /** Display name used to derive the monogram and image alt text. */
    name: string;
    size?: AvatarSize | number;
    status?: PresenceStatus | null;
    statusLabel?: string;
  }>(),
  {
    src: null,
    size: 'md',
    status: null,
    statusLabel: undefined,
  },
);

defineOptions({ name: 'BaseAvatar' });

const imageFailed = ref(false);

watch(
  () => props.src,
  () => {
    imageFailed.value = false;
  },
);

const SIZE_PX: Record<AvatarSize, number> = {
  xs: 24,
  sm: 28,
  md: 36,
  lg: 44,
  xl: 56,
};

const sizePx = computed(() =>
  typeof props.size === 'number' ? props.size : SIZE_PX[props.size],
);

const MONOGRAM_PALETTE = [
  '#5865f2',
  '#eb459e',
  '#f0b232',
  '#23a55a',
  '#00a8fc',
  '#f23f43',
  '#9b59b6',
  '#e67e22',
  '#1abc9c',
  '#8c9eff',
];

const monogram = computed(() => {
  const words = props.name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const initials = words
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();
  return initials || '?';
});

const monogramBackground = computed(() => {
  let hash = 0;
  for (let i = 0; i < props.name.length; i += 1) {
    hash = (hash * 31 + props.name.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_PALETTE[hash % MONOGRAM_PALETTE.length];
});

const showImage = computed(
  () => props.src !== null && props.src !== undefined && props.src !== '' && !imageFailed.value,
);

const statusColor: Record<PresenceStatus, string> = {
  online: 'bg-chat-online',
  idle: 'bg-chat-idle',
  dnd: 'bg-chat-dnd',
  offline: 'bg-chat-offline',
};

const statusDotSize = computed(() => Math.max(10, Math.round(sizePx.value * 0.3)));
</script>

<template>
  <span
    class="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-chat-full align-middle"
    :style="{ width: `${sizePx}px`, height: `${sizePx}px` }"
  >
    <img
      v-if="showImage"
      :src="src!"
      :alt="name"
      class="h-full w-full object-cover"
      draggable="false"
      @error="imageFailed = true"
    />
    <span
      v-else
      class="flex h-full w-full select-none items-center justify-center font-semibold text-white"
      :style="{ backgroundColor: monogramBackground, fontSize: `${Math.round(sizePx * 0.38)}px` }"
      aria-hidden="true"
    >
      {{ monogram }}
    </span>

    <span
      v-if="status"
      class="absolute bottom-0 right-0 rounded-chat-full ring-2 ring-chat-canvas"
      :class="statusColor[status]"
      :style="{ width: `${statusDotSize}px`, height: `${statusDotSize}px` }"
      :aria-label="statusLabel ?? `Status: ${status}`"
      role="img"
    />
  </span>
</template>