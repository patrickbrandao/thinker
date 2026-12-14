/**
 * Anthropic's `tool_result.is_error` has no field in chat completions (#752).
 * Crossing into chat completions the flag becomes a text marker, so any model
 * still sees the tool failed; crossing back to Anthropic the marker becomes
 * the flag again.
 */
export const TOOL_ERROR_MARKER = '[tool error] ';

export function markToolError(content: string): string {
  return content.startsWith(TOOL_ERROR_MARKER) ? content : TOOL_ERROR_MARKER + content;
}

export function unmarkToolError(content: string): { content: string; isError: boolean } {
  return content.startsWith(TOOL_ERROR_MARKER)
    ? { content: content.slice(TOOL_ERROR_MARKER.length), isError: true }
    : { content, isError: false };
}
