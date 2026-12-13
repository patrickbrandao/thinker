/**
 * Vertex AI addressing.
 *
 * Vertex needs two coordinates a normal provider does not: a Google Cloud
 * project and a location. `tenant_provider` has one free-form `region` column
 * and no place for a second value, so a Vertex connection stores both in it as
 * `project/location` — the same column Bedrock and Qwen already use to carry
 * "where does this connection point".
 *
 * A connection with no region uses express mode, where the API key resolves the
 * project on Google's side and no coordinates are needed at all.
 */

/** Project ids: 6-30 chars, lowercase letter first, letters/digits/hyphens. */
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
/**
 * Locations look like `us-central1`, `europe-west4`, `global`, or the `us`/`eu`
 * multi-regions. The region
 * number is multi-digit: `europe-west12` is real, and a single-digit pattern
 * would silently demote such a connection back to express mode.
 */
const LOCATION = /^(?:global|us|eu|[a-z]+-[a-z]+\d+)$/;

/** Claude models are served by Anthropic's publisher path, not `generateContent`. */
export function isVertexClaudeModel(model: string): boolean {
  return /^(?:anthropic\/)?claude-/i.test(model);
}

/** Publisher id of a Claude model: models.dev marks unversioned ones `@default`. */
export function vertexClaudeModelId(model: string): string {
  return model.replace(/^anthropic\//i, '').replace(/@default$/, '');
}

/** Mistral models: its own chat body behind `rawPredict`, publisher `mistralai`. */
const VERTEX_MISTRAL = /^(?:mistralai\/)?(?:mistral|ministral|codestral|magistral|devstral)-/i;
/** Grok and the open models: `publisher/model` on the OpenAI-compatible route. */
const VERTEX_OPENAPI = /^(?!(?:google|anthropic|mistralai)\/)[\w.-]+\/.|-maas$/i;

export type VertexEndpointKey = 'vertex' | 'vertex-anthropic' | 'vertex-mistral' | 'vertex-openapi';

/** The wire a Vertex model is served on. All but `vertex` need an access token. */
export function vertexEndpointKey(model: string): VertexEndpointKey {
  if (isVertexClaudeModel(model)) return 'vertex-anthropic';
  if (VERTEX_MISTRAL.test(model)) return 'vertex-mistral';
  return VERTEX_OPENAPI.test(model) ? 'vertex-openapi' : 'vertex';
}

/** The model id the Vertex wire takes. */
export function vertexModelId(model: string): string {
  const key = vertexEndpointKey(model);
  if (key === 'vertex-anthropic') return vertexClaudeModelId(model);
  return key === 'vertex-mistral' ? model.replace(/^mistralai\//i, '') : model;
}

export interface VertexDeployment {
  project: string;
  location: string;
}

/**
 * Parse a stored `region` value into Vertex coordinates.
 * Returns null for empty input (express mode) and for anything malformed, so a
 * bad value falls back to express rather than building a broken URL.
 */
export function parseVertexDeployment(region?: string | null): VertexDeployment | null {
  if (!region) return null;
  const [project, location, ...rest] = region.trim().split('/');
  if (rest.length > 0 || !project || !location) return null;
  if (!PROJECT_ID.test(project) || !LOCATION.test(location)) return null;
  return { project, location };
}

/** The inverse, for persisting what the UI collected. */
export function formatVertexDeployment(deployment: VertexDeployment): string {
  return `${deployment.project}/${deployment.location}`;
}

/**
 * Project-scoped base URL. `global` is served from the unprefixed host, the
 * `us`/`eu` multi-regions from their `rep` host, and every other location from
 * its own regional host.
 */
export function getVertexBaseUrl(deployment: VertexDeployment): string {
  const { project, location } = deployment;
  const host =
    location === 'global'
      ? 'https://aiplatform.googleapis.com'
      : location === 'us' || location === 'eu'
        ? `https://aiplatform.${location}.rep.googleapis.com`
        : `https://${location}-aiplatform.googleapis.com`;
  return `${host}/v1/projects/${project}/locations/${location}`;
}
