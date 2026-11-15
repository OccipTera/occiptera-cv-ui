import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'foundry.css'), 'utf8');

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

describe('contrast', () => {
  it('the backend pill text clears 4.5:1 on its background in the light theme', () => {
    // --text-strong (#5b6472) on --bg-sunken (#eceef1) in the light theme.
    expect(contrast('#5b6472', '#eceef1')).toBeGreaterThanOrEqual(4.5);
  });

  it('the accent text on --accent-soft clears 4.5:1 in the light theme', () => {
    // --accent-text (#3f4fd6) on --accent-soft (#eef0fe) in the light theme.
    expect(contrast('#3f4fd6', '#eef0fe')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('focus outlines', () => {
  it('no :focus selector removes the outline', () => {
    // Find every rule whose selector ends in `:focus` (not `:focus-visible`) and check it does not
    // set `outline: none`.
    const rules = css.match(/[^{}]+\{[^}]*\}/g) ?? [];
    const offenders = rules.filter((rule) => {
      const [selector, body] = rule.split('{');
      const sel = (selector ?? '').trim();
      return /:focus(?![\w-])/.test(sel) && /outline:\s*none/.test(body ?? '');
    });
    expect(offenders).toEqual([]);
  });
});

describe('reduced motion', () => {
  it('stops the infinite animations when the user prefers reduced motion', () => {
    const block = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/);
    expect(block).not.toBeNull();
    const body = block![0];
    // The block must target the element that carries each infinite animation.
    for (const selector of ['.qc-spinner', '.tracking-status-dot.pulse', '.auth-spinner', '.qc-progress-fill']) {
      expect(body).toContain(selector);
    }
    // And it must stop the animation (the spinners stay visible as a static ring).
    expect(body).toMatch(/animation:\s*none/);
  });
});
