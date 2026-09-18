<script setup lang="ts">
/**
 * ChatLayout — the responsive app shell.
 *
 * Desktop (lg+): static 3-pane layout — channel sidebar | chat | member
 * pane (member pane toggled via header, defaults to closed above lg).
 * Below lg: the channel sidebar and member list become slide-out drawers
 * over the chat pane with a tap-anywhere-to-close overlay.
 *
 * Owns the single useResponsiveLayout instance and provides it to
 * descendants (ChannelHeader) through chatLayoutKey, and drives the root
 * height from the visual viewport so mobile keyboard shifts compress the
 * layout instead of hiding the composer (plan.md §5.8).
 */
import { provide } from 'vue';
import { chatLayoutKey, useResponsiveLayout } from '../composables/useResponsiveLayout';

defineOptions({ name: 'ChatLayout' });

const layout = useResponsiveLayout();
provide(chatLayoutKey, layout);
</script>

<template>
  <div
    class="flex h-full w-full overflow-hidden bg-chat-canvas text-chat-primary"
    :style="{ height: layout.viewportHeight.value ? `${layout.viewportHeight.value}px` : '100%' }"
  >
    <!-- Desktop channel sidebar -->
    <aside v-if="layout.isDesktop.value" class="hidden w-64 shrink-0 bg-chat-sidebar lg:flex lg:flex-col">
      <slot name="channels" />
    </aside>

    <!-- Mobile channels drawer -->
    <Teleport to="body">
      <Transition name="drawer">
        <div
          v-if="layout.isChannelsDrawerOpen.value && !layout.isDesktop.value"
          class="drawer-layer fixed inset-0 z-[var(--z-chat-dropdown)] lg:hidden"
        >
          <div class="absolute inset-0 bg-chat-overlay" @click="layout.closeAllDrawers()" />
          <aside
            class="drawer-panel drawer-panel--left absolute inset-y-0 left-0 w-[300px] max-w-[85vw] bg-chat-sidebar shadow-chat-lg"
            role="dialog"
            aria-modal="false"
            aria-label="Channels"
          >
            <slot name="channels" />
          </aside>
        </div>
      </Transition>
    </Teleport>

    <!-- Main pane -->
    <main class="flex min-w-0 flex-1 flex-col">
      <slot />
    </main>

    <!-- Desktop member pane -->
    <aside
      v-if="layout.isDesktop.value && layout.isMembersDrawerOpen.value"
      class="hidden w-64 shrink-0 border-l border-chat-border bg-chat-sidebar lg:flex lg:flex-col"
    >
      <slot name="members" />
    </aside>

    <!-- Mobile member drawer -->
    <Teleport to="body">
      <Transition name="drawer">
        <div
          v-if="layout.isMembersDrawerOpen.value && !layout.isDesktop.value"
          class="drawer-layer fixed inset-0 z-[var(--z-chat-dropdown)] lg:hidden"
        >
          <div class="absolute inset-0 bg-chat-overlay" @click="layout.closeAllDrawers()" />
          <aside
            class="drawer-panel drawer-panel--right absolute inset-y-0 right-0 w-[300px] max-w-[85vw] bg-chat-sidebar shadow-chat-lg"
            role="dialog"
            aria-modal="false"
            aria-label="Members"
          >
            <slot name="members" />
          </aside>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.drawer-enter-active,
.drawer-leave-active {
  transition: opacity var(--duration-chat-base) var(--ease-chat-standard);
}

.drawer-enter-active .drawer-panel,
.drawer-leave-active .drawer-panel {
  transition: transform var(--duration-chat-base) var(--ease-chat-emphasized);
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}

.drawer-enter-from .drawer-panel--left,
.drawer-leave-to .drawer-panel--left {
  transform: translateX(-100%);
}

.drawer-enter-from .drawer-panel--right,
.drawer-leave-to .drawer-panel--right {
  transform: translateX(100%);
}
</style>