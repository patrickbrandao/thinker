/**
 * End-to-end test validating:
 * 1. Routing DISABLED → resolve returns null model (OpenClaw falls back to Gemini)
 * 2. Routing ENABLED  → resolve always answers with the Default tier (ADR 0018)
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  createTestApp,
  TEST_AGENT_ID,
  TEST_API_KEY,
  TEST_OTLP_KEY,
  TEST_TENANT_ID,
} from './helpers';
import { PricingSyncService } from '../src/database/pricing-sync.service';
import { ModelPricingCacheService } from '../src/model-prices/model-pricing-cache.service';
import { RoutingCacheService } from '../src/routing/routing-core/routing-cache.service';
import { ModelDiscoveryService } from '../src/model-discovery/model-discovery.service';

let app: INestApplication;

/**
 * Model routing is user-controlled now (no auto-assign service): pin an
 * override route on the Default tier the way the dashboard would, then flush the
 * routing caches so resolve() sees the new rows.
 */
async function setTierOverrides(
  ds: DataSource,
  overrides: Record<string, { provider: string; model: string }>,
): Promise<void> {
  for (const [tier, route] of Object.entries(overrides)) {
    await ds.query(
      `INSERT INTO tier_assignments (id, agent_id, tier, override_route, updated_at)
       VALUES ($1,$2,$3,$4::jsonb, now())
       ON CONFLICT (agent_id, tier) DO UPDATE SET override_route = EXCLUDED.override_route`,
      [
        `tier-${tier}-${TEST_AGENT_ID}`,
        TEST_AGENT_ID,
        tier,
        JSON.stringify({ ...route, authType: 'api_key' }),
      ],
    );
  }
  const cache = app.get(RoutingCacheService);
  cache.invalidateAgent(TEST_AGENT_ID);
  cache.invalidateTenant(TEST_TENANT_ID);
}

beforeAll(async () => {
  app = await createTestApp();

  // Populate PricingSyncService cache with test models (use prefixed keys
  // so ModelPricingCacheService.inferProvider() resolves the correct provider name)
  const pricingSync = app.get(PricingSyncService);
  const orCache = pricingSync.getAll() as Map<string, { input: number; output: number; contextWindow?: number }>;
  orCache.set('openai/gpt-4o-mini', {
    input: 0.00000015,
    output: 0.0000006,
    contextWindow: 128000,
  });
  orCache.set('anthropic/claude-opus-4-6', {
    input: 0.000015,
    output: 0.000075,
    contextWindow: 200000,
  });
  orCache.set('anthropic/claude-sonnet-4', {
    input: 0.000003,
    output: 0.000015,
    contextWindow: 200000,
  });

  // Reload pricing cache from OpenRouter cache + manual pricing
  await app.get(ModelPricingCacheService).reload();
}, 30000);

afterAll(async () => {
  await app.close();
});

const api = () => request(app.getHttpServer());
const auth = (r: request.Test) => r.set('x-api-key', TEST_API_KEY);
const bearer = (r: request.Test) =>
  r.set('Authorization', `Bearer ${TEST_OTLP_KEY}`);

describe('Routing disabled → null model (OpenClaw uses Gemini default)', () => {
  it('resolve returns null model/provider when no providers connected', async () => {
    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({ messages: [{ role: 'user', content: 'hello' }] })
      .expect(200);

    expect(res.body.route).toBeNull();
    expect(res.body.tier).toBe('default');
    expect(res.body.reason).toBe('default');
  });

  it('resolve returns null for long, complex-looking queries too when disabled', async () => {
    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({
        messages: [
          {
            role: 'user',
            content:
              'Write a distributed microservice architecture with Kubernetes, implement authentication middleware with OAuth2, and deploy with a CI/CD pipeline',
          },
        ],
      })
      .expect(200);

    expect(res.body.tier).toBe('default');
    expect(res.body.route).toBeNull();
  });
});

