import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const self = fileURLToPath(import.meta.url);
const baselinePath = fileURLToPath(new URL('./comment-baseline.json', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'dist', '.wrangler']);
const CODE = /\.(ts|js|mjs|html|css)$/;
const BUN_FILE = /^bun\.lockb?$|^bunfig\.toml$/;
const BUN_TEXT = [/^#!.*\bbun\b/m, /\bbunx?\s+(run|install|add|x|--watch)\b/, /@types\/bun\b|\bbun-types\b/];
const COMMENT = /^\s*(\/\/|\/\*|<!--|\*(?!\s*[{,]))|[;{})]\s+\/\/\s/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const all = files(root);

test('nothing in the repo needs bun, which is not installed', () => {
  const hits = all
    .filter((p) => p !== self)
    .filter((p) => BUN_FILE.test(basename(p)) || BUN_TEXT.some((re) => re.test(readFileSync(p, 'utf8'))))
    .map((p) => relative(root, p));
  assert.deepEqual(hits, [], 'use npm and npx (npx tsx for scripts) instead of bun');
});

test('no file gains code comments', () => {
  const counts: Record<string, number> = {};
  for (const p of all.filter((p) => CODE.test(p))) {
    const n = readFileSync(p, 'utf8').split('\n').filter((l) => COMMENT.test(l)).length;
    if (n) counts[relative(root, p)] = n;
  }
  if (process.env.UPDATE_COMMENT_BASELINE) writeFileSync(baselinePath, JSON.stringify(counts, null, 2) + '\n');
  const baseline: Record<string, number> = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const grew = Object.entries(counts)
    .filter(([f, n]) => n > (baseline[f] ?? 0))
    .map(([f, n]) => `${f}: ${baseline[f] ?? 0} -> ${n}`);
  assert.deepEqual(grew, [], 'no new code comments; put the why in a name, a type, a test or the ticket');
});

test('every workflow runs on our own runner, because a private repo has no hosted minutes', () => {
  const dir = join(root, '.github/workflows');
  const hosted = readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .filter((name) => /^\s*runs-on:.*\b(?:ubuntu|windows|macos)-/m.test(readFileSync(join(dir, name), 'utf8')))
    .map((name) => name);
  assert.deepEqual(hosted, [], 'use [self-hosted, contabo, screencast]: a private repo has no free hosted minutes');
});

test('Pages functions cannot use the retired AI host or binding', () => {
  const forbidden = new RegExp(['open' + 'router\\.ai', 'OPEN' + 'ROUTER'].join('|'));
  for (const p of files(join(root, 'pages/functions'))) {
    assert.doesNotMatch(readFileSync(p, 'utf8'), forbidden, relative(root, p));
  }
  for (const retired of ['https://' + 'open' + 'router.ai/api/v1/chat/completions', 'OPEN' + 'ROUTER']) {
    assert.throws(() => assert.doesNotMatch(retired, forbidden), assert.AssertionError);
  }
});
