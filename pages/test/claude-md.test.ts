import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const notes = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
const ticks = [...notes.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const MAX_BYTES = 5000;

function sources(dir: string): string {
  let out = '';
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === 'dist') continue;
    const p = join(dir, name);
    out += statSync(p).isDirectory() ? sources(p) : readFileSync(p, 'utf8');
  }
  return out;
}

test('CLAUDE.md stays short', () => {
  const size = Buffer.byteLength(notes);
  assert.ok(size <= MAX_BYTES, `CLAUDE.md is ${size} bytes, the cap is ${MAX_BYTES}; move detail into the code, a test or the ticket`);
});

test('every file path in CLAUDE.md exists, written from the repo root', () => {
  const paths = ticks.filter((t) => /^[\w.\-\[\]/]+(\.(ts|md|toml|json|yml|html)|\/)$/.test(t));
  assert.ok(paths.length > 0);
  const missing = paths.filter((p) => !existsSync(join(root, p)));
  assert.deepEqual(missing, [], 'paths in CLAUDE.md that do not exist from the repo root');
});

test('CLAUDE.md names no bun commands, bun is not installed', () => {
  assert.doesNotMatch(notes, /\bbun (run|install|x)\b/);
});

test('Hypertask links point at the Screencast2 board 8780', () => {
  const links = notes.match(/https:\/\/app\.hypertask\.ai\/\S+/g) ?? [];
  assert.ok(links.length > 0, 'CLAUDE.md links the board');
  for (const link of links) assert.match(link, /(project-8780|id=8780)\b/);
});

test('npm scripts named in CLAUDE.md exist', () => {
  const scripts = JSON.parse(readFileSync(join(root, 'pages/package.json'), 'utf8')).scripts;
  for (const [, name] of notes.matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[name], `npm run ${name}`);
});

test('the R2 bucket in CLAUDE.md matches wrangler.toml', () => {
  const bucket = readFileSync(join(root, 'pages/wrangler.toml'), 'utf8').match(/bucket_name = "([^"]+)"/)![1];
  assert.ok(ticks.includes(bucket), `CLAUDE.md names the bucket ${bucket}`);
});

test('every setting name in CLAUDE.md is used by the code', () => {
  const code = sources(join(root, 'pages/functions')) + sources(join(root, 'scripts')) + sources(join(root, '.github'));
  const names = ticks.filter((t) => /^[A-Z][A-Z0-9_]{3,}$/.test(t));
  assert.ok(names.length > 0);
  assert.deepEqual(names.filter((n) => !code.includes(n)), []);
});
