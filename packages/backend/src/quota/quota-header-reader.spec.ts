import { readQuotaHeaders } from './quota-header-reader';
import { emptySnapshot, mergeReading } from './quota-snapshot';

const NOW = Date.parse('2026-11-05T10:00:00Z');
const at = (iso: string) => new Date(Date.parse(iso)).toISOString();

describe('readQuotaHeaders', () => {
  it('returns null without quota headers', () => {
    expect(readQuotaHeaders({ provider: 'deepseek' }, { 'x-ds-trace-id': 'abc' }, NOW)).toBeNull();
    expect(readQuotaHeaders({ provider: 'openai' }, null, NOW)).toBeNull();
  });

  it('reads the Claude subscription unified windows', () => {
    const reading = readQuotaHeaders(
      { provider: 'anthropic', authType: 'subscription' },
      new Headers({
        'anthropic-ratelimit-unified-status': 'allowed_warning',
        'anthropic-ratelimit-unified-representative-claim': 'five_hour',
        'anthropic-ratelimit-unified-5h-utilization': '0.82',
        'anthropic-ratelimit-unified-5h-reset': String(NOW / 1000 + 3600),
        'anthropic-ratelimit-unified-5h-status': 'allowed_warning',
        'anthropic-ratelimit-unified-7d-utilization': '0.31',
        'anthropic-ratelimit-unified-7d-reset': String(NOW / 1000 + 86_400),
        'anthropic-ratelimit-unified-7d-status': 'allowed',
        'anthropic-ratelimit-unified-overage-status': 'allowed',
      }),
      NOW,
    );
    expect(reading?.windows).toEqual([
      {
        id: '5h',
        label: '5-hour window',
        usedPercent: 82,
        resetsAt: at('2026-11-05T11:00:00Z'),
        status: 'warning',
      },
      {
        id: '7d',
        label: 'Weekly',
        usedPercent: 31,
        resetsAt: at('2026-11-06T10:00:00Z'),
        status: 'ok',
      },
    ]);
  });

  it('reads the Anthropic API per-minute buckets scoped to the model', () => {
    const reading = readQuotaHeaders(
      { provider: 'anthropic', authType: 'api_key', model: 'claude-fable-5-2' },
      {
        'anthropic-ratelimit-requests-limit': '4000',
        'anthropic-ratelimit-requests-remaining': '3999',
        'anthropic-ratelimit-requests-reset': '2026-11-05T10:00:30Z',
        'anthropic-ratelimit-input-tokens-limit': '2000000',
        'anthropic-ratelimit-input-tokens-remaining': '1500000',
        'anthropic-ratelimit-input-tokens-reset': '2026-11-05T10:01:00Z',
      },
      NOW,
    );
    expect(reading?.windows).toEqual([
      {
        id: 'requests',
        label: 'Requests per minute',
        scope: 'claude-fable-5-2',
        used: 1,
        limit: 4000,
        remaining: 3999,
        unit: 'requests',
        usedPercent: 0.025,
        resetsAt: at('2026-11-05T10:00:30Z'),
      },
      {
        id: 'input-tokens',
        label: 'Tokens per minute (input)',
        scope: 'claude-fable-5-2',
        used: 500000,
        limit: 2000000,
        remaining: 1500000,
        unit: 'tokens',
        usedPercent: 25,
        resetsAt: at('2026-11-05T10:01:00Z'),
      },
    ]);
  });

  it('reads the Codex windows, extra families and credits', () => {
    const reading = readQuotaHeaders(
      { provider: 'openai', authType: 'subscription' },
      {
        'x-codex-primary-used-percent': '42.5',
        'x-codex-primary-window-minutes': '300',
        'x-codex-primary-reset-at': String(NOW / 1000 + 7200),
        'x-codex-secondary-used-percent': '12',
        'x-codex-secondary-window-minutes': '10080',
        'x-codex-secondary-reset-at': String(NOW / 1000 + 86_400),
        'x-codex-bengalfox-primary-used-percent': '5',
        'x-codex-bengalfox-primary-window-minutes': '300',
        'x-codex-bengalfox-limit-name': 'codex_bengalfox',
        'x-codex-credits-has-credits': 'true',
        'x-codex-credits-unlimited': 'false',
        'x-codex-credits-balance': '12.5',
      },
      NOW,
    );
    expect(reading?.windows).toEqual([
      { id: '5h', label: '5-hour window', usedPercent: 42.5, resetsAt: at('2026-11-05T12:00:00Z') },
      { id: '7d', label: 'Weekly', usedPercent: 12, resetsAt: at('2026-11-06T10:00:00Z') },
      { id: '5h', label: '5-hour window', scope: 'codex_bengalfox', usedPercent: 5 },
    ]);
    expect(reading?.balance).toEqual([
      { amount: 12.5, currency: 'credits', kind: 'purchased', label: 'Credits' },
    ]);
  });

  it('reads the OpenAI API buckets with duration resets', () => {
    const reading = readQuotaHeaders(
      { provider: 'openai', authType: 'api_key', model: 'gpt-6.2-sol' },
      {
        'x-ratelimit-limit-requests': '10000',
        'x-ratelimit-remaining-requests': '9990',
        'x-ratelimit-reset-requests': '6m0s',
        'x-ratelimit-limit-project-tokens': '2000000',
        'x-ratelimit-remaining-project-tokens': '1000000',
        'x-ratelimit-reset-project-tokens': '120ms',
      },
      NOW,
    );
    expect(reading?.windows?.[0]).toMatchObject({
      id: 'requests',
      label: 'Requests per minute',
      resetsAt: at('2026-11-05T10:06:00Z'),
    });
    expect(reading?.windows?.[1]).toMatchObject({
      id: 'project-tokens',
      label: 'Tokens per minute (project)',
      usedPercent: 50,
    });
  });

  it('labels the Groq request bucket as daily and the Cerebras buckets by name', () => {
    const groq = readQuotaHeaders(
      { provider: 'groq', authType: 'api_key', model: 'gpt-oss-120b' },
      {
        'x-ratelimit-limit-requests': '1000',
        'x-ratelimit-remaining-requests': '250',
        'x-ratelimit-reset-requests': '2m59.56s',
        'x-ratelimit-limit-tokens': '8000',
        'x-ratelimit-remaining-tokens': '7000',
        'x-ratelimit-reset-tokens': '7.66s',
      },
      NOW,
    );
    expect(groq?.windows?.map((w) => [w.label, w.usedPercent])).toEqual([
      ['Requests per day', 75],
      ['Tokens per minute', 12.5],
    ]);
    const cerebras = readQuotaHeaders(
      { provider: 'cerebras', authType: 'api_key', model: 'gpt-oss-120b' },
      {
        'x-ratelimit-limit-requests-day': '14400',
        'x-ratelimit-remaining-requests-day': '0',
        'x-ratelimit-reset-requests-day': '11726.5',
        'x-ratelimit-limit-tokens-minute': '60000',
        'x-ratelimit-remaining-tokens-minute': '60000',
        'x-ratelimit-reset-tokens-minute': '12.3',
      },
      NOW,
    );
    expect(cerebras?.windows?.[0]).toMatchObject({
      id: 'requests-day',
      label: 'Requests per day',
      usedPercent: 100,
      resetsAt: new Date(NOW + 11_726_500).toISOString(),
    });
    expect(cerebras?.windows?.[1]).toMatchObject({ label: 'Tokens per minute', usedPercent: 0 });
  });

  it('reads Meta buckets that carry no reset', () => {
    const reading = readQuotaHeaders(
      { provider: 'meta', authType: 'api_key', model: 'muse-spark-1.3' },
      { 'x-ratelimit-limit-tokens': '1000000', 'x-ratelimit-remaining-tokens': '900000' },
      NOW,
    );
    expect(reading?.windows).toEqual([
      {
        id: 'tokens',
        label: 'Tokens per minute',
        scope: 'muse-spark-1.3',
        used: 100000,
        limit: 1000000,
        remaining: 900000,
        unit: 'tokens',
        usedPercent: 10,
      },
    ]);
  });

  it('reads the Copilot quota snapshots', () => {
    const reading = readQuotaHeaders(
      { provider: 'copilot', authType: 'subscription' },
      {
        'x-quota-snapshot-premium_interactions':
          'ent=1500&ov=0.0&ovPerm=false&rem=62.5&rst=2026-12-01T00%3A00%3A00Z',
        'x-quota-snapshot-chat':
          'ent=-1&ov=0.0&ovPerm=false&rem=100.0&rst=2026-12-01T00%3A00%3A00Z',
        'x-usage-ratelimit-weekly': 'ent=0&ov=0.0&ovPerm=false&rem=10&rst=2026-11-09T00%3A00%3A00Z',
      },
      NOW,
    );
    expect(reading?.windows).toEqual([
      {
        id: 'premium_interactions',
        label: 'Premium requests',
        usedPercent: 37.5,
        resetsAt: at('2026-12-01T00:00:00Z'),
      },
      { id: 'weekly', label: 'Weekly', usedPercent: 90, resetsAt: at('2026-11-09T00:00:00Z') },
    ]);
  });

  it('reads the Nous credit gauges and balances, ignoring another version', () => {
    const headers = {
      'x-nous-credits-version': '1',
      'x-nous-credits-denominator-kind': 'usage_window',
      'x-nous-credits-window-gauges': JSON.stringify([
        { id: 'day', scope: 'all', label: 'Daily', used_bp: 2500, resets_at_ms: NOW + 3_600_000 },
        { id: 'month', scope: 'top_tier', used_bp: 10000, resets_at_ms: NOW + 86_400_000 },
      ]),
      'x-nous-credits-remaining-usd': '3.25',
      'x-nous-credits-purchased-usd': '1.00',
    };
    const reading = readQuotaHeaders({ provider: 'nous', authType: 'subscription' }, headers, NOW);
    expect(reading?.windows).toEqual([
      { id: 'day', label: 'Daily', usedPercent: 25, resetsAt: at('2026-11-05T11:00:00Z') },
      {
        id: 'month',
        label: 'month',
        scope: 'top_tier',
        usedPercent: 100,
        resetsAt: at('2026-11-06T10:00:00Z'),
      },
    ]);
    expect(reading?.balance).toEqual([
      { amount: 3.25, currency: 'USD', kind: 'total', label: 'remaining' },
      { amount: 1, currency: 'USD', kind: 'purchased', label: 'purchased' },
    ]);
    expect(
      readQuotaHeaders(
        { provider: 'nous', authType: 'subscription' },
        { ...headers, 'x-nous-credits-version': '2' },
        NOW,
      ),
    ).toBeNull();
  });

  it('reads the OpenRouter 429 bucket with an epoch-ms reset', () => {
    const reading = readQuotaHeaders(
      { provider: 'openrouter', authType: 'api_key', model: 'x/y:free' },
      {
        'x-ratelimit-limit': '50',
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(NOW + 14 * 3_600_000),
      },
      NOW,
    );
    expect(reading?.windows?.[0]).toMatchObject({
      usedPercent: 100,
      resetsAt: at('2026-11-06T00:00:00Z'),
    });
  });
});

