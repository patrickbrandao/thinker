import { currentOutboundScope, runWithOutboundScope } from '../../common/outbound/outbound-proxy';
import { currentProviderUrls } from '../../routing/provider-urls/provider-url-scope';
import { QuotaSnapshotService } from '../quota-snapshot.service';
import {
  QuotaPollerService,
  quotaPollIntervalMs,
  quotaPollingEnabled,
  readingShowsQuota,
} from './quota-poller.service';
import type { QuotaPollAdapter, QuotaPollResult } from './quota-poll.types';

jest.mock('../../common/utils/crypto.util', () => ({
  decryptWithAny: (value: string) => ({ plaintext: value.replace(/^enc:/, '') }),
  getDecryptionSecrets: () => ['secret'],
}));

const fetchProviderUrl = jest.fn();
jest.mock('../../routing/provider-urls/provider-url-scope', () => ({
  ...jest.requireActual('../../routing/provider-urls/provider-url-scope'),
  fetchProviderUrl: (...args: unknown[]) => fetchProviderUrl(...args),
}));

function row(extra: Record<string, unknown> = {}) {
  return {
    id: 'conn-1',
    tenant_id: 'tenant-1',
    provider: 'deepseek',
    auth_type: 'api_key',
    label: 'Default',
    region: null,
    base_url: null,
    url_overrides: null,
    allow_private_destination: null,
    api_key_encrypted: 'enc:sk-test',
    is_active: true,
    ...extra,
  };
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe('QuotaPollerService', () => {
  const env = { ...process.env };
  let snapshotRepo: { upsert: jest.Mock; findOne: jest.Mock; find: jest.Mock };
  let providerRepo: { findOne: jest.Mock };
  let snapshots: QuotaSnapshotService;
  let fallback: { clearConnectionCooldowns: jest.Mock };
  let poller: QuotaPollerService;

  function build() {
    poller = new QuotaPollerService(providerRepo as never, snapshots, {
      get: () => fallback,
    } as never);
  }

  function useAdapter(adapter: Partial<QuotaPollAdapter>) {
    (poller as unknown as { adapters: QuotaPollAdapter[] }).adapters = [
      {
        id: 'test',
        documented: true,
        minIntervalMs: 60_000,
        supports: () => true,
        poll: async () => ({ status: 'ok', reading: {} }),
        ...adapter,
      },
    ];
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: Date.parse('2026-12-07T12:00:00Z') });
    process.env = { ...env };
    delete process.env.THINKER_QUOTA_POLLING;
    delete process.env.THINKER_QUOTA_POLL_INTERVAL_MINUTES;
    fetchProviderUrl.mockReset();
    snapshotRepo = {
      upsert: jest.fn().mockResolvedValue(undefined),
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };
    providerRepo = { findOne: jest.fn().mockResolvedValue(row()) };
    snapshots = new QuotaSnapshotService(snapshotRepo as never);
    fallback = { clearConnectionCooldowns: jest.fn().mockReturnValue(1) };
    build();
  });

  afterEach(() => {
    poller.onModuleDestroy();
    snapshots.onModuleDestroy();
    jest.useRealTimers();
    process.env = env;
  });

  it('reads the switches from the environment', () => {
    expect(quotaPollingEnabled({})).toBe(true);
    expect(quotaPollingEnabled({ THINKER_QUOTA_POLLING: 'FALSE' })).toBe(false);
    expect(quotaPollIntervalMs({})).toBe(600_000);
    expect(quotaPollIntervalMs({ THINKER_QUOTA_POLL_INTERVAL_MINUTES: '30' })).toBe(1_800_000);
    expect(quotaPollIntervalMs({ THINKER_QUOTA_POLL_INTERVAL_MINUTES: '0' })).toBe(0);
    expect(quotaPollIntervalMs({ THINKER_QUOTA_POLL_INTERVAL_MINUTES: 'x' })).toBe(600_000);
  });

  it('judges whether a reading shows usable quota', () => {
    expect(readingShowsQuota(undefined)).toBe(false);
    expect(readingShowsQuota({})).toBe(false);
    expect(readingShowsQuota({ available: false, balance: [{ amount: 5, currency: 'USD' }] })).toBe(
      false,
    );
    expect(readingShowsQuota({ balance: [{ amount: 0, currency: 'USD' }] })).toBe(false);
    expect(readingShowsQuota({ balance: [{ amount: 5, currency: 'USD' }] })).toBe(true);
    expect(readingShowsQuota({ windows: [{ id: '5h', label: '5h', usedPercent: 100 }] })).toBe(
      false,
    );
    expect(readingShowsQuota({ windows: [{ id: '5h', label: '5h', usedPercent: 40 }] })).toBe(true);
  });

  it('polls OpenAI API usage only with an admin key, sent only to api.openai.com', async () => {
    providerRepo.findOne.mockResolvedValue(row({ provider: 'openai' }));
    expect(poller.isPollable({ provider: 'openai', auth_type: 'api_key' })).toBe(false);
    expect(await poller.refresh('tenant-1', 'conn-1')).toBeNull();
    expect(fetchProviderUrl).not.toHaveBeenCalled();

    providerRepo.findOne.mockResolvedValue(
      row({ provider: 'openai', admin_key_encrypted: 'enc:sk-admin-x' }),
    );
    expect(
      poller.isPollable({ provider: 'openai', auth_type: 'api_key', admin_key_encrypted: 'enc:x' }),
    ).toBe(true);
    fetchProviderUrl.mockImplementation(async (resolved: { url: string }) =>
      resolved.url.includes('/costs')
        ? jsonResponse(200, {
            data: [{ results: [{ amount: { value: 7.5, currency: 'usd' } }] }],
            has_more: false,
          })
        : resolved.url.includes('/spend_limit')
          ? jsonResponse(404, {})
          : jsonResponse(200, { data: [], has_more: false }),
    );
    const snapshot = await poller.refresh('tenant-1', 'conn-1');
    expect(snapshot?.spend).toMatchObject({ amount: 7.5, currency: 'USD', source: 'poll' });
    for (const [resolved, init] of fetchProviderUrl.mock.calls) {
      expect(resolved.url).toMatch(/^https:\/\/api\.openai\.com\/v1\/organization\//);
      expect(init.headers.authorization).toBe('Bearer sk-admin-x');
    }

    // Removing the key forgets what only it could read.
    poller.adminKeyChanged('tenant-1', 'conn-1', false);
    const after = await snapshots.get('tenant-1', 'conn-1');
    expect(after?.spend).toBeUndefined();
    expect(after?.poll).toBeUndefined();
  });

  it('never sends the admin key to an overridden inference URL', async () => {
    providerRepo.findOne.mockResolvedValue(
      row({
        provider: 'openai',
        admin_key_encrypted: 'enc:sk-admin-x',
        base_url: 'https://proxy.example.com/v1',
      }),
    );
    const snapshot = await poller.refresh('tenant-1', 'conn-1');
    expect(fetchProviderUrl).not.toHaveBeenCalled();
    expect(snapshot?.poll).toMatchObject({
      ok: false,
      status: 'unavailable',
      message: 'custom URL',
    });
  });

  it('polls the real DeepSeek adapter at the provider host with the stored key', async () => {
    fetchProviderUrl.mockResolvedValue(
      jsonResponse(200, {
        is_available: true,
        balance_infos: [{ currency: 'USD', total_balance: '12.50' }],
      }),
    );
    const snapshot = await poller.refresh('tenant-1', 'conn-1');
    const [resolved, init] = fetchProviderUrl.mock.calls[0];
    expect(resolved).toMatchObject({
      url: 'https://api.deepseek.com/user/balance',
      overridden: false,
    });
    expect(init.headers.authorization).toBe('Bearer sk-test');
    expect(snapshot?.balance?.[0]).toMatchObject({ amount: 12.5, currency: 'USD', source: 'poll' });
    expect(snapshot?.poll).toMatchObject({ ok: true, status: 'ok' });
    // Authoritative and shows balance: quota cooldowns of the connection go.
    expect(fallback.clearConnectionCooldowns).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      provider: 'deepseek',
      authType: 'api_key',
      providerKeyLabel: 'Default',
      quotaScopesOnly: true,
    });
  });

  it('does nothing when polling is switched off', async () => {
    process.env.THINKER_QUOTA_POLLING = 'false';
    expect(await poller.refresh('tenant-1', 'conn-1')).toBeNull();
    expect(fetchProviderUrl).not.toHaveBeenCalled();
    expect(await poller.tick()).toBe(0);
  });

  it('respects the adapter minimum interval between two polls', async () => {
    const poll = jest.fn<Promise<QuotaPollResult>, []>().mockResolvedValue({
      status: 'ok',
      reading: { plan: 'pro' },
    });
    useAdapter({ poll, minIntervalMs: 120_000 });
    await poller.refresh('tenant-1', 'conn-1');
    await poller.refresh('tenant-1', 'conn-1');
    expect(poll).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(121_000);
    await poller.refresh('tenant-1', 'conn-1');
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight poll between concurrent callers', async () => {
    let release: (value: QuotaPollResult) => void = () => undefined;
    const poll = jest.fn(() => new Promise<QuotaPollResult>((resolve) => (release = resolve)));
    useAdapter({ poll });
    const first = poller.refresh('tenant-1', 'conn-1');
    const second = poller.refresh('tenant-1', 'conn-1');
    await Promise.resolve();
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(0);
    release({ status: 'ok', reading: { plan: 'pro' } });
    const [a, b] = await Promise.all([first, second]);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(a?.plan).toBe('pro');
    expect(b?.plan).toBe('pro');
  });

  it('fails silently, keeps the last reading and backs off', async () => {
    const poll = jest
      .fn<Promise<QuotaPollResult>, []>()
      .mockResolvedValueOnce({ status: 'ok', reading: { plan: 'pro' } })
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue({ status: 'ok', reading: { plan: 'max' } });
    useAdapter({ poll });
    await poller.refresh('tenant-1', 'conn-1');
    jest.advanceTimersByTime(61_000);
    const failed = await poller.refresh('tenant-1', 'conn-1');
    expect(failed?.plan).toBe('pro');
    expect(failed?.poll).toMatchObject({ ok: false, status: 'error' });
    // Backoff: twice the periodic interval after the first failure.
    jest.advanceTimersByTime(10 * 60_000);
    await poller.refresh('tenant-1', 'conn-1');
    expect(poll).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(11 * 60_000);
    const recovered = await poller.refresh('tenant-1', 'conn-1');
    expect(poll).toHaveBeenCalledTimes(3);
    expect(recovered?.plan).toBe('max');
  });

  it('a credential that cannot read its quota is left alone for hours', async () => {
    const poll = jest
      .fn<Promise<QuotaPollResult>, []>()
      .mockResolvedValue({ status: 'unavailable', message: 'HTTP 403' });
    useAdapter({ poll });
    const snapshot = await poller.refresh('tenant-1', 'conn-1');
    expect(snapshot?.poll).toMatchObject({ ok: false, status: 'unavailable' });
    jest.advanceTimersByTime(60 * 60_000);
    await poller.refresh('tenant-1', 'conn-1');
    expect(poll).toHaveBeenCalledTimes(1);
    expect(fallback.clearConnectionCooldowns).not.toHaveBeenCalled();
  });

  it('does not release cooldowns when the reading shows no quota or is not authoritative', async () => {
    useAdapter({
      authoritative: true,
      poll: async () => ({ status: 'ok', reading: { available: false } }),
    });
    await poller.refresh('tenant-1', 'conn-1');
    jest.advanceTimersByTime(61_000);
    useAdapter({
      authoritative: false,
      poll: async () => ({ status: 'ok', reading: { balance: [{ amount: 5, currency: 'USD' }] } }),
    });
    await poller.refresh('tenant-1', 'conn-1');
    expect(fallback.clearConnectionCooldowns).not.toHaveBeenCalled();
  });

  it('moves a usage URL of the inference host onto an overridden inference URL', async () => {
    providerRepo.findOne.mockResolvedValue(
      row({ url_overrides: { inference: 'https://relay.example.com/v1' } }),
    );
    fetchProviderUrl.mockResolvedValue(jsonResponse(200, { balance_infos: [] }));
    await poller.refresh('tenant-1', 'conn-1');
    const [resolved] = fetchProviderUrl.mock.calls[0];
    expect(resolved).toMatchObject({
      url: 'https://relay.example.com/user/balance',
      overridden: true,
    });
  });

  it('never sends the credential to another host when the inference URL is overridden', async () => {
    providerRepo.findOne.mockResolvedValue(
      // Requesty's key route lives on another host than its inference router.
      row({ provider: 'requesty', url_overrides: { inference: 'https://relay.example.com/v1' } }),
    );
    const snapshot = await poller.refresh('tenant-1', 'conn-1');
    expect(fetchProviderUrl).not.toHaveBeenCalled();
    expect(snapshot?.poll).toMatchObject({ ok: false, status: 'unavailable' });
  });

  it('an OAuth login without its OAuth service is not polled with the raw blob', async () => {
    const blob = JSON.stringify({ t: 'access', r: 'refresh', e: Date.now() + 3_600_000 });
    providerRepo.findOne.mockResolvedValue(
      row({ provider: 'opencode-go', auth_type: 'subscription', api_key_encrypted: `enc:${blob}` }),
    );
    const snapshot = await poller.refresh('tenant-1', 'conn-1');
    expect(fetchProviderUrl).not.toHaveBeenCalled();
    expect(snapshot?.poll?.status).toBe('unavailable');
  });

  it('polls on a timer only connections the proxy used lately', async () => {
    const poll = jest
      .fn<Promise<QuotaPollResult>, []>()
      .mockResolvedValue({ status: 'ok', reading: { plan: 'pro' } });
    useAdapter({ poll });
    expect(await poller.tick()).toBe(0);
    snapshots.observeHeaders(
      { connectionId: 'conn-1', tenantId: 'tenant-1', provider: 'deepseek', authType: 'api_key' },
      new Headers(),
    );
    expect(await poller.tick()).toBe(1);
    expect(await poller.tick()).toBe(0);
    jest.advanceTimersByTime(10 * 60_000 + 1);
    expect(await poller.tick()).toBe(1);
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it('asks again shortly after the proxy reports a quota error', async () => {
    const poll = jest
      .fn<Promise<QuotaPollResult>, []>()
      .mockResolvedValue({ status: 'ok', reading: { plan: 'pro' } });
    useAdapter({ poll });
    poller.onModuleInit();
    snapshots.noteQuotaError({
      connectionId: 'conn-1',
      tenantId: 'tenant-1',
      provider: 'deepseek',
      authType: 'api_key',
    });
    expect(poll).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(6_000);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it('runs OAuth token refresh inside egress.runForConnection and runWithProviderUrls (task 185)', async () => {
    let observedScopeId: string | null = null;
    let observedOverride: string | null = null;
    const openaiOauth = {
      unwrapToken: jest.fn(async () => {
        observedScopeId = currentOutboundScope()?.sourceId ?? null;
        observedOverride = currentProviderUrls()?.urlOverrides?.oauth_token ?? null;
        return 'fresh-access';
      }),
    };
    const egress = {
      runForConnection: jest.fn(
        async (tenantId: string, provider: string, connId: string, run: () => Promise<unknown>) =>
          runWithOutboundScope(
            {
              tenantId,
              sourceType: 'connection',
              sourceId: connId,
              sourceLabel: provider,
              chain: [],
              hops: [],
            },
            run,
          ),
      ),
    };
    const dummyOauth = {};
    const oauthPoller = new QuotaPollerService(
      providerRepo as never,
      snapshots,
      { get: () => fallback } as never,
      openaiOauth as never,
      dummyOauth as never,
      dummyOauth as never,
      dummyOauth as never,
      dummyOauth as never,
      dummyOauth as never,
      dummyOauth as never,
      egress as never,
    );
    (oauthPoller as unknown as { adapters: QuotaPollAdapter[] }).adapters = [
      {
        id: 'openai-oauth-test',
        documented: true,
        minIntervalMs: 60_000,
        supports: () => true,
        poll: async () => ({ status: 'ok', reading: { plan: 'plus' } }),
      },
    ];
    const expiredBlob = JSON.stringify({
      t: 'expired-access',
      r: 'refresh-tok',
      e: Date.now() - 60_000,
    });
    providerRepo.findOne.mockResolvedValue(
      row({
        id: 'conn-oauth-1',
        provider: 'openai',
        auth_type: 'subscription',
        api_key_encrypted: `enc:${expiredBlob}`,
        url_overrides: { oauth_token: 'https://oauth-proxy.corp.local/token' },
      }),
    );

    const snapshot = await oauthPoller.refresh('tenant-1', 'conn-oauth-1');
    expect(snapshot?.poll).toMatchObject({ ok: true, status: 'ok' });
    expect(egress.runForConnection).toHaveBeenCalledWith(
      'tenant-1',
      'openai',
      'conn-oauth-1',
      expect.any(Function),
    );
    expect(openaiOauth.unwrapToken).toHaveBeenCalled();
    expect(observedScopeId).toBe('conn-oauth-1');
    expect(observedOverride).toBe('https://oauth-proxy.corp.local/token');
    oauthPoller.onModuleDestroy();
  });
});
