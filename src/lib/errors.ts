/**
 * Turns transport and SDK failures into copy a person can act on.
 *
 * Supabase returns network failures as ordinary error objects with
 * `message: 'Failed to fetch'`, which is not something to show in a form:
 * it names neither the problem nor the next step. Everything else the SDK
 * reports (validation, rate limits, duplicate accounts) is already written for
 * humans, so it is passed through unchanged.
 */

const NETWORK_HINTS = [
  'failed to fetch',
  'networkerror',
  'network error',
  'load failed',
  'network request failed',
  'enotfound',
  'err_name_not_resolved',
  'err_internet_disconnected',
  'econnrefused',
  'etimedout',
  'timeout',
];

export function isNetworkFailure(message: string | undefined | null): boolean {
  const lower = (message ?? '').toLowerCase();
  return NETWORK_HINTS.some((hint) => lower.includes(hint));
}

/** Human copy for an auth failure, given the raw SDK error. */
export function describeAuthError(message?: string | null, status?: number): string {
  const raw = (message ?? '').trim();

  if (!raw) {
    return 'Sign-in failed for an unknown reason. Please try again.';
  }

  if (isNetworkFailure(raw)) {
    return 'Could not reach the authentication service. Check your connection and try again.';
  }

  if (status === 429 || raw.toLowerCase().includes('rate limit')) {
    return 'Too many attempts in a short window. Wait a minute, then try again.';
  }

  if (raw.toLowerCase().includes('user already registered')) {
    return 'That email already has an account. Use Sign in instead.';
  }

  if (raw.toLowerCase().includes('invalid login credentials')) {
    return 'Invalid email or password. If you have not created an account yet, switch to Sign up.';
  }

  return raw;
}

/** Human copy for a failed message/query call. */
export function describeDataError(message?: string | null): string {
  const raw = (message ?? '').trim();

  if (!raw) {
    return 'Could not load this conversation. Please try again.';
  }

  if (isNetworkFailure(raw)) {
    return 'Could not reach the server. Check your connection and try again.';
  }

  return raw;
}
