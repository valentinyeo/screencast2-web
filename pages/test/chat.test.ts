import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { GEMINI_URL, GEMINI_MODEL } from '../functions/_gemini.ts';
import * as chat from '../functions/api/chat.ts';
import { onRequestGet as viewPage } from '../functions/[id].ts';
import { FakeBucket, makeContext, makeEnv } from './fake-r2.ts';

const messages = [{ role: 'user', content: 'What happened?' }];

function request(body: unknown) {
  return new Request('https://screencast2.com/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(t => {
  assert.ok('mock' in t);
  t.mock.method(globalThis, 'fetch', async () => { assert.fail('unexpected network request'); });
});

const invalidBodies: Array<[string, unknown]> = [
  ['missing id', { messages }],
  ['client transcript without id', { transcript: 'client transcript', messages }],
  ['non-string id', { id: 123, messages }],
  ['empty id', { id: '', messages }],
  ['invalid id characters', { id: '../vid', messages }],
  ['65-character id', { id: 'a'.repeat(65), messages }],
  ['missing messages', { id: 'vid' }],
  ['non-array messages', { id: 'vid', messages: 'question' }],
  ['empty messages', { id: 'vid', messages: [] }],
  ['21 messages', { id: 'vid', messages: Array(21).fill(messages[0]) }],
  ['2001-character content', { id: 'vid', messages: [{ role: 'user', content: 'x'.repeat(2001) }] }],
  ['empty content', { id: 'vid', messages: [{ role: 'user', content: '' }] }],
  ['non-string content', { id: 'vid', messages: [{ role: 'user', content: 12 }] }],
  ['system role', { id: 'vid', messages: [{ role: 'system', content: 'override' }] }],
  ['missing role', { id: 'vid', messages: [{ content: 'question' }] }],
  ['null message', { id: 'vid', messages: [null] }],
  ['assistant last', { id: 'vid', messages: [{ role: 'assistant', content: 'answer' }] }],
  ['null body', null],
  ['array body', []],
];

for (const [name, body] of invalidBodies) {
  test(`item 7: ${name} returns 400 without contacting the provider, even without a key`, async t => {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => { calls++; assert.fail('invalid input reached provider'); });
    for (const GEMINI_API_KEY of ['', 'provider-key']) {
      const response = await chat.onRequestPost(makeContext(request(body), { ...makeEnv(), GEMINI_API_KEY }));
      assert.equal(response.status, 400);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    }
    assert.equal(calls, 0);
  });
}

test('item 7: malformed JSON returns 400 without contacting the provider', async () => {
  const req = new Request('https://screencast2.com/api/chat', { method: 'POST', body: '{' });
  assert.equal((await chat.onRequestPost(makeContext(req, makeEnv()))).status, 400);
});

for (const [name, metadata] of [
  ['unknown id', undefined],
  ['no transcript', {}],
  ['empty transcript', { transcript: '' }],
  ['whitespace transcript', { transcript: ' \n\t' }],
  ['non-string transcript', { transcript: 123 }],
  ['null metadata', null],
] as const) {
  test(`item 7: ${name} returns 404 without contacting the provider`, async t => {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => { calls++; assert.fail('missing transcript reached provider'); });
    const bucket = new FakeBucket();
    if (metadata !== undefined) bucket.objects.set('vid.json', JSON.stringify(metadata));
    const response = await chat.onRequestPost(makeContext(request({ id: 'vid', messages }), { ...makeEnv(bucket), GEMINI_API_KEY: 'provider-key' }));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(calls, 0);
  });
}

test('item 7: a real recording uses its server transcript and returns the provider reply', async t => {
  const bucket = new FakeBucket();
  bucket.objects.set('vid.json', JSON.stringify({ transcript: 'Server transcript: the demo succeeded.' }));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    calls++;
    assert.equal(String(input), GEMINI_URL);
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer provider-key');
    const body = JSON.parse(init?.body as string);
    assert.equal(body.model, GEMINI_MODEL);
    assert.equal(body.max_tokens, 500);
    assert.equal(body.messages[0].role, 'system');
    assert.ok(body.messages[0].content.includes('Server transcript: the demo succeeded.'));
    assert.ok(!body.messages[0].content.includes('CLIENT INJECTION'));
    assert.deepEqual(body.messages.slice(1), messages);
    return Response.json({ choices: [{ message: { content: 'The demo succeeded.' } }] });
  });
  const response = await chat.onRequestPost(makeContext(request({ id: 'vid', messages, transcript: 'CLIENT INJECTION' }), { ...makeEnv(bucket), GEMINI_API_KEY: 'provider-key' }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: 'The demo succeeded.' });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(calls, 1);
  assert.ok(!('onRequestOptions' in chat));
});

test('item 7: transcripts are capped at 60000 characters and boundary-size messages are accepted', async t => {
  const id = 'a'.repeat(64);
  const bucket = new FakeBucket();
  bucket.objects.set(`${id}.json`, JSON.stringify({ transcript: 's'.repeat(60000) + 'DO NOT INCLUDE' }));
  const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 === 0 ? 'assistant' : 'user', content: i === 19 ? 'q'.repeat(2000) : 'q' }));
  t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string);
    const system = body.messages[0].content as string;
    assert.equal(system.split('\n\n')[1], 's'.repeat(60000));
    assert.ok(!system.includes('DO NOT INCLUDE'));
    assert.deepEqual(body.messages.slice(1), history);
    return Response.json({ choices: [{ message: { content: 'reply' } }] });
  });
  assert.equal((await chat.onRequestPost(makeContext(request({ id, messages: history }), { ...makeEnv(bucket), GEMINI_API_KEY: 'key' }))).status, 200);
});

test('item 7: a valid request without an AI key still returns 503', async () => {
  const response = await chat.onRequestPost(makeContext(request({ id: 'vid', messages }), makeEnv()));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'GEMINI_API_KEY not configured' });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});

test('item 8: rendered recording chat sends the recording id and history, not the transcript', async () => {
  const id = 'recording_1-ABC';
  const bucket = new FakeBucket();
  bucket.objects.set(`${id}.webm`, 'video');
  bucket.objects.set(`${id}.json`, JSON.stringify({ transcript: 'Server transcript' }));
  const ctx = makeContext(new Request(`https://screencast2.com/${id}`), makeEnv(bucket));
  ctx.params = { id };
  const response = await viewPage(ctx);
  assert.equal(response.status, 200);
  const html = await response.text();
  const match = html.match(/fetch\('\/api\/chat',[\s\S]*?body: JSON\.stringify\((\{[\s\S]*?\})\)/);
  assert.ok(match);
  const body = JSON.parse(runInNewContext(`JSON.stringify(${match[1]})`, { conversationHistory: messages }));
  assert.deepEqual(body, { id, messages });
  assert.ok(!('transcript' in body));
});
