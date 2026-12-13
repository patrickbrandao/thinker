/**
 * Chat Completions `custom` (freeform) tools on a provider that only takes
 * functions: each becomes a function with one `input` string, and the calls
 * come back as `custom` calls, in JSON and in the stream.
 */
import { resolveToolCallIndex } from 'thinker-shared';

import { customToolArguments, customToolFunction, customToolInput } from './responses-tools';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isCustom(value: unknown): value is JsonRecord & { custom: JsonRecord } {
  return isRecord(value) && value.type === 'custom' && isRecord(value.custom);
}

function functionCall(call: unknown): unknown {
  if (!isCustom(call)) return call;
  const { name, input } = call.custom;
  return {
    id: call.id,
    type: 'function',
    function: { name, arguments: customToolArguments(input) },
  };
}

/**
 * The body with its custom tools, calls and tool choice as functions, and the
 * tool names to turn back. The same body when it has none.
 */
export function customToolsToFunctions(body: JsonRecord): {
  body: JsonRecord;
  names?: ReadonlySet<string>;
} {
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const callsCustom = (message: unknown) =>
    isRecord(message) && Array.isArray(message.tool_calls) && message.tool_calls.some(isCustom);
  const hasHistory = messages.some(callsCustom);
  const names = new Set(tools.filter(isCustom).map((tool) => String(tool.custom.name)));
  if (names.size === 0 && !hasHistory) return { body };

  const next: JsonRecord = { ...body };
  if (names.size > 0) {
    next.tools = tools.map((tool) => {
      if (!isCustom(tool)) return tool;
      const { name, description, format } = tool.custom;
      const grammar = isRecord(format) && isRecord(format.grammar) ? format.grammar : undefined;
      return customToolFunction({ name: String(name), description, grammar });
    });
  }
  if (hasHistory) {
    next.messages = messages.map((message) =>
      callsCustom(message)
        ? { ...message, tool_calls: (message.tool_calls as unknown[]).map(functionCall) }
        : message,
    );
  }
  if (isCustom(body.tool_choice)) {
    next.tool_choice = { type: 'function', function: { name: body.tool_choice.custom.name } };
  }
  return { body: next, ...(names.size > 0 ? { names } : {}) };
}

/**
 * Turns the function calls of a chat completion back into custom calls, in
 * place. `raw` keeps them function calls with the bare input as `arguments`.
 */
export function restoreCustomToolCalls(
  body: unknown,
  names: ReadonlySet<string>,
  raw = false,
): void {
  if (!isRecord(body) || !Array.isArray(body.choices)) return;
  for (const choice of body.choices) {
    const message = isRecord(choice) && isRecord(choice.message) ? choice.message : null;
    if (!message || !Array.isArray(message.tool_calls)) continue;
    message.tool_calls = message.tool_calls.map((call: unknown) => {
      if (!isRecord(call) || !isRecord(call.function)) return call;
      const name = String(call.function.name);
      if (!names.has(name)) return call;
      const args = typeof call.function.arguments === 'string' ? call.function.arguments : '';
      const input = customToolInput(args);
      return raw
        ? { ...call, function: { name, arguments: input } }
        : { id: call.id, type: 'custom', custom: { name, input } };
    });
  }
}

interface PendingCall {
  arguments: string;
  template: JsonRecord;
}

/**
 * Same for a chat completion stream. The input is JSON-escaped inside the
 * function arguments, so it is held until the call ends and sent whole.
 */
export function createCustomToolStreamTransformer(
  names: ReadonlySet<string>,
  raw = false,
): {
  transform: (chunk: string) => string | null;
  finalize: () => string;
} {
  const custom = new Map<number, PendingCall>();
  let latest: { index: number; id?: string; name?: string } | undefined;

  const flush = (): string => {
    let out = '';
    for (const [index, call] of custom) {
      const input = customToolInput(call.arguments);
      const delta = {
        tool_calls: [
          { index, ...(raw ? { function: { arguments: input } } : { custom: { input } }) },
        ],
      };
      out += `data: ${JSON.stringify({
        ...call.template,
        choices: [{ index: 0, delta, finish_reason: null }],
      })}\n\n`;
    }
    custom.clear();
    return out;
  };

  const convert = (payload: string): string => {
    let data: unknown;
    try {
      data = JSON.parse(payload);
    } catch {
      return `data: ${payload}\n\n`;
    }
    const choice = isRecord(data) && Array.isArray(data.choices) ? data.choices[0] : undefined;
    if (!isRecord(data) || !isRecord(choice)) return `data: ${payload}\n\n`;
    const delta = isRecord(choice.delta) ? choice.delta : undefined;
    let touched = false;
    if (delta && Array.isArray(delta.tool_calls)) {
      const kept: unknown[] = [];
      for (const call of delta.tool_calls) {
        if (!isRecord(call) || !isRecord(call.function)) {
          kept.push(call);
          continue;
        }
        const index = resolveToolCallIndex(call, latest);
        const id = typeof call.id === 'string' && call.id ? call.id : undefined;
        const args = typeof call.function.arguments === 'string' ? call.function.arguments : '';
        const name =
          typeof call.function.name === 'string' && call.function.name
            ? call.function.name
            : undefined;
        const previous = latest?.index === index ? latest : undefined;
        latest = { index, id: id ?? previous?.id, name: name ?? previous?.name };
        let pending = custom.get(index);
        if (!pending && name !== undefined && names.has(name)) {
          pending = { arguments: '', template: { ...data, usage: undefined } };
          custom.set(index, pending);
          kept.push(
            raw
              ? { index, id, type: 'function', function: { name, arguments: '' } }
              : { index, id, type: 'custom', custom: { name, input: '' } },
          );
        }
        if (!pending) {
          kept.push(call);
          continue;
        }
        touched = true;
        pending.arguments += args;
      }
      if (touched) {
        if (kept.length > 0) delta.tool_calls = kept;
        else delete delta.tool_calls;
      }
    }
    if (touched && choice.finish_reason && delta?.tool_calls) {
      // The whole call came with the end of the turn: its name goes out first,
      // then the input, then the end.
      const opening = {
        ...data,
        usage: undefined,
        choices: [{ index: 0, delta, finish_reason: null }],
      };
      data.choices = [{ ...choice, delta: {} }];
      return `data: ${JSON.stringify(opening)}\n\n${flush()}data: ${JSON.stringify(data)}\n\n`;
    }
    const tail = choice.finish_reason ? flush() : '';
    const isEmpty =
      touched && delta && Object.keys(delta).length === 0 && !choice.finish_reason && !data.usage;
    if (isEmpty) return tail;
    return `${tail}data: ${touched ? JSON.stringify(data) : payload}\n\n`;
  };

  return {
    transform: (chunk) => {
      let out = '';
      const lines = chunk.split('\n').map((line) => line.trim());
      const dataLines = lines.filter((line) => line.startsWith('data:'));
      const payloads =
        dataLines.length > 0 ? dataLines.map((line) => line.slice(5).trim()) : [chunk.trim()];
      for (const payload of payloads) {
        if (payload && payload !== '[DONE]') out += convert(payload);
      }
      return out || null;
    },
    finalize: () => `${flush()}data: [DONE]\n\n`,
  };
}
