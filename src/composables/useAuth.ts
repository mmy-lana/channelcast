import { ref, computed, readonly } from 'vue';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import { resetChannelsState } from './useChannels';
import type { Profile } from '../types';

const currentUser = ref<User | null>(null);
const currentSession = ref<Session | null>(null);
const currentProfile = ref<Profile | null>(null);
const isLoading = ref<boolean>(true);
const authError = ref<string | null>(null);

export function useAuth() {
  const isAuthenticated = computed(() => !!currentUser.value && !!currentProfile.value);

  async function fetchProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      authError.value = error ? error.message : 'Profile not found';
      return null;
    }

    return {
      id: data.id,
      username: data.username,
      displayName: data.display_name,
      avatarUrl: data.avatar_url,
      statusMessage: data.status_message,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  }

  /**
   * All profile mutations go through updateProfile; never assign to
   * `profile` directly (the accessor is readonly).
   */
  async function updateProfile(
    updates: Partial<Pick<Profile, 'displayName' | 'statusMessage' | 'avatarUrl'>>,
  ): Promise<boolean> {
    if (!currentUser.value) return false;

    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: updates.displayName,
        status_message: updates.statusMessage,
        avatar_url: updates.avatarUrl,
      })
      .eq('id', currentUser.value.id);

    if (error) {
      authError.value = error.message;
      return false;
    }

    if (currentProfile.value) {
      currentProfile.value = {
        ...currentProfile.value,
        ...updates,
      };
    }
    return true;
  }

  async function initializeAuth(): Promise<void> {
    isLoading.value = true;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      currentSession.value = session;
      currentUser.value = session?.user ?? null;
      if (session?.user) {
        currentProfile.value = await fetchProfile(session.user.id);
      }
    } finally {
      isLoading.value = false;
    }

    supabase.auth.onAuthStateChange(async (_event, session) => {
      currentSession.value = session;
      currentUser.value = session?.user ?? null;
      if (session?.user) {
        currentProfile.value = await fetchProfile(session.user.id);
      } else {
        currentProfile.value = null;
      }
      isLoading.value = false;
    });
  }

  async function signOut(): Promise<void> {
    authError.value = null;
    const { error } = await supabase.auth.signOut();
    if (error) {
      authError.value = error.message;
      return;
    }

    // STATE-01: purge cross-account memory immediately — channels is a
    // module-level singleton that would otherwise survive into the next
    // account's session; clear session caches too (the onAuthStateChange
    // callback also handles this, but never rely on its timing).
    resetChannelsState();
    currentSession.value = null;
    currentUser.value = null;
    currentProfile.value = null;
  }

  return {
    user: readonly(currentUser),
    profile: readonly(currentProfile),
    session: readonly(currentSession),
    isLoading: readonly(isLoading),
    error: readonly(authError),
    isAuthenticated,
    initializeAuth,
    fetchProfile,
    updateProfile,
    signOut,
  };
}