import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ref } from 'vue';
import type { Ref } from 'vue';
import type { Database } from '../types/database';
import { createLocalClient } from './localBackend';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * Safe boot boundary.
 *
 * Missing environment variables must never throw during module evaluation —
 * that would white-screen the whole app and prevent any diagnostic layout
 * from rendering. Instead we export `isConfigured` so the shell can mount a
 * graceful "Setup Required" screen, and keep `supabase` typed as a client so
 * consumers compile unchanged. When unconfigured, `supabase` is a null
 * placeholder; the shell never mounts chat routes in that state, so no call
 * actually reaches it.
 */
export const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

/**
 * Which implementation is answering this session's data calls.
 *
 * - `remote` — the configured Supabase project answered its health probe.
 * - `local-demo` — it did not, so a browser-local client serves the same call
 *   surface (see `localBackend.ts`). The shell announces this state in a
 *   persistent banner; nothing pretends the remote backend is live.
 * - `unconfigured` — no environment variables at all ("Setup Required").
 * - `probing` — before the boot probe settles.
 */
export type BackendMode = 'probing' | 'remote' | 'local-demo' | 'unconfigured';

export const backendMode: Ref<BackendMode> = ref(isConfigured ? 'probing' : 'unconfigured');

const remoteClient: SupabaseClient<Database> | null = isConfigured
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 20,
        },
      },
    })
  : null;

const localClient = createLocalClient();

/** Resolves the active client; every call happens after the boot probe settles. */
function activeClient(): SupabaseClient<Database> {
  if (backendMode.value === 'local-demo' || !remoteClient) {
    return localClient as unknown as SupabaseClient<Database>;
  }
  return remoteClient;
}

/**
 * Drop-in facade over whichever client is active.
 *
 * A Proxy keeps every call site untouched (`supabase.from(...)`, `auth.*`,
 * `channel(...)`) while the boot probe picks the implementation once, before
 * the first route renders. Functions are bound to the concrete client so the
 * SDK's class internals keep their `this`.
 */
export const supabase: SupabaseClient<Database> = new Proxy({} as SupabaseClient<Database>, {
  get(_target, property) {
    const client = activeClient() as unknown as Record<string | symbol, unknown>;
    const value = client[property];
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

/**
 * Probes the configured backend once, before the app mounts.
 *
 * The prototype's Supabase project was decommissioned, so this probe is what
 * routes the app into demo mode instead of letting every screen fail at the
 * network layer. Any HTTP answer — even an error status — counts as
 * reachable, because a live project legitimately answers 401 on /health
 * without a key.
 */
const PROBE_CACHE_KEY = `channelcast:backend-probe:v1:${String(supabaseUrl)}`;
const PROBE_CACHE_TTL_MS = 60_000;

/**
 * A failed probe is remembered for one minute (per configured URL, in
 * sessionStorage) so re-navigating inside the app does not fire a second
 * request at a host already known to be down. A positive result is never
 * cached: a recovered backend must be picked up on the next load.
 */
function recentFailure(): boolean {
  try {
    const raw = sessionStorage.getItem(PROBE_CACHE_KEY);
    if (!raw) return false;
    const at = Number(JSON.parse(raw).at);
    return Number.isFinite(at) && Date.now() - at < PROBE_CACHE_TTL_MS;
  } catch {
    return false;
  }
}

function rememberFailure(): void {
  try {
    sessionStorage.setItem(PROBE_CACHE_KEY, JSON.stringify({ at: Date.now() }));
  } catch {
    /* storage unavailable: probing again is harmless */
  }
}

export async function resolveBackendMode(timeoutMs = 2500): Promise<BackendMode> {
  if (!isConfigured || !remoteClient) {
    backendMode.value = 'unconfigured';
    return backendMode.value;
  }

  if (recentFailure()) {
    backendMode.value = 'local-demo';
    return backendMode.value;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(`${supabaseUrl}/auth/v1/health`, {
      method: 'GET',
      signal: controller.signal,
      headers: { apikey: supabaseAnonKey as string },
    });
    backendMode.value = 'remote';
  } catch {
    backendMode.value = 'local-demo';
    rememberFailure();
  } finally {
    clearTimeout(timer);
  }
  return backendMode.value;
}
