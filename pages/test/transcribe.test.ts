import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { processMedia } from '../functions/api/process.ts';
import { FakeBucket, makeEnv } from './fake-r2.ts';

const pages = fileURLToPath(new URL('../', import.meta.url));

test('transcribes video with Workers AI and saves transcript segments', async () => {
  const bucket = new FakeBucket();
  const bytes = 'video bytes\0\u00ff'.repeat(8192);
  await bucket.put('abc12.mp4', bytes);
  await bucket.put('abc12.json', JSON.stringify({ date: '2026-01-01', filename: 'Recording one' }));
  const env = makeEnv(bucket);

  const result = await processMedia(env, 'abc12');

  assert.equal(result.success, true);
  assert.equal(env.AI.calls.length, 1);
  assert.deepEqual(env.AI.calls[0], {
    model: '@cf/openai/whisper-large-v3-turbo',
    input: { audio: Buffer.from(bytes).toString('base64') },
  });
  const segments = [
    { start: 0, end: 1.5, text: ' hello world' },
    { start: 1.5, end: 3, text: ' from the test' },
  ];
  assert.equal(result.updates?.transcript, ' hello world from the test');
  assert.deepEqual(result.updates?.transcriptSegments, segments);
  const saved = JSON.parse(bucket.objects.get('abc12.json')!);
  assert.equal(saved.transcript, ' hello world from the test');
  assert.deepEqual(saved.transcriptSegments, segments);
  assert.equal(saved.date, '2026-01-01');
  assert.equal(saved.filename, 'Recording one');
});

test('production functions and Wrangler contain no Groq references', () => {
  function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? files(path) : [path];
    });
  }

  const paths = [...files(join(pages, 'functions')), join(pages, 'wrangler.toml')];
  const matches = paths.filter((path) => /groq/i.test(readFileSync(path, 'utf8')));
  assert.deepEqual(matches, []);
});
