import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';
import { resolveBackendMode } from './lib/supabaseClient';
import './assets/styles/main.css';

/**
 * Boots the app after resolving which client answers data calls.
 *
 * The resolution happens once, before the first route renders, because every
 * composable captures the client on mount: switching later would leave half of
 * the UI talking to a backend already declared unreachable. The probe fails
 * fast (DNS for a decommissioned project resolves in milliseconds) and is
 * capped by a timeout, so the inline splash in `index.html` is short-lived.
 */
async function bootstrap(): Promise<void> {
  await resolveBackendMode();

  const app = createApp(App);
  app.use(createPinia());
  app.use(router);
  app.mount('#app');
}

void bootstrap();
