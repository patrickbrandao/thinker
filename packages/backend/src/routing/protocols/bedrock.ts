import { markToolError } from '../proxy/tool-error-marker';
import { eventFrame, exceptionFrame } from './aws-event-stream';
import {
  chatBody,
  contentOf,
  functionTool,
  jsonSchemaFormat,
  mediaPart,
  textPart,
  toolCall,
} from './chat-input';
import {
  BlockStream,
  readChatCompletion,
  type BlockKind,
  type ChatFinish,
  type ChatResult,
  type ChatToolCall,
  type ChatUsage,
} from './chat-output';
import { ClaudeEventStream, claudeMessage, claudeRequest } from './claude-body';
import {
  compact,
  decodeSegment,
  effortFromBudget,
  isRecord,
  numberOf,
  parseArgs,
  records,
  text,
  UnsupportedRequest,
  type Json,
  type Out,
  type PreparedCall,
  type ProtocolCall,
  type ProtocolMatcher,
} from './protocol';

/**
 * Bedrock Runtime with a bearer token (`AWS_BEARER_TOKEN_BEDROCK`): Converse
 * for any model, Invoke for Claude's Messages bodies. SigV4 is not accepted.
 *
 * Dropped on purpose: `cachePoint` (Thinker places Claude's cache breakpoints
 * itself), `guardrailConfig`, `performanceConfig`, `promptVariables` and
 * `requestMetadata`.
 */

const EVENT_STREAM = 'application/vnd.amazon.eventstream';

const ERROR_TYPES: Record<number, string> = {
  400: 'ValidationException',
  401: 'AccessDeniedException',
  403: 'AccessDeniedException',
  404: 'ResourceNotFoundException',
  408: 'ModelTimeoutException',
  429: 'ThrottlingException',
  500: 'InternalServerException',
  503: 'ServiceUnavailableException',
  504: 'ModelTimeoutException',
};

const bedrockError: ProtocolCall['error'] = (status, message) => ({
  body: { message },
  headers: {
    'x-amzn-ErrorType':
      ERROR_TYPES[status] ?? (status < 500 ? 'ValidationException' : 'InternalServerException'),
  },
});

const streamException = (message: string, status: number): Buffer =>
  status === 429
    ? exceptionFrame('throttlingException', message)
    : exceptionFrame('modelStreamErrorException', message);

const DOCUMENT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
};

function sourceBytes(media: Json): string {
  const bytes = isRecord(media.source) ? text(media.source.bytes) : '';
  if (!bytes) throw new UnsupportedRequest('Only inline bytes are supported as a content source.');
  return bytes;
}

/** Text and media blocks; null for the ones that carry no content of their own. */
function contentPart(block: Json): Json | null {
  if (typeof block.text === 'string') return textPart(block.text);
  if (block.json !== undefined) return textPart(JSON.stringify(block.json));
  if (isRecord(block.image)) {
    return mediaPart(`image/${text(block.image.format) || 'png'}`, sourceBytes(block.image));
  }
  if (isRecord(block.document)) {
    const { document } = block;
    const source = isRecord(document.source) ? document.source : {};
    if (typeof source.text === 'string') return textPart(source.text);
    const format = text(document.format) || 'pdf';
    const name = `${text(document.name) || 'document'}.${format}`;
    return mediaPart(DOCUMENT_MIME[format] ?? format, sourceBytes(document), name);
  }
  if (isRecord(block.guardContent) && isRecord(block.guardContent.text)) {
    return textPart(text(block.guardContent.text.text));
  }
  if (block.video !== undefined || block.audio !== undefined) {
    throw new UnsupportedRequest('Video and audio content are not supported here.');
  }
  return null;
}

const partsOf = (blocks: unknown): Json[] =>
  records(blocks)
    .map(contentPart)
    .filter((part): part is Json => part !== null);

function assistantMessage(blocks: Json[]): Json {
  const calls = blocks.flatMap(({ toolUse }) =>
    isRecord(toolUse) ? [toolCall(text(toolUse.toolUseId), text(toolUse.name), toolUse.input)] : [],
  );
  const reasoning = blocks
    .map(({ reasoningContent }) =>
      isRecord(reasoningContent) && isRecord(reasoningContent.reasoningText)
        ? text(reasoningContent.reasoningText.text)
        : '',
    )
    .join('');
  const answer = blocks.map((block) => text(block.text)).join('');
  return compact({
    role: 'assistant',
    content: answer || (calls.length > 0 ? null : ''),
    reasoning_content: reasoning || undefined,
    tool_calls: calls.length > 0 ? calls : undefined,
  });
}

