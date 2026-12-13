import { stripVendorPrefix } from '../../common/constants/openai-models';

/**
 * Normalize third-party TypeSafe model slugs (e.g. `typesafe/jev-1.14`,
 * `~typesafe/jev-latest`, `typesafe-ai/jev`) into TypeSafe's canonical model ID.
 */
export function normalizeTypeSafeModelSlug(model: string): string {
  const stripped = model.replace(/^~?typesafe(?:-ai)?\//i, '');
  if (stripped === 'jev') return 'jev-latest';
  if (stripped === 'jev-1.14') return 'jev-1.14.0';
  if (stripped === 'jev-1.13') return 'jev-1.13.0';
  return stripped;
}

/**
 * Strip vendor prefix from model name (e.g. "anthropic/claude-sonnet-4" → "claude-sonnet-4").
 * Models synced from OpenRouter use vendor prefixes, but native APIs expect bare names.
 */
export function stripModelPrefix(model: string, endpointKey: string): string {
  // OpenRouter expects vendor prefixes.
  if (endpointKey === 'openrouter') return model;
  if (endpointKey === 'typesafe') return normalizeTypeSafeModelSlug(model);
  if (endpointKey === 'commandcode' || endpointKey === 'commandcode-anthropic') {
    return model.startsWith('commandcode/') ? model.slice('commandcode/'.length) : model;
  }
  // Custom providers, Fireworks, Groq, Hugging Face, Kilo, Atlas Cloud, Eden AI, Requesty, Nous, NVIDIA NIM, Ollama, Pioneer, and ClinePass: model IDs from these APIs contain
  // legitimate slash segments (e.g. "accounts/fireworks/models/deepseek-v3p1",
  // "MiniMaxAI/MiniMax-2.7", "meta-llama/llama-guard-4-12b", "anthropic/claude-sonnet-4.5",
  // "cline-pass/deepseek-v4-flash"). Stripping would mangle the name the upstream API expects.
  if (
    endpointKey === 'custom' ||
    endpointKey === 'vertex-openapi' ||
    endpointKey === 'fireworks' ||
    endpointKey === 'groq' ||
    endpointKey === 'huggingface' ||
    endpointKey === 'kilo' ||
    endpointKey === 'atlascloud' ||
    endpointKey === 'edenai' ||
    endpointKey === 'requesty' ||
    endpointKey === 'nous' ||
    endpointKey === 'nvidia' ||
    endpointKey === 'cline-pass' ||
    endpointKey === 'ollama' ||
    endpointKey === 'ollama-cloud' ||
    // LM Studio serves hub ids such as `qwen/qwen3-8b`; llama-server echoes
    // whatever `--alias` or file path it was started with.
    endpointKey === 'lmstudio' ||
    endpointKey === 'llamacpp' ||
    endpointKey === 'pioneer'
  )
    return model;
  return stripVendorPrefix(model);
}
