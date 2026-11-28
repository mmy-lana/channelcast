import { describe, it, expect } from 'vitest';
import { sanitizeText, extractUrls, maskProfanity } from '../../src/utils/text';

describe('sanitizeText', () => {
  it('escapes all HTML-significant characters', () => {
    expect(sanitizeText('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
  });

  it('escapes ampersands and single quotes', () => {
    expect(sanitizeText("a & b's")).toBe('a &amp; b&#39;s');
  });

  it('leaves ordinary text unchanged', () => {
    expect(sanitizeText('plain text 123 — ok')).toBe('plain text 123 — ok');
  });

  it('returns empty string unchanged', () => {
    expect(sanitizeText('')).toBe('');
  });
});

describe('extractUrls', () => {
  it('returns an empty array when no URL is present', () => {
    expect(extractUrls('')).toEqual([]);
    expect(extractUrls('no links here')).toEqual([]);
  });

  it('extracts http(s) URLs', () => {
    expect(extractUrls('see https://example.com/path now')).toEqual([
      'https://example.com/path',
    ]);
    expect(extractUrls('http://example.com')).toEqual(['http://example.com']);
  });

  it('normalizes bare www domains to https', () => {
    expect(extractUrls('visit www.example.com today')).toEqual([
      'https://www.example.com',
    ]);
  });

  it('trims trailing sentence punctuation', () => {
    expect(extractUrls('check https://example.com/page.')).toEqual([
      'https://example.com/page',
    ]);
    expect(extractUrls('check (https://example.com/page), ok?')).toEqual([
      'https://example.com/page',
    ]);
  });

  it('de-duplicates repeated URLs', () => {
    expect(
      extractUrls('https://a.dev and again https://a.dev plus https://b.dev'),
    ).toEqual(['https://a.dev', 'https://b.dev']);
  });

  it('extracts multiple URLs in order', () => {
    expect(extractUrls('one https://first.dev two https://second.dev')).toEqual([
      'https://first.dev',
      'https://second.dev',
    ]);
  });
});

describe('maskProfanity', () => {
  it('masks a whole offensive word with equal-length asterisks', () => {
    expect(maskProfanity('fuck')).toBe('****');
  });

  it('masks only the offending words, preserving spacing and punctuation', () => {
    expect(maskProfanity('fuck you')).toBe('**** you');
    expect(maskProfanity('shit.')).toBe('****.');
    expect(maskProfanity('well, damn!')).toBe('well, ****!');
  });

  it('masks multiple occurrences', () => {
    expect(maskProfanity('fuck this shit')).toBe('**** this ****');
  });

  it('is case-insensitive', () => {
    expect(maskProfanity('FUCK')).toBe('****');
    expect(maskProfanity('ShIt')).toBe('****');
  });

  it('does not match inside larger words (whole-word boundaries)', () => {
    expect(maskProfanity('class')).toBe('class');
    expect(maskProfanity('assassin')).toBe('assassin');
    expect(maskProfanity('hello second world')).toBe('hello second world');
  });

  it('folds leet-speak substitutions before matching', () => {
    expect(maskProfanity('sh1t')).toBe('****');
    expect(maskProfanity('a$$')).toBe('***');
    expect(maskProfanity('f*ck off')).toBe('f*ck off'); // unmapped char breaks the word, by design
  });

  it('folds diacritics before matching', () => {
    expect(maskProfanity('cabrón')).toBe('******');
    expect(maskProfanity('scheiße')).toBe('*******');
  });

  it('returns the original string when nothing matches', () => {
    expect(maskProfanity('hello world')).toBe('hello world');
  });

  it('returns empty input unchanged', () => {
    expect(maskProfanity('')).toBe('');
  });

  it('preserves original character count per masked word', () => {
    const input = 'puta perra';
    const output = maskProfanity(input);
    expect(output).toBe('**** *****');
    expect(output.length).toBe(input.length);
  });
});
