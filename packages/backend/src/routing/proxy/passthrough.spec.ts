import { countTokensBody, passthroughUrl, resolvePassthroughTarget } from './passthrough';

describe('passthrough routes', () => {
  it('resolves provider/model and bare model ids', () => {
    const prefixed = resolvePassthroughTarget('openai/text-embedding-3-small')!;
    expect(prefixed.provider).toBe('openai');
    expect(prefixed.model).toBe('text-embedding-3-small');
    expect(passthroughUrl(prefixed, 'embeddings')).toBe('https://api.openai.com/v1/embeddings');
    expect(passthroughUrl(prefixed, 'transcriptions')).toBe(
      'https://api.openai.com/v1/audio/transcriptions',
    );
    const claude = resolvePassthroughTarget('claude-opus-5-5')!;
    expect(claude.provider).toBe('anthropic');
    expect(passthroughUrl(claude, 'count_tokens')).toBe(
      'https://api.anthropic.com/v1/messages/count_tokens',
    );
    expect(passthroughUrl(claude, 'embeddings')).toBeNull();
  });

  it('resolves the id /v1/models publishes for a listed model', () => {
    const listed = (provider: string, id: string) =>
      ({ provider, id, authType: 'api_key', outputModalities: ['embeddings'] }) as never;
    const catalog = [
      listed('nvidia', 'nvidia/nemotron-3.5-embed-1b'),
      listed('openrouter', 'acme/embed-5-fast'),
    ];
    const resolve = (id: string) => {
      const target = resolvePassthroughTarget(id, catalog);
      return target && [target.provider, target.model];
    };
    // The prefix is part of NVIDIA's own id.
    expect(resolve('nvidia/nemotron-3.5-embed-1b')).toEqual([
      'nvidia',
      'nvidia/nemotron-3.5-embed-1b',
    ]);
    expect(resolve('openrouter/acme/embed-5-fast')).toEqual(['openrouter', 'acme/embed-5-fast']);
    expect(resolve('acme/embed-5-fast')).toEqual(['openrouter', 'acme/embed-5-fast']);
    expect(resolve('openai/text-embedding-3-small')).toEqual(['openai', 'text-embedding-3-small']);
  });

  it('rejects ids no provider claims', () => {
    expect(resolvePassthroughTarget('auto')).toBeNull();
    expect(resolvePassthroughTarget('')).toBeNull();
  });

  it('keeps only the fields count_tokens accepts', () => {
    expect(
      countTokensBody(
        { model: 'x', messages: [], max_tokens: 10, stream: true, system: 's' },
        'claude-opus-5-5',
      ),
    ).toEqual({ model: 'claude-opus-5-5', messages: [], system: 's' });
  });

  it('applies baseUrlOverride without duplicating /v1', () => {
    const claude = resolvePassthroughTarget('claude-opus-5-5')!;
    expect(passthroughUrl(claude, 'count_tokens', 'https://gw.example.com')).toBe(
      'https://gw.example.com/v1/messages/count_tokens',
    );
    expect(passthroughUrl(claude, 'count_tokens', 'https://gw.example.com/v1/')).toBe(
      'https://gw.example.com/v1/messages/count_tokens',
    );
    const openai = resolvePassthroughTarget('openai/gpt-5')!;
    expect(passthroughUrl(openai, 'input_tokens', 'https://gw.example.com/v1')).toBe(
      'https://gw.example.com/v1/responses/input_tokens',
    );
  });
});