describe('mergeReading', () => {
  it('replaces windows by id and scope, keeps the others and derives status', () => {
    let snapshot = emptySnapshot('conn-1', 'openai', 'subscription', NOW);
    snapshot = mergeReading(
      snapshot,
      {
        windows: [
          { id: '5h', label: '5-hour window', usedPercent: 40 },
          { id: '7d', label: 'Weekly', usedPercent: 85 },
        ],
      },
      'headers',
      NOW,
    );
    snapshot = mergeReading(
      snapshot,
      { windows: [{ id: '5h', label: '5-hour window', usedPercent: 100 }], plan: 'plus' },
      'headers',
      NOW + 1000,
    );
    expect(snapshot.windows.map((w) => [w.id, w.usedPercent, w.status])).toEqual([
      ['5h', 100, 'exhausted'],
      ['7d', 85, 'warning'],
    ]);
    expect(snapshot.plan).toBe('plus');
    expect(snapshot.source).toBe('headers');
  });

  it('lets a poll supersede the previous poll windows but keep header ones', () => {
    let snapshot = emptySnapshot('conn-1', 'openai', 'api_key', NOW);
    snapshot = mergeReading(
      snapshot,
      { windows: [{ id: 'requests', label: 'Requests per minute', scope: 'gpt', usedPercent: 1 }] },
      'headers',
      NOW,
    );
    snapshot = mergeReading(
      snapshot,
      { windows: [{ id: 'old', label: 'Old', usedPercent: 5 }] },
      'poll',
      NOW,
    );
    snapshot = mergeReading(
      snapshot,
      {
        windows: [{ id: 'month', label: 'Monthly', usedPercent: 10 }],
        balance: [{ amount: 5, currency: 'USD' }],
      },
      'poll',
      NOW + 1000,
    );
    expect(snapshot.windows.map((w) => w.id).sort()).toEqual(['month', 'requests']);
    expect(snapshot.balance?.[0]).toMatchObject({ amount: 5, source: 'poll' });
  });
});
