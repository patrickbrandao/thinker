import { randomUUID } from 'node:crypto';
import { chatBody, contentOf, imagePart, jsonSchemaFormat, textPart, toolCall } from './chat-input';
import {
  BlockStream,
  readChatCompletion,
  sse,
  type BlockKind,
  type ChatFinish,
  type ChatResult,
  type ChatToolCall,
  type ChatUsage,
} from './chat-output';
import {
  compact,
  effortFromBudget,
  isRecord,
  numberOf,
  records,
  requireModel,
  text,
  UnsupportedRequest,
  type Json,
  type Out,
  type PreparedCall,
  type ProtocolCall,
  type ProtocolMatcher,
} from './protocol';

/**
 * Cohere v2 chat and embed (`/v2/rerank` is an alias in proxy-path-aliases).
 *
 * Dropped on purpose: `safety_mode`, `citation_options`, `logprobs`,
 * `priority` and `strict_tools`. `documents` are given to the model as
 * context, without the citations only Cohere's models produce.
 */

const cohereError: ProtocolCall['error'] = (_status, message) => ({
  body: { id: randomUUID(), message },
});

function contentParts(content: unknown): Json[] {
  if (typeof content === 'string') return content ? [textPart(content)] : [];
  return records(content).flatMap((part) => {
    if (part.type === 'image_url' && isRecord(part.image_url)) {
      return [imagePart(text(part.image_url.url))];
    }
    if (part.type === 'document') return [textPart(documentText(part.document))];
    return part.type === 'thinking' ? [] : [textPart(text(part.text))];
  });
}

function documentText(document: unknown): string {
  if (typeof document === 'string') return document;
  if (!isRecord(document)) return '';
  const data = document.data ?? document;
  return typeof data === 'string' ? data : JSON.stringify(data);
}

function chatMessage(message: Json): Json {
  const parts = contentParts(message.content);
  if (message.role === 'tool') {
    return {
      role: 'tool',
      tool_call_id: text(message.tool_call_id),
      content: contentOf(parts.filter((part) => part.type === 'text')),
    };
  }
  if (message.role !== 'assistant') {
    return { role: message.role === 'system' ? 'system' : 'user', content: contentOf(parts) };
  }
  const thinking = records(message.content)
    .map((part) => text(part.thinking))
    .join('');
  const calls = records(message.tool_calls).map((call) => {
    const fn = isRecord(call.function) ? call.function : {};
    return toolCall(text(call.id), text(fn.name), fn.arguments);
  });
  const answer = parts.map((part) => text(part.text)).join('') || text(message.tool_plan);
  return compact({
    role: 'assistant',
    content: answer || (calls.length > 0 ? null : ''),
    reasoning_content: thinking || undefined,
    tool_calls: calls.length > 0 ? calls : undefined,
  });
}

function documentsMessage(documents: unknown): Json[] {
  if (!Array.isArray(documents) || documents.length === 0) return [];
  const blocks = documents.map((document, i) => {
    const id = isRecord(document) ? text(document.id) : '';
    return `<document id="${id || i}">\n${documentText(document)}\n</document>`;
  });
  return [{ role: 'system', content: `Use these documents to answer.\n\n${blocks.join('\n')}` }];
}

function responseFormat(format: unknown): Json | undefined {
  if (!isRecord(format) || format.type !== 'json_object') return undefined;
  const schema = format.json_schema ?? format.schema;
  return isRecord(schema) ? jsonSchemaFormat(schema) : { type: 'json_object' };
}

function effort(thinking: unknown): string | undefined {
  if (!isRecord(thinking)) return undefined;
  if (thinking.type === 'disabled') return 'none';
  const budget = numberOf(thinking.token_budget);
  return budget === undefined ? undefined : effortFromBudget(budget);
}

export function cohereToChat(body: Json): Json {
  const tools = records(body.tools);
  const choice = text(body.tool_choice).toLowerCase();
  return chatBody(
    requireModel(body),
    [...documentsMessage(body.documents), ...records(body.messages).map(chatMessage)],
    body.stream === true,
    {
      tools: tools.length > 0 ? tools : undefined,
      tool_choice:
        tools.length > 0 && (choice === 'required' || choice === 'none') ? choice : undefined,
      max_tokens: numberOf(body.max_tokens),
      temperature: numberOf(body.temperature),
      top_p: numberOf(body.p),
      top_k: numberOf(body.k) || undefined,
      seed: numberOf(body.seed),
      stop: body.stop_sequences,
      frequency_penalty: numberOf(body.frequency_penalty),
      presence_penalty: numberOf(body.presence_penalty),
      response_format: responseFormat(body.response_format),
      reasoning_effort: text(body.reasoning_effort) || effort(body.thinking),
    },
  );
}

const FINISH: Record<ChatFinish, string> = {
  stop: 'COMPLETE',
  length: 'MAX_TOKENS',
  tool_calls: 'TOOL_CALL',
  content_filter: 'ERROR',
};

const cohereUsage = (usage: ChatUsage): Json => ({
  billed_units: { input_tokens: usage.input, output_tokens: usage.output },
  tokens: compact({
    input_tokens: usage.input,
    output_tokens: usage.output,
    reasoning_tokens: usage.reasoning || undefined,
  }),
  cached_tokens: usage.cacheRead,
});

