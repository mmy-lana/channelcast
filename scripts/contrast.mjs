#!/usr/bin/env node
/**
 * Prints the measured contrast of every token pair the UI relies on.
 *
 * The table in `src/assets/styles/main.css` quotes these numbers, and
 * `pnpm run contrast` regenerates them from the tokens actually declared in
 * that file — so the documentation cannot drift from the palette again.
 *
 *   node scripts/contrast.mjs        OR        pnpm run contrast
 *
 * Thresholds (WCAG 2.1): 4.5:1 body text, 3:1 large text and UI boundaries.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'src/assets/styles/main.css'), 'utf8');

const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('\n}', css.indexOf('@theme {')));
const tokens = new Map();
for (const line of themeBlock.split('\n')) {
  const match = line.match(/--color-chat-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/);
  if (match) tokens.set(match[1], match[2].toLowerCase());
}

const toRgb = (hex) => {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const channel = (value) => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex) => {
  const [r, g, b] = toRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Alpha-composites `foreground` at `alpha` over `background`. */
const blend = (foreground, alpha, background) => {
  const f = toRgb(foreground);
  const b = toRgb(background);
  return `#${f
    .map((value, index) => Math.round(value * alpha + b[index] * (1 - alpha)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
};

const token = (name) => {
  const value = tokens.get(name);
  if (!value) throw new Error(`Unknown token: --color-chat-${name}`);
  return value;
};

const surfaces = ['rail', 'sidebar', 'canvas', 'elevated', 'hover', 'active'];
const foregrounds = [
  ['primary', 4.5],
  ['secondary', 4.5],
  ['muted', 4.5],
  ['info', 4.5],
  ['warning', 4.5],
  ['success-text', 4.5],
  ['danger-text', 4.5],
  ['offline', 4.5],
];

let failures = 0;
const pad = (value, width) => String(value).padEnd(width);

console.log('\nForeground tokens against every surface they can land on\n');
console.log(pad('token', 18) + surfaces.map((s) => pad(s, 10)).join(''));
for (const [name, minimum] of foregrounds) {
  const hex = token(name);
  const cells = surfaces.map((surface) => {
    const value = ratio(hex, token(surface));
    if (value < minimum) failures += 1;
    return pad(`${value.toFixed(2)}${value < minimum ? '!' : ' '}`, 10);
  });
  console.log(pad(name, 18) + cells.join(''));
}

console.log('\nTinted pairs (alpha-composited before measuring)\n');
const tints = [
  // [label, foreground, background, minimum]
  ['brand-text on brand/20', token('brand-text'), blend(token('brand'), 0.2, token('elevated')), 4.5],
  ['info/80 on sidebar', blend(token('info'), 0.8, token('sidebar')), token('sidebar'), 4.5],
  ['danger-text on danger/10', token('danger-text'), blend(token('danger'), 0.1, token('elevated')), 4.5],
  ['success-text on success/10', token('success-text'), blend(token('success'), 0.1, token('elevated')), 4.5],
  ['warning on warning/10', token('warning'), blend(token('warning'), 0.1, token('elevated')), 4.5],
  ['primary on brand/15', token('primary'), blend(token('brand'), 0.15, token('elevated')), 4.5],
];
for (const [label, foreground, background, minimum] of tints) {
  const value = ratio(foreground, background);
  if (value < minimum) failures += 1;
  console.log(
    `  ${pad(label, 28)} fg ${foreground} bg ${background}  ${value.toFixed(2)}${value < minimum ? '  FAIL' : ''}`,
  );
}

console.log('\nSolid fills with their label colour\n');
const pairs = [
  ['brand + white', 'brand', '#ffffff', 4.5],
  ['brand + primary', 'brand', token('primary'), 4.5],
  ['brand-hover + white', 'brand-hover', '#ffffff', 4.5],
  ['brand-active + white', 'brand-active', '#ffffff', 4.5],
  ['danger + white', 'danger', '#ffffff', 4.5],
  ['danger-hover + white', 'danger-hover', '#ffffff', 4.5],
  ['success + white', 'success', '#ffffff', 4.5],
  ['success-hover + white', 'success-hover', '#ffffff', 4.5],
];
for (const [label, background, foreground, minimum] of pairs) {
  const value = ratio(token(background), foreground);
  if (value < minimum) failures += 1;
  console.log(`  ${pad(label, 24)} ${value.toFixed(2)}${value < minimum ? '  FAIL' : ''}`);
}

console.log('\nNon-text UI (3:1 floor)\n');
const ui = [
  ['border-focus vs canvas', token('border-focus'), token('canvas'), 3],
  ['border-focus vs rail', token('border-focus'), token('rail'), 3],
  ['offline dot vs elevated', token('offline'), token('elevated'), 3],
  ['online dot vs elevated', token('online'), token('elevated'), 3],
];
for (const [label, foreground, background, minimum] of ui) {
  const value = ratio(foreground, background);
  if (value < minimum) failures += 1;
  console.log(`  ${pad(label, 30)} ${value.toFixed(2)}${value < minimum ? '  FAIL' : ''}`);
}

console.log(failures === 0 ? '\nAll pairs meet their threshold.\n' : `\n${failures} pair(s) below threshold.\n`);
process.exit(failures === 0 ? 0 : 1);
