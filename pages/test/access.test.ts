import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCESS_AUD, ACCESS_TEAM_DOMAIN, accessToken, fetchAccessKeys, isAdmin, requireAccess, verifyAccessJwt } from '../functions/_access.ts';
import { onRequestGet as viewPage } from '../functions/[id].ts';
import { onRequestGet as settingsPage } from '../functions/settings.ts';
import { onRequestGet as apiKeysPage, onRequestPost as apiKeysPost } from '../functions/api-keys.ts';
import { onRequestGet as adminPage } from '../functions/admin.ts';
import { onRequest as middleware } from '../functions/api/admin/_middleware.ts';
import { onRequestPost as uploadVideo } from '../functions/api/admin/upload.ts';
import { onRequestPost as uploadScreenshot } from '../functions/api/admin/upload-screenshot.ts';
import { onRequestPost as rebuildTopics } from '../functions/api/admin/rebuild-topics.ts';
import { onRequestPost as manageKeys } from '../functions/api/admin/api-keys.ts';
import { onRequestPost as backfill } from '../functions/api/admin/backfill-listing-meta.ts';
import { FakeBucket, makeContext, makeEnv } from './fake-r2.ts';

const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
assert.ok('publicKey' in pair);
const { privateKey } = pair;
const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey);
assert.ok('kty' in publicKey);
const keys = [{ ...publicKey, kid: 'test-key' }];
const getKeys = async () => keys;
const claims = () => ({ aud: ACCESS_AUD, iss: ACCESS_TEAM_DOMAIN, exp: Math.floor(Date.now() / 1000) + 3600 });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

async function sign(payload: Record<string, unknown> = claims(), header = { alg: 'RS256', kid: 'test-key', typ: 'JWT' }) {
  const input = `${encode(header)}.${encode(payload)}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(signature).toString('base64url')}`;
}

function request(token?: string, cookie = false, path = '/admin') {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers[cookie ? 'cookie' : 'Cf-Access-Jwt-Assertion'] = cookie ? `other=value; CF_Authorization=${token}; more=value` : token;
  return new Request(`https://screencast2.com${path}`, { headers });
}

