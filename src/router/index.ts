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
    meta: { requiresAuth: true },
  },
  {
    path: '/channels/:slug',
    name: 'channel-chat',
    component: ChannelChatView,
    meta: { requiresAuth: true },
  },
  {
    path: '/auth',
    name: 'auth',
    component: AuthView,
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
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
 * before evaluating permissions: a valid session without a profiles row used
 * to redirect to "/" while the view rendered the sign-in prompt — trapping
 * the user in a redirect loop. fetchProfile() self-heals the missing row, so
 * by the time the guard decides, hydration reflects the persisted profile.
 */
router.beforeEach(async (to) => {
  if (!isConfigured) return true;

  const auth = useAuth();
  await auth.initializeAuth();

  if (to.meta.requiresAuth && !auth.session.value) {
    return { name: 'auth', query: { redirect: to.fullPath } };
  }

  if (to.name === 'auth' && auth.session.value) {
    const redirect = safeRedirectTarget(to.query.redirect);
    const location: RouteLocationRaw = redirect ? { path: redirect } : { name: 'home' };
    return location;
  }

  return true;
});