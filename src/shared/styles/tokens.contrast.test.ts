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

/** A token value as #rrggbb: an rgba() value is laid over `base` the way the browser would draw it. */
function solid(value: string, base: string): string {
  const m = value.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  if (!m) return value;
  const alpha = Number(m[4]);
  const under = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  const mixed = [m[1], m[2], m[3]].map((c, i) => Math.round(Number(c) * alpha + under[i]! * (1 - alpha)));
  return '#' + mixed.map((c) => c.toString(16).padStart(2, '0')).join('');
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

/** Assert every text pair of the README "Colours" table for one theme clears 4.5:1 (3:1 for what is not text). */
function expectTextPairs(theme: Record<string, string>) {
  const get = (name: string) => theme[name] ?? brand[name]!;
  const on = (name: string, base: string) => solid(get(name), base);
  for (const fg of ['--text', '--muted']) {
    for (const bg of ['--bg', '--surface', '--sunken']) {
      expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(4.5);
    }
    // --hover is a tint of the text colour: the text on it, over the card and over the page.
    expect(contrast(get(fg), on('--hover', get('--surface')))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get(fg), on('--hover', get('--bg')))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get(fg), on('--rail-active-bg', get('--rail-bg')))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get(fg), get('--rail-bg'))).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrast(get('--faint'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--faint'), get('--sunken'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--accent-text'), get('--accent-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--accent-text'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--accent-text'), get('--bg'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--accent-text'), get('--rail-bg'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--on-accent'), get('--accent'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--on-accent'), get('--accent-hover'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--success'), get('--success-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--warn'), get('--warn-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--danger'), get('--danger-soft'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--success'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--warn'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--danger'), get('--surface'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--rail-icon'), get('--rail-bg'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--rail-active-text'), on('--rail-active-bg', get('--rail-bg')))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(brand['--brand-ink']!, get('--amber'))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(get('--terminal-text'), get('--terminal-bg'))).toBeGreaterThanOrEqual(4.5);
  for (const name of ['--terminal-muted', '--terminal-info', '--terminal-success', '--terminal-warn', '--terminal-danger']) {
    expect(contrast(get(name), get('--terminal-bg'))).toBeGreaterThanOrEqual(4.5);
  }
  // Not text: the focus ring (--blue) and the bars on the card need 3:1.
  expect(contrast(get('--blue'), get('--surface'))).toBeGreaterThanOrEqual(3);
  expect(contrast(get('--blue'), get('--bg'))).toBeGreaterThanOrEqual(3);
  expect(contrast(get('--blue'), get('--rail-bg'))).toBeGreaterThanOrEqual(3);
  expect(contrast(get('--accent'), get('--surface'))).toBeGreaterThanOrEqual(3);
  expect(contrast(get('--bar'), get('--surface'))).toBeGreaterThanOrEqual(3);
  // The five compared runs can be told apart on the card.
  for (const n of [1, 2, 3, 4, 5]) {
    expect(contrast(get(`--series-${n}`), get('--surface'))).toBeGreaterThanOrEqual(3);
  }
}

describe('the OccipLab palette, neutral scheme (#782)', () => {
  it('holds every value of the design README Colours table', () => {
    const table: Array<[string, string, string]> = [
      ['--rail-bg', '#f1f2f4', '#0f1012'],
      ['--bg', '#fafafb', '#17181c'],
      ['--surface', '#ffffff', '#1e2025'],
      ['--sunken', '#ecedf0', '#2b2d34'],
      ['--border', '#e2e3e7', '#2c2e35'],
      ['--border-strong', '#cdcfd6', '#42454f'],
      ['--text', '#17181c', '#f1f2f4'],
      ['--muted', '#5b5d66', '#a3a5ae'],
      ['--bar', '#6f727d', '#9598a3'],
      ['--accent', '#3563f0', '#3563f0'],
      ['--accent-hover', '#2950d6', '#2950d6'],
      ['--accent-text', '#2f58de', '#8fa8ff'],
      ['--blue', '#3d6bff', '#6387ff'],
      ['--accent-soft', '#edf1ff', '#232b47'],
    ];
    for (const [name, l, d] of table) {
      expect(light[name], name).toBe(l);
      expect(dark[name], name).toBe(d);
    }
    expect(light['--hover']).toBe('rgba(23, 24, 28, 0.055)');
    expect(light['--rail-active-bg']).toBe('rgba(23, 24, 28, 0.085)');
    expect(dark['--hover']).toBe('rgba(255, 255, 255, 0.055)');
    expect(dark['--rail-active-bg']).toBe('rgba(255, 255, 255, 0.1)');
    expect(brand['--on-accent']).toBe('#ffffff');
  });

  it('leaves no navy and no withdrawn blue in the shared tokens', () => {
    const banned = /#0b1023|#14192c|#14152b|#2e73db|#5a97f4|#3480f3|#f3f3f8/i;
    for (const theme of [light, dark]) {
      for (const [name, value] of Object.entries(theme)) {
        if (name.startsWith('--auth-') || name.startsWith('--series-')) continue;
        expect(value, name).not.toMatch(banned);
      }
    }
    expect(css).not.toContain('--rail-mark');
  });

  it('keeps the green, amber and red of the app', () => {
    expect(light['--success']).toBe('#15803d');
    expect(light['--warn']).toBe('#b45309');
    expect(light['--danger']).toBe('#c62828');
    expect(dark['--success']).toBe('#4ade80');
    expect(dark['--warn']).toBe('#f6b14f');
    expect(dark['--danger']).toBe('#f87171');
  });

  it('gives the sign-in page its own --auth-* tokens with the values it was approved with', () => {
    const authLight = declarations(css.match(/:root,\s*\[data-theme='light'\]\s*\{([^}]*--auth-bg[^}]*)\}/)![1]!);
    const authDark = declarations(css.match(/\[data-theme='dark'\]\s*\{([^}]*--auth-bg[^}]*)\}/)![1]!);
    expect(authLight['--auth-bg']).toBe('#ffffff');
    expect(authLight['--auth-accent']).toBe('#2e73db');
    expect(authLight['--auth-text']).toBe('#14152b');
    expect(authDark['--auth-bg']).toBe('#0b1023');
    expect(authDark['--auth-field']).toBe('#14192c');
    expect(authDark['--auth-link']).toBe('#7fb0ff');
  });

  it('the light theme text pairs clear 4.5:1', () => {
    expectTextPairs(light);
  });

  it('the dark theme text pairs clear 4.5:1', () => {
    expectTextPairs(dark);
  });
});