beforeEach(t => {
  assert.ok('mock' in t);
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    assert.equal(String(input), `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    return Response.json({ keys });
  });
});

test('item 1: certificates are fetched once per ten minutes and non-ok responses throw', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    assert.equal(init?.method ?? 'GET', 'GET');
    calls++;
    return calls === 3 ? new Response('', { status: 503 }) : Response.json({ keys });
  });
  assert.deepEqual(await fetchAccessKeys(), keys);
  now += 599999;
  assert.deepEqual(await fetchAccessKeys(), keys);
  assert.equal(calls, 1);
  now++;
  assert.deepEqual(await fetchAccessKeys(), keys);
  assert.equal(calls, 2);
  now += 600000;
  await assert.rejects(fetchAccessKeys(), /Failed to fetch Access keys/);
  assert.equal(calls, 3);
});

test('item 1: valid signed tokens work through headers, cookies and audience arrays', async () => {
  const token = await sign();
  assert.equal(await verifyAccessJwt(token, getKeys), true);
  for (const cookie of [false, true]) {
    assert.equal(accessToken(request(token, cookie)), token);
    assert.equal(await isAdmin(request(token, cookie), getKeys), true);
    assert.equal(await requireAccess(request(token, cookie), getKeys), null);
  }
  const arrayToken = await sign({ ...claims(), aud: ['other', ACCESS_AUD] });
  assert.equal(await verifyAccessJwt(arrayToken, getKeys), true);
});

test('item 1: forged signatures, invalid claims, unknown keys, alg none and malformed tokens are refused', async () => {
  const token = await sign();
  const parts = token.split('.');
  const signature = Buffer.from(parts[2], 'base64url');
  signature[0] ^= 1;
  const invalid = [
    `${parts[0]}.${parts[1]}.${signature.toString('base64url')}`,
    await sign({ ...claims(), exp: Math.floor(Date.now() / 1000) - 1 }),
    await sign({ ...claims(), aud: 'wrong' }),
    await sign({ ...claims(), iss: 'https://wrong.example' }),
    await sign(claims(), { alg: 'RS256', kid: 'unknown', typ: 'JWT' }),
    await sign(claims(), { alg: 'none', kid: 'test-key', typ: 'JWT' }),
    await sign({ ...claims(), exp: '9999999999' }),
    await sign({ ...claims(), aud: undefined }),
    'garbage', 'a.b.c', 'a.b.c.d', '',
  ];
  for (const candidate of invalid) {
    assert.equal(await verifyAccessJwt(candidate, getKeys), false, candidate);
    assert.equal(await isAdmin(request(candidate), getKeys), false);
  }
  assert.equal(await verifyAccessJwt(token, async () => { throw new Error('certs unavailable'); }), false);
  const expiry = claims().exp;
  assert.equal(await verifyAccessJwt(await sign({ ...claims(), exp: expiry }), getKeys, expiry * 1000), false);
  const denied = await requireAccess(request(), getKeys);
  assert.equal(denied?.status, 401);
  assert.equal(denied?.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await denied?.json(), { error: 'Login required' });
});

test('item 1: assertion header takes precedence over the exact authorization cookie', async () => {
  const token = await sign();
  const req = new Request('https://screencast2.com', { headers: { 'Cf-Access-Jwt-Assertion': 'garbage', cookie: `CF_Authorization=${token}` } });
  assert.equal(accessToken(req), 'garbage');
  assert.equal(await isAdmin(req, getKeys), false);
  assert.equal(accessToken(new Request('https://screencast2.com', { headers: { cookie: `fake_CF_Authorization=${token}` } })), null);
});

test('item 2: forged email cookie grants no admin UI or settings and key-management access', async () => {
  const token = `x.${encode({ email: 'anyone@example.com' })}.x`;
  const bucket = new FakeBucket();
  bucket.objects.set('vid.webm', 'video');
  bucket.objects.set('vid.json', '{}');
  const ctx = makeContext(request(token, true, '/vid'), makeEnv(bucket));
  ctx.params = { id: 'vid' };
  const view = await viewPage(ctx);
  assert.equal(view.status, 200);
  assert.ok(!(await view.text()).includes('id="delete-btn"'));
  for (const handler of [settingsPage, apiKeysPage, apiKeysPost]) {
    assert.equal((await handler(ctx)).status, 403);
  }
});

test('item 2: signed tokens enable admin UI, settings and key-management pages', async () => {
  const bucket = new FakeBucket();
  bucket.objects.set('vid.webm', 'video');
  bucket.objects.set('vid.json', '{}');
  for (const cookie of [false, true]) {
    const ctx = makeContext(request(await sign(), cookie, '/vid'), makeEnv(bucket));
    ctx.params = { id: 'vid' };
    assert.ok((await (await viewPage(ctx)).text()).includes('id="delete-btn"'));
    assert.equal((await settingsPage(ctx)).status, 200);
    assert.equal((await apiKeysPage(ctx)).status, 200);
  }
});

test('item 3: middleware refuses anonymous or forged tokens and calls next only for valid tokens', async () => {
  for (const token of [undefined, 'garbage', await sign()]) {
    let calls = 0;
    const nextResponse = new Response('next');
    const ctx = makeContext(request(token), makeEnv());
    ctx.next = async () => { calls++; return nextResponse; };
    const response = await middleware(ctx);
    assert.equal(response.status, token && token !== 'garbage' ? 200 : 401);
    assert.equal(calls, token && token !== 'garbage' ? 1 : 0);
    if (calls) assert.equal(response, nextResponse);
  }
});

test('item 3: admin page refuses an anonymous request before reading storage', async () => {
  const ctx = makeContext(request(), makeEnv());
  ctx.env.VIDEOS.list = () => { throw new Error('storage must not be read'); };
  assert.equal((await adminPage(ctx)).status, 401);
});

test('item 4: signed admin page never exposes the secret and uses only admin upload and process routes', async () => {
  const response = await adminPage(makeContext(request(await sign()), { ...makeEnv(), UPLOAD_SECRET: 'sentinel' }));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(!html.includes('sentinel'));
  assert.ok(!html.includes('UPLOAD_SECRET'));
  for (const route of ['upload', 'upload-screenshot', 'process', 'rebuild-topics']) {
    assert.ok(html.includes(`'/api/admin/${route}'`), route);
  }
  for (const route of ['upload', 'upload-screenshot', 'process']) {
    assert.ok(!html.includes(`'/api/${route}'`), route);
  }
  assert.ok(!html.includes("'Bearer '"));
});

test('item 5: Access-gated upload proxies forward multipart bodies with server-side credentials', async () => {
  for (const [handler, field, filename, extension] of [
    [uploadVideo, 'video', 'clip.webm', 'webm'],
    [uploadScreenshot, 'screenshot', 'shot.png', 'png'],
  ] as const) {
    const bucket = new FakeBucket();
    const form = new FormData();
    form.set(field, new File(['media-bytes'], filename));
    form.set('id', 'mine');
    const req = new Request(`https://screencast2.com/api/admin/upload`, {
      method: 'POST',
      headers: { 'Cf-Access-Jwt-Assertion': await sign(), Authorization: 'Bearer wrong-client-key' },
      body: form,
    });
    const ctx = makeContext(req, makeEnv(bucket));
    const background: Promise<unknown>[] = [];
    ctx.waitUntil = p => { background.push(p); };
    ctx.next = async () => handler(ctx);
    assert.equal((await middleware(ctx)).status, 200);
    await Promise.all(background);
    assert.equal(bucket.objects.get(`mine.${extension}`), 'media-bytes');
    assert.equal(req.headers.get('Authorization'), 'Bearer wrong-client-key');
    const blocked = makeContext(new Request(req.url, { method: 'POST' }), makeEnv());
    blocked.next = async () => { assert.fail('anonymous request reached upload'); };
    assert.equal((await middleware(blocked)).status, 401);
  }
});

test('item 6: rebuild needs only Access, while key management and backfill retain Bearer auth', async () => {
  const bucket = new FakeBucket();
  bucket.objects.set('vid.webm', 'video');
  bucket.objects.set('vid.json', JSON.stringify({ filename: 'Video', topics: [{ slug: 'demo', label: 'Demo' }] }));
  const ctx = makeContext(request(await sign()), makeEnv(bucket));
  ctx.next = async () => rebuildTopics(ctx);
  const response = await middleware(ctx);
  assert.equal(response.status, 200);
  assert.equal((await response.json() as { topicCount: number }).topicCount, 1);
  assert.ok(bucket.objects.has('_topics-index.json'));
  for (const handler of [manageKeys, backfill]) {
    assert.equal((await handler(ctx)).status, 401);
  }
});
