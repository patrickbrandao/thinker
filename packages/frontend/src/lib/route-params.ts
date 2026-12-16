import { useParams } from 'react-router';

/** Decodes a URL path segment safely, returning the raw string on malformed `%` escapes. */
export function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Reads and safely decodes the `:agentName` route parameter (empty string if absent). */
export function useAgentNameParam(): string {
  const { agentName = '' } = useParams<{ agentName: string }>();
  return safeDecodeURIComponent(agentName);
}
