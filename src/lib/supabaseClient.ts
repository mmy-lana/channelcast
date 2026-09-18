import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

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

export const supabase: SupabaseClient<Database> = isConfigured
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
  : (null as unknown as SupabaseClient<Database>);