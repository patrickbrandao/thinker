import { EFFORT_SCALE, type LocalModelReport as ModelReport } from 'thinker-shared';
import type {
  LocalModelCapability,
  LocalModelReasoning,
} from '../../entities/custom-provider.entity';

/**
 * Per-model facts of a local server in Thinker's vocabulary: what each
 * runtime reports about reasoning levels and its own sampling values.
 * Sources: docs/externos/local/local-{lmstudio,ollama,llamacpp}.md.
 */

export type LocalModelReport = ModelReport<LocalModelCapability>;

/** Sampling params a server may apply on its own, by request field name. */
export const LOCAL_SAMPLING_PARAMS = [
  'temperature',
  'top_p',
  'top_k',
  'min_p',
  'typical_p',
  'repeat_penalty',
  'repetition_penalty',
  'repeat_last_n',
  'presence_penalty',
  'frequency_penalty',
  'dry_multiplier',
  'xtc_probability',
] as const;

const SCALE = EFFORT_SCALE as readonly string[];
const COMMON_LEVELS = ['low', 'medium', 'high'];
const GRADED = SCALE.filter((level) => level !== 'none');

/**
 * A model that only turns reasoning on or off still takes `reasoning_effort`:
 * `none` is off, and every runtime reads `medium` as on.
 */
export const ON_EFFORT = 'medium';

function inScaleOrder(levels: Iterable<string>): string[] {
  const set = new Set(levels);
  return SCALE.filter((level) => set.has(level));
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function reasoning(efforts: string[], wanted: string | undefined): LocalModelReasoning {
  return wanted && efforts.includes(wanted) ? { efforts, default: wanted } : { efforts };
}

/**
 * LM Studio `capabilities.reasoning` (`allowed_options`, `default`).
 * `/v1/chat/completions` answers 400 to `max`, `on` and `off`.
 */
export function lmStudioReasoning(value: unknown): LocalModelReasoning | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { allowed_options, default: fallback } = value as Record<string, unknown>;
  const options = strings(allowed_options);
  if (options.length === 0) return undefined;
  const graded = options.filter((o) => GRADED.includes(o) && o !== 'max');
  const off = options.includes('off') || options.includes('none') ? ['none'] : [];
  // `on` next to graded levels is redundant; alone it means "always reasons".
  const on = graded.length === 0 && off.length > 0 && options.includes('on') ? [ON_EFFORT] : [];
  const efforts = inScaleOrder([...off, ...graded, ...on]);
  const named =
    fallback === 'off'
      ? 'none'
      : fallback === 'on' && graded.length === 0
        ? ON_EFFORT
        : typeof fallback === 'string'
          ? fallback
          : undefined;
  return reasoning(efforts, named);
}

/** Ollama `/api/show` `thinking` (`values`: booleans and level names). */
export function ollamaReasoning(
  thinking: unknown,
  family: string | undefined,
): LocalModelReasoning {
  const { values, default: fallback } = (thinking ?? {}) as Record<string, unknown>;
  if (!Array.isArray(values) || values.length === 0) {
    // Ollama before 0.34.3: gpt-oss has levels, the rest only turn on and off.
    return /gpt-?oss/i.test(family ?? '')
      ? { efforts: ['low', 'medium', 'high'] }
      : { efforts: ['none', ON_EFFORT] };
  }
  const graded = strings(values).filter((v) => GRADED.includes(v));
  const off = values.includes(false) ? ['none'] : [];
  // `true` next to named levels is the model's full effort, which `high` selects.
  const full = graded.length > 0 && values.includes(true) ? 'high' : ON_EFFORT;
  const on =
    graded.length > 0 ? (values.includes(true) ? [full] : []) : off.length > 0 ? [full] : [];
  const named =
    fallback === false || fallback === 'off'
      ? 'none'
      : fallback === true
        ? full
        : typeof fallback === 'string'
          ? fallback
          : undefined;
  return reasoning(inScaleOrder([...off, ...graded, ...on]), named);
}

/** Traces of a reasoning model in a llama.cpp chat template (no field says it). */
const LLAMA_REASONING_TEMPLATE =
  /enable_thinking|reasoning_content|reasoning_effort|<think|\[THINK\]|<\|channel\|?>|START_THINKING|thinking/;

