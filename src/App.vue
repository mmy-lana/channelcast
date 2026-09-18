<script setup lang="ts">
/**
 * App root — mounts the router, or a graceful "Setup Required" diagnostic
 * screen when Supabase environment variables are missing (SYS-01: the client
 * must never white-screen on a broken bootstrap).
 */
import { isConfigured } from './lib/supabaseClient';

defineOptions({ name: 'AppRoot' });
</script>

<template>
  <router-view v-if="isConfigured" />

  <div v-else class="flex min-h-screen items-center justify-center bg-chat-rail p-4">
    <div
      class="w-full max-w-md rounded-chat-xl border border-chat-border bg-chat-elevated p-8 text-center shadow-chat-lg"
      role="alert"
    >
      <div
        class="mx-auto flex h-14 w-14 items-center justify-center rounded-chat-xl bg-chat-warning/15"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          class="h-7 w-7 text-chat-warning"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      </div>
      <h1 class="mt-4 text-xl font-bold text-chat-primary select-none">Setup Required</h1>
      <p class="mt-2 text-sm leading-relaxed text-chat-secondary">
        Supabase isn't configured yet. Create a
        <code class="rounded-chat-sm bg-chat-input px-1.5 py-0.5 font-mono text-xs text-chat-info">.env.local</code>
        file at the project root with
        <code class="rounded-chat-sm bg-chat-input px-1.5 py-0.5 font-mono text-xs text-chat-info">VITE_SUPABASE_URL</code>
        and
        <code class="rounded-chat-sm bg-chat-input px-1.5 py-0.5 font-mono text-xs text-chat-info">VITE_SUPABASE_ANON_KEY</code>,
        then restart the dev server.
      </p>
      <p class="mt-4 text-xs text-chat-muted select-none">
        See <code class="font-mono text-chat-muted">.env.example</code> for the expected format.
      </p>
    </div>
  </div>
</template>