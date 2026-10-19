import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { check } from '../../scripts/live-check.ts';

const commit = 'a'.repeat(40);
const stale = 'b'.repeat(40);
const token = 'test-only-cloudflare-token';
const apiPath = '/accounts/7865043d9ae730882b77f3d5d670c158/pages/projects/screencast2/deployments';
const script = fileURLToPath(new URL('../../scripts/live-check.ts', import.meta.url));

type Reply = { status: number; body?: string | Buffer; headers?: Record<string, string> };

async function site(t: TestContext) {
  const publicDir = mkdtempSync(join(tmpdir(), 'sc2-live-check-'));
  const html = '<html>live check fixture</html>';
  const binary = Buffer.from([0, 1, 128, 255]);
  mkdirSync(join(publicDir, 'assets'));
  writeFileSync(join(publicDir, 'index.html'), html);
  writeFileSync(join(publicDir, 'assets', 'sample.bin'), binary);
  t.after(() => rmSync(publicDir, { recursive: true, force: true }));
  const routes = new Map<string, Reply>([
    ['/', { status: 200, body: html }],
    ['/assets/sample.bin', { status: 200, body: binary }],
    ['/hubs', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }],
    ['/shortcuts', { status: 200, headers: { 'Content-Type': 'text/html' } }],
    ['/admin', { status: 302, headers: { Location: '/hubs' } }],
    ['/api/list-screenshots', { status: 401 }],
    ['/zzzzz', { status: 404 }],
    [apiPath, { status: 200, body: JSON.stringify({ result: [{ deployment_trigger: { metadata: { commit_hash: commit } }, latest_stage: { status: 'success' } }] }) }],
  ]);
  const seen: { url: URL; cache: string | undefined; authorization: string | undefined }[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    seen.push({ url, cache: req.headers['cache-control'], authorization: req.headers.authorization });
    const reply = routes.get(url.pathname) ?? { status: 500 };
    res.writeHead(reply.status, reply.headers);
    res.end(reply.body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  return { base, publicDir, routes, seen, options: { publicDir, commit, token, apiBase: base } };
}

function cli(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => done({ code, stdout, stderr }));
  });
}

test('passes when static bytes, routes and the successful production commit match', async (t) => {
  const s = await site(t);
  assert.deepEqual(await check(s.base, s.options), []);
  assert.equal(s.seen.length, 8);
  for (const request of s.seen) assert.equal(request.cache, 'no-cache');
  for (const request of s.seen.filter((r) => r.url.pathname !== apiPath)) assert.equal(request.authorization, undefined);
  for (const path of ['/', '/assets/sample.bin']) {
    assert.equal(s.seen.find((r) => r.url.pathname === path)?.url.searchParams.get('v'), commit);
  }
  const api = s.seen.find((r) => r.url.pathname === apiPath)!;
  assert.equal(api.authorization, `Bearer ${token}`);
  assert.equal(api.url.search, '?env=production&per_page=1');
});

test('changed page fails with a static content problem', async (t) => {
  const s = await site(t);
  s.routes.set('/', { status: 200, body: '<html>changed page</html>' });
  assert.match((await check(s.base, s.options)).join('\n'), /static file index\.html differs/);
});

test('passes when Cloudflare adds its hidden bot link, but a changed page next to it still fails', async (t) => {
  const s = await site(t);
  const link = '<a href="https://screencast2.com/cdn-cgi/content?id=abc.def-1" aria-hidden="true" rel="nofollow noopener" style="display: none !important; visibility: hidden !important"></a>';
  s.routes.set('/', { status: 200, body: `<html>${link}live check fixture</html>` });
  assert.deepEqual(await check(s.base, s.options), []);
  s.routes.set('/', { status: 200, body: `<html>${link}changed page</html>` });
  assert.match((await check(s.base, s.options)).join('\n'), /static file index\.html differs/);
  s.routes.set('/', { status: 200, body: '<html><a href="https://evil.example/x">x</a>live check fixture</html>' });
  assert.match((await check(s.base, s.options)).join('\n'), /static file index\.html differs/);
});

test('changed page binary asset fails even when its HTTP status is 200', async (t) => {
  const s = await site(t);
  s.routes.set('/assets/sample.bin', { status: 200, body: Buffer.from([0, 1, 128, 254]) });
  assert.match((await check(s.base, s.options)).join('\n'), /static file assets\/sample\.bin differs/);
});

test('stale commit fails and names both expected and live commit hashes', async (t) => {
  const s = await site(t);
  s.routes.set(apiPath, { status: 200, body: JSON.stringify({ result: [{ deployment_trigger: { metadata: { commit_hash: stale } }, latest_stage: { status: 'success' } }] }) });
  const problems = await check(s.base, s.options);
  assert.equal(problems.length, 1);
  assert.ok(problems[0].includes(`expected commit ${commit}`));
  assert.ok(problems[0].includes(`live commit ${stale}`));
});

test('a matching commit still fails when its deployment has not succeeded', async (t) => {
  const s = await site(t);
  s.routes.set(apiPath, { status: 200, body: JSON.stringify({ result: [{ deployment_trigger: { metadata: { commit_hash: commit } }, latest_stage: { status: 'active' } }] }) });
  assert.match((await check(s.base, s.options)).join('\n'), /stage active/);
});

