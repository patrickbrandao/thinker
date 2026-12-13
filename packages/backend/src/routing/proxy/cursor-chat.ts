/**
 * Chat Completions as Cursor writes it when its "Override OpenAI Base URL"
 * points here (docs/externos/harness/harness-cursor.md): Responses fields
 * (`input`, flat tools, `reasoning`) and Anthropic tool blocks on the chat
 * route. Each is turned into what the route documents; a body that already
 * follows the spec comes back untouched.
 */
import { toChatCompletionsRequest } from './responses-adapter';
import { customToolArguments, customToolFunction } from './responses-tools';

type Json = Record<string, unknown>;

/** Names of the freeform tools whose calls go back as raw text in `arguments`. */
const RAW_TOOLS = Symbol('thinker.rawCustomTools');

const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const rawCustomTools = (body: object): ReadonlySet<string> | undefined =>
  (body as { [RAW_TOOLS]?: ReadonlySet<string> })[RAW_TOOLS];

export function normalizeCursorChat(body: Json): Json {
  const hasMessages = Array.isArray(body.messages) && body.messages.length > 0;
  const fromInput = !hasMessages && (typeof body.input === 'string' || Array.isArray(body.input));
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const flatTools = tools.some(isFlatTool);
  const blocks = hasMessages && (body.messages as unknown[]).some(hasToolBlocks);
  if (!fromInput && !flatTools && !blocks && !isFlatChoice(body.tool_choice)) return body;

  const raw = new Set(
    tools.filter((tool) => isFlatTool(tool) && tool.type === 'custom').map((tool) => tool.name),
  ) as Set<string>;
  const out: Json = { ...body };
  if (fromInput) out.messages = inputMessages(body);
  if (tools.length > 0) out.tools = tools.map(chatTool);
  if (isFlatChoice(body.tool_choice)) out.tool_choice = chatChoice(body.tool_choice);
  out.messages = ((out.messages as unknown[] | undefined) ?? [])
    .flatMap(splitToolBlocks)
    .map((message) => wrapRawCalls(message, raw));

  const effort = isRecord(body.reasoning) ? body.reasoning.effort : undefined;
  if (typeof effort === 'string' && out.reasoning_effort === undefined) {
    out.reasoning_effort = effort;
  }
  if (typeof body.max_output_tokens === 'number' && out.max_completion_tokens === undefined) {
    out.max_completion_tokens = body.max_output_tokens;
  }
  for (const key of RESPONSES_ONLY) delete out[key];
  if (raw.size > 0) (out as { [RAW_TOOLS]?: ReadonlySet<string> })[RAW_TOOLS] = raw;
  return out;
}

const RESPONSES_ONLY = [
  'input',
  'instructions',
  'include',
  'reasoning',
  'text',
  'truncation',
  'max_output_tokens',
];

/** `{type?, name, ...}`: the Responses and the Anthropic way of writing a tool. */
const isFlatTool = (tool: unknown): tool is Json & { name: string } =>
  isRecord(tool) &&
  typeof tool.name === 'string' &&
  !isRecord(tool.function) &&
  !isRecord(tool.custom) &&
  (tool.type === undefined || tool.type === 'function' || tool.type === 'custom');

function chatTool(tool: unknown): unknown {
  if (!isFlatTool(tool)) return tool;
  if (tool.type === 'custom') {
    return customToolFunction({
      name: tool.name,
      description: tool.description,
      ...(isRecord(tool.format) ? { grammar: tool.format } : {}),
    });
  }
  return {
    type: 'function',
    function: {
      name: tool.name,
      ...(tool.description !== undefined ? { description: tool.description } : {}),
      parameters: tool.parameters ?? tool.input_schema ?? { type: 'object', properties: {} },
      ...(typeof tool.strict === 'boolean' ? { strict: tool.strict } : {}),
    },
  };
}

const isFlatChoice = (choice: unknown): choice is Json =>
  isRecord(choice) &&
  !isRecord(choice.function) &&
  !isRecord(choice.custom) &&
  ['function', 'custom', 'tool', 'any', 'auto', 'none'].includes(String(choice.type));

function chatChoice(choice: Json): unknown {
  if (typeof choice.name === 'string') {
    return { type: 'function', function: { name: choice.name } };
  }
  return choice.type === 'any' ? 'required' : choice.type;
}

/** `input` holds Responses items, or plain chat messages under another name. */
function inputMessages(body: Json): unknown[] {
  const { input } = body;
  const isChat = (item: unknown) =>
    isRecord(item) && item.type === undefined && (item.role === 'tool' || 'tool_calls' in item);
  if (Array.isArray(input) && input.some(isChat)) {
    const system =
      typeof body.instructions === 'string' && body.instructions
        ? [{ role: 'system', content: body.instructions }]
        : [];
    return [...system, ...input];
  }
  return toChatCompletionsRequest({
    input,
    instructions: body.instructions,
    tools: body.tools,
  }).messages as unknown[];
}

const blocksOf = (message: unknown): Json[] =>
  isRecord(message) && Array.isArray(message.content) ? message.content.filter(isRecord) : [];

const hasToolBlocks = (message: unknown): boolean =>
  blocksOf(message).some((block) => block.type === 'tool_use' || block.type === 'tool_result');

/** Anthropic `tool_use` and `tool_result` blocks as chat calls and tool messages. */
function splitToolBlocks(message: unknown): unknown[] {
  if (!isRecord(message) || !hasToolBlocks(message)) return [message];
  const blocks = blocksOf(message);
  const calls = blocks
    .filter((block) => block.type === 'tool_use')
    .map((block) => ({
      id: block.id,
      type: 'function',
      function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
    }));
  const results = blocks
    .filter((block) => block.type === 'tool_result')
    .map((block) => ({
      role: 'tool',
      tool_call_id: block.tool_use_id,
      content: blockText(block.content),
    }));
  const rest = blocks.filter((block) => block.type !== 'tool_use' && block.type !== 'tool_result');
  const existing = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const known = new Set(existing.map((call) => (isRecord(call) ? call.id : undefined)));
  const merged = [...existing, ...calls.filter((call) => !known.has(call.id))];
  const own =
    rest.length > 0 || merged.length > 0
      ? [
          {
            ...message,
            content: rest.length > 0 ? rest : null,
            ...(merged.length > 0 ? { tool_calls: merged } : {}),
          },
        ]
      : [];
  return [...results, ...own];
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content === undefined ? '' : JSON.stringify(content);
  return content
    .map((part) =>
      isRecord(part) && typeof part.text === 'string' ? part.text : JSON.stringify(part),
    )
    .join('\n');
}

/** A raw call in the history goes up the way its function stand-in takes it. */
function wrapRawCalls(message: unknown, raw: ReadonlySet<string>): unknown {
  if (raw.size === 0 || !isRecord(message) || !Array.isArray(message.tool_calls)) return message;
  return {
    ...message,
    tool_calls: message.tool_calls.map((call: unknown) => {
      const fn = isRecord(call) && isRecord(call.function) ? call.function : null;
      if (!fn || !raw.has(String(fn.name)) || isWrapped(fn.arguments)) return call;
      return {
        ...(call as Json),
        function: { ...fn, arguments: customToolArguments(fn.arguments) },
      };
    }),
  };
}

function isWrapped(value: unknown): boolean {
  try {
    const parsed: unknown = JSON.parse(String(value));
    return isRecord(parsed) && typeof parsed.input === 'string';
  } catch {
    return false;
  }
}