describe('Routing enabled → resolve always answers with the Default tier', () => {
  beforeAll(async () => {
    await auth(api().post('/api/v1/routing/test-agent/providers'))
      .send({ provider: 'openai' })
      .expect(201);
    await auth(api().post('/api/v1/routing/test-agent/providers'))
      .send({ provider: 'anthropic' })
      .expect(201);

    // Seed discovered models on provider records so tier auto-assign can pick them
    const ds = app.get(DataSource);

    const openaiModels = JSON.stringify([
      {
        id: 'gpt-4o-mini',
        displayName: 'gpt-4o-mini',
        provider: 'openai',
        contextWindow: 128000,
        inputPricePerToken: 0.00000015,
        outputPricePerToken: 0.0000006,
        capabilityReasoning: false,
        capabilityCode: true,
        qualityScore: 2,
      },
    ]);
    const anthropicModels = JSON.stringify([
      {
        id: 'claude-opus-4-6',
        displayName: 'claude-opus-4-6',
        provider: 'anthropic',
        contextWindow: 200000,
        inputPricePerToken: 0.000015,
        outputPricePerToken: 0.000075,
        capabilityReasoning: true,
        capabilityCode: true,
        qualityScore: 5,
      },
      {
        id: 'claude-sonnet-4',
        displayName: 'claude-sonnet-4',
        provider: 'anthropic',
        contextWindow: 200000,
        inputPricePerToken: 0.000003,
        outputPricePerToken: 0.000015,
        capabilityReasoning: false,
        capabilityCode: true,
        qualityScore: 4,
      },
    ]);
    await ds.query(
      `UPDATE tenant_providers SET cached_models = $1 WHERE tenant_id = $2 AND provider = $3`,
      [openaiModels, TEST_TENANT_ID, 'openai'],
    );
    await ds.query(
      `UPDATE tenant_providers SET cached_models = $1 WHERE tenant_id = $2 AND provider = $3`,
      [anthropicModels, TEST_TENANT_ID, 'anthropic'],
    );

    // Drop the discovery cache so the seeded cached_models is visible, then pin
    // the Default tier route.
    app.get(ModelDiscoveryService).invalidate(TEST_AGENT_ID);
    await setTierOverrides(ds, {
      default: { provider: 'anthropic', model: 'claude-sonnet-4' },
    });
  });

  it('routes a short greeting to the Default tier model', async () => {
    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({ messages: [{ role: 'user', content: 'hi' }] })
      .expect(200);

    expect(res.body.tier).toBe('default');
    expect(res.body.reason).toBe('default');
    expect(res.body.route.model).toBe('claude-sonnet-4');
    expect(res.body.route.provider.toLowerCase()).toContain('anthropic');
  });

  it('routes a reasoning-style request to the same Default tier model', async () => {
    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({
        messages: [
          {
            role: 'user',
            content:
              'Prove by induction that the sum of first n naturals equals n(n+1)/2, then derive the closed form',
          },
        ],
      })
      .expect(200);

    expect(res.body.tier).toBe('default');
    expect(res.body.route.model).toBe('claude-sonnet-4');
  });

  it('still accepts the legacy scoring fields and ignores them', async () => {
    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({
        messages: [{ role: 'user', content: 'Search the web for recent news about cats.' }],
        tools: [{ name: 'web_search' }],
        tool_choice: 'auto',
        max_tokens: 64,
        recentTiers: ['reasoning', 'reasoning'],
        specificity: 'coding',
      })
      .expect(200);

    expect(res.body.tier).toBe('default');
    expect(res.body.reason).toBe('default');
    expect(res.body.route.model).toBe('claude-sonnet-4');
  });
});

describe('Harness keys cannot write connections', () => {
  it('has no subscription-providers route: a harness key cannot replace a subscription token', async () => {
    await bearer(api().post('/api/v1/routing/subscription-providers'))
      .send({ providers: [{ provider: 'anthropic', token: 'not-a-real-token' }] })
      .expect(404);

    const providers = await auth(api().get('/api/v1/routing/test-agent/providers'))
      .expect(200);
    const anthropic = providers.body.find(
      (p: { provider: string; auth_type: string }) =>
        p.provider === 'anthropic' && p.auth_type === 'subscription',
    );
    expect(anthropic).toBeUndefined();
  });
});

