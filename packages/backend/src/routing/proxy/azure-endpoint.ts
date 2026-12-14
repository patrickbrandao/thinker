import {
  OPENAI_RESPONSES_ONLY_RE,
  openAiToolsNeedResponses,
} from '../../common/constants/openai-models';
import {
  azureOpenAiV1Base,
  azureResourceRoot,
  buildCustomEndpoint,
  type ProviderEndpoint,
} from './provider-endpoints';

export interface AzureDeploymentRoute {
  /** The deployment, which Azure takes as the model id. */
  deployment: string;
  /** Model the deployment serves; its name stands in when it is not recorded. */
  baseModel?: string | null;
  apiMode?: string;
}

/** Models that follow OpenAI's own request rules, whatever the deployment is called. */
const OPENAI_MODEL_RE = /^(?:gpt-(?!oss)|o\d|chatgpt|codex)/i;
const CLAUDE_MODEL_RE = /^claude-/i;

/**
 * Foundry host of a resource: Claude and Cohere live there, while the portal
 * often shows the `openai.azure.com` or `cognitiveservices.azure.com` name of
 * the same resource. Any other host (a gateway in front) is kept.
 */
export function azureFoundryRoot(baseUrl: string): string {
  return azureResourceRoot(baseUrl).replace(
    /^(https?:\/\/[^./]+)\.(?:openai|cognitiveservices)\.azure\.com/i,
    '$1.services.ai.azure.com',
  );
}

/**
 * The endpoint of one deployment of an Azure OpenAI / Foundry resource. Claude
 * speaks Messages under `/anthropic`; OpenAI models use Responses when the
 * caller does, or when the model (or its tools) only work there; everything
 * else is Chat Completions.
 */
export function buildAzureEndpoint(
  baseUrl: string,
  route: AzureDeploymentRoute,
  authHeader?: string | null,
): ProviderEndpoint {
  const model = (route.baseModel?.trim() || route.deployment).replace(/^.*\//, '');
  if (CLAUDE_MODEL_RE.test(model)) {
    return {
      ...buildCustomEndpoint(
        `${azureFoundryRoot(baseUrl)}/anthropic`,
        'anthropic',
        undefined,
        authHeader,
      ),
      forwardsAnthropicBeta: true,
    };
  }

  const chat = buildCustomEndpoint(baseUrl, 'azure', undefined, authHeader);
  if (!OPENAI_MODEL_RE.test(model)) return chat;
  const responses: ProviderEndpoint = {
    baseUrl: azureOpenAiV1Base(baseUrl),
    buildHeaders: chat.buildHeaders,
    buildPath: () => '/responses',
    format: 'chatgpt',
    openAiModel: model,
    requiresSsrfRevalidation: true,
  };
  if (route.apiMode === 'responses' || OPENAI_RESPONSES_ONLY_RE.test(model)) return responses;
  return {
    ...chat,
    openAiModel: model,
    variantFor: (body) => (openAiToolsNeedResponses(model, body) ? responses : undefined),
  };
}

/** Cohere rerank of a Foundry resource; `/openai/v1` has no rerank route. */
export function azureRerankUrl(baseUrl: string): string {
  return `${azureFoundryRoot(baseUrl)}/providers/cohere/v2/rerank`;
}
