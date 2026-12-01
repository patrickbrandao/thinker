import assert from 'node:assert/strict';
import { test } from 'node:test';

const baseUrl = process.env.THINKER_BASE_URL;

if (!baseUrl) {
  throw new Error('THINKER_BASE_URL is required');
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let responseBody;
  try {
    responseBody = JSON.parse(text);
  } catch {
    assert.fail(`${path} returned non-JSON response: ${text}`);
  }
  return { status: response.status, body: responseBody, headers: response.headers, text };
}

test('POST /v1/systemone is mounted and requires authentication', async () => {
  const result = await request('/v1/systemone', {
    method: 'POST',
    body: {
      model: 'jev-latest',
      state: 'I was charged twice for my subscription.',
      questions: { billing: { type: 'noul', instructions: 'Is this about billing?' } },
    },
  });
  assert.equal(result.status, 401);
  assert.ok(result.headers.get('x-typesafe-request-id'));
});

test('POST /typesafe/v1/systemone and GET /typesafe/v1/models are mounted and require authentication', async () => {
  const s1 = await request('/typesafe/v1/systemone', {
    method: 'POST',
    body: {
      model: 'jev-latest',
      state: 'hello',
      questions: { q: { type: 'noul', instructions: 'Is greeting?' } },
    },
  });
  assert.equal(s1.status, 401);
  assert.ok(s1.headers.get('x-typesafe-request-id'));

  const models = await request('/typesafe/v1/models');
  assert.equal(models.status, 401);
});

test('POST /v1/decisions and POST /v1/evaluate are mounted and require authentication', async () => {
  const dec = await request('/v1/decisions', {
    method: 'POST',
    body: {
      model: 'gpt-6-luna',
      input: 'hello',
      questions: [{ type: 'predicate', name: 'greeting', instructions: 'Is greeting?' }],
    },
  });
  assert.equal(dec.status, 401);

  const ev = await request('/v1/evaluate', {
    method: 'POST',
    body: {
      model: 'jev-latest',
      state: 'hello',
      questions: { greeting: { type: 'boolean', instructions: 'Is greeting?' } },
    },
  });
  assert.equal(ev.status, 401);
});