export interface LlamaTemplateFacts {
  chat_template?: unknown;
  chat_template_caps?: unknown;
}

/** Reasoning and tool support of a llama.cpp chat template; undefined = unknown. */
export function llamaTemplateFacts(props: LlamaTemplateFacts | null): {
  tools?: boolean;
  reasoning?: boolean;
  levels?: LocalModelReasoning;
} {
  const template = typeof props?.chat_template === 'string' ? props.chat_template : undefined;
  const caps =
    props?.chat_template_caps && typeof props.chat_template_caps === 'object'
      ? (props.chat_template_caps as Record<string, unknown>)
      : undefined;
  const tools =
    caps && 'supports_tool_calls' in caps
      ? caps.supports_tools === true && caps.supports_tool_calls === true
      : undefined;
  const reasons =
    caps?.supports_reasoning_effort === true ||
    caps?.supports_preserve_reasoning === true ||
    (template !== undefined && LLAMA_REASONING_TEMPLATE.test(template));
  if (!reasons) return { tools, reasoning: template === undefined ? undefined : false };

  // Builds before b11944 take levels without saying which.
  if (caps?.supports_reasoning_effort === true && !Array.isArray(caps.reasoning_effort_levels)) {
    return { tools, reasoning: true };
  }
  const listed = strings(caps?.reasoning_effort_levels);
  const rejected = strings(caps?.reasoning_effort_rejected);
  let graded = listed.filter((level) => GRADED.includes(level));
  const everyLevel = graded.length === GRADED.length;
  if (everyLevel) {
    // A template that prints the level verbatim (gpt-oss) lists the whole
    // scale; the model only knows these three.
    graded = COMMON_LEVELS;
  } else if (listed.length > 0 && Array.isArray(caps?.reasoning_effort_rejected)) {
    // The list leaves out a level equal to the template's own default; what
    // the template refuses is listed apart (b12431+).
    graded = [...graded, ...COMMON_LEVELS];
  }
  graded = graded.filter((level) => !rejected.includes(level));
  const canStop =
    (template !== undefined && /enable_thinking/.test(template)) ||
    (listed.includes('none') && !everyLevel);
  const off = canStop && !rejected.includes('none') ? ['none'] : [];
  const on = graded.length === 0 && off.length > 0 ? [ON_EFFORT] : [];
  return {
    tools,
    reasoning: true,
    levels: { efforts: inScaleOrder([...off, ...graded, ...on]) },
  };
}

/** Finite known sampling values, without the noise of 32-bit floats (0.949999988). */
export function samplingParams(source: unknown): Record<string, number> | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const name of LOCAL_SAMPLING_PARAMS) {
    const value = (source as Record<string, unknown>)[name];
    if (typeof value === 'number' && Number.isFinite(value)) out[name] = Number(value.toFixed(4));
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Sampling values Ollama applies to a model: the Modelfile `parameters`
 * (`name value` per line) over the author's `general.sampling.*` metadata.
 */
export function ollamaSamplingParams(
  parameters: string | undefined,
  modelInfo: Record<string, unknown> | undefined,
): Record<string, number> | undefined {
  const raw: Record<string, unknown> = {
    temperature: modelInfo?.['general.sampling.temp'],
    top_p: modelInfo?.['general.sampling.top_p'],
    presence_penalty: modelInfo?.['general.sampling.penalty_present'],
    frequency_penalty: modelInfo?.['general.sampling.penalty_freq'],
  };
  for (const line of (parameters ?? '').split('\n')) {
    const [name, value] = line.trim().split(/\s+/);
    if (name && value !== undefined && name in raw) raw[name] = Number(value);
  }
  return samplingParams(raw);
}

/** Splits yes/no/unknown flags in the two lists a model stores. */
export function capabilityLists(
  flags: Partial<Record<LocalModelCapability, boolean | undefined>>,
): {
  capabilities?: LocalModelCapability[];
  unsupported?: LocalModelCapability[];
} {
  const names = Object.keys(flags) as LocalModelCapability[];
  const yes = names.filter((name) => flags[name] === true);
  const no = names.filter((name) => flags[name] === false);
  return {
    ...(yes.length ? { capabilities: yes } : {}),
    ...(no.length ? { unsupported: no } : {}),
  };
}
