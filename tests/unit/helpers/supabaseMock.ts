import { vi } from 'vitest';

/**
 * In-memory Supabase client mock for unit tests (REL-001 / BATCH-02).
 *
 * Mirrors the small surface the app actually consumes:
 *  - `auth.getSession` / `auth.onAuthStateChange` / `auth.signOut`
 *  - `from(table)` query builders (thenable chain, `.single()`/`.maybeSingle()`)
 *  - `channel(name).on(...).subscribe(...)` realtime channels + `removeChannel`
 *
 * Each awaited query is resolved by a per-table handler that receives the
 * recorded chain of query operations, so tests can assert on exactly what
 * the composable sent and control every response (including errors such as
 * the 23505 unique-violation used by the idempotent-send path).
 */

export interface QueryOp {
  method: string;
  args: unknown[];
}

export interface QueryResult {
  data: unknown;
  error: unknown;
}

export type TableHandler = (ops: QueryOp[]) => QueryResult;

export interface RealtimeEventRecord {
  kind: string;
  filter: unknown;
  callback: (payload: unknown) => unknown | Promise<unknown>;
}

export interface ChannelRecord {
  name: string;
  events: RealtimeEventRecord[];
  subscribeCallback: ((status: string, err?: unknown) => void) | null;
}

const CHAIN_METHODS = [
  'select',
  'insert',
  'update',
  'upsert',
  'delete',
  'eq',
  'neq',
  'lt',
  'gt',
  'in',
  'order',
  'limit',
] as const;

const TERMINAL_METHODS = ['single', 'maybeSingle'] as const;

function createQueryBuilder(table: string, handler: TableHandler | undefined): Record<string, unknown> {
  const ops: QueryOp[] = [];

  function run(): QueryResult {
    return handler ? handler(ops) : { data: null, error: null };
  }

  const builder: Record<string, unknown> = {};

  for (const method of CHAIN_METHODS) {
    builder[method] = (...args: unknown[]) => {
      ops.push({ method, args });
      return builder;
    };
  }

  for (const method of TERMINAL_METHODS) {
    builder[method] = () => {
      ops.push({ method, args: [] });
      return builder;
    };
  }

  builder.then = (
    onFulfilled?: (value: QueryResult) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve().then(run).then(onFulfilled, onRejected);

  return builder;
}

export function createSupabaseMock() {
  const tableHandlers = new Map<string, TableHandler>();
  const channelLog: ChannelRecord[] = [];
  const authCallbacks: Array<(event: string, session: unknown) => unknown> = [];

  function channelFor(name: string) {
    const record: ChannelRecord = { name, events: [], subscribeCallback: null };
    channelLog.push(record);
    const ch = {
      on(kind: string, filter: unknown, callback: (payload: unknown) => unknown | Promise<unknown>) {
        record.events.push({ kind, filter, callback });
        return ch;
      },
      subscribe(callback?: (status: string, err?: unknown) => void) {
        record.subscribeCallback = callback ?? null;
        return ch;
      },
    };
    return ch;
  }

  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn((callback: (event: string, session: unknown) => unknown) => {
        authCallbacks.push(callback);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      }),
      signOut: vi.fn(async () => ({ error: null })),
      signInAnonymously: vi.fn(async () => ({ data: { user: null, session: null }, error: null })),
    },
    from: vi.fn((table: string) => createQueryBuilder(table, tableHandlers.get(table))),
    channel: vi.fn(channelFor),
    removeChannel: vi.fn(() => Promise.resolve('ok')),

    // ---- test-control surface (not part of the Supabase API) ----
    tableHandlers,
    channelLog,
    authCallbacks,
  };
}

export type SupabaseMock = ReturnType<typeof createSupabaseMock>;

/** Helper: a handler that answers `maybeSingle()` with one row or null. */
export function singleRow(row: unknown): TableHandler {
  return (ops) => {
    const wantsSingle = ops.some((op) => op.method === 'single' || op.method === 'maybeSingle');
    return { data: wantsSingle ? row : [row], error: null };
  };
}

/** Helper: a handler answering every query with a plain row array. */
export function rowArray(rows: unknown[]): TableHandler {
  return () => ({ data: rows, error: null });
}
