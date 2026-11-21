import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Source files under src/, tests excluded. */
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const root = path.resolve(__dirname, '../..');
const files = sources(root);

describe('icon rules (design contract: every icon button is labelled, icons are imported one by one)', () => {
  it('never imports the whole lucide-react namespace', () => {
    const offenders = files.filter((file) => /import\s+\*\s+as\s+\w+\s+from\s+['"]lucide-react['"]/.test(fs.readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('gives every IconButton a label', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/<IconButton\b([^>]*)>/g)) {
        if (!/\blabel=/.test(match[1] ?? '')) offenders.push(`${path.relative(root, file)}: ${match[0].slice(0, 60)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
