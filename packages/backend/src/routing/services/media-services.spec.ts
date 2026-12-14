import type { ServiceTarget, ServiceUpstream } from './service-types';
import { embeddingToBase64, embeddingsService, parseEmbeddingsRequest } from './embedding-services';
import {
  geminiAspectRatio,
  imagesService,
  parseImageEditRequest,
  parseImageGenerationRequest,
} from './image-services';
import { parseSpeechRequest, pcmToWav, speechService } from './speech-services';
import { parseAudioFileRequest, transcriptionsService } from './audio-services';
import {
  classifyService,
  parseClassifyRequest,
  parseSegmentRequest,
  segmentService,
} from './text-services';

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

const google = (model: string) =>
  target({
    provider: 'gemini',
    endpointKey: 'google',
    model,
    format: 'google',
    base: 'https://generativelanguage.googleapis.com',
    apiRoot: 'https://generativelanguage.googleapis.com',
  });

const at = (endpointKey: string, model: string, host: string) =>
  target({ provider: endpointKey, endpointKey, model, base: host, apiRoot: `${host}/v1` });

const parsed = <R>(result: { ok: true; request: R } | { ok: false; message: string }): R => {
  if (!result.ok) throw new Error(result.message);
  return result.request;
};

const sent = (upstream: ServiceUpstream | null): Record<string, unknown> =>
  JSON.parse(String(upstream?.body)) as Record<string, unknown>;

