// Lists the class names in src/shared/styles/foundry.css that no .ts/.tsx source file mentions.
// A class counts as used when its name appears as a whole word in any source file (string, template or className).
// Usage: node scripts/unused-css.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const cssPath = path.join(root, 'shared/styles/foundry.css');
const css = fs.readFileSync(cssPath, 'utf8');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return /\.(tsx?|css)$/.test(e.name) && full !== cssPath ? [full] : [];
  });
}
const source = walk(root).filter((f) => /\.tsx?$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const otherCss = walk(root).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');

// Remove comments, then split into rules by walking braces.
const clean = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const rules = [];
let depth = 0, start = 0, line = 1, startLine = 1;
for (let i = 0; i < clean.length; i++) {
  const c = clean[i];
  if (c === '\n') line++;
  if (c === '{') { if (depth === 0) { start = i; startLine = line; } depth++; }
  else if (c === '}') { depth--; if (depth === 0) rules.push({ selector: clean.slice(0, 0), head: '', i, start, startLine, endLine: line }); }
}
const out = { unused: [], used: 0, total: 0 };
let prev = 0;
for (const r of rules) {
  const head = clean.slice(prev, r.start).trim();
  prev = r.i + 1;
  if (head.startsWith('@')) continue;
  const classes = [...head.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]);
  if (classes.length === 0) continue;
  out.total++;
  const used = classes.every((name) => new RegExp(`(?<![\w-])${name}(?![\w-])`).test(source) || new RegExp(`['"\`]${name.replace(/--.*$/, '')}[-\w]*\$\{`).test(source) || new RegExp(`${name.replace(/-[^-]*$/, '')}-\$\{`).test(source));
  if (used) out.used++;
  else out.unused.push(`${r.startLine}-${r.endLine}  ${head.replace(/\s+/g, ' ').slice(0, 100)}`);
}
console.log(`rules with classes: ${out.total}; used: ${out.used}; unused: ${out.unused.length}; foundry.css lines: ${css.split('\n').length}`);
if (process.argv.includes('--list')) console.log(out.unused.join('\n'));
