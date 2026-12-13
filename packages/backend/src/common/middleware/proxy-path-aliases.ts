import type * as express from 'express';

/**
 * Entry aliases of the `/v1` proxy routes, for clients that can only speak
 * another gateway's URL shape:
 *
 * - Azure OpenAI: `/openai/deployments/{deployment}/<op>?api-version=...`,
 *   `/openai/v1/<op>` and `/openai/<op>` (`AzureOpenAI` in the OpenAI SDKs,
 *   Copilot CLI `type: azure`, n8n, Langflow, LangChain, Open WebUI). The
 *   deployment is the model; `api-version` is ignored.
 * - Claude Code signed in to the gateway: `/claude-code/v1/<op>`, except the
 *   telemetry routes (`routing/client-login/`).
 * - Cohere v2 rerank: `/v2/rerank` (n8n, LangChain). Its body is a subset of
 *   what `/v1/rerank` accepts.
 *
 * The request URL is rewritten before anything else looks at it, so an alias
 * gets the same authentication, body limits, rate limits and handlers as the
 * route it stands for. `originalUrl` keeps what the client called.
 */

const AZURE_DEPLOYMENT = Symbol('thinker.azureDeployment');
type WithDeployment = { [AZURE_DEPLOYMENT]?: string };

export interface ProxyAlias {
  /** The `/v1` path the alias stands for (no query string). */
  path: string;
  /** Azure deployment named in the path: the model of the request. */
  deployment?: string;
}

const AZURE_PREFIX = '/openai/';
const AZURE_DEPLOYMENTS_PREFIX = '/openai/deployments/';
const AZURE_V1_PREFIX = '/openai/v1/';
export const CLAUDE_CODE_PREFIX = '/claude-code/v1/';

/** The `/v1` route `pathname` is an alias of, or null when it is not one. */
export function resolveProxyAlias(pathname: string): ProxyAlias | null {
  if (pathname === '/v2/rerank') return { path: '/v1/rerank' };
  if (pathname.startsWith(CLAUDE_CODE_PREFIX)) {
    const op = pathname.slice(CLAUDE_CODE_PREFIX.length);
    return ['metrics', 'logs', 'traces'].includes(op) ? null : { path: `/v1/${op}` };
  }
  if (pathname === '/openai/v1') return { path: '/v1' };
  if (!pathname.startsWith(AZURE_PREFIX)) return null;

  if (pathname.startsWith(AZURE_DEPLOYMENTS_PREFIX)) {
    const rest = pathname.slice(AZURE_DEPLOYMENTS_PREFIX.length);
    const slash = rest.indexOf('/');
    if (slash <= 0 || slash === rest.length - 1) return null;
    let deployment: string;
    try {
      deployment = decodeURIComponent(rest.slice(0, slash)).trim();
    } catch {
      return null;
    }
    if (!deployment) return null;
    return { path: `/v1/${rest.slice(slash + 1)}`, deployment };
  }
  if (pathname.startsWith(AZURE_V1_PREFIX)) {
    return { path: `/v1/${pathname.slice(AZURE_V1_PREFIX.length)}` };
  }
  const rest = pathname.slice(AZURE_PREFIX.length);
  return rest ? { path: `/v1/${rest}` } : null;
}

/** The Azure deployment the request named in its path, if it came through that alias. */
export function azureDeployment(req: object): string | undefined {
  return (req as WithDeployment)[AZURE_DEPLOYMENT];
}

/** Rewrites alias URLs to their `/v1` route. Mount before every `/v1` middleware. */
export function createProxyPathAliasMiddleware(): express.RequestHandler {
  return (req, _res, next) => {
    const url = req.url;
    const q = url.indexOf('?');
    const alias = resolveProxyAlias(q < 0 ? url : url.slice(0, q));
    if (alias) {
      req.url = q < 0 ? alias.path : `${alias.path}${url.slice(q)}`;
      if (alias.deployment) (req as WithDeployment)[AZURE_DEPLOYMENT] = alias.deployment;
    }
    next();
  };
}

/**
 * Azure semantics: the deployment in the path picks the model and whatever the
 * body says is ignored. Mount after the JSON body parser. Multipart bodies are
 * parsed later by their route, which reads `azureDeployment(req)` itself.
 */
export function createAzureDeploymentModelMiddleware(): express.RequestHandler {
  return (req, _res, next) => {
    const deployment = azureDeployment(req);
    const body: unknown = req.body;
    if (
      deployment &&
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      !Buffer.isBuffer(body)
    ) {
      (body as Record<string, unknown>).model = deployment;
    }
    next();
  };
}
