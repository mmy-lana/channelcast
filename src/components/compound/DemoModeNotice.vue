<script setup lang="ts">
/**
 * Announces that the session is served by the browser-local demo backend.
 *
 * The data path is real (a client with the same call surface as
 * `@supabase/supabase-js`) but nothing leaves the browser, so the UI must say
 * so in flow — a silent fallback would let a reviewer believe they were
 * testing a live deployment. Rendered as a status region, not an alert:
 * demo mode is an expected boot state, not an error.
 */
import { backendMode } from '../../lib/supabaseClient';

defineOptions({ name: 'DemoModeNotice' });
</script>

<template>
  <p
    v-if="backendMode === 'local-demo'"
    role="status"
    class="flex items-start gap-2 border-b border-chat-warning/40 bg-chat-warning/10 px-4 py-2 text-xs leading-snug text-chat-warning"
  >
    <svg
      viewBox="0 0 24 24"
      class="mt-px h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
    <span>
      <span class="font-semibold">Local demo mode.</span>
      The configured Supabase project did not answer, so accounts, channels and messages live in this
      browser only. Point <code class="font-mono">VITE_SUPABASE_URL</code> at a live project to use the
      real backend.
    </span>
  </p>
</template>
