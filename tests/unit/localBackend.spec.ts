import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * localBackend specification.
 *
 * The demo backend exists so the app is usable when the configured Supabase
 * project does not answer, which means it has to honour the same contract the
 * composables rely on: PostgREST shape, the `client_nonce` uniqueness that
 * makes retries idempotent, `toggle_reaction` semantics, and realtime events
 * on the channel the subscriber filtered for.
 *
 * These tests run in the plain Node environment: `localStorage` is stubbed and
 * the module is re-imported per test so each case starts from the seed data.
 */

let store: Map<string, string>;

function installLocalStorage(): void {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  });
}

type LocalBackend = typeof import('../../src/lib/localBackend');

async function freshBackend(): Promise<LocalBackend> {
  vi.resetModules();
  return import('../../src/lib/localBackend');
}

const GENERAL = 'demo-channel-general';

beforeEach(() => {
  installLocalStorage();
});

describe('seed data', () => {
  it('starts with the documented demo channels, ordered by name', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();

    const { data, error } = await client
      .from('channels')
      .select('*')
      .order('name', { ascending: true });

    expect(error).toBeNull();
    expect((data as Array<{ name: string }>).map((row) => row.name)).toEqual([
      'Design',
      'General',
      'Random',
    ]);
  });

  it('persists the seed so a reload does not duplicate it', async () => {
    const first = await freshBackend();
    await first.createLocalClient().from('channels').select('*');

    const second = await freshBackend();
    const { data } = await second.createLocalClient().from('channels').select('*');

    expect(data).toHaveLength(3);
  });
});

describe('auth surface', () => {
  it('signs a guest in without any network call', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();

    const { data, error } = await client.auth.signInAnonymously({
      options: { data: { username: 'guest_Nova#1234', display_name: 'Nova', is_guest: true } },
    });

    expect(error).toBeNull();
    expect(data.session?.user.id).toMatch(/^demo-guest-/);
    expect(data.session?.user.user_metadata.display_name).toBe('Nova');

    const session = await client.auth.getSession();
    expect(session.data.session?.user.id).toBe(data.session?.user.id);
  });

  it('reports a missing account as invalid credentials instead of a transport error', async () => {
    const { createLocalClient } = await freshBackend();
    const { error } = await createLocalClient().auth.signInWithPassword({
      email: 'nobody@example.com',
      password: 'secret123',
    });

    expect(error?.message).toBe('Invalid login credentials');
  });

  it('signs out and clears the stored session', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();
    await client.auth.signInAnonymously({ options: { data: { display_name: 'Nova' } } });

    await client.auth.signOut();

    const session = await client.auth.getSession();
    expect(session.data.session).toBeNull();
  });
});

describe('messages', () => {
  it('deduplicates by client_nonce like the UNIQUE constraint does', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();
    const row = {
      client_nonce: 'nonce-1',
      channel_id: GENERAL,
      user_id: 'demo-user-nova',
      content: 'first attempt',
    };

    const first = await client.from('messages').insert(row).select('id').single();
    expect(first.error).toBeNull();

    const second = await client.from('messages').insert(row).select('id').single();
    expect(second.error?.code).toBe('23505');
  });

  it('resolves the embedded author and reactions on read', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();

    const { data } = await client
      .from('messages')
      .select('*, author:profiles(id, username, display_name), reactions(reaction_code, user_id)')
      .eq('channel_id', GENERAL)
      .order('created_at', { ascending: false })
      .limit(50);

    const rows = data as Array<{
      content: string;
      author: { username: string } | null;
      reactions: Array<{ reaction_code: string; user_id: string }>;
    }>;

    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].author?.username).toBeTruthy();
    // newest first
    const timestamps = rows.map((row) => (row as unknown as { created_at: string }).created_at);
    expect([...timestamps].sort().reverse()).toEqual(timestamps);
    expect(rows.some((row) => row.reactions.length > 0)).toBe(true);
  });

  it('pages with lt(created_at) instead of re-reading the same window', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();

    const { data: all } = await client
      .from('messages')
      .select('*')
      .eq('channel_id', GENERAL)
      .order('created_at', { ascending: false });

    const rows = all as Array<{ created_at: string }>;
    const cursor = rows[1].created_at;

    const { data: page } = await client
      .from('messages')
      .select('*')
      .eq('channel_id', GENERAL)
      .lt('created_at', cursor)
      .order('created_at', { ascending: false });

    expect((page as Array<{ created_at: string }>).every((row) => row.created_at < cursor)).toBe(
      true,
    );
  });
});

describe('toggle_reaction', () => {
  it('adds then removes the same reaction for one user and message', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();
    await client.auth.signInWithPassword({ email: 'demo@example.com', password: 'x' }).catch(() => null);

    const guest = await client.auth.signInAnonymously({ options: { data: { display_name: 'Tester' } } });
    const userId = guest.data.session!.user.id as string;

    const added = await client.rpc('toggle_reaction', {
      p_message_id: 'demo-msg-2',
      p_reaction_code: '🔥',
    });
    expect(added.data).toEqual([{ action: 'added' }]);

    const withReaction = await client
      .from('messages')
      .select('*, reactions(reaction_code, user_id)')
      .eq('id', 'demo-msg-2')
      .maybeSingle();
    const row = withReaction.data as { reactions: Array<{ reaction_code: string; user_id: string }> };
    expect(row.reactions.some((r) => r.reaction_code === '🔥' && r.user_id === userId)).toBe(true);

    const removed = await client.rpc('toggle_reaction', {
      p_message_id: 'demo-msg-2',
      p_reaction_code: '🔥',
    });
    expect(removed.data).toEqual([{ action: 'removed' }]);
  });
});

describe('realtime', () => {
  it('delivers inserts to subscribers filtered on the channel', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();
    const seen: string[] = [];

    client
      .channel(`chatroom:${GENERAL}`, { config: { presence: { key: 'nobody' } } })
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${GENERAL}` },
        (payload) => seen.push((payload as { new: { content: string } }).new.content),
      )
      .subscribe();

    await client
      .from('messages')
      .insert({ channel_id: GENERAL, user_id: 'demo-user-nova', content: 'in general', client_nonce: 'n-a' })
      .select('id');
    await client
      .from('messages')
      .insert({
        channel_id: 'demo-channel-design',
        user_id: 'demo-user-nova',
        content: 'in design',
        client_nonce: 'n-b',
      })
      .select('id');

    expect(seen).toEqual(['in general']);
  });

  it('broadcasts and tracks presence on one topic', async () => {
    const { createLocalClient } = await freshBackend();
    const client = createLocalClient();
    const events: string[] = [];

    const channel = client
      .channel('typing:demo', { config: { presence: { key: 'someone' } } })
      .on('broadcast', { event: 'typing' }, (payload) => {
        events.push((payload as { payload: { isTyping: boolean } }).payload.isTyping ? 'typing' : 'idle');
      })
      .subscribe();

    await channel.track({ user_id: 'demo-user-nova', online_at: new Date().toISOString() });
    const state = channel.presenceState();
    expect(Object.keys(state)).toContain('someone');

    await channel.send({ type: 'broadcast', event: 'typing', payload: { isTyping: true } });
    expect(events).toEqual(['typing']);
  });
});
