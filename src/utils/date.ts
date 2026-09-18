/**
 * Date/time formatting helpers for chat UI.
 *
 * All helpers are locale-aware via Intl and return an empty string for
 * invalid ISO inputs so callers never render "Invalid Date".
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function parseDate(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Clock time for a message header, e.g. "14:32". */
export function formatMessageTime(iso: string): string {
  const date = parseDate(iso);
  if (!date) return '';
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Full header timestamp for a message, e.g. "Today at 14:32",
 * "Yesterday at 09:05", or "18 Sep at 22:41".
 */
export function formatMessageHeader(iso: string, now: Date = new Date()): string {
  const date = parseDate(iso);
  if (!date) return '';

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / DAY);
  const time = formatMessageTime(iso);

  if (dayDiff === 0) return `Today at ${time}`;
  if (dayDiff === 1) return `Yesterday at ${time}`;

  const sameYear = date.getFullYear() === now.getFullYear();
  const options: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  };
  return `${new Intl.DateTimeFormat(undefined, options).format(date)} at ${time}`;
}

/** Compact relative time for presence lists, e.g. "just now", "5m ago". */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = parseDate(iso);
  if (!date) return '';

  const diff = Math.max(0, now.getTime() - date.getTime());
  if (diff < MINUTE) return 'just now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;

  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
  }).format(date);
}