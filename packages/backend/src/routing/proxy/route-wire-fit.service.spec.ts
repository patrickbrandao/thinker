import type { ModelRoute } from 'thinker-shared';

import { ProviderClient } from './provider-client';
import { RouteWireFitService } from './route-wire-fit.service';
import type { ProxyApiMode } from './proxy-types';

const route = (provider: string, model: string): ModelRoute => ({
  provider,
  authType: 'api_key',
  model,
});
const CLAUDE = route('anthropic', 'claude-sonnet-5-5');
const GPT = route('openai', 'gpt-4o');
const GEMINI = route('gemini', 'gemini-3.5-flash');
const CUSTOM = route('custom:cp-1', 'custom:cp-1/claude');

function setup(policy: 'drop' | 'strict' = 'drop') {
  const agentRepo = { findOne: jest.fn().mockResolvedValue({ hosted_tools_policy: policy }) };
  const customRepo = {
    findOne: jest
      .fn()
      .mockResolvedValue({ base_url: 'https://llm.example.com/v1', api_kind: 'anthropic' }),
  };
  const service = new RouteWireFitService(
    new ProviderClient(),
    customRepo as never,
    agentRepo as never,
  );
  const plan = (apiMode: ProxyApiMode, body: Record<string, unknown>, chain: ModelRoute[]) =>
    service.plan({ agentId: 'a', tenantId: 't', apiMode, body, chain });
  return { plan, agentRepo, customRepo };
}

const webSearch = { messages: [], tools: [{ type: 'web_search_20250305', name: 'web_search' }] };
const clientOnly = { messages: [], tools: [{ type: 'bash_20250124', name: 'bash' }] };
const audio = {
  messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'x' } }] }],
};

describe('RouteWireFitService', () => {
  it('leaves other requests alone without a lookup', async () => {
    const { plan, agentRepo, customRepo } = setup('strict');
    const chain = [GPT, CUSTOM];
    expect(await plan('messages', clientOnly, chain)).toEqual({ routes: chain, skipped: [] });
    expect(agentRepo.findOne).not.toHaveBeenCalled();
    expect(customRepo.findOne).not.toHaveBeenCalled();
  });

  it('puts the routes that run the hosted tools first, in chain order', async () => {
    const { plan, customRepo } = setup();
    expect(await plan('messages', webSearch, [GPT, CUSTOM, GEMINI, CLAUDE])).toEqual({
      routes: [CUSTOM, CLAUDE, GPT, GEMINI],
      skipped: [],
    });
    expect(customRepo.findOne).toHaveBeenCalledWith({ where: { id: 'cp-1', tenant_id: 't' } });
    const responses = { input: 'x', tools: [{ type: 'web_search' }] };
    expect((await plan('responses', responses, [CLAUDE, GPT])).routes).toEqual([GPT, CLAUDE]);
  });

  it('keeps the chain when no route runs them', async () => {
    const { plan } = setup();
    expect((await plan('messages', webSearch, [GPT, GEMINI])).routes).toEqual([GPT, GEMINI]);
  });

  it('strict keeps only those routes and refuses when there is none', async () => {
    const { plan } = setup('strict');
    expect(await plan('messages', webSearch, [GPT, CLAUDE])).toEqual({
      routes: [CLAUDE],
      skipped: [GPT],
    });
    await expect(plan('messages', webSearch, [GPT])).rejects.toMatchObject({
      code: 'M310',
      status: 400,
      message: expect.stringContaining('web_search_20250305'),
    });
  });

  it('skips the formats without audio input and refuses when none is left', async () => {
    const { plan } = setup();
    expect(await plan('chat_completions', audio, [CLAUDE, GEMINI, GPT])).toEqual({
      routes: [GEMINI, GPT],
      skipped: [CLAUDE],
    });
    await expect(plan('chat_completions', audio, [CLAUDE])).rejects.toMatchObject({
      code: 'M311',
      status: 400,
    });
  });

  it('gives a route it cannot resolve the benefit of the doubt for audio only', async () => {
    const { plan } = setup('strict');
    const unknown = route('nope', 'x');
    expect((await plan('chat_completions', audio, [unknown])).routes).toEqual([unknown]);
    await expect(plan('messages', webSearch, [unknown])).rejects.toMatchObject({ code: 'M310' });
  });
});
