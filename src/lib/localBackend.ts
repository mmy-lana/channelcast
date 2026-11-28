/**
 * localBackend — a browser-local stand-in for the Supabase client.
 *
 * ## Why this exists
 *
 * This prototype's Supabase project (`fkqjvccuyfyaikyrlnnh.supabase.co`) no
 * longer resolves, so every auth call and every PostgREST query fails at the
 * network layer: the sign-in screen could never be passed and the chat UI was
 * unreachable. Deleting the flows would hide the app; pretending the network
 * worked would be a lie. Instead the app boots with this client when the
 * configured backend does not answer, keeps the *same* call surface as
 * `@supabase/supabase-js` (`from().select().eq()…`, `rpc()`, `auth.*`,
 * `channel().on().subscribe()`), and stores everything in `localStorage`.
 *
 * ## Scope and honesty rules
 *
 * - One surface only: the subset of PostgREST/Realtime these composables call.
 * - Data is seeded demo content, never invented metrics or fake hosts.
 * - The UI shows a persistent "mode demo lokal" banner while this is active, so
 *   a reviewer is never invited to mistake it for a live deployment.
 * - No RLS: authorization rules live in `supabase/migrations/*.sql` and only
 *   the real backend enforces them. This module is a UI harness, not a
 *   security boundary, and the application does not claim otherwise.
 * - Cross-tab "realtime" uses BroadcastChannel, so two windows behave like two
 *   clients (messages, typing, presence) without a server.
 */

const DB_KEY = 'channelcast:demo:db:v1';
const USERS_KEY = 'channelcast:demo:users:v1';
const SESSION_KEY = 'channelcast:demo:session:v1';
const BUS_NAME = 'channelcast:demo:bus:v1';
const MAX_MESSAGES = 300;

type Row = Record<string, unknown>;

interface DemoDb {
  profiles: Row[];
  channels: Row[];
  messages: Row[];
  reactions: Row[];
}

