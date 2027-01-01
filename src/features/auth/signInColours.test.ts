import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'SignInPage.css'), 'utf8');
const tsx = readFileSync(resolve(__dirname, 'SignInPage.tsx'), 'utf8');
const tokens = readFileSync(resolve(__dirname, '../../shared/styles/tokens.css'), 'utf8');

/** The --auth-* names the page reads, from its stylesheet and its component. */
function usedTokens(): Set<string> {
  const used = new Set<string>();
  for (const source of [css, tsx]) {
    for (const m of source.matchAll(/var\((--[\w-]+)\)/g)) used.add(m[1]!);
  }
  return used;
}

describe('the sign-in page reads only its own colour tokens', () => {
  it('every var(--x) the page reads is an --auth- token', () => {
    const used = usedTokens();
    expect(used.size).toBeGreaterThan(0);
    for (const name of used) expect(name.startsWith('--auth-')).toBe(true);
  });

  it('the stylesheet holds no literal colour', () => {
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(withoutComments).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(withoutComments).not.toContain('rgb(');
    expect(withoutComments).not.toContain('hsl(');
  });

  it('every --auth- token the page reads is defined in tokens.css', () => {
    const defined = new Set<string>();
    for (const m of tokens.matchAll(/(--auth-[\w-]+)\s*:/g)) defined.add(m[1]!);
    for (const name of usedTokens()) expect(defined.has(name)).toBe(true);
  });
});