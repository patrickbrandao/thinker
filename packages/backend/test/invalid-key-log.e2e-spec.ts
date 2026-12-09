/**
 * Requests refused with an invalid key (#769) and the instance settings that
 * govern them and the same-route retry (#764): the migration's tables, the
 * proxy filter feeding the aggregated log, and the superuser-only settings API.
 */
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { createTestApp, TEST_USER_ID } from './helpers';
import { API_KEY_PREFIX } from '../src/common/constants/api-key.constants';
import { InstanceSettingsModule } from '../src/instance-settings/instance-settings.module';
import { InvalidKeyLogService } from '../src/instance-settings/invalid-key-log.service';
import { InstanceSettingsService } from '../src/instance-settings/instance-settings.service';
import { RequestRecordingRetentionService } from '../src/database/request-recording-retention.service';

let app: INestApplication;
let ds: DataSource;

const UNKNOWN_KEY = `${API_KEY_PREFIX}unknown-key-for-invalid-log-0001`;
const ADMIN_KEY = 'test-api-key-001';

const api = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await createTestApp({ extraImports: [InstanceSettingsModule] });
  ds = app.get(DataSource);
});

afterAll(async () => {
  if (app) await app.close();
});

describe('invalid-key request log', () => {
  it('aggregates refused requests per origin and key, never storing the key', async () => {
    for (let i = 0; i < 3; i++) {
      await api()
        .post('/v1/chat/completions')
        .set('Authorization', `Bearer ${UNKNOWN_KEY}`)
        .send({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'ping' }] })
        .expect(401);
    }
    await api()
      .post('/v1/chat/completions')
      .send({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'ping' }] })
      .expect(401);

    await app.get(InvalidKeyLogService).flush();

    const rows: Array<Record<string, unknown>> = await ds.query(
      `SELECT * FROM invalid_key_requests ORDER BY error_code`,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ error_code: 'M001', key_kind: 'missing', request_count: 1 });
    expect(rows[1]).toMatchObject({ error_code: 'M005', key_kind: 'thinker', request_count: 3 });
    expect(JSON.stringify(rows)).not.toContain(UNKNOWN_KEY);
    // Nothing reaches the per-tenant request log.
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM agent_messages`);
    expect(n).toBe(0);
  });

  it('purges rows past their own retention in hours', async () => {
    await ds.query(
      `UPDATE invalid_key_requests SET last_seen_at = NOW() - INTERVAL '30 hours' WHERE error_code = 'M001'`,
    );
    // DatabaseModule (with the cron) is not part of the test app: build the
    // service on the app's own connection and settings.
    const retention = new RequestRecordingRetentionService(
      ds,
      app.get(ConfigService),
      {} as never,
      app.get(InstanceSettingsService),
    );
    await expect(retention.deleteExpiredInvalidKeyRequests()).resolves.toBe(1);
    const rows: Array<{ error_code: string }> = await ds.query(
      `SELECT error_code FROM invalid_key_requests`,
    );
    expect(rows.map((r) => r.error_code)).toEqual(['M005']);
  });
});

describe('instance settings API', () => {
  it('lets members read and only the superuser change the settings', async () => {
    const read = await api()
      .get('/api/v1/settings/instance')
      .set('x-api-key', ADMIN_KEY)
      .expect(200);
    expect(read.body.can_edit).toBe(false);
    expect(read.body.invalid_key.effective).toEqual({
      record: true,
      retention_hours: 24,
      max_rows_per_hour: 20,
    });

    await api()
      .patch('/api/v1/settings/instance/upstream-retry')
      .set('x-api-key', ADMIN_KEY)
      .send({ settings: { mode: 'always' } })
      .expect(403);

    await ds.query(
      `INSERT INTO user_profiles (user_id, is_instance_admin) VALUES ($1, true)
       ON CONFLICT (user_id) DO UPDATE SET is_instance_admin = true`,
      [TEST_USER_ID],
    );

    await api()
      .patch('/api/v1/settings/instance/upstream-retry')
      .set('x-api-key', ADMIN_KEY)
      .send({ settings: { retries: 9 } })
      .expect(400);

    const saved = await api()
      .patch('/api/v1/settings/instance/upstream-retry')
      .set('x-api-key', ADMIN_KEY)
      .send({ settings: { mode: 'always', statuses: [429, 503], max_wait_ms: 3000 } })
      .expect(200);
    expect(saved.body.upstream_retry.effective).toMatchObject({
      mode: 'always',
      statuses: [429, 503],
      max_wait_ms: 3000,
    });

    const off = await api()
      .patch('/api/v1/settings/instance/invalid-key')
      .set('x-api-key', ADMIN_KEY)
      .send({ settings: { record: false, retention_hours: 6 } })
      .expect(200);
    expect(off.body.invalid_key.effective).toMatchObject({ record: false, retention_hours: 6 });

    // Recording switched off: a new refusal adds nothing.
    await ds.query(`DELETE FROM invalid_key_requests`);
    await api()
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${UNKNOWN_KEY}`)
      .send({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'ping' }] })
      .expect(401);
    await app.get(InvalidKeyLogService).flush();
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM invalid_key_requests`);
    expect(n).toBe(0);

    const list = await api()
      .get('/api/v1/settings/instance/invalid-key-requests')
      .set('x-api-key', ADMIN_KEY)
      .expect(200);
    expect(list.body).toEqual({ rows: [], total_requests: 0 });

    const reset = await api()
      .patch('/api/v1/settings/instance/upstream-retry')
      .set('x-api-key', ADMIN_KEY)
      .send({ settings: null })
      .expect(200);
    expect(reset.body.upstream_retry.stored).toBeNull();
  });

  it('stores a connection retry mode override', async () => {
    await ds.query(
      `INSERT INTO tenant_providers (id, tenant_id, provider, auth_type, label, priority, api_key_encrypted, is_active)
       VALUES ('tp-retry', 'test-tenant-001', 'openai', 'api_key', 'Default', 0, 'x', true)`,
    );
    const res = await api()
      .patch('/api/v1/providers/connections/tp-retry/upstream-retry')
      .set('x-api-key', ADMIN_KEY)
      .send({ upstream_retry_mode: 'off' })
      .expect(200);
    expect(res.body).toEqual({ id: 'tp-retry', upstream_retry_mode: 'off' });
    await api()
      .patch('/api/v1/providers/connections/tp-retry/upstream-retry')
      .set('x-api-key', ADMIN_KEY)
      .send({ upstream_retry_mode: 'sometimes' })
      .expect(400);
  });
});
