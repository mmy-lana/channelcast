import { createRouter, createWebHistory } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import { supabase, isConfigured } from '../lib/supabaseClient';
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
 */
router.beforeEach(async (to) => {
  if (!isConfigured) return true;

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (to.meta.requiresAuth && !session) {
    return { name: 'auth', query: { redirect: to.fullPath } };
  }

  if (to.name === 'auth' && session) {
    const redirect = safeRedirectTarget(to.query.redirect);
    const location: RouteLocationRaw = redirect ? { path: redirect } : { name: 'home' };
    return location;
  }

  return true;
});