import { EFFORT_SCALE, type ModelParamDefinition } from 'thinker-shared';
import type { LocalServerType } from '../../common/constants/local-servers';
import type { CustomProviderModel } from '../../entities/custom-provider.entity';

/**
 * Request params of a local server's `/v1/chat/completions`, per runtime.
 * modelparams describes cloud models only; these come from the runtimes'
 * own sources (docs/externos/local/local-{lmstudio,ollama,llamacpp}.md).
 *
 * The list is also what the per-route fit keeps (param-fit.ts drops sampling
 * params a route does not list), so it holds every sampling field the runtime
 * honours, and only those. `default` is set only when the server reported it:
 * the model's own settings override the documented defaults.
 */

const temperature: ModelParamDefinition = {
  path: 'temperature',
  type: 'number',
  label: 'Temperature',
  description: 'Randomness of the output. Lower is more focused, higher more varied.',
  range: { min: 0, max: 2, step: 0.05 },
  group: 'sampling',
};
const topP: ModelParamDefinition = {
  path: 'top_p',
  type: 'number',
  label: 'Top P',
  description: 'Samples only from the most likely tokens whose probabilities add up to this value.',
  range: { min: 0, max: 1, step: 0.01 },
  group: 'sampling',
};
const topK: ModelParamDefinition = {
  path: 'top_k',
  type: 'integer',
  label: 'Top K',
  description: 'Samples only from this many of the most likely tokens. 0 turns the limit off.',
  range: { min: 0, max: 500, step: 1 },
  group: 'sampling',
};
const minP: ModelParamDefinition = {
  path: 'min_p',
  type: 'number',
  label: 'Min P',
  description: 'Drops tokens less likely than this fraction of the most likely one.',
  range: { min: 0, max: 1, step: 0.01 },
  group: 'sampling',
};
const penalty = (path: 'frequency_penalty' | 'presence_penalty', label: string) =>
  ({
    path,
    type: 'number',
    label,
    description:
      path === 'frequency_penalty'
        ? 'Penalizes tokens by how often they already appeared.'
        : 'Penalizes tokens that already appeared at least once.',
    range: { min: -2, max: 2, step: 0.05 },
    group: 'sampling',
  }) satisfies ModelParamDefinition;
const penalties = [
  penalty('frequency_penalty', 'Frequency penalty'),
  penalty('presence_penalty', 'Presence penalty'),
];
const repeatPenalty: ModelParamDefinition = {
  path: 'repeat_penalty',
  type: 'number',
  label: 'Repeat penalty',
  description: 'Penalizes repeated sequences. 1 turns it off.',
  range: { min: 0.1, max: 2, step: 0.01 },
  group: 'sampling',
};
/** The name vLLM and SGLang use, after Hugging Face's generation config. */
const repetitionPenalty: ModelParamDefinition = {
  ...repeatPenalty,
  path: 'repetition_penalty',
  label: 'Repetition penalty',
};
const seed: ModelParamDefinition = {
  path: 'seed',
  type: 'integer',
  label: 'Seed',
  description: 'Fixes the random sequence for repeatable answers. -1 picks a random one.',
  range: { min: -1, max: 2147483647, step: 1 },
  group: 'sampling',
};
const maxTokens: ModelParamDefinition = {
  path: 'max_tokens',
  type: 'integer',
  label: 'Max tokens',
  description: 'Longest answer the model may write, reasoning included.',
  range: { min: 1, step: 1 },
  group: 'generation_length',
};