describe('embeddingsService', () => {
  it('validates the input', () => {
    expect(parseEmbeddingsRequest({ input: 'x' }).ok).toBe(false);
    expect(parseEmbeddingsRequest({ model: 'm', input: [] }).ok).toBe(false);
    expect(parsed(parseEmbeddingsRequest({ model: 'm', input: [1, 2, 3] })).texts).toBeNull();
    expect(parsed(parseEmbeddingsRequest({ model: 'm', input: ['a', 'b'] })).params).toEqual({
      inputs: 2,
    });
  });

  it('passes OpenAI-compatible providers through with the bare model', () => {
    const request = parsed(parseEmbeddingsRequest({ model: 'openai/e', input: 'hi', user: 'u' }));
    const upstream = embeddingsService.upstream(target({ model: 'e' }), request);
    expect(upstream?.url).toBe('https://api.openai.com/v1/embeddings');
    expect(sent(upstream)).toEqual({ model: 'e', input: 'hi', user: 'u' });
  });

  it('translates to Gemini batchEmbedContents and back to an OpenAI list', () => {
    const request = parsed(
      parseEmbeddingsRequest({ model: 'g', input: ['hello', 'world'], dimensions: 8 }),
    );
    const g = google('gemini-embedding-001');
    const upstream = embeddingsService.upstream(g, request)!;
    expect(upstream.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents',
    );
    const body = sent(upstream) as { requests: Record<string, unknown>[] };
    expect(body.requests).toHaveLength(2);
    expect(body.requests[0]).toMatchObject({
      model: 'models/gemini-embedding-001',
      content: { parts: [{ text: 'hello' }] },
      outputDimensionality: 8,
    });
    const outcome = embeddingsService.read!(
      { embeddings: [{ values: [0.1, 0.2] }, { values: [0.3, 0.4] }] },
      { target: g, request, upstream },
    );
    expect(outcome.clientBody).toMatchObject({
      object: 'list',
      model: 'gemini-embedding-001',
      data: [
        { object: 'embedding', index: 0, embedding: [0.1, 0.2] },
        { object: 'embedding', index: 1, embedding: [0.3, 0.4] },
      ],
    });
    expect(outcome.usage?.inputTokens).toBeGreaterThan(0);
  });

  it('has no Gemini route for token arrays', () => {
    const request = parsed(parseEmbeddingsRequest({ model: 'g', input: [1, 2] }));
    expect(embeddingsService.upstream(google('gemini-embedding-001'), request)).toBeNull();
  });

  it("says what a text is embedded for in the target's own words", () => {
    const ask = (body: Record<string, unknown>, to: ServiceTarget) =>
      JSON.stringify(
        sent(
          embeddingsService.upstream(
            to,
            parsed(parseEmbeddingsRequest({ model: 'm', input: 'hi', ...body })),
          ),
        ),
      );
    const fromCohere = { input_type: 'search_query' };
    const fromGemini = { task_type: 'RETRIEVAL_QUERY' };
    expect(ask(fromCohere, google('g'))).toContain('"taskType":"RETRIEVAL_QUERY"');
    expect(ask(fromGemini, at('cohere', 'c', 'https://api.cohere.com'))).toContain(
      '"input_type":"search_query"',
    );
    expect(ask(fromCohere, at('voyage', 'v', 'https://api.voyageai.com'))).toContain(
      '"input_type":"query"',
    );
    for (const body of [fromCohere, fromGemini]) {
      expect(ask(body, target())).toBe('{"model":"m","input":"hi"}');
    }
  });

  it('translates Cohere v2 embed and encodes base64 on request', () => {
    const request = parsed(
      parseEmbeddingsRequest({ model: 'c', input: 'hi', encoding_format: 'base64' }),
    );
    const cohere = at('cohere', 'embed-v4.0', 'https://api.cohere.com');
    const upstream = embeddingsService.upstream(cohere, request)!;
    expect(upstream.url).toBe('https://api.cohere.com/v2/embed');
    expect(sent(upstream)).toEqual({
      model: 'embed-v4.0',
      texts: ['hi'],
      input_type: 'search_document',
      embedding_types: ['float'],
    });
    const outcome = embeddingsService.read!(
      { id: 'x', embeddings: { float: [[1, 2]] }, meta: { billed_units: { input_tokens: 7 } } },
      { target: cohere, request, upstream },
    );
    expect(outcome.usage).toEqual({ inputTokens: 7 });
    expect(outcome.upstreamId).toBe('x');
    const body = outcome.clientBody as { data: { embedding: string }[]; usage: unknown };
    expect(body.data[0]!.embedding).toBe(embeddingToBase64([1, 2]));
    expect(Buffer.from(body.data[0]!.embedding, 'base64').readFloatLE(4)).toBe(2);
    expect(body.usage).toEqual({ prompt_tokens: 7, total_tokens: 7 });
  });

  it('maps OpenAI fields to Voyage names', () => {
    const request = parsed(parseEmbeddingsRequest({ model: 'v', input: 'hi', dimensions: 256 }));
    const upstream = embeddingsService.upstream(
      at('voyage', 'voyage-3.5', 'https://api.voyageai.com'),
      request,
    );
    expect(upstream?.url).toBe('https://api.voyageai.com/v1/embeddings');
    expect(sent(upstream)).toEqual({ model: 'voyage-3.5', input: ['hi'], output_dimension: 256 });
  });
});

