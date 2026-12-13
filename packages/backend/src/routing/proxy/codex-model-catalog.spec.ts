import { CODEX_BASE_INSTRUCTIONS } from './codex-base-instructions';
import { codexModelCatalog, toCodexModelInfo } from './codex-model-catalog';
import { UNKNOWN_FACTS } from './model-list-facts';

const source = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  displayName: id,
  contextLength: 200_000,
  facts: { ...UNKNOWN_FACTS, ...over },
});

describe('codexModelCatalog', () => {
  it('publishes every field Codex requires', () => {
    const info = toCodexModelInfo(
      source('openai/gpt-5.5', {
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'high',
        supportedParameters: ['verbosity'],
      }),
      2,
    );
    expect(info).toMatchObject({
      slug: 'openai/gpt-5.5',
      display_name: 'openai/gpt-5.5',
      shell_type: 'shell_command',
      visibility: 'list',
      supported_in_api: true,
      priority: 2,
      support_verbosity: true,
      truncation_policy: { mode: 'tokens', limit: 10000 },
      experimental_supported_tools: [],
      default_reasoning_level: 'high',
      apply_patch_tool_type: 'freeform',
      context_window: 200_000,
      input_modalities: ['text', 'image'],
    });
    expect(info.supported_reasoning_levels.map((l) => l.effort)).toEqual(['low', 'medium', 'high']);
    expect(info.supported_reasoning_levels.every((l) => l.description.length > 0)).toBe(true);
    expect(info.base_instructions).toBe(CODEX_BASE_INSTRUCTIONS);
    expect(info.base_instructions.length).toBeGreaterThan(1000);
  });

  it('keeps unknown models conservative', () => {
    const info = toCodexModelInfo(
      { ...source('auto', { imageInput: false }), contextLength: null },
      0,
    );
    expect(info.supported_reasoning_levels).toEqual([]);
    expect(info.default_reasoning_level).toBeNull();
    expect(info.apply_patch_tool_type).toBeNull();
    expect(info.supports_reasoning_summary_parameter).toBe(false);
    expect(info.input_modalities).toEqual(['text']);
    expect(info).not.toHaveProperty('context_window');
  });

  it('takes one model of each provider per round', () => {
    const grouped = (id: string, group: string) => ({ ...source(id), group });
    const { models } = codexModelCatalog([
      source('auto'),
      grouped('a/1', 'a'),
      grouped('a/2', 'a'),
      grouped('a/3', 'a'),
      grouped('b/1', 'b'),
      source('virtual'),
    ]);
    expect(models.map((m) => m.slug)).toEqual(['auto', 'virtual', 'a/1', 'b/1', 'a/2', 'a/3']);
  });

  it('keeps list order, drops repeated slugs and stays under the size limit', () => {
    const many = Array.from({ length: 200 }, (_, i) => source(`m${i}`));
    const { models } = codexModelCatalog([source('auto'), source('auto'), ...many]);
    expect(models[0].slug).toBe('auto');
    expect(models[1].slug).toBe('m0');
    expect(models.map((m) => m.priority)).toEqual(models.map((_, i) => i));
    expect(models.length).toBeLessThan(200);
    expect(models.length).toBeGreaterThan(20);
    expect(Buffer.byteLength(JSON.stringify({ models }))).toBeLessThan(1024 * 1024);
  });
});
