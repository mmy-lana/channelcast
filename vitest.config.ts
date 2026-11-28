import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

/**
 * Unit-test configuration (REL-001 / BATCH-02).
 *
 * Kept separate from `vite.config.ts` so the production build pipeline is
 * untouched. Tests run in the plain Node environment: the units under test
 * (utils + composables) use Vue reactivity only and never touch the DOM.
 * The Supabase client is replaced with an in-memory mock (see
 * `tests/unit/helpers/supabaseMock.ts`) — no network, no live backend.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.spec.ts'],
  },
});
