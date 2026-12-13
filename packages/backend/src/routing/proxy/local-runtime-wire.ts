import type { ProviderParamSpec } from 'thinker-shared';
import type { LocalServerType } from '../../common/constants/local-servers';
import { takesAnyEffort } from '../routing-core/local-runtime-params';

/**
 * Chat Completions body of a registered local server: the differences between
 * the OpenAI dialect clients speak and what each runtime takes. Runs on the
 * sanitized body, before the per-route fit moves the effort to a level the
 * model has. Sources: docs/externos/local/local-{lmstudio,ollama,llamacpp,vllm,sglang}.md.
 */
export interface LocalWireContext {
  type: LocalServerType;
  /** The route's params (routing-core/local-runtime-params.ts). */
  specs: readonly ProviderParamSpec[];
  /** The request as the client sent it, when it arrived as Anthropic Messages. */
  messagesBody?: Record<string, unknown>;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Keeps the reasoning a client echoes as `reasoning` (the name Ollama and
 * OpenRouter use): the shared sanitizer drops that field.
 */
export function keepEchoedReasoning(body: JsonRecord): JsonRecord {
  if (!Array.isArray(body.messages)) return body;
  return {
    ...body,
    messages: body.messages.map((m) =>
      isRecord(m) && typeof m.reasoning === 'string' && m.reasoning_content === undefined
        ? { ...m, reasoning_content: m.reasoning }
        : m,
    ),
  };
}

/** Applies the runtime's dialect in place; returns what the client asked for and will not get. */
export function applyLocalRuntimeWire(body: JsonRecord, ctx: LocalWireContext): string[] {
  const changes: string[] = [];
  // The sanitizer renames the cap for ids that look like OpenAI's newest
  // models; a local alias with such a name still reads `max_tokens`.
  if (body.max_completion_tokens !== undefined) {
    body.max_tokens ??= body.max_completion_tokens;
    delete body.max_completion_tokens;
  }
  applyEffort(body, ctx, changes);

  // LM Studio and llama-server call it `repeat_penalty`, vLLM and SGLang
  // `repetition_penalty`; Ollama takes neither here.
  if (ctx.type === 'lmstudio' || ctx.type === 'llamacpp') {
    renameField(body, 'repetition_penalty', 'repeat_penalty');
  } else if (ctx.type === 'vllm' || ctx.type === 'sglang') {
    renameField(body, 'repeat_penalty', 'repetition_penalty');
  }
  if (ctx.type === 'lmstudio') applyLmStudioFormats(body, changes);
  if (ctx.type === 'ollama') applyOllamaFields(body, changes);
  if (ctx.type === 'llamacpp') applyLlamaCppLimits(body, changes);
  if (Array.isArray(body.messages)) {
    body.messages = leadingSystem(body.messages).map((m) => historyMessage(m, ctx.type));
  }
  return changes;
}

function renameField(body: JsonRecord, from: string, to: string): void {
  if (body[from] === undefined) return;
  body[to] ??= body[from];
  delete body[from];
}

function applyEffort(body: JsonRecord, ctx: LocalWireContext, changes: string[]): void {
  const thinking = isRecord(body.thinking) ? body.thinking : undefined;
  const reasoning = isRecord(body.reasoning) ? body.reasoning : undefined;
  const outputConfig = isRecord(ctx.messagesBody?.output_config)
    ? ctx.messagesBody.output_config
    : undefined;
  // No runtime reads `thinking` here, and an Ollama `reasoning` object would
  // silently outrank `reasoning_effort`.
  delete body.thinking;
  delete body.reasoning;
  if (typeof body.reasoning_effort !== 'string') delete body.reasoning_effort;

  const effortSpec = ctx.specs.find((s) => s.path === 'reasoning_effort');
  const asked = [body.reasoning_effort, reasoning?.effort, outputConfig?.effort].find(
    (e) => typeof e === 'string',
  ) as string | undefined;
  // llama-server, vLLM and SGLang take levels they do not list; with no specs at all the model
  // is not one Thinker knows, and the level goes through.
  if (!effortSpec && !(takesAnyEffort(ctx.type) && ctx.specs.length === 0)) {
    // Nothing says this model takes a level. Ollama answers 400 to one it does
    // not, so it only goes out once the probe confirmed it.
    if (asked !== undefined) changes.push(`reasoning_effort ${asked} removed`);
    delete body.reasoning_effort;
    return;
  }
  const on = thinking?.type === 'enabled' || thinking?.type === 'adaptive';
  if (asked !== undefined) body.reasoning_effort = asked;
  else if (thinking?.type === 'disabled') body.reasoning_effort = 'none';
  // A client that turns thinking on reaches a server whose default is off.
  else if (on && effortSpec?.default === 'none') body.reasoning_effort = 'high';

  // The template switch says the same as `none`, and LM Studio ignores it. Next
  // to a level of the route it would contradict it.
  const kwargs = body.chat_template_kwargs;
  if (
    isRecord(kwargs) &&
    kwargs.enable_thinking === false &&
    effortSpec?.values?.includes('none')
  ) {
    const { enable_thinking: _off, ...rest } = kwargs;
    body.reasoning_effort = 'none';
    if (Object.keys(rest).length > 0) body.chat_template_kwargs = rest;
    else delete body.chat_template_kwargs;
  }

  if (ctx.type !== 'llamacpp') return;
  if (
    thinking?.type === 'enabled' &&
    typeof thinking.budget_tokens === 'number' &&
    body.reasoning_budget_tokens === undefined
  ) {
    body.reasoning_budget_tokens = thinking.budget_tokens;
  }
  const budget = body.reasoning_budget_tokens;
  const max = body.max_tokens;
  // Reasoning counts in `max_tokens`: leave room for the answer.
  if (typeof budget === 'number' && typeof max === 'number' && max > 0 && budget >= max) {
    const next = Math.max(0, max - Math.min(1024, Math.ceil(max / 2)));
    body.reasoning_budget_tokens = next;
    changes.push(`reasoning_budget_tokens ${budget}→${next} (below max_tokens ${max})`);
  }
  // The name builds before b9982 read; newer ones prefer the other.
  if (body.reasoning_budget_tokens !== undefined) {
    body.thinking_budget_tokens ??= body.reasoning_budget_tokens;
  }
}

function toolName(tool: unknown): unknown {
  return isRecord(tool) && isRecord(tool.function) ? tool.function.name : undefined;
}

/** Keeps only the tool a `tool_choice` object names. False when there is no such tool. */
function onlyNamedTool(body: JsonRecord, choice: JsonRecord): boolean {
  const name = toolName(choice);
  const named = Array.isArray(body.tools) ? body.tools.filter((t) => toolName(t) === name) : [];
  if (typeof name !== 'string' || named.length === 0) return false;
  body.tools = named;
  return true;
}

/** LM Studio answers 400 to `json_object` and to a `tool_choice` object. */
function applyLmStudioFormats(body: JsonRecord, changes: string[]): void {
  if (isRecord(body.response_format) && body.response_format.type === 'json_object') {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: 'json_object', schema: { type: 'object' } },
    };
  }
  if (!isRecord(body.tool_choice)) return;
  if (onlyNamedTool(body, body.tool_choice)) {
    body.tool_choice = 'required';
  } else {
    changes.push('tool_choice removed (no such tool)');
    delete body.tool_choice;
  }
}

