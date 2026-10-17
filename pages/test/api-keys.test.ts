import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { checkUploadAuth, createApiKey, revokeApiKey, validateApiKey } from '../functions/_api-keys.ts';
import { FakeBucket, makeEnv } from './fake-r2.ts';

const bearer = (token: string) => new Request('https://screencast2.com/api/upload', { headers: { Authorization: `Bearer ${token}` } });

test('a new project key is stored only as its SHA-256 hash', async () => {
  const bucket = new FakeBucket();
  const env = makeEnv(bucket);
  const plain = await createApiKey(env, 'demo');
  const stored = bucket.objects.get('_api-keys.json')!;
  assert.match(plain, /^sc2_live_[0-9a-f]{32}$/);
  assert.ok(!stored.includes(plain));
  const hash = createHash('sha256').update(plain).digest('hex');
  assert.equal(JSON.parse(stored).keys[hash].project, 'demo');
});

test('a project key is accepted until it is revoked', async () => {
  const env = makeEnv();
  const plain = await createApiKey(env, 'demo');
  assert.equal(await validateApiKey(env, plain), 'demo');
  assert.equal(await revokeApiKey(env, 'demo'), 1);
  assert.equal(await validateApiKey(env, plain), null);
});

test('a wrong or unprefixed key is refused', async () => {
  const env = makeEnv();
  await createApiKey(env, 'demo');
  assert.equal(await validateApiKey(env, 'sc2_live_' + '0'.repeat(32)), null);
  assert.equal(await validateApiKey(env, 'not-a-project-key'), null);
});

test('upload auth accepts the internal secret or a project key, nothing else', async () => {
  const env = makeEnv();
  const plain = await createApiKey(env, 'demo');
  assert.deepEqual(await checkUploadAuth(new Request('https://screencast2.com/'), env), { authorized: false });
  assert.deepEqual(await checkUploadAuth(bearer('wrong'), env), { authorized: false });
  assert.deepEqual(await checkUploadAuth(bearer(env.UPLOAD_SECRET), env), { authorized: true, internal: true });
  assert.deepEqual(await checkUploadAuth(bearer(plain), env), { authorized: true, project: 'demo' });
});

test('an empty internal secret never matches', async () => {
  const env = { ...makeEnv(), UPLOAD_SECRET: '' };
  assert.deepEqual(await checkUploadAuth(bearer(''), env), { authorized: false });
});
