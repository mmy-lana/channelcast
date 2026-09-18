import {
  ref,
  computed,
  onMounted,
  onUnmounted,
  inject,
  type InjectionKey,
  type Ref,
  type ComputedRef,
} from 'vue';

/**
 * useResponsiveLayout — viewport-aware layout controller.
 *
 * Handles Android/Blink keyboard shifts and iOS Safari visualViewport shifts
 * by tracking the visual viewport height instead of the layout viewport, and
 * coordinates the channels/members slide-out drawers for small screens.
 *
 * ChatLayout provides its instance to descendants via `chatLayoutKey` so
 * header buttons can open/close drawers without prop drilling.
 */
export interface ChatLayoutState {
  windowWidth: Ref<number>;
  viewportHeight: Ref<number>;
  isMobile: ComputedRef<boolean>;
  isTablet: ComputedRef<boolean>;
  isDesktop: ComputedRef<boolean>;
  isChannelsDrawerOpen: Ref<boolean>;
  isMembersDrawerOpen: Ref<boolean>;
  toggleChannelsDrawer: () => void;
  toggleMembersDrawer: () => void;
  closeAllDrawers: () => void;
}

export const chatLayoutKey: InjectionKey<ChatLayoutState> = Symbol('chatLayout');

export function useResponsiveLayout(): ChatLayoutState {
  const windowWidth = ref<number>(typeof window !== 'undefined' ? window.innerWidth : 1200);
  const viewportHeight = ref<number>(typeof window !== 'undefined' ? window.innerHeight : 800);
  const isChannelsDrawerOpen = ref<boolean>(false);
  const isMembersDrawerOpen = ref<boolean>(false);

  function handleResize(): void {
    windowWidth.value = window.innerWidth;
    if (window.visualViewport) {
      viewportHeight.value = window.visualViewport.height;
    } else {
      viewportHeight.value = window.innerHeight;
    }

    if (windowWidth.value >= 1024) {
      isChannelsDrawerOpen.value = true;
    } else {
      isChannelsDrawerOpen.value = false;
      isMembersDrawerOpen.value = false;
    }
  }

  onMounted(() => {
    window.addEventListener('resize', handleResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
      window.visualViewport.addEventListener('scroll', handleResize);
    }
    handleResize();
  });

  onUnmounted(() => {
    window.removeEventListener('resize', handleResize);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', handleResize);
      window.visualViewport.removeEventListener('scroll', handleResize);
    }
  });

  const isMobile = computed(() => windowWidth.value < 768);
  const isTablet = computed(() => windowWidth.value >= 768 && windowWidth.value < 1024);
  const isDesktop = computed(() => windowWidth.value >= 1024);

  function toggleChannelsDrawer(): void {
    isChannelsDrawerOpen.value = !isChannelsDrawerOpen.value;
    if (isChannelsDrawerOpen.value && isMobile.value) {
      isMembersDrawerOpen.value = false;
    }
  }

  function toggleMembersDrawer(): void {
    isMembersDrawerOpen.value = !isMembersDrawerOpen.value;
    if (isMembersDrawerOpen.value && isMobile.value) {
      isChannelsDrawerOpen.value = false;
    }
  }

  function closeAllDrawers(): void {
    if (!isDesktop.value) isChannelsDrawerOpen.value = false;
    isMembersDrawerOpen.value = false;
  }

  return {
    windowWidth,
    viewportHeight,
    isMobile,
    isTablet,
    isDesktop,
    isChannelsDrawerOpen,
    isMembersDrawerOpen,
    toggleChannelsDrawer,
    toggleMembersDrawer,
    closeAllDrawers,
  };
}

/** Resolves the layout state provided by ChatLayout (null when absent). */
export function useChatLayout(): ChatLayoutState | null {
  return inject(chatLayoutKey, null);
}