describe('imagesService', () => {
  const png = { buffer: Buffer.from('png'), mimetype: 'image/png', originalname: 'a.png' };

  it('validates prompt and images', () => {
    expect(parseImageGenerationRequest({ model: 'm' }).ok).toBe(false);
    expect(parseImageEditRequest({ model: 'm', prompt: 'x' }, [], undefined).ok).toBe(false);
  });

  it('maps a size to the nearest Gemini aspect ratio', () => {
    expect(geminiAspectRatio('1024x1024')).toBe('1:1');
    expect(geminiAspectRatio('1536x1024')).toBe('3:2');
    expect(geminiAspectRatio('1024x1792')).toBe('9:16');
    expect(geminiAspectRatio('16:9')).toBe('16:9');
    expect(geminiAspectRatio('auto')).toBeUndefined();
  });

  it('passes generations through and reads the xAI cost in ticks', () => {
    const request = parsed(parseImageGenerationRequest({ model: 'xai/i', prompt: 'a cat', n: 2 }));
    const xai = at('xai', 'grok-imagine-image', 'https://api.x.ai');
    const upstream = imagesService.upstream(xai, request)!;
    expect(upstream.url).toBe('https://api.x.ai/v1/images/generations');
    expect(sent(upstream)).toEqual({ model: 'grok-imagine-image', prompt: 'a cat', n: 2 });
    const outcome = imagesService.read!(
      { data: [{ b64_json: 'x' }, { b64_json: 'y' }], usage: { cost_in_usd_ticks: 400_000_000 } },
      { target: xai, request, upstream },
    );
    expect(outcome.reportedCostUsd).toBeCloseTo(0.04);
    expect(outcome.units).toBe(2);
  });

  it('translates Gemini generation and edit', () => {
    const g = google('gemini-2.5-flash-image');
    const request = parsed(
      parseImageEditRequest(
        { model: 'g', prompt: 'make it blue', size: '1024x1024' },
        [png],
        undefined,
      ),
    );
    const upstream = imagesService.upstream(g, request)!;
    expect(upstream.url).toContain('/v1beta/models/gemini-2.5-flash-image:generateContent');
    expect(sent(upstream)).toEqual({
      contents: [
        {
          parts: [
            { inlineData: { mimeType: 'image/png', data: png.buffer.toString('base64') } },
            { text: 'make it blue' },
          ],
        },
      ],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } },
    });
    const outcome = imagesService.read!(
      {
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] } },
        ],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1290 },
      },
      { target: g, request, upstream },
    );
    expect(outcome.units).toBe(1);
    expect(outcome.clientBody).toMatchObject({
      data: [{ b64_json: 'AAAA', mime_type: 'image/png' }],
      usage: { input_tokens: 5, output_tokens: 1290 },
    });
    expect(imagesService.cost!({ target: g, request, upstream, outcome, pricing: undefined })).toBe(
      0.039,
    );
  });

  it('sends xAI edits as JSON and OpenAI edits as multipart', () => {
    const request = parsed(
      parseImageEditRequest({ model: 'm', prompt: 'p', n: '1' }, [png], undefined),
    );
    const xai = imagesService.upstream(
      at('xai', 'grok-imagine-image', 'https://api.x.ai'),
      request,
    )!;
    expect(sent(xai)).toMatchObject({
      model: 'grok-imagine-image',
      prompt: 'p',
      n: 1,
      image: { type: 'image_url', url: `data:image/png;base64,${png.buffer.toString('base64')}` },
    });
    const openai = imagesService.upstream(target({ model: 'gpt-image-1' }), request)!;
    expect(openai.url).toBe('https://api.openai.com/v1/images/edits');
    const form = openai.body as FormData;
    expect(form.get('model')).toBe('gpt-image-1');
    expect(form.get('prompt')).toBe('p');
    expect(form.get('image')).toBeInstanceOf(Blob);
  });
});

