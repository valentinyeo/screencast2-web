import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { onRequestGet as viewPage } from '../functions/[id].ts';
import { onRequestGet as editPage } from '../functions/edit/[id].ts';
import { FakeBucket, makeContext, makeEnv } from './fake-r2.ts';

const SENTINEL = 'sentinel-upload-secret-123';
const forgedAdmin = 'CF_Authorization=x.' + btoa(JSON.stringify({ email: 'anyone@example.com' })) + '.x';

function env() {
  const bucket = new FakeBucket();
  bucket.objects.set('abc.png', 'png-bytes');
  bucket.objects.set('vid.webm', 'webm-bytes');
  bucket.objects.set('vid.json', JSON.stringify({ date: '2026-10-17' }));
  return { ...makeEnv(bucket), UPLOAD_SECRET: SENTINEL };
}

function page(path: string, cookie?: string) {
  const headers: Record<string, string> = { 'Sec-Fetch-Dest': 'document', 'User-Agent': 'Mozilla/5.0 Chrome' };
  if (cookie) headers.cookie = cookie;
  return new Request(`https://screencast2.com${path}`, { headers });
}

async function render(handler: Function, path: string, id: string, cookie?: string) {
  const ctx = makeContext(page(path, cookie), env()) as any;
  ctx.params = { id };
  const res: Response = await handler(ctx);
  return { status: res.status, body: await res.text() };
}

test('the public screenshot editor never contains the upload secret', async () => {
  const r = await render(viewPage, '/abc.png?edit', 'abc.png');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('/api/admin/save-screenshot'));
  assert.ok(!r.body.includes(SENTINEL));
});

test('a forged login cookie does not reveal the upload secret on a video page', async () => {
  const r = await render(viewPage, '/vid', 'vid', forgedAdmin);
  assert.equal(r.status, 200);
  assert.ok(!r.body.includes(SENTINEL));
  assert.ok(!r.body.includes('id="delete-btn"'));
});

test('the old editor route never contains the upload secret', async () => {
  const r = await render(editPage, '/edit/abc.png', 'abc.png', forgedAdmin);
  assert.ok(!r.body.includes(SENTINEL));
});

const openOnPurpose = new Set(['chat.ts']);

test('every public write endpoint refuses a call without a key', async () => {
  const dir = new URL('../functions/api/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && !openOnPurpose.has(f));
  assert.ok(files.length >= 4);
  for (const f of files) {
    const mod = await import(new URL(f, dir).href);
    if (!mod.onRequestPost) continue;
    const bucket = new FakeBucket();
    bucket.objects.set('abc.png', 'png-bytes');
    const req = new Request('https://screencast2.com/api/' + f.replace('.ts', ''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: forgedAdmin },
      body: JSON.stringify({ id: 'abc', ids: ['abc.png'] }),
    });
    const res: Response = await mod.onRequestPost(makeContext(req, makeEnv(bucket)));
    assert.equal(res.status, 401, f + ' answered without a key');
    assert.ok(bucket.objects.has('abc.png'), f + ' changed storage without a key');
  }
});
