import type { ServiceTarget } from './service-types';
import {
  completionsService,
  moderationsService,
  ocrService,
  parseCompletionsRequest,
  parseModerationsRequest,
  parseOcrRequest,
} from './text-services';
import { audioTranslationsService, parseAudioFileRequest, readAudioUsage } from './audio-services';
import { openAiApiRoot, readOpenAiUsage, tokenCost, versionlessBase } from './service-wire';
import { servicePriceSeed } from './service-price-seeds';

const target = (over: Partial<ServiceTarget> = {}): ServiceTarget =>
  ({
    provider: 'openai',
    endpointKey: 'openai',
    authType: 'api_key',
    model: 'm',
    format: 'openai',
    base: 'https://api.openai.com',
    apiRoot: 'https://api.openai.com/v1',
    isLocal: false,
    streamUsage: true,
    custom: null,
    ...over,
  }) as ServiceTarget;

const mistral = (model: string) =>
  target({
    provider: 'mistral',
    endpointKey: 'mistral',
    model,
    base: 'https://api.mistral.ai',
    apiRoot: 'https://api.mistral.ai/v1',
  });

const parsed = <R>(result: { ok: true; request: R } | { ok: false; message: string }): R => {
  if (!result.ok) throw new Error(result.message);
  return result.request;
};

describe('service wire helpers', () => {
  it('builds the API root without doubling /v1', () => {
    expect(versionlessBase('https://x.test/v1/')).toBe('https://x.test');
    const endpoint = {
      baseUrl: 'https://api.x.test',
      format: 'openai',
      buildPath: () => '/v1/chat/completions',
    };
    expect(openAiApiRoot(endpoint as never, 'm')).toBe('https://api.x.test/v1');
    expect(openAiApiRoot(endpoint as never, 'm', 'https://proxy.test/v1')).toBe(
      'https://proxy.test/v1',
    );
  });

  it('reads usage and a provider-reported cost', () => {
    expect(
      readOpenAiUsage({ usage: { prompt_tokens: 3, completion_tokens: 2, cost: 0.01 } }),
    ).toEqual({ usage: { inputTokens: 3, outputTokens: 2 }, reportedCostUsd: 0.01 });
    expect(readOpenAiUsage({})).toEqual({ usage: {}, reportedCostUsd: null });
  });

  it('prices tokens from a catalog entry', () => {
    const pricing = { input_price_per_token: 0.000001, output_price_per_token: 0.000002 };
    expect(tokenCost({ inputTokens: 10, outputTokens: 5 }, pricing as never)).toBeCloseTo(0.00002);
    expect(tokenCost(undefined, pricing as never)).toBeNull();
  });
});

