/**
 * Cache control injection utilities for providers that support
 * prompt caching via the OpenAI-compatible format.
 */

const CACHE_CONTROL = { type: 'ephemeral' } as const;

type OpenRouterCacheMode = 'anthropic' | 'message';

function withInjectedCacheControl(
  message: Record<string, unknown>,
): Record<string, unknown> | null {
  if (typeof message.content === 'string') {
    return {
      ...message,
      content: [
        {
          type: 'text',
          text: message.content,
          cache_control: CACHE_CONTROL,
        },
      ],
    };
  }

  if (!Array.isArray(message.content)) return null;
  const blocks = message.content as Array<Record<string, unknown>>;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    const nextBlocks = blocks.map((entry, idx) =>
      idx === i ? { ...entry, cache_control: CACHE_CONTROL } : entry,
    );
    return { ...message, content: nextBlocks };
  }
  return null;
}

/**
 * Injects cache_control breakpoints into an OpenAI-format body for
 * OpenRouter/Qwen requests targeting models that require explicit prompt
 * caching. Clones any modified message/content/tools arrays and entries so
 * shared fallback request bodies are never mutated across attempts.
 */
export function injectOpenRouterCacheControl(
  body: Record<string, unknown>,
  mode: OpenRouterCacheMode = 'anthropic',
): void {
  const messages = body.messages as Array<Record<string, unknown>> | undefined;
  if (!messages) return;

  if (mode === 'message') {
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role !== 'system' && msg.role !== 'developer' && msg.role !== 'user') continue;
      const updated = withInjectedCacheControl(msg);
      if (updated) {
        body.messages = messages.map((entry, idx) => (idx === i ? updated : entry));
        return;
      }
    }
    return;
  }

  // Find the last system/developer message and inject cache_control on its content
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role !== 'system' && msg.role !== 'developer') continue;

    const updated = withInjectedCacheControl(msg);
    if (updated) {
      body.messages = messages.map((entry, idx) => (idx === i ? updated : entry));
    }
    break;
  }

  // Inject cache_control on the last tool definition without mutating the caller's tool object
  const tools = body.tools as Array<Record<string, unknown>> | undefined;
  if (tools && tools.length > 0) {
    const lastIdx = tools.length - 1;
    body.tools = tools.map((tool, idx) =>
      idx === lastIdx ? { ...tool, cache_control: CACHE_CONTROL } : tool,
    );
  }
}

export function injectOpenAiMessageCacheControl(body: Record<string, unknown>): void {
  injectOpenRouterCacheControl(body, 'message');
}