function applyOllamaFields(body: JsonRecord, changes: string[]): void {
  // Ollama ignores `tool_choice`: what it can honour is which tools it sees.
  const choice = body.tool_choice;
  if (choice === 'none') {
    delete body.tools;
  } else if (isRecord(choice) && onlyNamedTool(body, choice)) {
    changes.push('tool_choice: only the named tool is offered, its use is not forced');
  } else if (choice === 'required') {
    changes.push('tool_choice required is not supported');
  }
  delete body.tool_choice;
  // As text it needs a unit ("10m"); a bare number must be a JSON number.
  if (typeof body.keep_alive === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(body.keep_alive)) {
    body.keep_alive = Number(body.keep_alive);
  }
}

/** Combinations llama-server answers 400 to (b12853+). */
function applyLlamaCppLimits(body: JsonRecord, changes: string[]): void {
  if (!Array.isArray(body.tools) || body.tools.length === 0 || body.tool_choice === 'none') return;
  if (isRecord(body.response_format) && body.response_format.type !== 'text') {
    changes.push('response_format removed (not accepted with tools)');
    delete body.response_format;
  }
  if (body.stream === true && body.logprobs) {
    changes.push('logprobs removed (not accepted with tools in a stream)');
    delete body.logprobs;
    delete body.top_logprobs;
  }
}

function textOf(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const parts = content.map((p) => (isRecord(p) && typeof p.text === 'string' ? p.text : null));
  return parts.includes(null) ? null : parts.join('\n\n');
}

const isInstruction = (m: unknown): m is JsonRecord =>
  isRecord(m) && (m.role === 'system' || m.role === 'developer');

/**
 * Chat templates know one `system` message, the first: several refuse another
 * or drop it, and none knows `developer`. The leading ones become one; a later
 * one stays in its place as a user message, which keeps the prompt cache.
 */
function leadingSystem(messages: unknown[]): unknown[] {
  let lead = 0;
  while (lead < messages.length && isInstruction(messages[lead])) lead++;
  const head = messages.slice(0, lead) as JsonRecord[];
  const texts = head.map((m) => textOf(m.content));
  const first =
    head.length > 1 && !texts.includes(null)
      ? [{ role: 'system', content: texts.filter(Boolean).join('\n\n') }]
      : head.map((m) => ({ ...m, role: 'system' }));
  const rest = messages.slice(lead).map((m) => (isInstruction(m) ? { ...m, role: 'user' } : m));
  return [...first, ...rest];
}

/**
 * A turn of the history. Ollama reads past reasoning from `reasoning`, the
 * others from `reasoning_content`, and llama-server fails on a null one. An
 * answer cut while reasoning has no content, which Ollama refuses as null.
 */
function historyMessage(message: unknown, type: LocalServerType): unknown {
  if (!isRecord(message) || message.role !== 'assistant') return message;
  const { reasoning_content: text, ...out } = message;
  if (typeof text === 'string' && text !== '') {
    out[type === 'ollama' ? 'reasoning' : 'reasoning_content'] = text;
  }
  const hasTools = Array.isArray(out.tool_calls) && out.tool_calls.length > 0;
  if (!hasTools) {
    if (out.content === null || out.content === undefined) out.content = '';
    // Ollama splits a list into several messages and loses the reasoning.
    else if (type === 'ollama') out.content = textOf(out.content) ?? out.content;
  }
  return out;
}