function userMessages(blocks: Json[]): Json[] {
  const messages: Json[] = [];
  const rest: Json[] = [];
  for (const block of blocks) {
    if (!isRecord(block.toolResult)) {
      const part = contentPart(block);
      if (part) rest.push(part);
      continue;
    }
    const parts = partsOf(block.toolResult.content);
    const output = parts
      .map((part) => text(part.text))
      .filter(Boolean)
      .join('\n');
    messages.push({
      role: 'tool',
      tool_call_id: text(block.toolResult.toolUseId),
      content: block.toolResult.status === 'error' ? markToolError(output) : output,
    });
    rest.push(...parts.filter((part) => part.type !== 'text'));
  }
  if (rest.length > 0) messages.push({ role: 'user', content: contentOf(rest) });
  return messages;
}

function toolParams(config: unknown): Json {
  if (!isRecord(config)) return {};
  const tools = records(config.tools).flatMap(({ toolSpec }) =>
    isRecord(toolSpec)
      ? [
          functionTool(
            text(toolSpec.name),
            toolSpec.description,
            isRecord(toolSpec.inputSchema) ? toolSpec.inputSchema.json : undefined,
          ),
        ]
      : [],
  );
  if (tools.length === 0) return {};
  const choice = isRecord(config.toolChoice) ? config.toolChoice : {};
  const named = isRecord(choice.tool) ? text(choice.tool.name) : '';
  return {
    tools,
    ...(choice.any !== undefined ? { tool_choice: 'required' } : {}),
    ...(named ? { tool_choice: { type: 'function', function: { name: named } } } : {}),
  };
}

function responseFormat(config: unknown): Json | undefined {
  const format = isRecord(config) && isRecord(config.textFormat) ? config.textFormat : {};
  const structure = isRecord(format.structure) ? format.structure : {};
  if (!isRecord(structure.jsonSchema)) return undefined;
  const { schema, name } = structure.jsonSchema;
  return jsonSchemaFormat(
    typeof schema === 'string' ? parseArgs(schema) : isRecord(schema) ? schema : {},
    text(name) || undefined,
  );
}

/** Reasoning has no field of its own in Converse: each vendor's goes in the extra fields. */
function effort(extra: Json): string | undefined {
  const output = isRecord(extra.output_config) ? extra.output_config : {};
  const named = text(extra.reasoning_effort) || text(output.effort);
  if (named) return named;
  const thinking = isRecord(extra.thinking)
    ? extra.thinking
    : isRecord(extra.reasoning_config)
      ? extra.reasoning_config
      : {};
  if (thinking.type === 'disabled') return 'none';
  const budget = numberOf(thinking.budget_tokens);
  if (budget !== undefined) return effortFromBudget(budget);
  return thinking.type === 'adaptive' || thinking.type === 'enabled' ? 'medium' : undefined;
}

export function converseToChat(body: Json, model: string, stream: boolean): Json {
  const inference = isRecord(body.inferenceConfig) ? body.inferenceConfig : {};
  const extra = isRecord(body.additionalModelRequestFields)
    ? body.additionalModelRequestFields
    : {};
  const system = partsOf(body.system)
    .map((part) => text(part.text))
    .join('\n');
  const messages = records(body.messages).flatMap((message) => {
    const blocks = records(message.content);
    return message.role === 'assistant' ? [assistantMessage(blocks)] : userMessages(blocks);
  });
  return chatBody(
    model,
    [...(system ? [{ role: 'system', content: system }] : []), ...messages],
    stream,
    {
      max_tokens: numberOf(inference.maxTokens),
      temperature: numberOf(inference.temperature),
      top_p: numberOf(inference.topP),
      top_k: numberOf(extra.top_k),
      stop: inference.stopSequences,
      reasoning_effort: effort(extra),
      response_format: responseFormat(body.outputConfig),
      ...toolParams(body.toolConfig),
    },
  );
}

const STOP: Record<ChatFinish, string> = {
  stop: 'end_turn',
  length: 'max_tokens',
  tool_calls: 'tool_use',
  content_filter: 'content_filtered',
};

/** Bedrock counts cached input apart from `inputTokens`. */
const converseUsage = (usage: ChatUsage): Json =>
  compact({
    inputTokens: Math.max(0, usage.input - usage.cacheRead - usage.cacheWrite),
    outputTokens: usage.output,
    totalTokens: usage.input + usage.output,
    cacheReadInputTokens: usage.cacheRead || undefined,
    cacheWriteInputTokens: usage.cacheWrite || undefined,
  });