interface DemoUser {
  id: string;
  email: string;
  password: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface DemoSession {
  user: { id: string; email: string; user_metadata: Record<string, unknown> };
  access_token: string;
  expires_at: number;
}

type MutationEvent = 'INSERT' | 'UPDATE' | 'DELETE';

type Handler = {
  kind: 'postgres_changes' | 'broadcast' | 'presence';
  filter: Row;
  callback: (payload: unknown) => void;
};

let sequence = 0;

function nowIso(): string {
  return new Date().toISOString();
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  sequence += 1;
  return `demo-${Date.now().toString(36)}-${sequence}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota or private mode: the in-memory copy stays authoritative */
  }
}

/* -------------------------------------------------------------------------- */
/* Seed content                                                               */
/* -------------------------------------------------------------------------- */

function seed(): DemoDb {
  const base = Date.now() - 1000 * 60 * 60 * 26;

  const profile = (id: string, username: string, displayName: string, status: string): Row => ({
    id,
    username,
    display_name: displayName,
    avatar_url: null,
    status_message: status,
    created_at: new Date(base).toISOString(),
    updated_at: new Date(base).toISOString(),
  });

  const profiles = [
    profile('demo-user-nova', 'nova', 'Nova', 'Merancang alur kanal'),
    profile('demo-user-rin', 'rin', 'Rin', 'Sedang menguji realtime'),
    profile('demo-user-adi', 'adi', 'Adi', 'Menunggu review desain'),
  ];

  const channel = (
    id: string,
    slug: string,
    name: string,
    description: string,
    topic: string,
    createdBy: string,
  ): Row => ({
    id,
    slug,
    name,
    description,
    topic,
    is_archived: false,
    created_by: createdBy,
    created_at: new Date(base).toISOString(),
    updated_at: new Date(base).toISOString(),
  });

  const channels = [
    channel('demo-channel-general', 'general', 'General', 'Obrolan harian semua anggota.', 'Sapaan, kabar, dan tautan menarik', 'demo-user-nova'),
    channel('demo-channel-design', 'design', 'Design', 'Diskusi antarmuka dan tipografi.', 'Mode gelap, kontras, dan jarak', 'demo-user-rin'),
    channel('demo-channel-random', 'random', 'Random', 'Apa saja yang tidak masuk kanal lain.', '', 'demo-user-adi'),
  ];

  const message = (
    id: string,
    channelId: string,
    userId: string,
    content: string,
    minutesAfter: number,
  ): Row => {
    const createdAt = new Date(base + minutesAfter * 60 * 1000).toISOString();
    return {
      id,
      client_nonce: `seed-${id}`,
      channel_id: channelId,
      user_id: userId,
      content,
      reply_to_id: null,
      reply_snapshot: null,
      is_edited: false,
      created_at: createdAt,
      updated_at: createdAt,
    };
  };

  const messages = [
    message('demo-msg-1', 'demo-channel-general', 'demo-user-nova', 'Selamat datang di Channelcast — kanal publik, tanpa undangan.', 0),
    message('demo-msg-2', 'demo-channel-general', 'demo-user-rin', 'Aku masuk lewat mode demo lokal; datanya tersimpan di peramban ini.', 2),
    message('demo-msg-3', 'demo-channel-general', 'demo-user-adi', 'Coba kirim pesan, reaksi, dan lihat indikator mengetik di kanal ini.', 4),
    message('demo-msg-4', 'demo-channel-design', 'demo-user-rin', 'Token warna baru sudah lolos kontras 4.5:1 untuk teks normal.', 6),
    message('demo-msg-5', 'demo-channel-design', 'demo-user-nova', 'Bilah pesan memakai gutter tetap supaya nama penulis sejajar.', 8),
    message('demo-msg-6', 'demo-channel-random', 'demo-user-adi', 'Kanal ini kosong dengan sengaja: uji keadaan kosong.', 10),
  ];

  const reactions: Row[] = [
    { id: 'demo-reaction-1', message_id: 'demo-msg-1', user_id: 'demo-user-rin', reaction_code: '👋', created_at: nowIso() },
    { id: 'demo-reaction-2', message_id: 'demo-msg-1', user_id: 'demo-user-adi', reaction_code: '👋', created_at: nowIso() },
    { id: 'demo-reaction-3', message_id: 'demo-msg-4', user_id: 'demo-user-nova', reaction_code: '🎨', created_at: nowIso() },
  ];

  return { profiles, channels, messages, reactions };
}

const db: DemoDb = readJson<DemoDb>(DB_KEY, { profiles: [], channels: [], messages: [], reactions: [] });
if (!db.channels.length) {
  const seeded = seed();
  db.profiles = seeded.profiles;
  db.channels = seeded.channels;
  db.messages = seeded.messages;
  db.reactions = seeded.reactions;
  writeJson(DB_KEY, db);
}

function persistDb(): void {
  if (db.messages.length > MAX_MESSAGES) {
    db.messages = db.messages.slice(-MAX_MESSAGES);
  }
  writeJson(DB_KEY, db);
}

/* -------------------------------------------------------------------------- */
/* Realtime hub                                                               */
/* -------------------------------------------------------------------------- */

interface PeerPresence {
  key: string;
  payload: Row;
}

class RealtimeHub {
  private channels = new Set<LocalChannel>();
  private bus: BroadcastChannel | null = null;
  private selfId = uuid();
  // topic -> clientId -> presence key -> payload
  private peers = new Map<string, Map<string, Map<string, Row>>>();

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.bus = new BroadcastChannel(BUS_NAME);
      this.bus.onmessage = (event: MessageEvent) => this.receive(event.data as Row);
    }
  }

  register(channel: LocalChannel): void {
    this.channels.add(channel);
  }

  unregister(channel: LocalChannel): void {
    this.channels.delete(channel);
    this.peers.get(channel.topic)?.delete(this.selfId);
    this.broadcast({ kind: 'presence-leave', topic: channel.topic, clientId: this.selfId });
    this.dispatchPresence(channel.topic);
  }

  emitDbChange(table: string, event: MutationEvent, next: Row | null, previous: Row | null): void {
    this.dispatchDbChange(table, event, next, previous);
    this.broadcast({ kind: 'db', table, event, next, previous });
  }

  publishBroadcast(topic: string, event: string, payload: unknown): void {
    this.dispatchBroadcast(topic, event, payload);
    this.broadcast({ kind: 'broadcast', topic, event, payload });
  }

  publishPresence(channel: LocalChannel): void {
    const entries: PeerPresence[] = [];
    for (const candidate of this.channels) {
      if (candidate.topic !== channel.topic || !candidate.tracked) continue;
      entries.push({ key: candidate.tracked.key, payload: candidate.tracked.payload });
    }

    const topic = this.topicState(channel.topic);
    const mine = new Map<string, Row>();
    for (const entry of entries) mine.set(entry.key, entry.payload);
    if (mine.size) {
      topic.set(this.selfId, mine);
    } else {
      topic.delete(this.selfId);
    }

    this.dispatchPresence(channel.topic);
    this.broadcast({ kind: 'presence', topic: channel.topic, clientId: this.selfId, entries });
  }

  presenceState(topic: string): Record<string, Row[]> {
    const state: Record<string, Row[]> = {};
    for (const clients of this.peers.get(topic)?.values() ?? []) {
      for (const [key, payload] of clients) {
        state[key] = [...(state[key] ?? []), payload];
      }
    }
    return state;
  }

  private topicState(topic: string): Map<string, Map<string, Row>> {
    let state = this.peers.get(topic);
    if (!state) {
      state = new Map();
      this.peers.set(topic, state);
    }
    return state;
  }

  private dispatchDbChange(table: string, event: MutationEvent, next: Row | null, previous: Row | null): void {
    for (const channel of [...this.channels]) {
      if (!channel.subscribed) continue;
      for (const handler of channel.handlers) {
        if (handler.kind !== 'postgres_changes') continue;
        const wanted = handler.filter as { event?: string; table?: string; filter?: string };
        if (wanted.event && wanted.event !== '*' && wanted.event !== event) continue;
        if (wanted.table && wanted.table !== table) continue;
        if (wanted.filter && !matchesFilter(wanted.filter, next ?? previous)) continue;
        handler.callback({ eventType: event, new: next, old: previous, table, schema: 'public' });
      }
    }
  }

  private dispatchBroadcast(topic: string, event: string, payload: unknown): void {
    for (const channel of [...this.channels]) {
      if (!channel.subscribed || channel.topic !== topic) continue;
      for (const handler of channel.handlers) {
        if (handler.kind !== 'broadcast') continue;
        const wanted = handler.filter as { event?: string };
        if (wanted.event && wanted.event !== event) continue;
        handler.callback({ type: 'broadcast', event, payload });
      }
    }
  }

  private dispatchPresence(topic: string): void {
    for (const channel of [...this.channels]) {
      if (!channel.subscribed || channel.topic !== topic) continue;
      for (const handler of channel.handlers) {
        if (handler.kind !== 'presence') continue;
        handler.callback({ event: 'sync' });
      }
    }
  }

  private broadcast(message: Row): void {
    try {
      this.bus?.postMessage({ ...message, from: this.selfId });
    } catch {
      /* serialization failure is non-fatal: local dispatch already happened */
    }
  }

  private receive(message: Row): void {
    if (!message || message.from === this.selfId) return;

    if (message.kind === 'db') {
      this.dispatchDbChange(
        String(message.table),
        message.event as MutationEvent,
        (message.next as Row) ?? null,
        (message.previous as Row) ?? null,
      );
      return;
    }

    if (message.kind === 'broadcast') {
      this.dispatchBroadcast(String(message.topic), String(message.event), message.payload);
      return;
    }

    if (message.kind === 'presence') {
      const topic = String(message.topic);
      const entries = new Map<string, Row>();
      for (const entry of (message.entries as PeerPresence[]) ?? []) {
        entries.set(entry.key, entry.payload);
      }
      const state = this.topicState(topic);
      if (entries.size) {
        state.set(String(message.clientId), entries);
      } else {
        state.delete(String(message.clientId));
      }
      this.dispatchPresence(topic);
      return;
    }

    if (message.kind === 'presence-leave') {
      this.peers.get(String(message.topic))?.delete(String(message.clientId));
      this.dispatchPresence(String(message.topic));
    }
  }
}

const FILTER_SYNTAX = /^([^=]+)=(eq|neq|lt|lte|gt|gte)\.(.*)$/;

/**
 * Evaluates a PostgREST realtime filter such as `channel_id=eq.<uuid>`.
 *
 * Realtime subscriptions are per-channel: a subscriber for channel A must not
 * receive channel B's inserts. Anything this parser cannot understand is
 * treated as "does not match" rather than "matches", so an unsupported filter
 * can never widen a subscription by accident.
 */
function matchesFilter(filter: string, row: Row | null): boolean {
  if (!row) return false;
  const parsed = FILTER_SYNTAX.exec(filter);
  if (!parsed) return false;
  const [, column, operator, expected] = parsed;
  const actual = String(row[column] ?? '');
  if (operator === 'eq') return actual === expected;
  if (operator === 'neq') return actual !== expected;
  if (operator === 'lt') return actual < expected;
  if (operator === 'lte') return actual <= expected;
  if (operator === 'gt') return actual > expected;
  return actual >= expected;
}

const hub = new RealtimeHub();

/* -------------------------------------------------------------------------- */
/* Realtime channel                                                           */
/* -------------------------------------------------------------------------- */

export class LocalChannel {
  readonly topic: string;
  readonly handlers: Handler[] = [];
  subscribed = false;
  tracked: { key: string; payload: Row } | null = null;
  private statusCallback: ((status: string) => void) | null = null;
  private presenceKey: string;

  constructor(topic: string, options?: Row) {
    this.topic = topic;
    const config = options?.config as { presence?: { key?: string } } | undefined;
    this.presenceKey = config?.presence?.key ?? uuid();
  }

  on(kind: Handler['kind'], filter: Row, callback: (payload: unknown) => void): this {
    this.handlers.push({ kind, filter, callback });
    return this;
  }

  subscribe(callback?: (status: string, error?: Error) => void): this {
    this.subscribed = true;
    this.statusCallback = callback ?? null;
    hub.register(this);
    this.statusCallback?.('SUBSCRIBED');
    return this;
  }

  async track(payload: Row): Promise<void> {
    this.tracked = { key: this.presenceKey, payload: { ...payload, topic: this.topic } };
    hub.publishPresence(this);
  }

  async untrack(): Promise<void> {
    this.tracked = null;
    hub.publishPresence(this);
  }

  presenceState(): Record<string, Row[]> {
    return hub.presenceState(this.topic);
  }

  async send(message: { type: string; event: string; payload?: unknown }): Promise<void> {
    hub.publishBroadcast(this.topic, message.event, message.payload);
  }

  close(): void {
    this.subscribed = false;
    hub.unregister(this);
  }
}

/* -------------------------------------------------------------------------- */
/* PostgREST-shaped query builder                                             */
/* -------------------------------------------------------------------------- */

interface QueryResult {
  data: unknown;
  error: { message: string; code?: string; details?: string } | null;
  count?: number | null;
}

const TABLES = ['profiles', 'channels', 'messages', 'reactions'] as const;
type TableName = (typeof TABLES)[number];

function tableRows(table: string): Row[] {
  if (!TABLES.includes(table as TableName)) {
    db[table as TableName] = [];
  }
  return db[table as TableName] as Row[];
}

function projectMessage(row: Row, select: string): Row {
  const projected: Row = { ...row };
  if (select.includes('author:profiles')) {
    const author = db.profiles.find((profile) => profile.id === row.user_id);
    projected.author = author ? { ...author } : null;
  }
  if (select.includes('reactions(')) {
    projected.reactions = db.reactions
      .filter((reaction) => reaction.message_id === row.id)
      .map((reaction) => ({ reaction_code: reaction.reaction_code, user_id: reaction.user_id }));
  }
  return projected;
}

function project(row: Row, select: string): Row {
  const trimmed = select.trim();
  if (!trimmed || trimmed === '*' || trimmed.includes('(') || trimmed.includes(':')) {
    return { ...row };
  }
  const columns = trimmed
    .split(',')
    .map((column) => column.trim())
    .filter(Boolean);
  if (!columns.length || columns.includes('*')) return { ...row };
  const out: Row = {};
  for (const column of columns) out[column] = row[column];
  return out;
}

class LocalQuery implements PromiseLike<QueryResult> {
  private readonly table: string;
  private operation: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: Row | Row[] | null = null;
  private selection = '*';
  private filters: Array<{ column: string; operator: 'eq' | 'lt' | 'gt'; value: unknown }> = [];
  private ordering: { column: string; ascending: boolean } | null = null;
  private maxRows: number | null = null;
  private cardinality: 'single' | 'maybe' | null = null;
  private upsertMode = false;

  constructor(table: string) {
    this.table = table;
  }

  select(columns = '*'): this {
    this.selection = columns;
    return this;
  }

  insert(row: Row | Row[]): this {
    this.operation = 'insert';
    this.payload = row;
    return this;
  }

  update(patch: Row): this {
    this.operation = 'update';
    this.payload = patch;
    return this;
  }

  delete(): this {
    this.operation = 'delete';
    return this;
  }

  upsert(row: Row | Row[]): this {
    this.operation = 'insert';
    this.upsertMode = true;
    this.payload = row;
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ column, operator: 'eq', value });
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push({ column, operator: 'lt', value });
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push({ column, operator: 'gt', value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.ordering = { column, ascending: options?.ascending !== false };
    return this;
  }

  limit(count: number): this {
    this.maxRows = count;
    return this;
  }

  single(): Promise<QueryResult> {
    this.cardinality = 'single';
    return this.run();
  }

  maybeSingle(): Promise<QueryResult> {
    this.cardinality = 'maybe';
    return this.run();
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected);
  }

  private matches(row: Row): boolean {
    return this.filters.every(({ column, operator, value }) => {
      if (operator === 'eq') return String(row[column]) === String(value);
      if (operator === 'lt') return String(row[column]) < String(value);
      return String(row[column]) > String(value);
    });
  }

  private finish(rows: Row[]): QueryResult {
    let data: unknown;
    if (this.cardinality === 'single') {
      if (!rows.length) {
        return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
      }
      data = rows[0];
    } else if (this.cardinality === 'maybe') {
      data = rows[0] ?? null;
    } else {
      data = rows;
    }
    return { data, error: null };
  }

  private async run(): Promise<QueryResult> {
    const rows = tableRows(this.table);
    const decorate = (row: Row): Row =>
      this.table === 'messages' ? projectMessage(row, this.selection) : { ...row };
    const shape = (row: Row): Row => project(decorate(row), this.selection);
    const stamp = nowIso();

    if (this.operation === 'insert') {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
      const created: Row[] = [];

      for (const candidate of incoming) {
        const row: Row = {
          id: uuid(),
          created_at: stamp,
          updated_at: stamp,
          ...candidate,
        };

        // Mirrors the UNIQUE constraint on messages.client_nonce so the
        // idempotent-retry branch in useChatMessages stays reachable.
        if (this.table === 'messages' && typeof row.client_nonce === 'string') {
          const clash = rows.some((existing) => existing.client_nonce === row.client_nonce);
          if (clash) {
            return {
              data: null,
              error: {
                message: 'duplicate key value violates unique constraint "messages_client_nonce_key"',
                code: '23505',
              },
            };
          }
        }

        const existingIndex = this.upsertMode
          ? rows.findIndex((existing) => existing.id === row.id)
          : -1;
        if (existingIndex !== -1) {
          Object.assign(rows[existingIndex], candidate, { updated_at: stamp });
          created.push(rows[existingIndex]);
          hub.emitDbChange(this.table, 'UPDATE', rows[existingIndex], null);
          continue;
        }

        rows.push(row);
        created.push(row);
        hub.emitDbChange(this.table, 'INSERT', row, null);
      }

      persistDb();
      return this.finish(created.map(shape));
    }

    if (this.operation === 'update') {
      const patch = this.payload as Row;
      const updated: Row[] = [];
      for (const row of rows) {
        if (!this.matches(row)) continue;
        Object.assign(row, patch, { updated_at: stamp });
        if (this.table === 'messages' && patch.content !== undefined) row.is_edited = true;
        updated.push(row);
        hub.emitDbChange(this.table, 'UPDATE', row, null);
      }
      persistDb();
      return this.finish(updated.map(shape));
    }

    if (this.operation === 'delete') {
      const removed: Row[] = [];
      for (const row of [...rows]) {
        if (!this.matches(row)) continue;
        const index = rows.indexOf(row);
        if (index !== -1) rows.splice(index, 1);
        removed.push(row);
        hub.emitDbChange(this.table, 'DELETE', null, row);
      }
      persistDb();
      return this.finish(removed.map(shape));
    }

    let selected = rows.filter((row) => this.matches(row));
    if (this.ordering) {
      const { column, ascending } = this.ordering;
      selected = [...selected].sort((a, b) => {
        const left = String(a[column] ?? '');
        const right = String(b[column] ?? '');
        return ascending ? left.localeCompare(right) : right.localeCompare(left);
      });
    }
    if (this.maxRows !== null) selected = selected.slice(0, this.maxRows);
    return this.finish(selected.map(shape));
  }
}

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

type AuthEvent = 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT';

function loadUsers(): DemoUser[] {
  return readJson<DemoUser[]>(USERS_KEY, []);
}

function saveUsers(users: DemoUser[]): void {
  writeJson(USERS_KEY, users);
}

class LocalAuth {
  private session: DemoSession | null = readJson<DemoSession | null>(SESSION_KEY, null);
  private listeners: Array<(event: AuthEvent, session: DemoSession | null) => void> = [];

  onAuthStateChange(callback: (event: AuthEvent, session: DemoSession | null) => void): {
    data: { subscription: { unsubscribe: () => void } };
  } {
    this.listeners.push(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            this.listeners = this.listeners.filter((listener) => listener !== callback);
          },
        },
      },
    };
  }

  async getSession(): Promise<{ data: { session: DemoSession | null }; error: null }> {
    return { data: { session: this.session }, error: null };
  }

  async getUser(): Promise<{ data: { user: DemoSession['user'] | null }; error: null }> {
    return { data: { user: this.session?.user ?? null }, error: null };
  }

  async signInAnonymously(options?: { options?: { data?: Record<string, unknown> } }): Promise<{
    data: { user: DemoSession['user'] | null; session: DemoSession | null };
    error: null;
  }> {
    const metadata = options?.options?.data ?? {};
    const user = {
      id: `demo-guest-${uuid().slice(0, 8)}`,
      email: '',
      user_metadata: { is_guest: true, ...metadata },
    };
    return this.activate(user);
  }

  async signInWithPassword(credentials: { email: string; password: string }): Promise<{
    data: { user: DemoSession['user'] | null; session: DemoSession | null };
    error: { message: string; status?: number } | null;
  }> {
    const email = credentials.email.trim().toLowerCase();
    const users = loadUsers();
    const existing = users.find((user) => user.email === email);
    if (!existing) {
      return {
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials', status: 400 },
      };
    }
    const user = {
      id: existing.id,
      email: existing.email,
      user_metadata: existing.metadata,
    };
    const activated = this.activate(user);
    return { data: activated.data, error: null };
  }

  async signUp(credentials: {
    email: string;
    password: string;
    options?: { data?: Record<string, unknown> };
  }): Promise<{
    data: { user: DemoSession['user'] | null; session: DemoSession | null };
    error: { message: string; status?: number } | null;
  }> {
    const email = credentials.email.trim().toLowerCase();
    const users = loadUsers();
    if (users.some((user) => user.email === email)) {
      return {
        data: { user: null, session: null },
        error: { message: 'User already registered', status: 422 },
      };
    }
    const created: DemoUser = {
      id: `demo-user-${uuid().slice(0, 8)}`,
      email,
      password: credentials.password,
      metadata: credentials.options?.data ?? {},
      createdAt: nowIso(),
    };
    saveUsers([...users, created]);
    const activated = this.activate({
      id: created.id,
      email: created.email,
      user_metadata: created.metadata,
    });
    return { data: activated.data, error: null };
  }

  async signOut(): Promise<{ error: null }> {
    this.session = null;
    writeJson(SESSION_KEY, null);
    this.notify('SIGNED_OUT');
    return { error: null };
  }

  async updateUser(attributes: { password?: string }): Promise<{ data: { user: DemoSession['user'] | null }; error: null }> {
    const user = this.session?.user ?? null;
    if (user && attributes.password) {
      const users = loadUsers();
      const index = users.findIndex((candidate) => candidate.id === user.id);
      if (index !== -1) {
        users[index] = { ...users[index], password: attributes.password };
        saveUsers(users);
      }
    }
    return { data: { user }, error: null };
  }

  async resetPasswordForEmail(): Promise<{ data: Record<string, never>; error: null }> {
    return { data: {}, error: null };
  }

  private activate(user: DemoSession['user']): {
    data: { user: DemoSession['user']; session: DemoSession };
    error: null;
  } {
    const session: DemoSession = {
      user,
      access_token: `demo-token-${uuid()}`,
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
    };
    this.session = session;
    writeJson(SESSION_KEY, session);
    this.notify('SIGNED_IN');
    return { data: { user, session }, error: null };
  }

  private notify(event: AuthEvent): void {
    for (const listener of [...this.listeners]) listener(event, this.session);
  }
}

const auth = new LocalAuth();

/* -------------------------------------------------------------------------- */
/* Public client                                                              */
/* -------------------------------------------------------------------------- */

/** Clears the seeded store, sessions and the cross-tab bus. Test/debug aid. */
export function resetLocalBackend(): void {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(USERS_KEY);
  localStorage.removeItem(SESSION_KEY);
}

export function createLocalClient() {
  return {
    from: (table: string) => new LocalQuery(table),
    rpc: async (fn: string, args?: Row): Promise<QueryResult> => {
      if (fn !== 'toggle_reaction') {
        return { data: null, error: { message: `Unknown RPC: ${fn}`, code: 'PGRST202' } };
      }
      const messageId = String(args?.p_message_id ?? '');
      const code = String(args?.p_reaction_code ?? '');
      const userId = String(args?.p_user_id ?? authUser()?.id ?? '');
      if (!messageId || !code || !userId) {
        return { data: null, error: { message: 'toggle_reaction requires a user and message', code: '22023' } };
      }

      const index = db.reactions.findIndex(
        (reaction) =>
          reaction.message_id === messageId &&
          reaction.user_id === userId &&
          reaction.reaction_code === code,
      );

      if (index !== -1) {
        const [removed] = db.reactions.splice(index, 1);
        hub.emitDbChange('reactions', 'DELETE', null, removed);
        persistDb();
        return { data: [{ action: 'removed' }], error: null };
      }

      const row: Row = {
        id: uuid(),
        message_id: messageId,
        user_id: userId,
        reaction_code: code,
        created_at: nowIso(),
      };
      db.reactions.push(row);
      hub.emitDbChange('reactions', 'INSERT', row, null);
      persistDb();
      return { data: [{ action: 'added' }], error: null };
    },
    auth,
    channel: (topic: string, options?: Row) => new LocalChannel(topic, options),
    removeChannel: async (channel: LocalChannel) => {
      channel.close();
      return 'ok';
    },
  };
}

function authUser(): { id: string } | null {
  const session = readJson<DemoSession | null>(SESSION_KEY, null);
  return session?.user ? { id: session.user.id } : null;
}