describe('Persisted unsupported subscriptions are cleaned up on read', () => {
  beforeAll(async () => {
    // Deactivating a provider that a pinned route still uses is a 409
    // ("Update routing first"), so clear the routes before deactivate-all.
    await auth(api().post('/api/v1/routing/test-agent/tiers/reset-all')).expect(201);
  });

  it('deactivates a stale unsupported subscription when loading providers', async () => {
    await auth(api().post('/api/v1/routing/test-agent/providers/deactivate-all'))
      .expect(201);

    const ds = app.get(DataSource);
    const now = new Date().toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);

    await ds.query(
      `DELETE FROM tenant_providers WHERE agent_id = $1 AND provider = $2 AND auth_type = $3`,
      [TEST_AGENT_ID, 'deepseek', 'subscription'],
    );
    await ds.query(
      `INSERT INTO tenant_providers (id, tenant_id, agent_id, provider, api_key_encrypted, key_prefix, auth_type, is_active, connected_at, updated_at)
           VALUES ($1, $2, $3, $4, NULL, NULL, $5, true, $6, $7)`,
      ['stale-deepseek-sub', TEST_TENANT_ID, TEST_AGENT_ID, 'deepseek', 'subscription', now, now],
    );

    const providers = await auth(api().get('/api/v1/routing/test-agent/providers'))
      .expect(200);
    const deepseek = providers.body.find(
      (p: { provider: string; auth_type: string }) =>
        p.provider === 'deepseek' && p.auth_type === 'subscription',
    );
    expect(deepseek).toBeUndefined();

    const rows = await ds.query(
      `SELECT is_active FROM tenant_providers WHERE id = $1`,
      ['stale-deepseek-sub'],
    );
    const isActive = rows[0]?.is_active === true || rows[0]?.is_active === 1;
    expect(isActive).toBe(false);
  });
});

describe('Routing disabled after deactivation → falls back to null', () => {
  it('deactivating all providers removes model assignments', async () => {
    await auth(api().post('/api/v1/routing/test-agent/providers/deactivate-all'))
      .expect(201);

    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({ messages: [{ role: 'user', content: 'hello' }] })
      .expect(200);

    expect(res.body.route).toBeNull();
    expect(res.body.tier).toBe('default');
  });

  it('re-enabling providers restores model routing', async () => {
    await auth(api().post('/api/v1/routing/test-agent/providers'))
      .send({ provider: 'openai' })
      .expect(201);

    // Re-seed cached_models on the re-activated provider
    const ds = app.get(DataSource);
    const openaiModels = JSON.stringify([
      {
        id: 'gpt-4o-mini',
        displayName: 'gpt-4o-mini',
        provider: 'openai',
        contextWindow: 128000,
        inputPricePerToken: 0.00000015,
        outputPricePerToken: 0.0000006,
        capabilityReasoning: false,
        capabilityCode: true,
        qualityScore: 2,
      },
    ]);
    await ds.query(
      `UPDATE tenant_providers SET cached_models = $1 WHERE tenant_id = $2 AND provider = $3`,
      [openaiModels, TEST_TENANT_ID, 'openai'],
    );

    // The reset-all in the subscription describe cleared the pinned routes —
    // re-pin the Default tier the way the user would after reconnecting.
    // Invalidate discovery first so the re-seeded cached_models is picked up.
    app.get(ModelDiscoveryService).invalidate(TEST_AGENT_ID);
    await setTierOverrides(ds, { default: { provider: 'openai', model: 'gpt-4o-mini' } });

    const res = await bearer(api().post('/api/v1/routing/resolve'))
      .send({ messages: [{ role: 'user', content: 'hi' }] })
      .expect(200);

    expect(res.body.route).not.toBeNull();
    expect(res.body.tier).toBe('default');
  });
});

describe('RemoveComplexityAndSpecificityRouting migration (ADR 0018)', () => {
  it('dropped the task-category table and the per-agent complexity flag', async () => {
    const ds = app.get(DataSource);
    const [{ table }] = await ds.query(
      `SELECT to_regclass('public.specificity_assignments') AS "table"`,
    );
    expect(table).toBeNull();
    const columns: Array<{ name: string }> = await ds.query(
      `SELECT table_name || '.' || column_name AS name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND (column_name = 'complexity_routing_enabled' OR column_name LIKE 'specificity%')`,
    );
    expect(columns).toEqual([]);
  });
});
