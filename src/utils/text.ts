/**
 * Text sanitization & URL extraction utilities.
 *
 * Chat content is rendered through Vue's text interpolation (safe by
 * default), but these helpers exist for contexts where raw strings must be
 * embedded into HTML attributes, injected into innerHTML, or scanned for
 * links: always sanitize before doing so.
 *
 * Profanity masking (maskProfanity) is a zero-dependency, in-memory,
 * multi-language word filter backed by a normalized trie. It matches whole
 * words, folds common leet-speak and diacritics, preserves punctuation and
 * spacing, and replaces each offending word with asterisks of equal length.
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

// ---------------------------------------------------------------------------
// Profanity masking (zero-dependency, multi-language, in-memory)
// ---------------------------------------------------------------------------

/**
 * Leet-speak substitutions folded during normalization so written-around
 * spellings ("b@dword", "sh1t", "m0therfucker") match their plain forms.
 *
 * Note: "!" is deliberately NOT mapped to "i" — it appears far more often
 * as ordinary sentence punctuation (exclamation marks) than as leet-speak,
 * and mapping it would corrupt whole-word boundary detection ("puta!" would
 * normalize to "putai" and never mask). "1" still covers the i-substitution.
 */
const PROFANITY_LEET_MAP: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '$': 's',
  '5': 's',
  '1': 'i',
  '0': 'o',
  '3': 'e',
  '7': 't',
  '+': 't',
  '8': 'b',
  '6': 'g',
  '9': 'g',
};

/**
 * Accented-form folding so dictionary terms match their diacritic spellings
 * ("cabrón" -> "cabron", "scheiße" -> "scheisse").
 */
const PROFANITY_DIACRITIC_MAP: Record<string, string> = {
  à: 'a', á: 'a', â: 'a', ä: 'a', ã: 'a', å: 'a', ā: 'a', ă: 'a', ą: 'a',
  ç: 'c', ć: 'c', č: 'c',
  è: 'e', é: 'e', ê: 'e', ë: 'e', ē: 'e', ė: 'e', ę: 'e',
  ì: 'i', í: 'i', î: 'i', ï: 'i', ī: 'i',
  ñ: 'n', ń: 'n',
  ò: 'o', ó: 'o', ô: 'o', ö: 'o', õ: 'o', ø: 'o', ō: 'o',
  ù: 'u', ú: 'u', û: 'u', ü: 'u', ū: 'u',
  ý: 'y', ÿ: 'y',
  ß: 'ss',
};

/**
 * Core profanity dictionary covering English, Spanish, Indonesian/Malay,
 * French and German (base forms plus common inflections and compounds).
 * Entries are normalized (lowercased, leet + diacritic folded) at startup.
 */
const PROFANITY_WORDS: readonly string[] = [
  // English
  'ass', 'arse', 'asshole', 'arsehole', 'badass', 'bastard', 'bastards',
  'bitch', 'bitches', 'bitching', 'bitchy', 'bloody', 'bollocks',
  'bugger', 'bullshit', 'cocksucker', 'cock', 'crap', 'cunt', 'cunts',
  'damn', 'damned', 'dick', 'dickhead', 'dicks', 'douche', 'douchebag',
  'dumbass', 'fag', 'faggot', 'faggots', 'fuck', 'fucked', 'fucker',
  'fuckers', 'fuckface', 'fuckhead', 'fucking', 'fucktard', 'fucks',
  'fuckwit', 'goddamn', 'goddamned', 'goddamnit', 'jackass', 'jackoff',
  'motherfucker', 'motherfuckers', 'motherfucking', 'nigga', 'niggas',
  'nigger', 'niggers', 'piss', 'pissed', 'pissing', 'prick', 'pricks',
  'pussy', 'pussies', 'retard', 'retarded', 'retards', 'shit', 'shitbag',
  'shitface', 'shithead', 'shits', 'shitstain', 'shitty', 'shite', 'slut',
  'sluts', 'sonofabitch', 'twat', 'twats', 'wanker', 'wankers', 'whore',
  'whores',
  // Spanish
  'puta', 'putas', 'puto', 'putos', 'joder', 'jodes', 'jodido', 'jodida',
  'jodidos', 'jodidas', 'coño', 'coños', 'cojones', 'cabrón', 'cabrones',
  'cabrona', 'cabronas', 'pendejo', 'pendejos', 'pendeja', 'pendejas',
  'mierda', 'gilipollas', 'maricón', 'maricones', 'maricona', 'carajo',
  'mamón', 'mamona', 'zorra', 'zorras', 'perra', 'perras', 'imbécil',
  'imbecil', 'estúpido', 'estupido', 'hijueputa', 'hijoputa', 'hijaputa',
  'malparido', 'verga', 'vergas', 'chingar', 'chinga', 'chingado',
  'chingada',
  // Indonesian / Malay
  'anjing', 'babi', 'bangsat', 'bajingan', 'kampret', 'keparat',
  'kontol', 'kntl', 'memek', 'ngentot', 'tai', 'tolol', 'goblok',
  'bego', 'brengsek', 'jancok', 'sial', 'setan', 'monyet', 'puki',
  'pukimak', 'pantek',
  // French
  'merde', 'putain', 'putains', 'connard', 'connards', 'connasse',
  'connasses', 'con', 'cons', 'salope', 'salopes', 'pute', 'putes',
  'enculé', 'enculés', 'enculée', 'encule', 'enculer', 'bordel',
  'chier', 'batard', 'batards', 'salaud', 'salauds', 'couillon',
  'niquer', 'nique', 'enculure', 'trouduc', 'morue',
  // German
  'scheiße', 'scheisse', 'scheiss', 'arsch', 'arschloch', 'verdammt',
  'verdammte', 'mist', 'fotze', 'fotzen', 'hure', 'huren', 'wichser',
  'wichsen', 'kacke', 'kacken', 'schlampe', 'schlampen', 'blödmann',
  'blodmann', 'miststück', 'miststuck', 'ficker', 'ficken', 'fick',
  'verpiss', 'verpissen',
];