test('open admin fails instead of accepting a public admin page', async (t) => {
  const s = await site(t);
  s.routes.set('/admin', { status: 200 });
  assert.match((await check(s.base, s.options)).join('\n'), /\/admin: must not answer 200/);
});

test('an open screenshots API fails', async (t) => {
  const s = await site(t);
  s.routes.set('/api/list-screenshots', { status: 200 });
  assert.match((await check(s.base, s.options)).join('\n'), /\/api\/list-screenshots: must not answer 200/);
});

test('missing 404 fails when an unknown id answers 200', async (t) => {
  const s = await site(t);
  s.routes.set('/zzzzz', { status: 200 });
  assert.match((await check(s.base, s.options)).join('\n'), /\/zzzzz: expected 404, got 200/);
});

test('public HTML routes fail on the wrong status or content type', async (t) => {
  const s = await site(t);
  s.routes.set('/hubs', { status: 302, headers: { Location: '/shortcuts', 'Content-Type': 'text/html' } });
  s.routes.set('/shortcuts', { status: 200, headers: { 'Content-Type': 'application/json' } });
  const problems = await check(s.base, s.options);
  assert.ok(problems.some((p) => /\/hubs: expected 200 text\/html, got 302/.test(p)));
  assert.ok(problems.some((p) => /\/shortcuts: expected 200 text\/html, got 200 application\/json/.test(p)));
});

test('API errors and missing deployment data fail without printing credentials', async (t) => {
  const s = await site(t);
  s.routes.set(apiPath, { status: 401, body: token });
  const problems = await check(s.base, s.options);
  assert.match(problems.join('\n'), /Cloudflare deployment: invalid response/);
  assert.ok(!problems.join('\n').includes(token));
  s.routes.set(apiPath, { status: 200, body: JSON.stringify({ result: [] }) });
  assert.match((await check(s.base, s.options)).join('\n'), /live commit \(missing\)/);
});

test('fetch failures are problems, use manual redirects, and do not expose tokens', async (t) => {
  const s = await site(t);
  const failingFetch: typeof fetch = async (_url, init) => {
    assert.equal(init?.redirect, 'manual');
    throw new Error(`Authorization: Bearer ${token}`);
  };
  const problems = await check(s.base, s.options, failingFetch);
  assert.equal(problems.length, 8);
  assert.ok(problems.every((p) => p.endsWith('request failed')));
  assert.ok(!problems.join('\n').includes(token));
});

test('an unreadable public directory returns a problem instead of throwing', async (t) => {
  const s = await site(t);
  assert.deepEqual(await check(s.base, { publicDir: join(s.publicDir, 'missing') }), ['Could not read public directory']);
  assert.equal(s.seen.length, 0);
});

test('a commit check without a token returns a matching problem', async (t) => {
  const s = await site(t);
  assert.deepEqual(await check(s.base, { ...s.options, token: '' }), ['CLOUDFLARE_API_TOKEN is required with --commit']);
  assert.ok(!s.seen.some((r) => r.url.pathname === apiPath));
});

test('passes when run as a CLI without a commit and prints just one success line', async (t) => {
  const s = await site(t);
  const result = await cli([s.base, '--public', s.publicDir, '--tries', '1']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^Live check passed: .*2 static file\(s\) match pages\/public, routes answer as expected\.\n$/);
  assert.equal(result.stderr, '');
  assert.ok(!s.seen.some((r) => r.url.pathname === apiPath));
  assert.match(s.seen.find((r) => r.url.pathname === '/')!.url.searchParams.get('v')!, /^\d+$/);
});

test('CLI success names the full verified commit without exposing the token', async (t) => {
  const s = await site(t);
  const hook = `const original = globalThis.fetch; globalThis.fetch = (url, init) => original(String(url).replace('https://api.cloudflare.com/client/v4', ${JSON.stringify(s.base)}), init);`;
  const result = await cli([s.base, '--public', s.publicDir, '--commit', commit, '--tries', '1'], {
    ...process.env,
    CLOUDFLARE_API_TOKEN: token,
    NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(hook)}`,
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `Live check passed: ${new URL(s.base).host} serves commit ${commit}, 2 static file(s) match pages/public, routes answer as expected.\n`);
  assert.equal(result.stderr, '');
  assert.ok(!result.stdout.includes(token));
});

test('CLI retries the entire check and exits 1 with the final problems', async (t) => {
  const s = await site(t);
  s.routes.set('/zzzzz', { status: 200 });
  const result = await cli([s.base, '--public', s.publicDir, '--tries', '2', '--wait', '0']);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, 'Attempt 1/2: 1 problem(s), retrying\n');
  assert.match(result.stderr, /\/zzzzz: expected 404, got 200/);
  assert.equal(s.seen.filter((r) => r.url.pathname === '/').length, 2);
});

test('CLI requires a token with --commit and rejects invalid retry flags with exit 2', async (t) => {
  const s = await site(t);
  for (const args of [['--commit', commit], ['--tries', '0'], ['--wait', '-1'], ['--tries', '1.5']]) {
    const result = await cli([s.base, ...args], { ...process.env, CLOUDFLARE_API_TOKEN: '' });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Usage:.*CLOUDFLARE_API_TOKEN is required with --commit/);
    assert.equal(result.stdout, '');
  }
  assert.equal(s.seen.length, 0);
});
