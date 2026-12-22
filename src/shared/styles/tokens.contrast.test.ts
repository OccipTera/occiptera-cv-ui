import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8');

/** The WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const channel = (i: number) => {
    const v = parseInt(value.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** The WCAG contrast ratio between two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Parse a CSS declaration block body into a map of custom-property name to value. */
function declarations(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of body.split(';')) {
    const m = decl.match(/(--[\w-]+)\s*:\s*([\s\S]*)/);
    if (m) out[m[1]!] = m[2]!.trim();
  }
  return out;
}

// The theme blocks of tokens.css: light is the block with `color-scheme: light`, dark the one with
// `color-scheme: dark`, and the brand-primitives block (shared by both themes) has neither.
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const light: Record<string, string> = {};
const dark: Record<string, string> = {};
const brand: Record<string, string> = {};
for (const m of noComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const body = m[2]!;
  const decls = declarations(body);
  if (/color-scheme:\s*light/.test(body)) Object.assign(light, decls);
  else if (/color-scheme:\s*dark/.test(body)) Object.assign(dark, decls);
  else if (decls['--brand-blue']) Object.assign(brand, decls);
}

/** Assert every text pair of the README "Contrast" table for one theme clears 4.5:1. */
function expectTextPairs(theme: Record<string, string>) {
  const get = (name: string) => theme[name]!;
  for (const fg of ['--text', '--muted']) {
    for (const bg of ['--bg', '--surface', '--sunken', '--hover']) {
      expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(contrast(get('--faint'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--faint'), get('--sunken'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--accent-text'), get('--accent-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--accent-text'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--on-accent'), get('--accent'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--on-accent'), get('--accent-hover'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--success'), get('--success-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--warn'), get('--warn-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--danger'), get('--danger-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--success'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--warn'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--danger'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--rail-icon'), get('--rail-bg'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--rail-active-text'), get('--rail-active-bg'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(brand['--brand-ink']!, get('--amber'))).toBeGreaterThanOrEqual(4.5);
  // The focus ring is non-text: --accent on --surface needs 3:1, not 4.5:1.
  expect(contrast(get('--accent'), get('--surface'))).toBeGreaterThanOrEqual(3);
}

describe('the OccipLab palette, revision 3', () => {
  it('pins the brand primitives and the theme accents exactly', () => {
    expect(brand['--brand-blue']).toBe('#3480f3');
    expect(brand['--brand-blue-button']).toBe('#2e73db');
    expect(brand['--brand-amber']).toBe('#ffd84d');
    expect(brand['--brand-orange']).toBe('#ff6a00');
    expect(brand['--brand-ink']).toBe('#14152b');
    expect(brand['--brand-paper']).toBe('#f3f3f8');
    expect(brand['--brand-night']).toBe('#0b1023');
    expect(brand['--brand-white']).toBe('#ffffff');
    expect(brand['--brand-gradient']).toBe('linear-gradient(63deg, #3673fa, #3480f3, #328dee)');
    expect(brand['--brand-accent-gradient']).toBe('linear-gradient(135deg, #ffd84d, #ff6a00)');
    expect(light['--accent']).toBe('#2e73db');
    expect(light['--accent-text']).toBe('#2a68cf');
    expect(light['--text']).toBe('#14152b');
    expect(light['--bg']).toBe('#ffffff');
    expect(dark['--accent']).toBe('#2e73db');
    expect(dark['--accent-text']).toBe('#5a97f4');
    expect(dark['--text']).toBe('#f3f3f8');
    expect(dark['--bg']).toBe('#0b1023');
    expect(light['--rail-bg']).toBe('#14152b');
    expect(light['--rail-mark']).toBe('#ffd84d');
    expect(dark['--rail-active-text']).toBe('#5a97f4');
  });

  it('has no violet, teal, withdrawn blue or navigation tokens', () => {
    expect(css).not.toMatch(/#6a22f0|#35e0d2|#14dcc|#3d6bff|violet|teal/i);
    expect(css).not.toContain('--nav-');
  });

  it('the light theme text pairs clear 4.5:1', () => {
    expectTextPairs(light);
  });

  it('the dark theme text pairs clear 4.5:1', () => {
    expectTextPairs(dark);
  });
});