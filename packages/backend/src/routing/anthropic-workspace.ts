/**
 * Anthropic API keys scoped to a whole organization (personal and service
 * account keys) must name the workspace on every call with
 * `anthropic-workspace-id`; without it the API answers 400 (api-anthropic G7).
 *
 * The workspace id lives in the connection's free-form `region` column, like
 * Vertex's `project/location`. A workspace-scoped key needs none (null).
 */
export const ANTHROPIC_WORKSPACE_HEADER = 'anthropic-workspace-id';

/** Region value the dashboard sends for "the key is already workspace-scoped". */
export const ANTHROPIC_NO_WORKSPACE = 'default';

export const ANTHROPIC_WORKSPACE_VALIDATION_MESSAGE =
  'Anthropic workspace ID must look like wrkspc_... (or default for a workspace-scoped key)';

const WORKSPACE_ID = /^wrkspc_[A-Za-z0-9_-]{1,128}$/;

export function isAnthropicWorkspaceId(value: unknown): value is string {
  return typeof value === 'string' && WORKSPACE_ID.test(value);
}

/**
 * The header an Anthropic API-key connection adds to every Claude API call, or
 * undefined when the connection names no workspace (or is not one).
 */
export function anthropicWorkspaceHeaders(
  provider: string,
  authType: string | undefined,
  region: string | null | undefined,
): Record<string, string> | undefined {
  if (provider.toLowerCase() !== 'anthropic') return undefined;
  if ((authType ?? 'api_key') !== 'api_key') return undefined;
  if (!isAnthropicWorkspaceId(region)) return undefined;
  return { [ANTHROPIC_WORKSPACE_HEADER]: region };
}
