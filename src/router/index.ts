import { createRouter, createWebHistory } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import { isConfigured } from '../lib/supabaseClient';
import { useAuth } from '../composables/useAuth';
import ChannelChatView from '../views/ChannelChatView.vue';
import AuthView from '../views/AuthView.vue';

const routes = [
  {
    path: '/',
    name: 'home',
    component: ChannelChatView,
    meta: { requiresAuth: true, title: 'Chat' },
  },
  {
    path: '/channels/:slug',
    name: 'channel-chat',
    component: ChannelChatView,
    meta: { requiresAuth: true, title: 'Chat' },
  },
  {
    path: '/auth',
    name: 'auth',
    component: AuthView,
    meta: { title: 'Sign In' },
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});

/** SEO-001: per-route document titles (e.g. "#general — Channelcast"). */
router.afterEach((to) => {
  const base = typeof to.meta.title === 'string' ? to.meta.title : '';
  const slug = typeof to.params.slug === 'string' ? to.params.slug : '';
  const page = to.name === 'channel-chat' && slug ? `#${slug}` : base;
  document.title = page ? `${page} — Channelcast` : 'Channelcast';
});

/** Accept only same-origin relative paths so the redirect param can't be
 * abused as an open redirect (rejects "//evil.example" and "javascript:…"). */
function safeRedirectTarget(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return null;
  }
  return value;
}

/**
 * Session-aware navigation guard.
 *
 * Runs before any component mounts, so unauthenticated requests to protected
 * routes never execute failing Supabase queries. When Supabase isn't
 * configured the guard is bypassed entirely so the shell can render the
 * "Setup Required" screen.
 *
 * The guard awaits full auth initialization (session + profile hydration)
 * before evaluating permissions. A valid session with a broken profile
 * (e.g. PGRST205) sets an auth error; the guard treats that as "not
 * authenticated" so / keeps the user on the diagnostic screen instead of
 * ping-ponging them back to /auth. Only a clean session redirects /auth
 * to the app.
 */
router.beforeEach(async (to) => {
  if (!isConfigured) return true;

  const auth = useAuth();
  await auth.initializeAuth();

  const hasSession = Boolean(auth.session.value);

  // If page requires auth and user has no session, redirect to /auth
  if (to.meta.requiresAuth && !hasSession) {
    return { name: 'auth', query: { redirect: to.fullPath } };
  }

  // If user visits /auth while having a valid session, only redirect to / if there is NO auth error
  if (to.name === 'auth' && hasSession && !auth.error.value) {
    const redirect = safeRedirectTarget(to.query.redirect);
    const location: RouteLocationRaw = redirect ? { path: redirect } : { name: 'home' };
    return location;
  }

  return true;
});