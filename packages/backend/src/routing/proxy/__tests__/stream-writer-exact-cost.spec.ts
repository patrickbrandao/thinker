import { parseUsageObject, parseUsageWithEnvelope } from '../stream-writer';

describe('exact cost reported next to usage', () => {
  it('reads xAI cost_in_usd_ticks as USD (1e10 ticks per dollar)', () => {
    const usage = parseUsageObject({
      prompt_tokens: 10,
      completion_tokens: 5,
      cost_in_usd_ticks: 37_756_000,
    });
    expect(usage?.reported_cost_usd).toBeCloseTo(0.0037756, 10);
  });

  it("reads Eden AI's top-level cost when usage carries none", () => {
    const usage = parseUsageWithEnvelope({
      cost: 0.00042,
      provider: 'openai',
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
    expect(usage?.reported_cost_usd).toBe(0.00042);
  });

  it('keeps usage.cost over a top-level cost', () => {
    const usage = parseUsageWithEnvelope({
      cost: 9,
      usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 },
    });
    expect(usage?.reported_cost_usd).toBe(0.001);
  });

  it("reads Copilot's total_nano_aiu next to usage or inside it", () => {
    expect(
      parseUsageWithEnvelope({
        copilot_usage: { total_nano_aiu: 2_500_000_000 },
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      })?.copilot_nano_aiu,
    ).toBe(2_500_000_000);
    expect(
      parseUsageObject({
        input_tokens: 10,
        output_tokens: 5,
        copilot_usage: { total_nano_aiu: 1_000_000_000 },
      })?.copilot_nano_aiu,
    ).toBe(1_000_000_000);
  });

  it('ignores malformed cost fields', () => {
    const usage = parseUsageWithEnvelope({
      cost: 'free',
      copilot_usage: { total_nano_aiu: -1 },
      usage: { prompt_tokens: 1, completion_tokens: 1, cost_in_usd_ticks: 'x' },
    });
    expect(usage?.reported_cost_usd).toBeUndefined();
    expect(usage?.copilot_nano_aiu).toBeUndefined();
  });
});
