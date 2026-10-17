import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiKey } from '../functions/_api-keys.ts';
import { onRequestPost as uploadScreenshot } from '../functions/api/upload-screenshot.ts';
import { onRequestPost as uploadVideo } from '../functions/api/upload.ts';
import { FakeBucket, makeContext, makeEnv } from './fake-r2.ts';

function post(path: string, token: string, field: string, file: File, id?: string) {
  const form = new FormData();
  form.set(field, file);
  if (id) form.set('id', id);
  return new Request(`https://screencast2.com${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
}

const png = () => new File(['png-bytes'], 'shot.png', { type: 'image/png' });
const webm = () => new File(['webm-bytes'], 'clip.webm', { type: 'video/webm' });

test('screenshot upload with a wrong key is refused and stores nothing', async () => {
  const bucket = new FakeBucket();
  const env = makeEnv(bucket);
  const res = await uploadScreenshot(makeContext(post('/api/upload-screenshot', 'wrong', 'screenshot', png(), 'abc'), env));
  assert.equal(res.status, 401);
  assert.equal(bucket.objects.size, 0);
});

test('video upload with a wrong key is refused and stores nothing', async () => {
  const bucket = new FakeBucket();
  const env = makeEnv(bucket);
  const res = await uploadVideo(makeContext(post('/api/upload', 'wrong', 'video', webm(), 'abc'), env));
  assert.equal(res.status, 401);
  assert.equal(bucket.objects.size, 0);
});

test('a project key upload never overwrites an existing screenshot and records its project', async () => {
  const bucket = new FakeBucket();
  const env = makeEnv(bucket);
  const plain = await createApiKey(env, 'demo');
  await bucket.put('taken.png', 'original');
  const res = await uploadScreenshot(makeContext(post('/api/upload-screenshot', plain, 'screenshot', png(), 'taken'), env));
  const body = await res.json() as { id: string; url: string };
  assert.equal(res.status, 200);
  assert.notEqual(body.id, 'taken');
  assert.equal(bucket.objects.get('taken.png'), 'original');
  assert.equal(bucket.objects.get(`${body.id}.png`), 'png-bytes');
  assert.equal(JSON.parse(bucket.objects.get(`${body.id}.json`)!).source, 'demo');
});

test('the internal secret uploads a screenshot under the given id', async () => {
  const bucket = new FakeBucket();
  const env = makeEnv(bucket);
  const res = await uploadScreenshot(makeContext(post('/api/upload-screenshot', env.UPLOAD_SECRET, 'screenshot', png(), 'mine'), env));
  assert.equal(res.status, 200);
  assert.equal(bucket.objects.get('mine.png'), 'png-bytes');
});