interface ProfanityTrieNode {
  terminal: boolean;
  children: Map<string, ProfanityTrieNode>;
}

const PROFANITY_ROOT: ProfanityTrieNode = { terminal: false, children: new Map() };

function insertProfanityWord(word: string): void {
  let node = PROFANITY_ROOT;
  for (const ch of word) {
    let next = node.children.get(ch);
    if (!next) {
      next = { terminal: false, children: new Map() };
      node.children.set(ch, next);
    }
    node = next;
  }
  node.terminal = true;
}

for (const word of PROFANITY_WORDS) {
  insertProfanityWord(normalizeForProfanity(word).text);
}

/** Characters treated as belonging to a word during boundary detection. */
function isProfanityWordChar(ch: string): boolean {
  return /[a-z0-9]/.test(ch);
}

/**
 * Folds `input` into a comparison string (lowercase, leet + diacritic
 * substitutions) while recording each normalized char's original index, so
 * matched spans can be translated back to exact original-character ranges.
 */
function normalizeForProfanity(input: string): { text: string; originalIndex: number[] } {
  let text = '';
  const originalIndex: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const lower = input[i].toLowerCase();
    const leet = PROFANITY_LEET_MAP[lower] ?? lower;
    const folded = PROFANITY_DIACRITIC_MAP[leet] ?? leet;
    text += folded;
    for (let k = 0; k < folded.length; k++) {
      originalIndex.push(i);
    }
  }
  return { text, originalIndex };
}

/**
 * Masks offensive words in `input` with asterisks, one per original
 * character of the matched word.
 *
 * - Whole-word matching: surrounding word characters (letters/digits)
 *   disqualify a match, so "class" and "second" survive intact.
 * - Leet-speak and accented spellings are folded before trie lookup.
 * - Punctuation and spacing are preserved verbatim.
 * - "badword" -> "*******"; "fuck you" -> "**** you".
 *
 * Returns the original string unchanged when nothing matches.
 */
export function maskProfanity(input: string): string {
  if (!input) return input;

  const { text, originalIndex } = normalizeForProfanity(input);
  const spans: Array<{ start: number; end: number }> = [];

  const length = text.length;
  let cursor = 0;
  while (cursor < length) {
    if (!isProfanityWordChar(text[cursor])) {
      cursor += 1;
      continue;
    }

    // Greedy trie walk from this position, tracking the longest terminal
    // word encountered so inflected/compound forms mask fully.
    let node = PROFANITY_ROOT;
    let matched = -1;
    let index = cursor;
    for (;;) {
      const next = node.children.get(text[index]);
      if (!next) break;
      node = next;
      index += 1;
      if (node.terminal) matched = index;
      if (index >= length || !isProfanityWordChar(text[index])) break;
    }

    if (matched !== -1) {
      const startsWord = cursor === 0 || !isProfanityWordChar(text[cursor - 1]);
      const endsWord = matched === length || !isProfanityWordChar(text[matched]);
      if (startsWord && endsWord) {
        spans.push({ start: cursor, end: matched });
        cursor = matched;
        continue;
      }
    }
    cursor += 1;
  }

  if (spans.length === 0) return input;

  let result = '';
  let last = 0;
  for (const span of spans) {
    const originalStart = originalIndex[span.start];
    const originalEnd = originalIndex[span.end - 1] + 1;
    result += input.slice(last, originalStart);
    result += '*'.repeat(originalEnd - originalStart);
    last = originalEnd;
  }
  result += input.slice(last);
  return result;
}