describe('completionsService', () => {
  it('rejects a body without model or prompt', () => {
    expect(parseCompletionsRequest({ prompt: 'x' }).ok).toBe(false);
    expect(parseCompletionsRequest({ model: 'm' }).ok).toBe(false);
  });

  it('forwards to /completions and asks for stream usage', () => {
    const request = parsed(parseCompletionsRequest({ model: 'm', prompt: 'hi', stream: true }));
    const upstream = completionsService.upstream(target(), request)!;
    expect(upstream.url).toBe('https://api.openai.com/v1/completions');
    expect(JSON.parse(upstream.body as string)).toMatchObject({
      model: 'm',
      prompt: 'hi',
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it('speaks Mistral FIM and answers in the text completion shape', () => {
    const request = parsed(
      parseCompletionsRequest({ model: 'codestral-latest', prompt: 'a', seed: 7, logprobs: 2 }),
    );
    const t = mistral('codestral-latest');
    const upstream = completionsService.upstream(t, request)!;
    expect(upstream.url).toBe('https://api.mistral.ai/v1/fim/completions');
    const body = JSON.parse(upstream.body as string);
    expect(body.random_seed).toBe(7);
    expect(body.logprobs).toBeUndefined();

    const ctx = { target: t, request, upstream };
    const outcome = completionsService.read!(
      {
        id: 'x',
        object: 'chat.completion',
        model: 'codestral-latest',
        choices: [
          { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'b' } },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      },
      ctx,
    );
    expect(outcome.clientBody).toMatchObject({
      object: 'text_completion',
      choices: [{ index: 0, finish_reason: 'stop', text: 'b' }],
    });
    const event = completionsService.streamEvent!(
      { choices: [{ index: 0, delta: { content: 'c' }, finish_reason: null }] },
      ctx,
    );
    expect(event?.client).toMatchObject({ choices: [{ index: 0, text: 'c' }] });
  });

  it('uses the DeepSeek beta path and skips non-OpenAI formats', () => {
    const request = parsed(parseCompletionsRequest({ model: 'm', prompt: 'hi' }));
    const deepseek = target({
      provider: 'deepseek',
      endpointKey: 'deepseek',
      base: 'https://api.deepseek.com',
      apiRoot: 'https://api.deepseek.com/v1',
    });
    expect(completionsService.upstream(deepseek, request)!.url).toBe(
      'https://api.deepseek.com/beta/completions',
    );
    expect(completionsService.upstream(target({ format: 'anthropic' }), request)).toBeNull();
  });
});

describe('moderationsService', () => {
  it('defaults the model and adds `flagged` when the provider omits it', () => {
    const request = parsed(parseModerationsRequest({ input: 'x' }));
    expect(request.model).toBe('omni-moderation-latest');
    const t = mistral('mistral-moderation-latest');
    const upstream = moderationsService.upstream(t, request)!;
    expect(upstream.url).toBe('https://api.mistral.ai/v1/moderations');
    const outcome = moderationsService.read!(
      { id: 'a', model: 'm', results: [{ categories: { hate: false, violence: true } }] },
      { target: t, request, upstream },
    );
    expect((outcome.clientBody as { results: { flagged: boolean }[] }).results[0].flagged).toBe(
      true,
    );
  });

  it('keeps an OpenAI answer as is and bills nothing', () => {
    const request = parsed(parseModerationsRequest({ input: 'x' }));
    const upstream = moderationsService.upstream(target(), request)!;
    const ctx = { target: target(), request, upstream };
    const outcome = moderationsService.read!({ results: [{ flagged: false }] }, ctx);
    expect(outcome.clientBody).toBeUndefined();
    expect(moderationsService.cost!({ ...ctx, outcome, pricing: undefined })).toBe(0);
  });
});

describe('ocrService', () => {
  const body = {
    model: 'mistral-ocr-latest',
    document: { type: 'document_url', document_url: 'u' },
  };

  it('requires a document and only reaches providers with an OCR route', () => {
    expect(parseOcrRequest({ model: 'm' }).ok).toBe(false);
    const request = parsed(parseOcrRequest(body));
    expect(ocrService.upstream(target(), request)).toBeNull();
    expect(ocrService.upstream(mistral('mistral-ocr-latest'), request)!.url).toBe(
      'https://api.mistral.ai/v1/ocr',
    );
    expect(
      ocrService.upstream(target({ custom: { id: '1' } as never, provider: 'custom:1' }), request),
    ).not.toBe(null);
  });

  it('bills per processed page', () => {
    const request = parsed(parseOcrRequest(body));
    const t = mistral('mistral-ocr-latest');
    const upstream = ocrService.upstream(t, request)!;
    const ctx = { target: t, request, upstream };
    const outcome = ocrService.read!({ model: 'x', usage_info: { pages_processed: 3 } }, ctx);
    expect(outcome.units).toBe(3);
    const perPage = servicePriceSeed('mistral', 'mistral-ocr-latest')!.perPage!;
    expect(ocrService.cost!({ ...ctx, outcome, pricing: undefined })).toBeCloseTo(3 * perPage);
  });
});

describe('audioTranslationsService', () => {
  const file = { buffer: Buffer.from('abc'), originalname: 'a.wav', mimetype: 'audio/wav' };

  it('requires a file and a model', () => {
    expect(parseAudioFileRequest({ model: 'm' }, undefined).ok).toBe(false);
    expect(parseAudioFileRequest({}, file).ok).toBe(false);
    expect(parsed(parseAudioFileRequest({}, file, 'deploy')).model).toBe('deploy');
  });

  it('asks for the duration and still answers `{ text }`', () => {
    const request = parsed(parseAudioFileRequest({ model: 'whisper-1' }, file));
    const t = target({ model: 'whisper-1' });
    const upstream = audioTranslationsService.upstream(t, request)!;
    expect(upstream.url).toBe('https://api.openai.com/v1/audio/translations');
    expect((upstream.body as FormData).get('response_format')).toBe('verbose_json');
    const ctx = { target: t, request, upstream };
    const outcome = audioTranslationsService.read!({ text: 'hi', duration: 30 }, ctx);
    expect(outcome.clientBody).toEqual({ text: 'hi' });
    const perMinute = servicePriceSeed('openai', 'whisper-1')!.perAudioMinute!;
    expect(audioTranslationsService.cost!({ ...ctx, outcome, pricing: undefined })).toBeCloseTo(
      perMinute / 2,
    );
  });

  it('leaves a chosen response format alone', () => {
    const request = parsed(
      parseAudioFileRequest({ model: 'whisper-1', response_format: 'srt' }, file),
    );
    const t = target({ model: 'whisper-1' });
    const upstream = audioTranslationsService.upstream(t, request)!;
    expect((upstream.body as FormData).get('response_format')).toBe('srt');
    expect(
      audioTranslationsService.read!({ text: 'x' }, { target: t, request, upstream }),
    ).not.toHaveProperty('clientBody');
  });

  it('reads seconds from usage or duration', () => {
    expect(readAudioUsage({ usage: { type: 'duration', seconds: 4 } }).units).toBe(4);
    expect(readAudioUsage({ duration: 2.5 }).units).toBe(2.5);
    expect(readAudioUsage({ text: 'x' }).units).toBeUndefined();
  });
});
