import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { onRequestGet as viewPage } from '../functions/[id].ts';
import { onRequestGet as editPage } from '../functions/edit/[id].ts';
import { onRequestGet as adminEditPage } from '../functions/admin/edit/[id].ts';
import { onRequestGet as adminPing } from '../functions/api/admin/ping.ts';
import { onRequestPost as adminDeleteVideos } from '../functions/api/admin/delete.ts';
import { onRequestPost as adminDeleteScreenshots } from '../functions/api/admin/delete-screenshots.ts';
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
  return { status: res.status, headers: res.headers, body: await res.text() };
}

test('the public screenshot editor never contains the upload secret', async () => {
  const r = await render(viewPage, '/abc.png?edit&login=1', 'abc.png');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('/api/admin/save-screenshot'));
  assert.ok(!r.body.includes(SENTINEL));
});

test('a logged-out browser editor redirects through Access', async () => {
  const r = await render(viewPage, '/abc.png?edit', 'abc.png');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), '/admin/edit/abc.png');
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
});

test('the screenshot editor login guard prevents a redirect loop', async () => {
  const r = await render(viewPage, '/abc.png?edit&login=1', 'abc.png');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('/api/admin/save-screenshot'));
});

test('a forged login cookie still redirects the screenshot editor', async () => {
  const r = await render(viewPage, '/abc.png?edit', 'abc.png', forgedAdmin);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), '/admin/edit/abc.png');
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
});

test('the admin editor hop returns to the public editor with the login guard', async () => {
  const r = await render(adminEditPage, '/admin/edit/abc.png', 'abc.png');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), '/abc.png?edit=1&login=1');
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
});

test('the admin editor hop rejects invalid screenshot IDs', async () => {
  for (const id of ['../evil.png', 'evil.js', 'https://x/a.png']) {
    const r = await render(adminEditPage, '/admin/edit/' + id, id);
    assert.equal(r.status, 400, id);
    assert.equal(r.headers.get('Location'), null, id);
  }
});

test('the admin editor popup hop notifies opener without redirecting', async () => {
  const r = await render(adminEditPage, '/admin/edit/abc.png?popup=1', 'abc.png');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
  assert.ok(r.body.includes('sc2-auth-ok'));
});

test('the admin ping endpoint answers ok with no-store', async () => {
  const r = await render(adminPing, '/api/admin/ping', '');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(JSON.parse(r.body), { ok: true });
});

test('raw screenshots send Vary and must-revalidate so edited drawings appear immediately', async () => {
  const r = await render(viewPage, '/abc.png?raw', 'abc.png');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/png');
  assert.equal(r.headers.get('Cache-Control'), 'public, max-age=0, must-revalidate');
  assert.equal(r.headers.get('Vary'), 'Sec-Fetch-Dest, Accept');
});

test('the screenshot editor probes live Access auth, handles cached images, and recovers save via popup', async () => {
  const r = await render(viewPage, '/abc.png?edit&login=1', 'abc.png');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('/api/admin/ping'));
  assert.ok(r.body.includes('sc2-auth-ok'));
  assert.ok(r.body.includes('if (img.complete && img.naturalWidth) initEditor()'));
});

test('bulk video delete removes originals, edit versions, metadata, and topic entries', async () => {
  const bucket = new FakeBucket();
  bucket.objects.set('vid1.mp4', 'v1-orig');
  bucket.objects.set('vid1_edit_123.mp4', 'v1-edit');
  bucket.objects.set('vid1.json', JSON.stringify({ versions: [{ key: 'original' }, { key: 'edit_123' }] }));
  bucket.objects.set('vid2.webm', 'v2-orig');
  bucket.objects.set('vid2.json', JSON.stringify({ date: '2026-12-26' }));
  bucket.objects.set('keep.mp4', 'keep-orig');
  bucket.objects.set('_topics-index.json', JSON.stringify({
    version: 1,
    updatedAt: '2026-12-26',
    topics: { demo: { slug: 'demo', label: 'Demo', count: 2, items: [{ id: 'vid1' }, { id: 'keep' }] } }
  }));

  const req = new Request('https://screencast2.com/api/admin/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ id: 'vid1', ext: 'mp4' }, { id: 'vid2', ext: 'webm' }] }),
  });
  const res = await adminDeleteVideos(makeContext(req, makeEnv(bucket)));
  assert.equal(res.status, 200);
  const json = await res.json() as { success: boolean; deleted: number };
  assert.equal(json.success, true);
  assert.equal(json.deleted, 2);
  assert.equal(bucket.objects.has('vid1.mp4'), false);
  assert.equal(bucket.objects.has('vid1_edit_123.mp4'), false);
  assert.equal(bucket.objects.has('vid1.json'), false);
  assert.equal(bucket.objects.has('vid2.webm'), false);
  assert.equal(bucket.objects.has('vid2.json'), false);
  assert.equal(bucket.objects.has('keep.mp4'), true);
});

test('bulk screenshot delete removes both png and json metadata files from storage', async () => {
  const bucket = new FakeBucket();
  bucket.objects.set('s1.png', 'p1');
  bucket.objects.set('s1.json', '{"filename":"one"}');
  bucket.objects.set('s2.png', 'p2');
  bucket.objects.set('s2.json', '{"filename":"two"}');
  bucket.objects.set('s3.png', 'p3');

  const req = new Request('https://screencast2.com/api/admin/delete-screenshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ['s1.png', 's2.png'] }),
  });
  const res = await adminDeleteScreenshots(makeContext(req, makeEnv(bucket)));
  assert.equal(res.status, 200);
  assert.equal(bucket.objects.has('s1.png'), false);
  assert.equal(bucket.objects.has('s1.json'), false);
  assert.equal(bucket.objects.has('s2.png'), false);
  assert.equal(bucket.objects.has('s2.json'), false);
  assert.equal(bucket.objects.has('s3.png'), true);
});

test('the old editor route redirects logged-out browsers through Access', async () => {
  const r = await render(editPage, '/edit/abc.png', 'abc.png');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), '/admin/edit/abc.png');
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
});

test('the old editor login guard prevents a redirect loop', async () => {
  const r = await render(editPage, '/edit/abc.png?login=1', 'abc.png');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('/api/admin/save-screenshot'));
});

test('a forged login cookie does not reveal the upload secret on a video page', async () => {
  const r = await render(viewPage, '/vid', 'vid', forgedAdmin);
  assert.equal(r.status, 200);
  assert.ok(!r.body.includes(SENTINEL));
  assert.ok(!r.body.includes('id="delete-btn"'));
});

test('the old editor route never contains the upload secret', async () => {
  const r = await render(editPage, '/edit/abc.png?login=1', 'abc.png', forgedAdmin);
  assert.equal(r.status, 200);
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
