import { ref, computed, readonly } from 'vue';
import type { User, Session, AuthChangeEvent } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import { resetChannelsState } from './useChannels';
import type { Profile } from '../types';

const currentUser = ref<User | null>(null);
const currentSession = ref<Session | null>(null);
const currentProfile = ref<Profile | null>(null);
const isLoading = ref<boolean>(true);
const authError = ref<string | null>(null);

/**
 * Single-flight hydration: concurrent callers (router guard + view onMounted)
 * await the same initialization instead of racing duplicate fetches. The
 * promise is cleared on settle so later navigations re-sync fresh state.
 */
let initializationPromise: Promise<void> | null = null;
let authListenerRegistered = false;

/** Maps a profiles row to the domain Profile used across the app. */
function mapProfileRow(row: {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  status_message: string;
  created_at: string;
  updated_at: string;
}): Profile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    statusMessage: row.status_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function useAuth() {
  const isAuthenticated = computed(() => !!currentUser.value && !!currentProfile.value);

  /**
   * Loads the authenticated user's profile, provisioning the row when the
   * session is valid but the profile is missing (AUTH-02 self-healing).
   *
   * A valid Supabase session with no matching profiles row previously left
   * the router redirecting to "/" while the view rendered the sign-in
   * prompt — a dead-end loop. Recovery is a conflict-safe upsert derived
   * from the user's auth metadata (or a deterministic fallback handle),
   * then a re-read so the returned profile is the persisted truth.
   */
  async function fetchProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      authError.value = error.message;
      return null;
    }

    if (!data) {
      const metadata = currentUser.value?.user_metadata ?? {};
      const username =
        typeof metadata.username === 'string' && metadata.username
          ? metadata.username
          : `user_${userId.slice(0, 8)}`;
      const displayName =
        typeof metadata.display_name === 'string' && metadata.display_name
          ? metadata.display_name
          : username;
      const avatarUrl = typeof metadata.avatar_url === 'string' ? metadata.avatar_url : null;

      const provisioned = await supabase.from('profiles').upsert({
        id: userId,
        username,
        display_name: displayName,
        avatar_url: avatarUrl,
      });
      if (provisioned.error) {
        authError.value = provisioned.error.message;
        return null;
      }

      const { data: healed, error: refetchError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (refetchError || !healed) {
        authError.value = refetchError
          ? refetchError.message
          : 'Profile provisioning failed after re-fetch';
        return null;
      }
      return mapProfileRow(healed);
    }

    return mapProfileRow(data);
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

  /** Applies session changes (sign-in, token refresh, sign-out) to app state. */
  async function handleAuthStateChange(_event: AuthChangeEvent, session: Session | null): Promise<void> {
    currentSession.value = session;
    currentUser.value = session?.user ?? null;
    if (session?.user) {
      currentProfile.value = await fetchProfile(session.user.id);
    } else {
      currentProfile.value = null;
    }
    isLoading.value = false;
  }

  async function initializeAuth(): Promise<void> {
    if (!initializationPromise) {
      initializationPromise = (async () => {
        isLoading.value = true;
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          await handleAuthStateChange('INITIAL_SESSION', session);
        } finally {
          isLoading.value = false;
          initializationPromise = null;
        }
      })();
    }
    await initializationPromise;

    // Registered once per process lifetime: subsequent initializeAuth calls
    // only re-sync the snapshot, never stack duplicate listeners.
    if (!authListenerRegistered) {
      authListenerRegistered = true;
      supabase.auth.onAuthStateChange(handleAuthStateChange);
    }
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