const RUNTIME_PARAMS: Readonly<Record<LocalServerType, readonly ModelParamDefinition[]>> = {
  // top_k, min_p, repeat_penalty and num_ctx are ignored on this route: they
  // only work through the Modelfile.
  ollama: [
    maxTokens,
    temperature,
    topP,
    ...penalties,
    seed,
    {
      path: 'keep_alive',
      type: 'string',
      label: 'Keep alive',
      description:
        'How long the model stays in memory after the answer, such as 10m or 1h (Ollama 0.35 or later).',
      group: 'provider_metadata',
    },
  ],
  lmstudio: [
    maxTokens,
    temperature,
    topP,
    topK,
    minP,
    repeatPenalty,
    ...penalties,
    seed,
    {
      path: 'ttl',
      type: 'integer',
      label: 'Idle TTL (seconds)',
      description:
        'Unloads the model after this long without requests. Only applies when this request loads it.',
      range: { min: 1, step: 1 },
      group: 'provider_metadata',
    },
  ],
  llamacpp: [
    maxTokens,
    temperature,
    topP,
    topK,
    minP,
    {
      path: 'typical_p',
      type: 'number',
      label: 'Typical P',
      description: 'Locally typical sampling. 1 turns it off.',
      range: { min: 0, max: 1, step: 0.01 },
      group: 'sampling',
    },
    repeatPenalty,
    {
      path: 'repeat_last_n',
      type: 'integer',
      label: 'Repeat window',
      description: 'How many of the last tokens the repeat penalty looks at. 0 turns it off.',
      range: { min: 0, step: 1 },
      group: 'sampling',
    },
    ...penalties,
    {
      path: 'dry_multiplier',
      type: 'number',
      label: 'DRY multiplier',
      description: 'Strength of the DRY repetition penalty. 0 turns it off.',
      range: { min: 0, max: 5, step: 0.05 },
      group: 'sampling',
    },
    {
      path: 'xtc_probability',
      type: 'number',
      label: 'XTC probability',
      description: 'Chance of removing the most likely tokens for more variety. 0 turns it off.',
      range: { min: 0, max: 1, step: 0.01 },
      group: 'sampling',
    },
    seed,
  ],
  vllm: [maxTokens, temperature, topP, topK, minP, repetitionPenalty, ...penalties, seed],
  sglang: [maxTokens, temperature, topP, topK, minP, repetitionPenalty, ...penalties, seed],
  generic: [
    maxTokens,
    temperature,
    topP,
    topK,
    minP,
    repeatPenalty,
    repetitionPenalty,
    ...penalties,
    seed,
  ],
  searxng: [],
};

/** Levels offered for a model the user marked as reasoning and the server says nothing about. */
const GENERIC_EFFORTS = ['none', 'low', 'medium', 'high'] as const;

/** Runtimes that take any level: they ignore the field for a model that does not reason. */
export function takesAnyEffort(type: LocalServerType): boolean {
  return type !== 'ollama' && type !== 'lmstudio';
}

/**
 * The params of one model of a local server. While nothing is known about its
 * reasoning (an older server, a router model never loaded), the model gets the
 * whole effort scale, so the client's level goes through as it is; Ollama and
 * LM Studio answer 400 to a level they do not take, and get none.
 */
export function localRuntimeParams(
  type: LocalServerType,
  model: CustomProviderModel,
): readonly ModelParamDefinition[] {
  const reasons = model.capabilities?.includes('reasoning') === true;
  const unknown = !reasons && !model.unsupported?.includes('reasoning');
  const out = RUNTIME_PARAMS[type].map((param) => {
    const value = model.params?.[param.path];
    return value === undefined ? param : { ...param, default: value };
  });
  if (!reasons && !(unknown && takesAnyEffort(type))) return out;

  const efforts = unknown ? EFFORT_SCALE : (model.reasoning?.efforts ?? GENERIC_EFFORTS);
  if (efforts.length > 0) {
    const onOff = efforts.length === 2 && efforts[0] === 'none' && efforts[1] === 'medium';
    out.push({
      path: 'reasoning_effort',
      type: 'enum',
      label: 'Reasoning effort',
      description: onOff
        ? 'This model only turns reasoning on or off: none is off, medium is on.'
        : 'How much the model reasons before answering.',
      values: [...efforts],
      ...(model.reasoning?.default ? { default: model.reasoning.default } : {}),
      group: 'reasoning',
    });
  }
  if (type === 'llamacpp') {
    out.push({
      path: 'reasoning_budget_tokens',
      type: 'integer',
      label: 'Reasoning budget (tokens)',
      description: 'Most tokens the model may spend reasoning. 0 ends it at once, -1 is unlimited.',
      range: { min: -1, step: 1 },
      group: 'reasoning',
    });
  }
  return out;
}