export function converseResponse(body: Json, startedAt: number): Json {
  const result = readChatCompletion(body);
  const content = [
    ...(result.reasoning
      ? [{ reasoningContent: { reasoningText: { text: result.reasoning } } }]
      : []),
    ...(result.text ? [{ text: result.text }] : []),
    ...result.toolCalls.map((call) => ({
      toolUse: { toolUseId: call.id, name: call.name, input: parseArgs(call.arguments) },
    })),
  ];
  return {
    output: { message: { role: 'assistant', content } },
    stopReason: STOP[result.finish],
    usage: converseUsage(result.usage),
    metrics: { latencyMs: Date.now() - startedAt },
  };
}

export class ConverseStream extends BlockStream {
  private readonly startedAt = Date.now();

  protected override onStart(): Out[] {
    return [eventFrame('messageStart', { role: 'assistant' })];
  }
  protected openBlock(kind: BlockKind, index: number, call?: ChatToolCall): Out[] {
    // Only tool blocks announce themselves; text and reasoning start with their first delta.
    if (kind !== 'tool') return [];
    const start = { toolUse: { toolUseId: call!.id, name: call!.name } };
    return [eventFrame('contentBlockStart', { contentBlockIndex: index, start })];
  }
  protected blockDelta(kind: BlockKind, index: number, piece: string): Out[] {
    const delta =
      kind === 'tool'
        ? { toolUse: { input: piece } }
        : kind === 'reasoning'
          ? { reasoningContent: { text: piece } }
          : { text: piece };
    return [eventFrame('contentBlockDelta', { contentBlockIndex: index, delta })];
  }
  protected closeBlock(_kind: BlockKind, index: number): Out[] {
    return [eventFrame('contentBlockStop', { contentBlockIndex: index })];
  }
  protected onFinish(result: ChatResult): Out[] {
    return [
      ...this.leave(),
      eventFrame('messageStop', { stopReason: STOP[result.finish] }),
      eventFrame('metadata', {
        usage: converseUsage(result.usage),
        metrics: { latencyMs: Date.now() - this.startedAt },
      }),
    ];
  }
  protected onError(message: string, status: number): Out[] {
    return [streamException(message, status)];
  }
}

/** Each Messages event goes base64-encoded inside a `chunk` event. */
function invokeChunk(event: Json): Out[] {
  if (event.type === 'ping') return [];
  if (event.type === 'error') {
    const error = isRecord(event.error) ? event.error : {};
    return [streamException(text(error.message), error.type === 'rate_limit_error' ? 429 : 500)];
  }
  const bytes = Buffer.from(JSON.stringify(event), 'utf8').toString('base64');
  return [eventFrame('chunk', { bytes })];
}

function prepareInvoke(model: string, stream: boolean): ProtocolCall['prepare'] {
  return (body, headers): PreparedCall => {
    if (!Array.isArray(body.messages)) {
      throw new UnsupportedRequest(
        'InvokeModel takes Claude bodies (Messages API) only; use Converse for other models.',
      );
    }
    return {
      ...claudeRequest(body, model, stream, headers),
      json: claudeMessage,
      ...(stream
        ? {
            stream: () => new ClaudeEventStream(invokeChunk),
            streamContentType: EVENT_STREAM,
          }
        : {}),
    };
  };
}

/** The model id is one URL-encoded segment, but clients may leave its slashes bare. */
const BEDROCK_PATH =
  /^\/model\/(.+)\/(converse|converse-stream|invoke|invoke-with-response-stream)$/;

export const matchBedrock: ProtocolMatcher = ({ method, pathname }) => {
  const match = method === 'POST' ? BEDROCK_PATH.exec(pathname) : null;
  if (!match) return null;
  const model = decodeSegment(match[1]!);
  const operation = match[2]!;
  if (operation.startsWith('invoke')) {
    return {
      path: '/v1/messages',
      prepare: prepareInvoke(model, operation !== 'invoke'),
      error: bedrockError,
    };
  }
  const stream = operation === 'converse-stream';
  return {
    path: '/v1/chat/completions',
    prepare: (body) => {
      const startedAt = Date.now();
      return {
        body: converseToChat(body, model, stream),
        json: (answer) => converseResponse(answer, startedAt),
        ...(stream ? { stream: () => new ConverseStream(), streamContentType: EVENT_STREAM } : {}),
      };
    },
    error: bedrockError,
  };
};
