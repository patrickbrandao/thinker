/**
 * Browser login of a harness (`routing/client-login/`): the device code of
 * Claude Code, the PKCE redirect of Codex, the settings a session receives and
 * how a login ends.
 */
import { createHash } from 'crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createProxyPathAliasMiddleware } from '../src/common/middleware/proxy-path-aliases';
import { createTestApp, TEST_API_KEY, TEST_OTLP_KEY } from './helpers';

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const AGENT = 'test-agent';

let app: INestApplication;
const api = () => request(app.getHttpServer());
const form = (path: string, body: Record<string, string>) =>
  api().post(path).set(person).type('form').send(body);
const token = (body: Record<string, string>) => form('/connect/oauth/token', body);
/** A signed-in person, as the test guard fakes one. */
const person = { 'x-api-key': TEST_API_KEY };
const decide = (body: Record<string, unknown>) =>
  api().post('/api/v1/harness-login/device').set(person).send(body);
const settings = (key: string, headers: Record<string, string> = {}) =>
  api()
    .get('/claude-code/managed/settings')
    .set({ authorization: `Bearer ${key}`, ...headers });

async function startDevice() {
  const res = await form('/connect/oauth/device_authorization', { surface: 'claude_code' });
  expect(res.status).toBe(200);
  return res.body as { device_code: string; user_code: string; verification_uri_complete: string };
}

beforeAll(async () => {
  app = await createTestApp({
    configureApp: (instance) => instance.use(createProxyPathAliasMiddleware()),
  });
}, 60_000);
afterAll(async () => app?.close());

describe('device login', () => {
  it('is announced under the Claude Code base URL', async () => {
    const res = await api().get('/claude-code/.well-known/oauth-authorization-server').expect(200);
    const origin = new URL(res.body.issuer).origin;
    for (const key of ['device_authorization_endpoint', 'token_endpoint', 'revocation_endpoint']) {
      expect(new URL(res.body[key]).origin).toBe(origin);
    }
  });

  it('hands one key of the chosen harness over, once', async () => {
    const device = await startDevice();
    expect(device.verification_uri_complete).toContain(`/connect?user_code=${device.user_code}`);
    const poll = { grant_type: DEVICE_GRANT, device_code: device.device_code };
    expect((await token(poll).expect(400)).body.error).toBe('authorization_pending');

    const shown = await api()
      .get('/api/v1/harness-login/device')
      .set(person)
      .query({ user_code: device.user_code.toLowerCase().replace('-', '') })
      .expect(200);
    expect(shown.body).toEqual({ client: 'Claude Code' });
    await decide({ user_code: device.user_code, agent: 'nope', approve: true }).expect(404);
    await decide({ user_code: device.user_code, agent: AGENT, approve: true }).expect(201);
    await decide({ user_code: device.user_code, agent: AGENT, approve: true }).expect(404);

    const granted = await token(poll).expect(200);
    expect(granted.body).toMatchObject({ token_type: 'Bearer', expires_in: 90 * 86_400 });
    expect((await token(poll).expect(400)).body.error).toBe('expired_token');

    const key = granted.body.access_token as string;
    await api().get('/claude-code/v1/models').set('authorization', `Bearer ${key}`).expect(200);
    await api().post('/claude-code/v1/metrics').set('authorization', `Bearer ${key}`).expect(200);

    // The server-side revoke ends this key, and never one a login did not make.
    await form('/connect/oauth/revoke', { token: key }).expect(200);
    const refused = await api()
      .post('/claude-code/v1/messages')
      .set('authorization', `Bearer ${key}`)
      .send({
        model: 'auto',
        stream: true,
        max_tokens: 5,
        messages: [{ role: 'user', content: 'x' }],
      });
    expect(refused.status).toBe(401);
    expect(refused.headers['x-should-retry']).toBe('false');
    await form('/connect/oauth/revoke', { token: TEST_OTLP_KEY }).expect(200);
    await settings(TEST_OTLP_KEY).expect(200);
  });

  it('tells a denied login apart', async () => {
    const device = await startDevice();
    await decide({ user_code: device.user_code, approve: false }).expect(201);
    const res = await token({ grant_type: DEVICE_GRANT, device_code: device.device_code });
    expect([res.status, res.body.error]).toEqual([400, 'access_denied']);
  });

  it('is approved by a person, not by an API key', async () => {
    const device = await startDevice();
    await decide({ user_code: device.user_code, agent: AGENT, approve: true })
      .set('x-test-auth-method', 'api_key')
      .expect(403);
  });
});

describe('PKCE login', () => {
  const verifier = 'v'.repeat(64);
  const redirect_uri = 'http://127.0.0.1:1455/callback';
  const authorize = (over: Record<string, string> = {}) =>
    api()
      .post('/api/v1/harness-login/authorize')
      .set(person)
      .send({
        client_id: 'codex',
        agent: AGENT,
        redirect_uri,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        ...over,
      });
  const exchange = (code: string, over: Record<string, string> = {}) =>
    token({
      grant_type: 'authorization_code',
      client_id: 'codex',
      code,
      code_verifier: verifier,
      redirect_uri,
      ...over,
    });

  it('trades the code for a key only with its verifier and redirect', async () => {
    const { code } = (await authorize().expect(201)).body;
    expect((await exchange(code, { code_verifier: 'w'.repeat(64) })).body.error).toBe(
      'invalid_grant',
    );
    await exchange(code, { redirect_uri: 'http://127.0.0.1:1/callback' }).expect(400);
    const granted = await exchange(code).expect(200);
    expect(granted.body.access_token).toMatch(/^thk_/);
    await exchange(code).expect(400);
  });

  it('sends a code to this machine only', async () => {
    await authorize({ redirect_uri: 'https://evil.example/callback' }).expect(400);
    await authorize({ redirect_uri: 'http://127.0.0.1.evil.example/callback' }).expect(400);
  });
});

describe('Claude Code settings', () => {
  const path = `/api/v1/routing/${AGENT}/claude-code-settings`;

  it('deliver what the harness sets, with a checksum', async () => {
    await api()
      .patch(path)
      .set(person)
      .send({ settings: { permissions: { deny: ['WebFetch'] } } })
      .expect(200);
    const first = await settings(TEST_OTLP_KEY).expect(200);
    expect(first.body.settings).toMatchObject({
      model: 'auto',
      permissions: { deny: ['WebFetch'] },
    });
    expect(first.headers.etag).toBe(`"${first.body.checksum}"`);
    await settings(TEST_OTLP_KEY, { 'if-none-match': first.headers.etag }).expect(304);

    await api().patch(path).set(person).send({ settings: null }).expect(200);
    const cleared = await settings(TEST_OTLP_KEY).expect(200);
    expect(cleared.body.settings).not.toHaveProperty('permissions');
    await settings('thk_wrong').expect(401);
  });
});
