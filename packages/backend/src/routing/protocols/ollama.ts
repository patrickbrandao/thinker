import { createHash } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import {
  bareImagePart,
  chatBody,
  contentOf,
  jsonSchemaFormat,
  textPart,
  toolCall,
  ToolCallLedger,
} from './chat-input';
import { ChatStream, readChatCompletion, type ChatResult } from './chat-output';
import {
  compact,
  isRecord,
  numberOf,
  parseArgs,
  records,
  requireModel,
  text,
  type Json,
  type ListedModel,
  type ModelListing,
  type Out,
  type PreparedCall,
  type ProtocolCall,
  type ProtocolMatcher,
} from './protocol';

/**
 * Ollama's native API and LM Studio's model listing, which clients probe to
 * learn what a server can do.
 *
 * Dropped on purpose: what configures a local runner (`keep_alive`, `num_ctx`,
 * `mirostat`...), `template`, `raw` and the `context` of `/api/generate`.
 */

/** Level of the Ollama API spoken here; clients compare it with a minimum. */
const OLLAMA_API_VERSION = '0.40.22';
/** Nothing is stored on disk, so every model carries the same date. */
const MODIFIED_AT = '2024-01-01T00:00:00Z';

const ollamaError: ProtocolCall['error'] = (_status, message) => ({ body: { error: message } });

const images = (source: Json): Json[] =>
  (Array.isArray(source.images) ? source.images : [])
    .filter((image): image is string => typeof image === 'string' && image !== '')
    .map(bareImagePart);

function chatMessages(raw: unknown): Json[] {
  const ledger = new ToolCallLedger();
  return records(raw).map((message) => {
    const content = text(message.content);
    if (message.role === 'tool') {
      const name = text(message.tool_name) || text(message.name);
      return {
        role: 'tool',
        tool_call_id: ledger.result(text(message.tool_call_id), name),
        content,
      };
    }
    if (message.role === 'assistant') {
      const calls = records(message.tool_calls).map((call) => {
        const fn = isRecord(call.function) ? call.function : {};
        const name = text(fn.name);
        return toolCall(ledger.call(text(call.id), name), name, fn.arguments);
      });
      return compact({
        role: 'assistant',
        content: content || (calls.length > 0 ? null : ''),
        reasoning_content: text(message.thinking) || undefined,
        tool_calls: calls.length > 0 ? calls : undefined,
      });
    }
    const attached = images(message);
    return {
      role: text(message.role) || 'user',
      content:
        attached.length > 0
          ? contentOf([...(content ? [textPart(content)] : []), ...attached])
          : content,
    };
  });
}

function params(body: Json): Json {
  const options = isRecord(body.options) ? body.options : {};
  const limit = numberOf(options.num_predict);
  const { think, format } = body;
  return {
    max_tokens: limit !== undefined && limit > 0 ? limit : undefined,
    temperature: numberOf(options.temperature),
    top_p: numberOf(options.top_p),
    top_k: numberOf(options.top_k),
    seed: numberOf(options.seed),
    stop: options.stop,
    presence_penalty: numberOf(options.presence_penalty),
    frequency_penalty: numberOf(options.frequency_penalty),
    reasoning_effort:
      typeof think === 'string'
        ? think
        : think === true
          ? 'medium'
          : think === false
            ? 'none'
            : undefined,
    response_format:
      format === 'json'
        ? { type: 'json_object' }
        : isRecord(format)
          ? jsonSchemaFormat(format)
          : undefined,
  };
}

type Shape = 'chat' | 'generate';

const nanoseconds = (since: number) => (Date.now() - since) * 1_000_000;

class OllamaAnswer {
  private readonly startedAt = Date.now();
  constructor(
    private readonly model: string,
    private readonly shape: Shape,
    readonly showThinking: boolean,
  ) {}

  line(content: string, thinking?: string, calls?: Json[]): Json {
    const base = { model: this.model, created_at: new Date().toISOString() };
    if (this.shape === 'generate') {
      return compact({ ...base, response: content, thinking, tool_calls: calls, done: false });
    }
    const message = compact({ role: 'assistant', content, thinking, tool_calls: calls });
    return { ...base, message, done: false };
  }

  done(line: Json, result: ChatResult): Json {
    return compact({
      ...line,
      done: true,
      done_reason: result.finish === 'length' ? 'length' : 'stop',
      total_duration: nanoseconds(this.startedAt),
      load_duration: 0,
      prompt_eval_count: result.usage.input,
      prompt_eval_cached_count: result.usage.cacheRead || undefined,
      prompt_eval_duration: 0,
      eval_count: result.usage.output,
      eval_duration: nanoseconds(this.startedAt),
    });
  }

