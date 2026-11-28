import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';

/**
 * useAuth state-machine tests (REL-001 / BATCH-02).
 *
 * The Supabase client module is replaced with an in-memory mock, so these
 * tests specify the auth state machine (initialization single-flight,
 * profile hydration + self-healing upsert, sign-out purge) without any
 * network or live backend (INFRA-001).
 */

type SupabaseMock = import('./helpers/supabaseMock').SupabaseMock;
type UseAuthModule = typeof import('../../src/composables/useAuth');const USER_ID = '11111111-1111-4111-8111-111111111111';

const PROFILE_ROW = {
  id: USER_ID,
  username: 'guest_Nova#1234',
  display_name: 'Nova',
  avatar_url: null,
  status_message: 'hi',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-02T00:00:00.000Z',
};

function makeUser(metadata: Record<string, unknown>): User {
  return {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: null,
    phone: '',
    app_metadata: { provider: 'anonymous', providers: ['anonymous'] },
    user_metadata: metadata,
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  } as unknown as User;
}

function makeSession(metadata: Record<string, unknown>): Session {
  return {
    access_token: 'mock-access-token',
    refresh_token: 'mock-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: makeUser(metadata),
  } as unknown as Session;
}

let mock: SupabaseMock;
let useAuthMod: UseAuthModule;

beforeEach(async () => {
  vi.resetModules();
  mock = (await import('./helpers/supabaseMock')).createSupabaseMock();
  // Re-install a fresh mock into the (reset) module registry.
  vi.doMock('../../src/lib/supabaseClient', () => ({ supabase: mock, isConfigured: true }));
  useAuthMod = await import('../../src/composables/useAuth');
});

describe('useAuth initialization', () => {
  it('resolves to an unauthenticated idle state when there is no session', async () => {
    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();

    expect(auth.isAuthenticated.value).toBe(false);
    expect(auth.user.value).toBeNull();
    expect(auth.profile.value).toBeNull();
    expect(auth.isLoading.value).toBe(false);
    expect(auth.error.value).toBeNull();
  });

  it('hydrates user + profile from an existing session', async () => {
    mock.auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession({ username: 'guest_Nova#1234', display_name: 'Nova' }) },
    });
    mock.tableHandlers.set('profiles', (ops) => {
      // fetchProfile: select('*').eq('id', …).maybeSingle()
      expect(ops.some((op) => op.method === 'maybeSingle')).toBe(true);
      return { data: PROFILE_ROW, error: null };
    });

    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();

    expect(auth.isAuthenticated.value).toBe(true);
    expect(auth.user.value?.id).toBe(USER_ID);
    expect(auth.profile.value).toMatchObject({
      id: USER_ID,
      username: 'guest_Nova#1234',
      displayName: 'Nova',
      avatarUrl: null,
      statusMessage: 'hi',
    });
  });

  it('runs concurrent initialization single-flight and never stacks auth listeners', async () => {
    const auth = useAuthMod.useAuth();
    await Promise.all([auth.initializeAuth(), auth.initializeAuth()]);

    // Concurrent callers share one hydration pass …
    expect(mock.auth.getSession).toHaveBeenCalledTimes(1);
    expect(mock.auth.onAuthStateChange).toHaveBeenCalledTimes(1);

    // … a later call re-syncs the snapshot but still registers no new listener.
    await auth.initializeAuth();
    expect(mock.auth.getSession).toHaveBeenCalledTimes(2);
    expect(mock.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
  });
});

describe('useAuth profile hydration (AUTH-02 self-healing)', () => {
  it('upserts a missing profile from user metadata and returns the persisted row', async () => {
    mock.auth.getSession.mockResolvedValueOnce({
      data: {
        session: makeSession({ username: 'guest_Nova#1234', display_name: 'Nova', is_guest: true }),
      },
    });

    const seen: Array<{ method: string; args: unknown[] }> = [];
    mock.tableHandlers.set('profiles', (ops) => {
      seen.push(...ops);
      const isUpsert = ops.some((op) => op.method === 'upsert');
      if (isUpsert) {
        const row = ops.find((op) => op.method === 'upsert')?.args[0];
        expect(row).toMatchObject({
          id: USER_ID,
          username: 'guest_Nova#1234',
          display_name: 'Nova',
        });
        // upsert(...).select('*').single() returns the created row
        return { data: PROFILE_ROW, error: null };
      }
      return { data: null, error: null }; // no row yet → triggers self-healing
    });

    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();

    expect(seen.some((op) => op.method === 'upsert')).toBe(true);
    expect(auth.profile.value?.username).toBe('guest_Nova#1234');
  });

  it('falls back to a deterministic handle when user metadata is empty', async () => {
    mock.auth.getSession.mockResolvedValueOnce({ data: { session: makeSession({}) } });

    let upserted: Record<string, unknown> | undefined;
    mock.tableHandlers.set('profiles', (ops) => {
      if (ops.some((op) => op.method === 'upsert')) {
        upserted = ops.find((op) => op.method === 'upsert')?.args[0] as Record<string, unknown>;
        return {
          data: {
            ...PROFILE_ROW,
            username: upserted.username,
            display_name: upserted.display_name,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();

    expect(upserted?.username).toBe(`user_${USER_ID.slice(0, 8)}`);
    expect(upserted?.display_name).toBe(upserted?.username);
  });

  it('surfaces a profile fetch error and stays unauthenticated', async () => {
    mock.auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession({ username: 'x', display_name: 'x' }) },
    });
    mock.tableHandlers.set('profiles', () => ({
      data: null,
      error: { message: 'PGRST205: relation not found' },
    }));

    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();

    expect(auth.isAuthenticated.value).toBe(false);
    expect(auth.error.value).toBe('PGRST205: relation not found');
    expect(auth.isLoading.value).toBe(false);
  });
});

describe('useAuth signOut (STATE-01 purge)', () => {
  it('purges session, user and profile state on success', async () => {
    mock.auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession({ username: 'guest_Nova#1234', display_name: 'Nova' }) },
    });
    mock.tableHandlers.set('profiles', () => ({ data: PROFILE_ROW, error: null }));

    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();
    expect(auth.isAuthenticated.value).toBe(true);

    await auth.signOut();

    expect(mock.auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.user.value).toBeNull();
    expect(auth.profile.value).toBeNull();
    expect(auth.session.value).toBeNull();
    expect(auth.isAuthenticated.value).toBe(false);
    expect(auth.error.value).toBeNull();
  });

  it('keeps state and reports the error when the network sign-out fails', async () => {
    mock.auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession({ username: 'guest_Nova#1234', display_name: 'Nova' }) },
    });
    mock.tableHandlers.set('profiles', () => ({ data: PROFILE_ROW, error: null }));
    mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'network down' } });

    const auth = useAuthMod.useAuth();
    await auth.initializeAuth();
    await auth.signOut();

    expect(auth.isAuthenticated.value).toBe(true);
    expect(auth.error.value).toBe('network down');
  });
});
