import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { GEMINI_URL, GEMINI_MODEL, geminiChat } from '../functions/_gemini.ts';
import { onRequestPost as chat } from '../functions/api/chat.ts';
import { onRequestPost as process } from '../functions/api/process.ts';
import { FakeBucket, makeContext, makeEnv } from './fake-r2.ts';

beforeEach(t => {
  assert.ok('mock' in t);
  t.mock.method(globalThis, 'fetch', async () => { assert.fail('unexpected network request'); });
});

test('chat uses the direct Gemini endpoint, key and minimal thinking and returns the reply', async t => {
  const bucket = new FakeBucket();
  const transcript = 'The recording demonstrates a successful Google Gemini integration.';
  bucket.objects.set('vid.json', JSON.stringify({ transcript }));
  const env = { ...makeEnv(bucket), GEMINI_API_KEY: 'gemini-test-key' };
  const messages = [{ role: 'user', content: 'What does this demonstrate?' }];
  const fetch = t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), GEMINI_URL);
    assert.equal(init?.method, 'POST');
    assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
      authorization: `Bearer ${env.GEMINI_API_KEY}`,
      'content-type': 'application/json',
    });
    const body = JSON.parse(init?.body as string);
    assert.equal(body.model, 'gemini-3-flash-preview');
    assert.equal(body.reasoning_effort, 'minimal');
    assert.equal(body.max_tokens, 500);
    assert.ok(body.messages[0].content.includes(transcript));
    assert.deepEqual(body.messages.slice(1), messages);
    return Response.json({ choices: [{ message: { content: 'A successful Gemini integration.' } }] });
  });
  const response = await chat(makeContext(new Request('https://screencast2.com/api/chat', {
    method: 'POST',
    body: JSON.stringify({ id: 'vid', messages }),
  }), env));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: 'A successful Gemini integration.' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('processing an existing transcript writes Gemini title, summary, scenes and topics without another AI host', async t => {
  const bucket = new FakeBucket();
  const transcript = 'First we configure Google Gemini. Then we demonstrate the working integration.';
  const transcriptSegments = [
    { start: 0, end: 10, text: 'First we configure Google Gemini.' },
    { start: 10, end: 20, text: 'Then we demonstrate the working integration.' },
  ];
  const scenes = [{ title: 'Configure and demonstrate Gemini', summary: 'A working integration.', startTime: 0, endTime: 20 }];
  const topics = [{ label: 'Google Gemini', confidence: 0.95 }];
  const replies = ['Direct Gemini Integration', '<p>A working Gemini integration.</p>', JSON.stringify(scenes), JSON.stringify(topics)];
  const limits = [50, 300, 1000, 300];
  bucket.objects.set('vid.webm', 'video');
  bucket.objects.set('vid.json', JSON.stringify({ transcript, transcriptSegments }));
  const env = { ...makeEnv(bucket), GEMINI_API_KEY: 'processing-gemini-key' };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), GEMINI_URL);
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${env.GEMINI_API_KEY}`);
    const body = JSON.parse(init?.body as string);
    assert.equal(body.model, GEMINI_MODEL);
    assert.equal(body.reasoning_effort, 'minimal');
    assert.equal(body.max_tokens, limits[calls]);
    assert.equal(body.messages[1].content, calls < 2 ? transcript : calls === 2
      ? JSON.stringify(transcriptSegments)
      : 'Title: Direct Gemini Integration\nSummary: A working Gemini integration.\nTranscript excerpt: ' + transcript + '\n');
    assert.ok(calls < replies.length, 'unexpected provider call');
    return Response.json({ choices: [{ message: { content: replies[calls++] } }] });
  });
  const response = await process(makeContext(new Request('https://screencast2.com/api/process', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.UPLOAD_SECRET}` },
    body: JSON.stringify({ id: 'vid' }),
  }), env));
  assert.equal(response.status, 200);
  const result = await response.json() as { success: boolean; updates: Record<string, unknown> };
  assert.equal(result.success, true);
  assert.equal(result.updates.filename, replies[0]);
  assert.equal(result.updates.summary, replies[1]);
  const saved = JSON.parse(bucket.objects.get('vid.json')!);
  assert.equal(saved.filename, replies[0]);
  assert.equal(saved.summary, replies[1]);
  assert.equal(saved.transcript, transcript);
  assert.deepEqual(saved.scenes, [{ ...scenes[0], transcriptText: transcript }]);
  assert.deepEqual(saved.topics, [{ slug: 'google-gemini', ...topics[0] }]);
  assert.equal(calls, 4);
  assert.equal(env.AI.calls.length, 0);
});

for (const classifyOnly of [false, true]) {
  test(`screenshot processing preserves image data URLs with classifyOnly=${classifyOnly}`, async t => {
    const bucket = new FakeBucket();
    bucket.objects.set('shot.png', 'image bytes');
    const env = { ...makeEnv(bucket), GEMINI_API_KEY: 'screenshot-gemini-key' };
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(String(input), GEMINI_URL);
      assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${env.GEMINI_API_KEY}`);
      const body = JSON.parse(init?.body as string);
      assert.equal(body.model, GEMINI_MODEL);
      assert.equal(body.reasoning_effort, 'minimal');
      assert.equal(body.max_tokens, calls === 0 ? 200 : 300);
      if (calls === 0) {
        assert.deepEqual(body.messages[0].content[0], {
          type: 'image_url', image_url: { url: `data:image/png;base64,${btoa('image bytes')}` },
        });
      } else {
        assert.ok(body.messages[0].content.includes('Google Gemini'));
      }
      calls++;
      return Response.json({ choices: [{ message: { content: calls === 1
        ? JSON.stringify({ title: 'Google Gemini Integration Screenshot', description: 'A working integration.' })
        : '[]' } }] });
    });
    const response = await process(makeContext(new Request('https://screencast2.com/api/process', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.UPLOAD_SECRET}` },
      body: JSON.stringify({ id: 'shot', classifyOnly }),
    }), env));
    assert.equal(response.status, 200);
    const result = await response.json() as { success: boolean };
    assert.equal(result.success, true);
    const saved = JSON.parse(bucket.objects.get('shot.json')!);
    assert.equal(saved.filename, 'Google Gemini Integration Screenshot');
    assert.equal(saved.summary, '<p>A working integration.</p>');
    assert.equal(calls, 2);
  });
}

test('geminiChat supports omitted token limits and passes through provider errors', async t => {
  const messages = [{ role: 'user', content: 'Hello' }];
  const providerResponse = new Response('rate limited', { status: 429 });
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer key');
    assert.deepEqual(JSON.parse(init?.body as string), {
      model: 'gemini-3-flash-preview', reasoning_effort: 'minimal', messages,
    });
    return providerResponse;
  });
  assert.equal(await geminiChat('key', { messages }), providerResponse);
});
