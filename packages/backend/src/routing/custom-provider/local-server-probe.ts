import {
  buildLocalServerHeaders,
  localServerRootUrl,
  type LocalServerConfig,
  type LocalServerType,
} from '../../common/constants/local-servers';
import {
  capabilityLists,
  llamaTemplateFacts,
  lmStudioReasoning,
  ollamaReasoning,
  ollamaSamplingParams,
  samplingParams,
  type LlamaTemplateFacts,
  type LocalModelReport,
} from './local-model-facts';
import { classifyProbeError } from './probe-error';

/** One chat or decision model a local server reported. */
export interface LocalProbeModel extends LocalModelReport {
  model_name: string;
  /** Other ids the server answers the same model by (an instance, a variant). */
  aliases?: string[];
  /** True when the server reports the model resident in memory; undefined when unknown. */
  loaded?: boolean;
}

export interface LocalProbeResult {
  /** Server version or build, when the server reports one. */
  version?: string;
  models: LocalProbeModel[];
}

export type ProbeFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Thrown with a user-facing message; the controller maps it to a 400. */
export class LocalProbeError extends Error {}

const EMBEDDING_NAME = /(?:^|[/_\-:])embed(?:ding|dings|ed)?(?:[/_\-:.]|$)|embedder|reranker/i;
/**
 * Architectures LM Studio lists as `llm` that can't chat: image diffusion and
 * encoder-only (BERT family) models.
 */
const NON_CHAT_ARCH = /bert|^sd\d|^flux|diffusion|^clip|^t5$|whisper/i;
/** Per-model detail calls per probe (Ollama `/api/show`, llama.cpp router `/props`). */
const DETAIL_LIMIT = 40;
const DETAIL_CONCURRENCY = 4;

/** How to start each server, for the "nothing is listening" error. */
const START_HINT: Record<LocalServerType, (port: number) => string> = {
  ollama: () => 'Start it with `ollama serve` (or open the Ollama app).',
  lmstudio: (port) =>
    `Start it with \`lms server start --port ${port}\`, or turn on the server in LM Studio's Developer tab.`,
  llamacpp: (port) => `Start it with \`llama-server -m <model.gguf> --port ${port}\`.`,
};

interface ProbeCtx {
  type: LocalServerType;
  port: number;
  root: string;
  headers: Record<string, string>;
  timeoutMs: number;
  fetch: ProbeFetch;
  /** Models whose details are read first, when the server lists too many. */
  first: ReadonlySet<string>;
}

/**
 * Read one JSON endpoint of the server. `optional` endpoints return null on a
 * non-2xx answer instead of failing the probe (version, details, fallbacks).
 */
async function getJson<T>(
  ctx: ProbeCtx,
  path: string,
  opts: { method?: 'GET' | 'POST'; body?: unknown; optional?: boolean } = {},
): Promise<T | null> {
  const url = `${ctx.root}${path}`;
  let res: Response;
  try {
    res = await ctx.fetch(url, {
      method: opts.method ?? 'GET',
      headers: ctx.headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      signal: AbortSignal.timeout(ctx.timeoutMs),
      redirect: 'error',
    });
  } catch (err) {
    if (opts.optional) return null;
    const e = err as Error;
    // AbortSignal.timeout aborts with a TimeoutError; report it as a timeout.
    const error =
      e?.name === 'TimeoutError' ? Object.assign(new Error(e.message), { name: 'AbortError' }) : e;
    const probe = classifyProbeError({ url, error });
    if (probe.kind === 'connection_refused') {
      throw new LocalProbeError(
        `No server is listening on ${url}.\n${START_HINT[ctx.type](ctx.port)}`,
      );
    }
    throw new LocalProbeError(timeoutAware(probe.message, ctx));
  }
  if (!res.ok) {
    if (opts.optional) return null;
    throw new LocalProbeError(classifyProbeError({ url, status: res.status }).message);
  }
  try {
    return (await res.json()) as T;
  } catch {
    if (opts.optional) return null;
    throw new LocalProbeError(
      classifyProbeError({ url, contentType: res.headers.get('content-type') ?? '' }).message,
    );
  }
}

