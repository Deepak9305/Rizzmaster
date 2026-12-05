import test, { before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../server/api/ai.js';

const originalEnv = { ...process.env };
const requests = [];
let requestId = 0;
let nextReply = 'A useful reply';
let failProvider = false;

before(() => {
  mock.method(globalThis, 'fetch', async (input, options) => {
    const req = new Request(input, options);
    requests.push({ url: req.url, authorization: req.headers.get('authorization'), body: await req.json() });
    if (failProvider) return Response.json({ error: { code: 429, message: 'Rate limited' } }, { status: 429 });
    return Response.json({
      id: 'test-id', created: 1, model: 'deepseek/deepseek-v4-flash-0731',
      object: 'chat.completion', system_fingerprint: null,
      choices: [{ index: 0, message: { role: 'assistant', content: nextReply }, finish_reason: 'stop' }],
    });
  });
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  process.env.OPENROUTER_MODEL = 'stale-previous-model';
});

after(() => {
  mock.restoreAll();
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
});

async function generate(body) {
  let status;
  let payload;
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer unauthenticated', 'x-forwarded-for': `openrouter-test-${++requestId}` },
    body: { model: 'deepseek/deepseek-v4-flash-0731', temperature: 0.9, ...body },
  }, {
    status(value) { status = value; return this; },
    setHeader() {},
    send(value) { payload = JSON.parse(value); },
  });
  return { status, payload };
}

test('generation uses the pinned Cohere route with reasoning disabled and no fallback', async () => {
  for (const max_tokens of [400, 600, 650, 900, 1000]) {
    const result = await generate({ messages: [{ role: 'user', content: 'Write a short reply.' }], max_tokens });
    assert.deepEqual(result, { status: 200, payload: { content: 'A useful reply' } });
    const upstream = requests.at(-1);
    assert.equal(upstream.url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(upstream.authorization, 'Bearer test-openrouter-key');
    assert.equal(upstream.body.model, 'deepseek/deepseek-v4-flash-0731');
    assert.equal(upstream.body.max_tokens, max_tokens);
    assert.deepEqual(upstream.body.provider, { only: ['cohere/fp8'], allow_fallbacks: false, require_parameters: true });
    assert.deepEqual(upstream.body.reasoning, { effort: 'none' });
    assert.equal(upstream.body.stream, false);
    assert.equal(upstream.body.response_format, undefined);
  }
});

test('legacy Android model IDs still work', async () => {
  for (const model of ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'z-ai/glm-5.3-flash']) {
    const result = await generate({ model, temperature: 1.3, messages: [{ role: 'user', content: 'Hello' }] });
    assert.equal(result.status, 200);
    assert.equal(requests.at(-1).body.model, 'deepseek/deepseek-v4-flash-0731');
    assert.equal(requests.at(-1).body.temperature, 1.3);
    assert.equal(requests.at(-1).body.max_tokens, 400);
  }
});

test('Gemini reads screenshots and only the extracted text is passed to DeepSeek', async () => {
  const originalFetch = globalThis.fetch;
  let analysisCalls = 0;
  const analysis = mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).includes('generativelanguage.googleapis.com')) return originalFetch(url, options);
    analysisCalls += 1;
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'A conversation about coffee.' }] } }] });
  });
  process.env.GEMINI_API_KEY = 'test';
  try {
    const result = await generate({ max_tokens: 1000, messages: [{ role: 'user', content: [
      { type: 'text', text: 'Help me reply' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,dGVzdA==' } },
    ] }] });
    assert.equal(result.status, 200);
    assert.equal(analysisCalls, 1);
    const upstream = requests.at(-1).body;
    assert.equal(upstream.model, 'deepseek/deepseek-v4-flash-0731');
    assert.deepEqual(upstream.reasoning, { effort: 'none' });
    assert.match(upstream.messages[0].content, /conversation about coffee/);
    assert.doesNotMatch(JSON.stringify(upstream), /data:image/);
  } finally { analysis.mock.restore(); }
});

test('requested JSON is returned as text for existing clients and invalid JSON fails', async () => {
  const input = { response_format: 'json_object', messages: [{ role: 'user', content: 'Return JSON.' }] };
  nextReply = '{"bio":"A useful bio"}';
  try {
    assert.deepEqual(await generate(input), { status: 200, payload: { content: nextReply } });
    assert.deepEqual(requests.at(-1).body.response_format, { type: 'json_object' });
    nextReply = 'Unstructured reply';
    const result = await generate(input);
    assert.equal(result.status, 502);
    assert.match(result.payload.error, /invalid JSON/);
  } finally {
    nextReply = 'A useful reply';
  }
});

test('provider errors follow the existing failure path without a second request', async () => {
  const count = requests.length;
  failProvider = true;
  try {
    const result = await generate({ messages: [{ role: 'user', content: 'Hello' }] });
    assert.equal(result.status, 502);
    assert.match(result.payload.error, /temporarily unavailable/);
    assert.equal(requests.length, count + 1);
  } finally { failProvider = false; }
});

test('missing OpenRouter credentials fail before any provider request', async () => {
  const count = requests.length;
  delete process.env.OPENROUTER_API_KEY;
  try {
    const result = await generate({ messages: [{ role: 'user', content: 'Hello' }] });
    assert.equal(result.status, 502);
    assert.match(result.payload.error, /OpenRouter API key is not configured/);
    assert.equal(requests.length, count);
  } finally { process.env.OPENROUTER_API_KEY = 'test-openrouter-key'; }
});
