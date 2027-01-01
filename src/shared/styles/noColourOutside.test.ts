import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(__dirname, '../..');

/**
 * Colours that are data, not the scheme: the class palette, a label's default colour, a chart's fallback and a colour the person picks.
 * Each entry names the file and the values it may write. Anything else belongs in tokens.css.
 */
const DATA_COLOURS: Record<string, string[]> = {
  'shared/lib/color.ts': ['#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#84cc16', '#14b8a6', '#f97316', '#08060d', '#ffffff'],
  'features/annotate/editorModel.ts': ['#2563eb'],
  'features/annotate/AnnotatePage.tsx': ['#2563eb'],
  'features/fix/FrameEditor.tsx': ['#2563eb'],
  'features/review/ReviewPage.tsx': ['#2563eb'],
  'features/settings/SettingsPanel.tsx': ['#3b82f6'],
  'features/library/DatasetsPage.tsx': ['#e2557a', '#4f8ef7', '#8bc34a'],
  'shared/charts/echartsOption.ts': ['#888888'],
  // The sign-in providers' own logo colours.
  'features/auth/SignInPage.tsx': ['#ea4335', '#4285f4', '#fbbc05', '#34a853', '#f25022', '#7fba00', '#00a4ef', '#ffb900', '#1877f2', '#fff'],
};

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'test' || entry.name === 'dev' ? [] : walk(full);
    return /\.(css|tsx?)$/.test(entry.name) ? [full] : [];
  });
}

/** Hex colours (3, 6 or 8 digits) and rgb(), rgba(), hsl(), hsla() written in code. Issue numbers such as #265 are not colours. */
const COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?)\(/gi;

function colours(text: string): string[] {
  return (text.match(COLOUR) ?? []).filter((found) => found.startsWith('#') === false || /[a-f]/i.test(found) || found === '#000').map((f) => f.toLowerCase());
}

describe('colours are written in tokens.css only', () => {
  const files = walk(src).filter((file) => {
    const name = relative(src, file).replaceAll('\\', '/');
    return !/\.test\.tsx?$/.test(name) && name !== 'shared/styles/tokens.css' && name !== 'shared/api/schema.d.ts';
  });

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('has no colour in a style or a component beyond the short list of data colours', () => {
    const found: string[] = [];
    for (const file of files) {
      const name = relative(src, file).replaceAll('\\', '/');
      const allowed = DATA_COLOURS[name] ?? [];
      // Comments may name colours.
      const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const colour of colours(text)) {
        if (!allowed.includes(colour)) found.push(`${name}: ${colour}`);
      }
    }
    expect([...new Set(found)]).toEqual([]);
  });

  it('keeps the data-colour list honest: every entry is still used', () => {
    for (const [name, values] of Object.entries(DATA_COLOURS)) {
      const text = readFileSync(join(src, name), 'utf8').toLowerCase();
      for (const value of values) expect(text, `${name} no longer uses ${value}`).toContain(value);
    }
  });
});
