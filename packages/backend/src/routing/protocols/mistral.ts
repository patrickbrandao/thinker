import {
  compact,
  errorMessage,
  isRecord,
  records,
  text,
  type Json,
  type PreparedCall,
  type ProtocolCall,
  type ProtocolMatcher,
  type StreamTranslator,
} from './protocol';
import { sse } from './chat-output';

/**
 * Fill-in-the-middle with Mistral's path and chat-shaped answer. The rest of
 * what the Mistral SDK calls for inference is already an OpenAI-shaped route.
 */

const mistralError: ProtocolCall['error'] = (status, message, body) => ({
  body: {
    object: 'error',
    message: errorMessage(body, message),
    type: status < 500 ? 'invalid_request_error' : 'server_error',
    code: String(status),
  },
});

function chatShape(body: Json, streaming: boolean): Json {
  return {
    ...body,
    object: streaming ? 'chat.completion.chunk' : 'chat.completion',
    choices: records(body.choices).map(({ text: content, logprobs: _logprobs, ...choice }) =>
      streaming
        ? { ...choice, delta: { content: text(content) } }
        : { ...choice, message: { role: 'assistant', content: text(content), tool_calls: null } },
    ),
  };
}

class FimStream implements StreamTranslator {
  private failed = false;
  event(data: Json): string[] {
    if (isRecord(data.error)) this.failed = true;
    return [sse(this.failed ? data : chatShape(data, true))];
  }
  end(): string[] {
    return this.failed ? [] : ['data: [DONE]\n\n'];
  }
}

function prepareFim(body: Json): PreparedCall {
  const { random_seed: seed, ...rest } = body;
  return {
    body: compact({ ...rest, seed }),
    json: (answer) => chatShape(answer, false),
    ...(body.stream === true ? { stream: () => new FimStream() } : {}),
  };
}

export const matchMistral: ProtocolMatcher = ({ method, pathname }) =>
  method === 'POST' && pathname === '/v1/fim/completions'
    ? { path: '/v1/completions', prepare: prepareFim, error: mistralError }
    : null;
