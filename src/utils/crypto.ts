/**
 * Generates a RFC 4122 v4 UUID.
 *
 * Uses the native `crypto.randomUUID()` when available and falls back to a
 * Math.random()-based template for environments that do not expose the Web
 * Crypto API (insecure, but only used as a last-resort client nonce source).
 */
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}