describe('speechService', () => {
  it('validates input and format', () => {
    expect(parseSpeechRequest({ model: 'm' }).ok).toBe(false);
    expect(parseSpeechRequest({ model: 'm', input: 'x', response_format: 'ogg' }).ok).toBe(false);
    expect(parsed(parseSpeechRequest({ model: 'm', input: 'hey' })).params).toEqual({
      characters: 3,
      response_format: 'mp3',
    });
  });

  it('passes OpenAI-compatible providers through', () => {
    const request = parsed(parseSpeechRequest({ model: 'o/tts-1', input: 'hi', voice: 'alloy' }));
    const upstream = speechService.upstream(target({ model: 'tts-1' }), request)!;
    expect(upstream.url).toBe('https://api.openai.com/v1/audio/speech');
    expect(sent(upstream)).toEqual({ model: 'tts-1', input: 'hi', voice: 'alloy' });
    const outcome = speechService.readBinary!({
      target: target({ model: 'tts-1' }),
      request,
      upstream,
    });
    expect(outcome.units).toBe(2);
    expect(
      speechService.cost!({
        target: target({ model: 'tts-1' }),
        request,
        upstream,
        outcome,
        pricing: undefined,
      }),
    ).toBeCloseTo(0.00003);
  });

  it('wraps Gemini PCM in a WAV container', () => {
    const g = google('gemini-2.5-flash-preview-tts');
    const request = parsed(parseSpeechRequest({ model: 'g', input: 'oi', voice: 'alloy' }));
    const upstream = speechService.upstream(g, request)!;
    expect(sent(upstream)).toMatchObject({
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
      },
    });
    const pcm = Buffer.from([1, 0, 2, 0]);
    const outcome = speechService.read!(
      {
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcm.toString('base64'),
                  },
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 30 },
      },
      { target: g, request, upstream },
    );
    expect(outcome.clientBinary?.contentType).toBe('audio/wav');
    expect(outcome.clientBinary?.body.equals(pcmToWav(pcm, 24_000))).toBe(true);
    expect(outcome.clientBinary?.body.subarray(0, 4).toString()).toBe('RIFF');
    expect(outcome.usage).toMatchObject({ inputTokens: 4, outputTokens: 30 });
  });

  it('speaks the xAI, ElevenLabs and Deepgram dialects', () => {
    const request = parsed(
      parseSpeechRequest({ model: 'm', input: 'hi', voice: 'eve', response_format: 'wav' }),
    );
    const xai = speechService.upstream(at('xai', 'grok-tts', 'https://api.x.ai'), request)!;
    expect(xai.url).toBe('https://api.x.ai/v1/tts');
    expect(sent(xai)).toEqual({ text: 'hi', voice_id: 'eve', language: 'auto' });

    const eleven = at('elevenlabs', 'eleven_flash_v2_5', 'https://api.elevenlabs.io');
    const el = speechService.upstream(eleven, request)!;
    expect(el.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/eve?output_format=wav_24000');
    expect(sent(el)).toEqual({ text: 'hi', model_id: 'eleven_flash_v2_5' });
    const dg = speechService.upstream(
      at('deepgram', 'aura-2-thalia-en', 'https://api.deepgram.com'),
      request,
    )!;
    expect(dg.url).toBe(
      'https://api.deepgram.com/v1/speak?model=aura-2-thalia-en&encoding=linear16&container=wav',
    );
    expect(sent(dg)).toEqual({ text: 'hi' });
  });
});

