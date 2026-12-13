import {
  parseCohere,
  parseDeepgram,
  parseElevenLabs,
  parseJina,
  voyageModels,
} from './media-provider-parsers';
import { filterNonChatModels } from './provider-model-fetcher.service';
import type { DiscoveredModel } from './model-fetcher';

const typed = (models: DiscoveredModel[], key: string) =>
  filterNonChatModels(models, key).map((m) => [m.id, m.outputModalities?.[0]]);

describe('media provider listings', () => {
  it('reads ElevenLabs voices models and adds the unlisted Scribe ones', () => {
    const models = parseElevenLabs(
      [
        { model_id: 'eleven_v4', name: 'Eleven v4', can_do_text_to_speech: true },
        { model_id: 'eleven_english_sts_v2', can_do_text_to_speech: false },
      ],
      'elevenlabs',
    );
    expect(models[0]!.displayName).toBe('Eleven v4');
    expect(typed(models, 'elevenlabs')).toEqual([
      ['eleven_v4', 'speech'],
      ['scribe_v3', 'transcription'],
      ['scribe_v2', 'transcription'],
      ['scribe_v2_medical', 'transcription'],
      ['scribe_v1', 'transcription'],
    ]);
    expect(parseElevenLabs({ detail: 'x' }, 'elevenlabs')).toEqual([]);
  });

  it('dedupes Deepgram entries by canonical name and keeps batch STT only', () => {
    const models = parseDeepgram(
      {
        stt: [
          { canonical_name: 'nova-3-general', batch: true, languages: ['en'] },
          { canonical_name: 'nova-3-general', batch: true, languages: ['pt'] },
          { canonical_name: 'live-only', batch: false },
        ],
        tts: [{ canonical_name: 'aura-2-thalia-en' }],
      },
      'deepgram',
    );
    expect(typed(models, 'deepgram')).toEqual([
      ['nova-3', 'transcription'],
      ['nova-2', 'transcription'],
      ['nova-3-general', 'transcription'],
      ['aura-2-thalia-en', 'speech'],
    ]);
  });

  it('strips the Jina prefix and types embeddings and rerankers', () => {
    const models = parseJina(
      {
        data: [
          {
            id: 'jina-ai/jina-embeddings-v4',
            output_modalities: ['embeddings'],
            context_length: 32768,
            pricing: { prompt: '0.00000005' },
          },
          { id: 'jina-ai/jina-reranker-v3', output_modalities: ['text'] },
          { id: 'jina-ai/reader-lm', output_modalities: ['text'] },
        ],
      },
      'jina',
    );
    expect(typed(models, 'jina')).toEqual([
      ['jina-embeddings-v4', 'embeddings'],
      ['jina-reranker-v3', 'rerank'],
    ]);
    expect(models[0]).toMatchObject({ contextWindow: 32768, inputPricePerToken: 5e-8 });
  });

  it('maps Cohere endpoints to chat and services', () => {
    const models = parseCohere(
      {
        models: [
          { name: 'command-a-03-2025', endpoints: ['chat'], context_length: 288000 },
          { name: 'embed-v4.0', endpoints: ['embed', 'embed_image'] },
          { name: 'rerank-v3.5', endpoints: ['rerank'] },
          { name: 'old', endpoints: ['generate'] },
        ],
      },
      'cohere',
    );
    expect(typed(models, 'cohere')).toEqual([
      ['command-a-03-2025', undefined],
      ['embed-v4.0', 'embeddings'],
      ['rerank-v3.5', 'rerank'],
    ]);
  });

  it('carries the Voyage models, which have no listing', () => {
    const voyage = typed(voyageModels('voyage'), 'voyage');
    expect(voyage).toContainEqual(['voyage-4', 'embeddings']);
    expect(voyage).toContainEqual(['rerank-3', 'rerank']);
  });
});