const cohereCall = (call: ChatToolCall, args: string): Json => ({
  id: call.id,
  type: 'function',
  function: { name: call.name, arguments: args },
});

export function cohereResponse(body: Json): Json {
  const result = readChatCompletion(body);
  const content = [
    ...(result.reasoning ? [{ type: 'thinking', thinking: result.reasoning }] : []),
    ...(result.text ? [{ type: 'text', text: result.text }] : []),
  ];
  return {
    id: result.id,
    message: compact({
      role: 'assistant',
      content: content.length > 0 ? content : undefined,
      tool_calls:
        result.toolCalls.length > 0
          ? result.toolCalls.map((call) => cohereCall(call, call.arguments))
          : undefined,
    }),
    finish_reason: FINISH[result.finish],
    usage: cohereUsage(result.usage),
  };
}

export class CohereStream extends BlockStream {
  /** Content blocks and tool calls are numbered apart on this wire. */
  private content = -1;
  private tool = -1;

  private emit(type: string, rest: Json = {}): Out[] {
    return [sse({ type, ...rest }, type)];
  }

  protected override onStart(): Out[] {
    return this.emit('message-start', {
      id: this.result.id || randomUUID(),
      delta: {
        message: { role: 'assistant', content: [], tool_plan: '', tool_calls: [], citations: [] },
      },
    });
  }

  protected openBlock(kind: BlockKind, _index: number, call?: ChatToolCall): Out[] {
    if (kind === 'tool') {
      this.tool += 1;
      return this.emit('tool-call-start', {
        index: this.tool,
        delta: { message: { tool_calls: cohereCall(call!, '') } },
      });
    }
    this.content += 1;
    const content =
      kind === 'text' ? { type: 'text', text: '' } : { type: 'thinking', thinking: '' };
    return this.emit('content-start', { index: this.content, delta: { message: { content } } });
  }

  protected blockDelta(kind: BlockKind, _index: number, delta: string): Out[] {
    if (kind === 'tool') {
      return this.emit('tool-call-delta', {
        index: this.tool,
        delta: { message: { tool_calls: { function: { arguments: delta } } } },
      });
    }
    const content = kind === 'text' ? { text: delta } : { thinking: delta };
    return this.emit('content-delta', { index: this.content, delta: { message: { content } } });
  }

  protected closeBlock(kind: BlockKind): Out[] {
    return kind === 'tool'
      ? this.emit('tool-call-end', { index: this.tool })
      : this.emit('content-end', { index: this.content });
  }

  protected onFinish(result: ChatResult): Out[] {
    return [
      ...this.leave(),
      ...this.emit('message-end', {
        delta: { finish_reason: FINISH[result.finish], usage: cohereUsage(result.usage) },
      }),
      'data: [DONE]\n\n',
    ];
  }

  protected onError(message: string): Out[] {
    return [
      ...this.leave(),
      ...this.emit('message-end', { delta: { finish_reason: 'ERROR', error: message } }),
      'data: [DONE]\n\n',
    ];
  }
}

function embedTexts(body: Json): string[] {
  if (Array.isArray(body.texts) && body.texts.length > 0) return body.texts.map(String);
  const inputs = records(body.inputs).map((input) => {
    const parts = records(input.content);
    if (parts.length === 0 || parts.some((part) => part.type !== 'text')) return null;
    return parts.map((part) => text(part.text)).join('\n');
  });
  if (inputs.length === 0 || inputs.includes(null)) {
    throw new UnsupportedRequest('Only text can be embedded: send texts, or inputs made of text.');
  }
  return inputs as string[];
}

function prepareEmbed(body: Json): PreparedCall {
  const types = Array.isArray(body.embedding_types) ? body.embedding_types.map(String) : ['float'];
  const unsupported = types.filter((type) => type !== 'float' && type !== 'base64');
  if (unsupported.length > 0) {
    throw new UnsupportedRequest(`embedding_types not supported: ${unsupported.join(', ')}.`);
  }
  const texts = embedTexts(body);
  return {
    body: compact({
      model: requireModel(body),
      input: texts,
      input_type: body.input_type,
      dimensions: numberOf(body.output_dimension),
    }),
    json: (answer) => {
      const float = records(answer.data).map((item) => item.embedding as number[]);
      const tokens = isRecord(answer.usage) ? (numberOf(answer.usage.prompt_tokens) ?? 0) : 0;
      return {
        id: text(answer.id) || randomUUID(),
        embeddings: compact({
          float: types.includes('float') ? float : undefined,
          base64: types.includes('base64')
            ? float.map((vector) => Buffer.from(new Float32Array(vector).buffer).toString('base64'))
            : undefined,
        }),
        texts,
        meta: { api_version: { version: '2' }, billed_units: { input_tokens: tokens } },
        response_type: 'embeddings_by_type',
      };
    },
  };
}

export const matchCohere: ProtocolMatcher = ({ method, pathname }) => {
  if (method !== 'POST') return null;
  if (pathname === '/v2/chat') {
    return {
      path: '/v1/chat/completions',
      prepare: (body) => ({
        body: cohereToChat(body),
        json: cohereResponse,
        ...(body.stream === true ? { stream: () => new CohereStream() } : {}),
      }),
      error: cohereError,
    };
  }
  return pathname === '/v2/embed'
    ? { path: '/v1/embeddings', prepare: prepareEmbed, error: cohereError }
    : null;
};