describe('transcriptionsService', () => {
  const file = { buffer: Buffer.from('audio'), mimetype: 'audio/wav', originalname: 'a.wav' };

  it('passes OpenAI-compatible providers through as multipart', () => {
    const request = parsed(parseAudioFileRequest({ model: 'o/whisper-1', language: 'pt' }, file));
    const upstream = transcriptionsService.upstream(target({ model: 'whisper-1' }), request)!;
    expect(upstream.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    const form = upstream.body as FormData;
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBe('pt');
  });

  it('translates Gemini and answers the format asked for', () => {
    const g = google('gemini-3.5-flash-lite');
    const json = {
      candidates: [{ content: { parts: [{ text: ' Bom dia. ' }] } }],
      usageMetadata: { promptTokenCount: 112, candidatesTokenCount: 16 },
    };
    const asJson = parsed(parseAudioFileRequest({ model: 'g' }, file));
    const upstream = transcriptionsService.upstream(g, asJson)!;
    expect(upstream.url).toContain('/v1beta/models/gemini-3.5-flash-lite:generateContent');
    const body = sent(upstream) as { contents: { parts: Record<string, unknown>[] }[] };
    expect(body.contents[0]!.parts[0]).toEqual({
      inlineData: { mimeType: 'audio/wav', data: file.buffer.toString('base64') },
    });
    const outcome = transcriptionsService.read!(json, { target: g, request: asJson, upstream });
    expect(outcome.clientBody).toEqual({ text: 'Bom dia.' });
    expect(outcome.usage).toMatchObject({ inputTokens: 112, outputTokens: 16 });

    const asText = parsed(parseAudioFileRequest({ model: 'g', response_format: 'text' }, file));
    const text = transcriptionsService.read!(json, { target: g, request: asText, upstream });
    expect(text.clientBinary?.body.toString()).toBe('Bom dia.');

    const asStream = parsed(parseAudioFileRequest({ model: 'g', stream: 'true' }, file));
    const stream = transcriptionsService.read!(json, { target: g, request: asStream, upstream });
    expect(stream.clientEvents).toEqual([
      { type: 'transcript.text.delta', delta: 'Bom dia.' },
      { type: 'transcript.text.done', text: 'Bom dia.' },
    ]);
  });

  it('translates Deepgram and bills by the minute', () => {
    const dg = at('deepgram', 'nova-3', 'https://api.deepgram.com');
    const request = parsed(parseAudioFileRequest({ model: 'd' }, file));
    const upstream = transcriptionsService.upstream(dg, request)!;
    expect(upstream.url).toBe(
      'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&detect_language=true',
    );
    expect(Buffer.isBuffer(upstream.body)).toBe(true);
    expect(upstream.headers).toEqual({ 'Content-Type': 'audio/wav' });
    const outcome = transcriptionsService.read!(
      {
        metadata: { duration: 60, request_id: 'r1' },
        results: { channels: [{ alternatives: [{ transcript: 'hello' }] }] },
      },
      { target: dg, request, upstream },
    );
    expect(outcome.clientBody).toEqual({ text: 'hello', usage: { type: 'duration', seconds: 60 } });
    expect(outcome.units).toBe(60);
    expect(outcome.upstreamId).toBe('r1');
    const cost = transcriptionsService.cost!({
      target: dg,
      request,
      upstream,
      outcome,
      pricing: undefined,
    });
    expect(cost).toBeGreaterThan(0);
  });

  it('translates ElevenLabs speech-to-text', () => {
    const el = at('elevenlabs', 'scribe_v1', 'https://api.elevenlabs.io');
    const request = parsed(
      parseAudioFileRequest({ model: 'e', response_format: 'verbose_json' }, file),
    );
    const upstream = transcriptionsService.upstream(el, request)!;
    expect(upstream.url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    expect((upstream.body as FormData).get('model_id')).toBe('scribe_v1');
    const outcome = transcriptionsService.read!(
      { text: 'oi', language_code: 'por', audio_duration_secs: 4.2 },
      { target: el, request, upstream },
    );
    expect(outcome.clientBody).toMatchObject({
      task: 'transcribe',
      text: 'oi',
      language: 'por',
      duration: 4.2,
    });
  });
});

describe('classify and segment', () => {
  const jina = at('jina', 'jina-embeddings-v3', 'https://api.jina.ai');

  it('validates the bodies', () => {
    expect(parseClassifyRequest({ model: 'm', input: ['a'] }).ok).toBe(false);
    expect(parseSegmentRequest({}).ok).toBe(false);
    expect(parsed(parseSegmentRequest({ content: 'abc' })).model).toBe('jina/segmenter');
  });

  it('only reaches Jina or a custom server', () => {
    const request = parsed(parseClassifyRequest({ model: 'j', input: ['a'], labels: ['x', 'y'] }));
    expect(classifyService.upstream(target(), request)).toBeNull();
    const upstream = classifyService.upstream(jina, request)!;
    expect(upstream.url).toBe('https://api.jina.ai/v1/classify');
    expect(sent(upstream)).toEqual({
      model: 'jina-embeddings-v3',
      input: ['a'],
      labels: ['x', 'y'],
    });
    expect(
      classifyService.read!({ usage: { total_tokens: 9 } }, { target: jina, request, upstream })
        .usage,
    ).toBeDefined();
  });

  it('sends the segmenter no model', () => {
    const request = parsed(parseSegmentRequest({ content: 'abc', return_chunks: true }));
    const upstream = segmentService.upstream(jina, request)!;
    expect(upstream.url).toBe('https://api.jina.ai/v1/segment');
    expect(sent(upstream)).toEqual({ content: 'abc', return_chunks: true });
    expect(
      segmentService.read!({ usage: { tokens: 12 } }, { target: jina, request, upstream }).usage,
    ).toEqual({ inputTokens: 12 });
  });
});