function timeoutAware(message: string, ctx: ProbeCtx): string {
  return message.replace('within 5 s', `within ${Math.round(ctx.timeoutMs / 1000)} s`);
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

/**
 * The window of a model: the one the server runs (or is set to run) it with,
 * else the model's maximum.
 */
function contextFields(running: number | undefined, max: number | undefined) {
  if (running !== undefined) return { context_window: running, context_source: 'loaded' as const };
  return max !== undefined ? { context_window: max, context_source: 'max' as const } : {};
}

function decisionOutput(chats: boolean): Pick<LocalProbeModel, 'output_modalities'> {
  return { output_modalities: chats ? ['text', 'decisions'] : ['decisions'] };
}

/** llama.cpp `output_modalities`: `decisions`. */
function servesDecisions(outputs: string[] | undefined): boolean {
  return outputs?.some((o) => o === 'decisions' || o === 'decision') === true;
}

async function mapLimited<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/* ── Ollama ─────────────────────────────────────────────────────────────── */

interface OllamaTags {
  /** `/api/ps` also reports the loaded `context_length`. */
  models?: {
    name?: string;
    model?: string;
    context_length?: number;
    /** `/api/tags` since 0.30: stands in for a `/api/show` that failed or was skipped. */
    capabilities?: string[];
    details?: { family?: string; context_length?: number };
  }[];
}
interface OllamaShow {
  capabilities?: string[];
  model_info?: Record<string, unknown>;
  /** Modelfile parameters, one `name value` per line (`num_ctx 8192`). */
  parameters?: string;
  /** Window fixed by `num_ctx` or OLLAMA_CONTEXT_LENGTH (v0.40.20+, GGUF). */
  serving_context_length?: number;
  /** Reasoning levels (v0.34.3+). */
  thinking?: { values?: unknown[]; default?: unknown };
  details?: { family?: string };
}

/** Ollama tags `:latest` implicitly; the bare name is what users type and route on. */
export function ollamaModelName(name: string): string {
  return name.endsWith(':latest') ? name.slice(0, -':latest'.length) : name;
}

async function probeOllama(ctx: ProbeCtx): Promise<LocalProbeResult> {
  const version = await getJson<{ version?: string }>(ctx, '/api/version', { optional: true });
  const tags = await getJson<OllamaTags>(ctx, '/api/tags');
  const ps = await getJson<OllamaTags>(ctx, '/api/ps', { optional: true });
  const loaded = new Set(
    (ps?.models ?? []).map((m) => ollamaModelName(m.name ?? m.model ?? '')).filter(Boolean),
  );
  // The window Ollama actually runs a loaded model with (local-ollama G2).
  const loadedContext = new Map(
    (ps?.models ?? [])
      .map(
        (m) => [ollamaModelName(m.name ?? m.model ?? ''), positiveInt(m.context_length)] as const,
      )
      .filter(([name, ctx]) => !!name && ctx !== undefined),
  );
  const tagged = new Map(
    (tags?.models ?? [])
      .map((m) => [m.name ?? m.model, m] as const)
      .filter((e): e is [string, (typeof e)[1]] => typeof e[0] === 'string' && e[0].length > 0),
  );
  const names = [...tagged.keys()].sort(
    (a, b) => Number(ctx.first.has(ollamaModelName(b))) - Number(ctx.first.has(ollamaModelName(a))),
  );

  const detailed = await mapLimited(names.slice(0, DETAIL_LIMIT), DETAIL_CONCURRENCY, (name) =>
    getJson<OllamaShow>(ctx, '/api/show', {
      method: 'POST',
      body: { model: name },
      optional: true,
    }),
  );

  const models: LocalProbeModel[] = [];
  names.forEach((rawName, i) => {
    const show = detailed[i] ?? null;
    const tag = tagged.get(rawName);
    const capabilities = show?.capabilities ?? tag?.capabilities;
    // `/api/show` says what the model can do; without it, fall back on the name.
    const decides = capabilities?.includes('decision') === true;
    const chats = capabilities?.includes('completion') === true;
    if (capabilities ? !chats && !decides : EMBEDDING_NAME.test(rawName)) return;
    const ctxKey = Object.keys(show?.model_info ?? {}).find((k) => k.endsWith('.context_length'));
    const model_name = ollamaModelName(rawName);
    // Ollama truncates silently to the window it runs with, not the model's
    // maximum. `serving_context_length` is the one Thinker's own request gets;
    // another client may have loaded the model with a different window.
    const numCtx = /(?:^|\n)\s*num_ctx\s+(\d+)/.exec(show?.parameters ?? '')?.[1];
    const max =
      (ctxKey ? positiveInt(show?.model_info?.[ctxKey]) : undefined) ??
      positiveInt(tag?.details?.context_length);
    const running =
      positiveInt(show?.serving_context_length) ??
      loadedContext.get(model_name) ??
      positiveInt(numCtx ? Number(numCtx) : undefined);
    const reasons = capabilities?.includes('thinking');
    const params = ollamaSamplingParams(show?.parameters, show?.model_info);
    models.push({
      model_name,
      ...contextFields(
        running !== undefined && max !== undefined ? Math.min(running, max) : running,
        max,
      ),
      ...(capabilities
        ? capabilityLists({
            tools: capabilities.includes('tools'),
            vision: capabilities.includes('vision'),
            reasoning: reasons,
          })
        : {}),
      ...(reasons
        ? {
            reasoning: ollamaReasoning(
              show?.thinking,
              show?.details?.family || tag?.details?.family || model_name,
            ),
          }
        : {}),
      ...(params ? { params } : {}),
      ...(decides ? decisionOutput(chats) : {}),
      loaded: ps ? loaded.has(model_name) : undefined,
    });
  });
  return { version: version?.version, models };
}

/* ── LM Studio ──────────────────────────────────────────────────────────── */

interface LmStudioV1Models {
  models?: {
    type?: string;
    key?: string;
    architecture?: string;
    max_context_length?: number | null;
    loaded_instances?: { id?: string; config?: { context_length?: number } }[];
    variants?: unknown[];
    capabilities?: { vision?: boolean; trained_for_tool_use?: boolean; reasoning?: unknown };
  }[];
}
interface LmStudioV0Models {
  data?: {
    id?: string;
    type?: string;
    state?: string;
    max_context_length?: number;
    /** Undocumented; seen in 0.3.17+ answers while the model is loaded. */
    loaded_context_length?: number;
    capabilities?: string[];
  }[];
}
interface OpenAiModels {
  data?: { id?: string }[];
}

async function probeLmStudio(ctx: ProbeCtx): Promise<LocalProbeResult> {
  // Native REST API v1 (LM Studio 0.4+), then v0 (0.3.x), then the plain
  // OpenAI-compatible list, which says nothing about context or load state.
  const v1 = await getJson<LmStudioV1Models>(ctx, '/api/v1/models', { optional: true });
  if (v1?.models) {
    return {
      models: v1.models
        .filter(
          (m) =>
            (m.type === 'llm' || m.type === 'decision') &&
            typeof m.key === 'string' &&
            m.key &&
            !NON_CHAT_ARCH.test(m.architecture ?? ''),
        )
        .map((m) => {
          const instances = m.loaded_instances ?? [];
          // Several instances of one model: any may answer, so the smallest counts.
          const windows = instances
            .map((i) => positiveInt(i.config?.context_length))
            .filter((n): n is number => n !== undefined);
          const aliases = [...instances.map((i) => i.id), ...(m.variants ?? [])].filter(
            (id): id is string => typeof id === 'string' && id !== '' && id !== m.key,
          );
          const reasoning = lmStudioReasoning(m.capabilities?.reasoning);
          return {
            model_name: m.key!,
            ...contextFields(
              windows.length > 0 ? Math.min(...windows) : undefined,
              positiveInt(m.max_context_length),
            ),
            ...(m.capabilities
              ? capabilityLists({
                  // Not trained for tools still gets LM Studio's default tool
                  // prompt, so `false` is not "unsupported".
                  tools: m.capabilities.trained_for_tool_use === true || undefined,
                  vision: m.capabilities.vision === true,
                  // Absent before 0.4.8, and for models with no options to pick.
                  reasoning: m.capabilities.reasoning != null || undefined,
                })
              : {}),
            ...(reasoning ? { reasoning } : {}),
            ...(m.type === 'decision' ? decisionOutput(false) : {}),
            ...(aliases.length > 0 ? { aliases } : {}),
            loaded: Array.isArray(m.loaded_instances) ? m.loaded_instances.length > 0 : undefined,
          };
        }),
    };
  }
  const v0 = await getJson<LmStudioV0Models>(ctx, '/api/v0/models', { optional: true });
  if (v0?.data) {
    return {
      models: v0.data
        .filter((m) => (m.type === 'llm' || m.type === 'vlm') && typeof m.id === 'string' && m.id)
        .map((m) => ({
          model_name: m.id!,
          ...contextFields(positiveInt(m.loaded_context_length), positiveInt(m.max_context_length)),
          // v0 says nothing about reasoning: it stays unknown.
          ...capabilityLists({
            tools: m.capabilities?.includes('tool_use') === true || undefined,
            vision: m.type === 'vlm',
          }),
          loaded: m.state ? m.state === 'loaded' : undefined,
        })),
    };
  }
  return { models: await probeOpenAiList(ctx) };
}

async function probeOpenAiList(ctx: ProbeCtx): Promise<LocalProbeModel[]> {
  const list = await getJson<OpenAiModels>(ctx, '/v1/models');
  return (list?.data ?? [])
    .map((m) => m.id)
    .filter(
      (id): id is string => typeof id === 'string' && id.length > 0 && !EMBEDDING_NAME.test(id),
    )
    .map((model_name) => ({ model_name }));
}

/* ── llama.cpp ──────────────────────────────────────────────────────────── */

interface LlamaModels {
  data?: {
    id?: string;
    status?: { value?: string };
    /** `n_ctx`: the running window, only while the model is loaded. */
    meta?: { n_ctx_train?: number; n_ctx?: number };
    /** Router mode reports each model's training window here (local-llamacpp G10). */
    context_length?: number;
    architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  }[];
}
interface LlamaProps extends LlamaTemplateFacts {
  build_info?: string;
  default_generation_settings?: { n_ctx?: number; params?: unknown };
  modalities?: { vision?: boolean };
}

async function probeLlamaCpp(ctx: ProbeCtx): Promise<LocalProbeResult> {
  // `/health` is public (no API key) and answers 503 while a model loads, so
  // it only gates on reachability; `/v1/models` checks the key.
  await getJson(ctx, '/health', { optional: true });
  const list = await getJson<LlamaModels>(ctx, '/v1/models');
  const entries = (list?.data ?? [])
    .filter(
      (m): m is NonNullable<LlamaModels['data']>[number] & { id: string } =>
        typeof m.id === 'string' &&
        m.id.length > 0 &&
        !EMBEDDING_NAME.test(m.id) &&
        // Speech models answer 501 to chat.
        !(
          m.architecture?.output_modalities &&
          !m.architecture.output_modalities.includes('text') &&
          !servesDecisions(m.architecture.output_modalities)
        ) &&
        // Router mode lists models still downloading; they cannot serve yet.
        m.status?.value !== 'downloading' &&
        m.status?.value !== 'incomplete',
    )
    .sort((a, b) => Number(ctx.first.has(b.id)) - Number(ctx.first.has(a.id)));
  // A single-model server answers `/props` directly. A router answers it per
  // model, and only for a running one: without `autoload=false` it would load
  // the model just to be probed.
  const router = entries.length > 1 || entries.some((m) => m.status?.value !== undefined);
  const details = await mapLimited(entries.slice(0, DETAIL_LIMIT), DETAIL_CONCURRENCY, (m) => {
    if (!router) return getJson<LlamaProps>(ctx, '/props', { optional: true });
    if (m.status?.value !== 'loaded' && m.status?.value !== 'sleeping')
      return Promise.resolve(null);
    return getJson<LlamaProps>(ctx, `/props?model=${encodeURIComponent(m.id)}&autoload=false`, {
      optional: true,
    });
  });
  return {
    version: details.find((d) => d?.build_info)?.build_info,
    models: entries.map((m, i) => {
      const props = details[i] ?? null;
      const template = llamaTemplateFacts(props);
      const modalities = m.architecture?.input_modalities;
      const params = samplingParams(props?.default_generation_settings?.params);
      return {
        model_name: m.id,
        ...contextFields(
          positiveInt(props?.default_generation_settings?.n_ctx) ?? positiveInt(m.meta?.n_ctx),
          positiveInt(m.context_length) ?? positiveInt(m.meta?.n_ctx_train),
        ),
        ...capabilityLists({
          tools: template.tools,
          vision:
            props?.modalities?.vision ??
            (Array.isArray(modalities) ? modalities.includes('image') : undefined),
          reasoning: template.reasoning,
        }),
        ...(template.levels ? { reasoning: template.levels } : {}),
        ...(params ? { params } : {}),
        ...(servesDecisions(m.architecture?.output_modalities)
          ? decisionOutput(m.architecture!.output_modalities!.includes('text'))
          : {}),
        loaded: m.status?.value ? m.status.value === 'loaded' : entries.length === 1 || undefined,
      };
    }),
  };
}

const PROBES: Record<LocalServerType, (ctx: ProbeCtx) => Promise<LocalProbeResult>> = {
  ollama: probeOllama,
  lmstudio: probeLmStudio,
  llamacpp: probeLlamaCpp,
};

/**
 * Test a local server with the endpoints its own software exposes and list
 * the chat and decision models it serves. The API key travels only in the Authorization
 * header and never appears in an error message.
 */
export async function probeLocalServer(
  type: LocalServerType,
  config: LocalServerConfig,
  apiKey: string | undefined,
  fetchImpl: ProbeFetch,
  options: { first?: readonly string[]; maxTimeoutMs?: number } = {},
): Promise<LocalProbeResult> {
  const ctx: ProbeCtx = {
    type,
    port: config.port,
    root: localServerRootUrl(config),
    headers: buildLocalServerHeaders(apiKey ?? ''),
    timeoutMs: Math.min(config.probe_timeout_ms, options.maxTimeoutMs ?? Infinity),
    fetch: fetchImpl,
    first: new Set(options.first),
  };
  return PROBES[type](ctx);
}
