import type { IncomingHttpHeaders } from 'http';
import { ChatStream, readChatCompletion, sse } from './chat-output';
import {
  isRecord,
  text,
  type Json,
  type Out,
  type PreparedCall,
  type ProtocolCall,
  type StreamTranslator,
} from './protocol';

/**
 * Claude's Messages body inside another vendor's envelope (Bedrock invoke,
 * Vertex rawPredict): the model comes from the URL and the beta flags from
 * the body. Answers are already Messages, except Thinker's own notices, which
 * are chat completions.
 */
export function claudeRequest(
  raw: Json,
  model: string,
  stream: boolean,
  headers: IncomingHttpHeaders,
): Pick<PreparedCall, 'body' | 'headers'> {
  const { anthropic_version: _version, anthropic_beta: betas, stream: _stream, ...body } = raw;
  const flags = [headers['anthropic-beta'], ...(Array.isArray(betas) ? betas : [betas])].filter(
    (flag): flag is string => typeof flag === 'string' && flag !== '',
  );
  return {
    body: { ...body, model, ...(stream ? { stream: true } : {}) },
    headers: {
      'anthropic-version': '2023-06-01',
      ...(flags.length > 0 ? { 'anthropic-beta': [...new Set(flags)].join(',') } : {}),
    },
  };
}

const isChat = (body: Json) => Array.isArray(body.choices);

export function claudeMessage(body: Json): Json {
  if (!isChat(body)) return body;
  const result = readChatCompletion(body);
  return {
    id: result.id,
    type: 'message',
    role: 'assistant',
    model: result.model,
    content: [{ type: 'text', text: result.text }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: result.usage.input, output_tokens: result.usage.output },
  };
}

type Emit = (event: Json) => Out[];

/** A chat stream that holds one text, as Messages events. */
class NoticeStream extends ChatStream {
  constructor(private readonly emit: Emit) {
    super();
  }
  protected override onStart(): Out[] {
    const message = {
      id: this.result.id,
      type: 'message',
      role: 'assistant',
      model: this.result.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    };
    return [
      ...this.emit({ type: 'message_start', message }),
      ...this.emit({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }),
    ];
  }
  protected onText(delta: string): Out[] {
    return this.emit({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: delta },
    });
  }
  protected onFinish(): Out[] {
    return [
      ...this.emit({ type: 'content_block_stop', index: 0 }),
      ...this.emit({
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: this.result.usage.output },
      }),
      ...this.emit({ type: 'message_stop' }),
    ];
  }
  protected onError(message: string): Out[] {
    return this.emit({ type: 'error', error: { type: 'api_error', message } });
  }
}

/** Messages events, one by one, in whatever framing `emit` gives them. */
export class ClaudeEventStream implements StreamTranslator {
  private notice: NoticeStream | null = null;
  constructor(private readonly emit: Emit) {}

  event(data: Json): Out[] {
    if (this.notice || isChat(data) || (isRecord(data.error) && data.type !== 'error')) {
      this.notice ??= new NoticeStream(this.emit);
      return this.notice.event(data);
    }
    return this.emit(data);
  }
  end(): Out[] {
    return this.notice?.end() ?? [];
  }
}

export const claudeSse: Emit = (event) => [sse(event, text(event.type))];

const CLAUDE_ERRORS: Record<number, string> = {
  400: 'invalid_request_error',
  401: 'authentication_error',
  403: 'permission_error',
  404: 'not_found_error',
  429: 'rate_limit_error',
};

export const claudeError: ProtocolCall['error'] = (status, message) => ({
  body: { type: 'error', error: { type: CLAUDE_ERRORS[status] ?? 'api_error', message } },
});
