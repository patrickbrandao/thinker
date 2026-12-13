import {
  claudeError,
  ClaudeEventStream,
  claudeMessage,
  claudeRequest,
  claudeSse,
} from './claude-body';
import { googleError, googleOperation } from './gemini';
import { decodeSegment, requireModel, type ProtocolMatcher } from './protocol';

/**
 * Vertex AI: Gemini bodies for `publishers/google`, Claude Messages bodies for
 * `publishers/anthropic`. Project and location carry no meaning here.
 */
const VERTEX_PATH =
  /^\/(?:v1|v1beta1)\/(?:projects\/[^/]+\/locations\/[^/]+\/)?publishers\/(google|anthropic)\/models\/(.+)$/;

/** Vertex versions a Claude id as `name@date`; the catalogs write `name-date`. */
const claudeId = (id: string) => id.replace(/@(default|latest)$/, '').replace('@', '-');

export const matchVertex: ProtocolMatcher = ({ method, pathname, query }) => {
  const match = method === 'POST' ? VERTEX_PATH.exec(pathname) : null;
  if (!match) return null;
  const [, publisher, target] = match as unknown as [string, string, string];
  if (publisher === 'google') {
    const operation = googleOperation(target, query);
    return operation && { ...operation, error: googleError };
  }
  const colon = target.lastIndexOf(':');
  const operation = target.slice(colon + 1);
  if (colon <= 0 || (operation !== 'rawPredict' && operation !== 'streamRawPredict')) return null;
  const model = claudeId(decodeSegment(target.slice(0, colon)));
  if (model === 'count-tokens') {
    return {
      path: '/v1/messages/count_tokens',
      prepare: (body, headers) => claudeRequest(body, claudeId(requireModel(body)), false, headers),
      error: claudeError,
    };
  }
  return {
    path: '/v1/messages',
    prepare: (body, headers) => {
      const stream = operation === 'streamRawPredict' || body.stream === true;
      return {
        ...claudeRequest(body, model, stream, headers),
        json: claudeMessage,
        ...(stream ? { stream: () => new ClaudeEventStream(claudeSse) } : {}),
      };
    },
    error: claudeError,
  };
};
