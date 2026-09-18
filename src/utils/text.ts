/**
 * Text sanitization & URL extraction utilities.
 *
 * Chat content is rendered through Vue's text interpolation (safe by
 * default), but these helpers exist for contexts where raw strings must be
 * embedded into HTML attributes, injected into innerHTML, or scanned for
 * links: always sanitize before doing so.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const HTML_ESCAPE_PATTERN = /[&<>"']/g;

/**
 * Escapes HTML-significant characters (`& < > " '`) so `input` cannot
 * introduce tags or script content when rendered as markup.
 */
export function sanitizeText(input: string): string {
  return input.replace(HTML_ESCAPE_PATTERN, (char) => HTML_ESCAPE_MAP[char]);
}

/** Matches http(s) URLs and bare `www.` domains (without trailing quotes). */
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

/** Removes terminal sentence punctuation that is not part of the URL. */
function trimTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:!?)\]}"']+$/, '');
}

/**
 * Extracts de-duplicated URLs from free text.
 *
 * Bare `www.` domains are normalized to `https://`, and trailing sentence
 * punctuation (e.g. a period ending the sentence) is trimmed so links stay
 * clean. Returns an empty array for inputs with no URLs.
 */
export function extractUrls(input: string): string[] {
  if (!input) return [];

  const seen = new Set<string>();
  const urls: string[] = [];

  for (const match of input.match(URL_PATTERN) ?? []) {
    const trimmed = trimTrailingPunctuation(match);
    if (!trimmed) continue;
    const normalized = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  }

  return urls;
}