  calls(result: ChatResult): Json[] | undefined {
    if (result.toolCalls.length === 0) return undefined;
    return result.toolCalls.map((call, index) => ({
      id: call.id,
      function: { index, name: call.name, arguments: parseArgs(call.arguments) },
    }));
  }

  whole(body: Json): Json {
    const result = readChatCompletion(body);
    const thinking = this.showThinking ? result.reasoning || undefined : undefined;
    return this.done(this.line(result.text, thinking, this.calls(result)), result);
  }
}

const ndjson = (line: Json): Out[] => [`${JSON.stringify(line)}\n`];

export class OllamaStream extends ChatStream {
  constructor(private readonly answer: OllamaAnswer) {
    super();
  }
  protected onText(delta: string): Out[] {
    return ndjson(this.answer.line(delta));
  }
  protected override onReasoning(delta: string): Out[] {
    return this.answer.showThinking ? ndjson(this.answer.line('', delta)) : [];
  }
  protected onFinish(result: ChatResult): Out[] {
    const calls = this.answer.calls(result);
    return [
      ...(calls ? ndjson(this.answer.line('', undefined, calls)) : []),
      ...ndjson(this.answer.done(this.answer.line(''), result)),
    ];
  }
  protected onError(message: string): Out[] {
    return ndjson({ error: message });
  }
}

/** An empty request only loads (or, with `keep_alive: 0`, unloads) the model. */
function loadReply(body: Json, answer: OllamaAnswer): Json {
  const unload = body.keep_alive === 0 || body.keep_alive === '0';
  return { ...answer.line(''), done: true, done_reason: unload ? 'unload' : 'load' };
}

function answered(
  body: Json,
  shape: Shape,
  call: Pick<PreparedCall, 'body' | 'path'>,
): PreparedCall {
  const answer = new OllamaAnswer(requireModel(body), shape, body.think !== false);
  return {
    ...call,
    json: (raw) => answer.whole(raw),
    ...(body.stream === false
      ? {}
      : { stream: () => new OllamaStream(answer), streamContentType: 'application/x-ndjson' }),
  };
}

export function prepareChat(body: Json): PreparedCall {
  const model = requireModel(body);
  const messages = chatMessages(body.messages);
  if (messages.length === 0)
    return { reply: loadReply(body, new OllamaAnswer(model, 'chat', true)) };
  const tools = records(body.tools);
  return answered(body, 'chat', {
    body: chatBody(model, messages, body.stream !== false, {
      ...params(body),
      tools: tools.length > 0 ? tools : undefined,
    }),
  });
}

export function prepareGenerate(body: Json): PreparedCall {
  const model = requireModel(body);
  const prompt = text(body.prompt);
  const stream = body.stream !== false;
  if (!prompt && images(body).length === 0) {
    return { reply: loadReply(body, new OllamaAnswer(model, 'generate', true)) };
  }
  if (text(body.suffix)) {
    const { reasoning_effort: _effort, response_format: _format, ...sampling } = params(body);
    return answered(body, 'generate', {
      path: '/v1/completions',
      body: compact({
        model,
        prompt,
        suffix: body.suffix,
        ...sampling,
        stream: stream || undefined,
      }),
    });
  }
  const system = text(body.system);
  return answered(body, 'generate', {
    body: chatBody(
      model,
      [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: contentOf([textPart(prompt), ...images(body)]) },
      ],
      stream,
      params(body),
    ),
  });
}

function prepareEmbed(body: Json): PreparedCall {
  const model = requireModel(body);
  const startedAt = Date.now();
  return {
    body: compact({ model, input: body.input, dimensions: numberOf(body.dimensions) }),
    json: (answer) => ({
      model,
      embeddings: records(answer.data).map((item) => item.embedding),
      total_duration: nanoseconds(startedAt),
      load_duration: 0,
      prompt_eval_count: (isRecord(answer.usage) && numberOf(answer.usage.prompt_tokens)) || 0,
    }),
  };
}

const prepareLegacyEmbed = (body: Json): PreparedCall => ({
  body: { model: requireModel(body), input: body.prompt },
  json: (answer) => ({ embedding: records(answer.data)[0]?.embedding ?? [] }),
});

const embeds = (model: ListedModel) =>
  model.entry.architecture?.output_modalities.includes('embeddings') === true;
const usable = (entries: readonly ListedModel[]) => entries.filter((m) => !m.notChat || embeds(m));

const details = ({ entry }: ListedModel): Json => ({
  parent_model: '',
  format: 'thinker',
  family: entry.owned_by,
  families: [entry.owned_by],
  parameter_size: '',
  quantization_level: '',
});

const listTags: ModelListing = (entries) => ({
  models: usable(entries).map((model) => ({
    name: model.entry.id,
    model: model.entry.id,
    modified_at: MODIFIED_AT,
    size: 0,
    digest: createHash('sha256').update(model.entry.id).digest('hex'),
    details: details(model),
  })),
});

