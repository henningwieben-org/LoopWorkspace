import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, validateEstimate } from './server.mjs';

const token = 'test-token-that-is-at-least-32-characters';
const valid = { canEstimate: true, summary: 'Rice with vegetables.', carbsGrams: 45,
  lowerGrams: 30, upperGrams: 70, assumptions: ['Portion size is uncertain.'] };
// Test transport only: the AI provider is mocked; no food photo or paid API request is sent.
const input = { imageBase64: Buffer.from([255, 216, 1, 2, 255, 217]).toString('base64'), notes: 'One plate.' };
const response = value => new Response(JSON.stringify({ status: 'completed', output: [
  { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] },
] }), { status: 200 });

async function serve(t, options = {}) {
  const server = createServer({ apiKey: 'fake-key', accessToken: token,
    fetchImpl: async () => response(valid), ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return async (body = input, headers = {}, method = 'POST') => fetch(
    `http://127.0.0.1:${server.address().port}/estimate`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });
}

test('rejects invalid ranges, numeric strings, nonfinite values, extra actions and over-limit results', () => {
  for (const change of [ { carbsGrams: -1 }, { carbsGrams: '45' }, { carbsGrams: Infinity },
    { lowerGrams: 50 }, { upperGrams: 251 }, { upperGrams: 40 }, { canEstimate: false },
    { insulinUnits: 3 }, { summary: '' }, { assumptions: [5] } ]) {
    assert.throws(() => validateEstimate({ ...valid, ...change }));
  }
  assert.deepEqual(validateEstimate(valid), valid);
  assert.equal(validateEstimate({ ...valid, canEstimate: false, carbsGrams: 0, lowerGrams: 0, upperGrams: 0 }).canEstimate, false);
});

test('auth, method and invalid image requests never reach AI', async t => {
  let calls = 0;
  const request = await serve(t, { fetchImpl: () => { calls++; throw Error('Must not call'); } });
  assert.equal((await request(input, { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await request(input, {}, 'GET')).status, 405);
  for (const body of [ { ...input, imageBase64: 'abcd' }, { ...input, imageBase64: '!!!!' },
    { ...input, notes: 'a'.repeat(2001) }, { ...input, insulinUnits: 4 } ]) {
    assert.equal((await request(body)).status, 400);
  }
  assert.equal(calls, 0);
});

test('valid estimate uses image input, strict schema and store:false; returns only validated draft', async t => {
  const request = await serve(t, { fetchImpl: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization, 'Bearer fake-key');
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.equal(body.input[0].content[1].image_url, `data:image/jpeg;base64,${input.imageBase64}`);
    return response(valid);
  } });
  const result = await request();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await result.json(), valid);
});

test('refusal, truncated, malformed, invalid and failed upstream outputs fail closed', async t => {
  for (const upstream of [
    () => new Response('private upstream details', { status: 500 }),
    () => new Response(JSON.stringify({ status: 'incomplete', output: [] })),
    () => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] })),
    () => new Response(JSON.stringify({ status: 'completed', output: [] })),
    () => response({ ...valid, carbsGrams: 500 }),
    () => { throw Error('sensitive upstream message'); },
  ]) {
    const request = await serve(t, { fetchImpl: async () => upstream() });
    const result = await request();
    assert.ok([422, 502].includes(result.status));
    const body = await result.text();
    assert.ok(!body.includes('sensitive') && !body.includes('private upstream'));
    assert.equal(JSON.parse(body).carbsGrams, undefined);
  }
});

test('caps hourly attempts and resets after an hour', async t => {
  let time = 0;
  const request = await serve(t, { requestsPerHour: 1, now: () => time });
  assert.equal((await request()).status, 200);
  assert.equal((await request()).status, 429);
  time = 3_600_000;
  assert.equal((await request()).status, 200);
});

test('oversized payloads are rejected before AI', async t => {
  let calls = 0;
  const request = await serve(t, { fetchImpl: () => { calls++; throw Error('Must not call'); } });
  const result = await request({ ...input, imageBase64: 'a'.repeat(1_400_001) });
  assert.equal(result.status, 413);
  assert.equal(calls, 0);
});

test('service requires strong private access token', () => {
  assert.throws(() => createServer({ apiKey: 'fake', accessToken: 'short' }));
  assert.throws(() => createServer({ accessToken: token }));
});
