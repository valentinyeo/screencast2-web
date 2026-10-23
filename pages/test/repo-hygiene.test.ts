import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const self = fileURLToPath(import.meta.url);
const SKIP = new Set(['node_modules', '.git', 'dist', '.wrangler']);
const BUN_FILE = /^bun\.lockb?$|^bunfig\.toml$/;
const BUN_TEXT = [/^#!.*\bbun\b/m, /\bbunx?\s+(run|install|add|x|--watch)\b/, /@types\/bun\b|\bbun-types\b/];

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
  const result = spawnSync(process.execPath, ['scripts/strip-comments.mjs', '--check'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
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