/**
 * What the catalog knows, and nothing more: `vision` and `thinking` only when
 * confirmed. Tools are kept while unknown, as Thinker forwards them anyway and
 * clients discard a model that lacks them.
 */
export function ollamaCapabilities(model: ListedModel): string[] {
  if (embeds(model)) return ['embedding'];
  const { tools, imageInput, reasoning } = model.facts;
  return [
    'completion',
    ...(tools === false ? [] : ['tools']),
    ...(imageInput === true ? ['vision'] : []),
    ...(reasoning === true ? ['thinking'] : []),
  ];
}

export const showModel =
  (name: string): ModelListing =>
  (entries) => {
    const bare = name.replace(/:latest$/, '');
    const model =
      usable(entries).find((m) => m.entry.id === name) ??
      usable(entries).find((m) => m.entry.id === bare);
    if (!model) throw new NotFoundException(`model '${name}' not found`);
    const { entry, facts } = model;
    const efforts = facts.reasoning === true ? facts.efforts : null;
    return compact({
      modelfile: '',
      parameters: '',
      template: '',
      details: details(model),
      model_info: compact({
        'general.architecture': 'thinker',
        'general.basename': model.displayName,
        'thinker.context_length': entry.context_length,
      }),
      capabilities: ollamaCapabilities(model),
      thinking: efforts?.length
        ? compact({ values: efforts, default: facts.defaultEffort ?? undefined })
        : undefined,
      modified_at: MODIFIED_AT,
    });
  };

const lmStudioModels: ModelListing = (entries) => ({
  models: usable(entries).map((model) => {
    const { entry, displayName, facts } = model;
    const isEmbedding = embeds(model);
    return compact({
      type: isEmbedding ? 'embedding' : 'llm',
      publisher: entry.owned_by,
      key: entry.id,
      display_name: displayName,
      size_bytes: 0,
      params_string: null,
      loaded_instances: [
        { id: entry.id, config: compact({ context_length: entry.context_length }) },
      ],
      max_context_length: entry.context_length,
      format: null,
      capabilities: isEmbedding
        ? undefined
        : compact({
            vision: facts.imageInput === true,
            trained_for_tool_use: facts.tools !== false,
            reasoning:
              facts.reasoning === true && facts.efforts?.length
                ? compact({
                    allowed_options: facts.efforts,
                    default: facts.defaultEffort ?? undefined,
                  })
                : undefined,
          }),
    });
  }),
});

const POSTS: Partial<Record<string, Omit<ProtocolCall, 'error'>>> = {
  '/api/chat': { path: '/v1/chat/completions', prepare: prepareChat },
  '/api/generate': { path: '/v1/chat/completions', prepare: prepareGenerate },
  '/api/embed': { path: '/v1/embeddings', prepare: prepareEmbed },
  '/api/embeddings': { path: '/v1/embeddings', prepare: prepareLegacyEmbed },
};

const GETS: Partial<Record<string, ModelListing>> = {
  '/api/tags': listTags,
  '/api/version': () => ({ version: OLLAMA_API_VERSION }),
  // Models in memory: a gateway holds none.
  '/api/ps': () => ({ models: [] }),
};

export const matchOllama: ProtocolMatcher = ({ method, pathname }) => {
  if (method === 'GET') {
    const listing = GETS[pathname];
    return listing ? { path: '/v1/models', listing, error: ollamaError } : null;
  }
  if (method !== 'POST') return null;
  if (pathname === '/api/show') {
    // The model is in the body: the listing is chosen once that is parsed.
    const call: ProtocolCall = { path: '/v1/models', error: ollamaError };
    call.prepare = (body) => {
      call.listing = showModel(requireModel(body));
      return {};
    };
    return call;
  }
  const route = POSTS[pathname];
  return route ? { ...route, error: ollamaError } : null;
};

const carriesAgentKey = (value: string | string[] | undefined) =>
  typeof value === 'string' && /^(Bearer\s+)?thk_/i.test(value);

/**
 * `GET /api/v1/models`, the one route under the dashboard's own prefix. It is
 * taken only from callers holding a harness key, so the dashboard API (session
 * auth) keeps every request that is its own. Nod probes it next to Ollama and
 * would then skip `/api/show`, which tells it more, so Nod is left out.
 */
export const matchLmStudio: ProtocolMatcher = ({ method, pathname, headers }) => {
  if (method !== 'GET' || pathname !== '/api/v1/models') return null;
  if (!carriesAgentKey(headers.authorization) && !carriesAgentKey(headers['x-api-key']))
    return null;
  if (/^nod\b/i.test(headers['user-agent'] ?? '')) return null;
  return {
    path: '/v1/models',
    listing: lmStudioModels,
    error: (_status, message) => ({ body: { error: { message } } }),
  };
};
