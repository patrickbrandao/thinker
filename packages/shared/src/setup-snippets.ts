/**
 * Per-platform setup snippets — the single source of truth for "how do I
 * point this platform at Thinker". Consumed by the dashboard setup panels
 * directly and by the CLI via build-time template generation (functions are
 * invoked with {{ORIGIN}} placeholders and emitted as data).
 */

/** Anthropic SDK auto-appends /v1/messages to baseURL — strip a trailing /v1. */
function stripV1Suffix(baseUrl: string): string {
  return baseUrl.replace(/\/v1\/?$/, '');
}

/**
 * Context window and output limit declared for `auto` and virtual models in
 * clients that do not read `GET /v1/models` (Codex, OpenClaw, Pi, Copilot
 * CLI, Craft, DeepSeek Harness). Conservative on purpose: the real window is
 * the smallest one among the routes behind the model, shown in the harness
 * Models tab.
 */
export const SNIPPET_CONTEXT_WINDOW = 128000;
export const SNIPPET_MAX_TOKENS = 16384;

/** `auto` first, then each virtual model name once. */
function modelIds(virtualModels: readonly string[]): string[] {
  return ['auto', ...virtualModels.filter((name) => name !== 'auto')];
}

function modelLabel(id: string): string {
  return `Thinker ${id === 'auto' ? 'Auto' : id}`;
}

/**
 * What a detailed snippet declares about `auto` or one virtual model: the
 * facts `GET /v1/models` publishes, for clients that never read it. A field
 * is set only when Thinker knows it.
 */
export interface SnippetModelDetail {
  id: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  /** Effort levels accepted, lowest first. Empty: the model takes none. */
  efforts?: readonly string[];
  imageInput?: boolean;
  tools?: boolean;
}

/**
 * The detail of each model a snippet declares, in snippet order. A model
 * Thinker knows nothing about still gets an entry with only its id.
 */
export function snippetModelDetails(
  virtualModels: readonly string[],
  details: readonly SnippetModelDetail[],
): SnippetModelDetail[] {
  const byId = new Map(details.map((d) => [d.id, d]));
  return modelIds(virtualModels).map((id) => byId.get(id) ?? { id });
}

/** Text always; image unless Thinker knows no route behind the model sees. */
function inputModalities(detail: SnippetModelDetail): string[] {
  return detail.imageInput === false ? ['text'] : ['text', 'image'];
}

/** `http://host:port/v1` -> `host`, or a placeholder for templated URLs. */
function hostOf(baseUrl: string): string {
  const match = /^[a-z][a-z0-9+.-]*:\/\/(\[[^\]]+\]|[^/:?#]+)/i.exec(baseUrl);
  return match ? match[1]! : '<thinker-host>';
}

/**
 * One model of the detailed OpenClaw provider. `supportedReasoningEfforts`
 * is the list of `reasoning_effort` values Thinker accepts: OpenClaw lowers
 * the level asked into it, adds `xhigh` and `max` to the menu when listed,
 * and sends `none` for "off" only when it is there.
 */
function openClawDetailedModel(detail: SnippetModelDetail) {
  const efforts = detail.efforts;
  const reasoning = efforts?.some((level) => level !== 'none');
  return {
    id: detail.id,
    name: modelLabel(detail.id),
    ...(reasoning !== undefined ? { reasoning } : {}),
    input: inputModalities(detail),
    contextWindow: detail.contextWindow ?? SNIPPET_CONTEXT_WINDOW,
    maxTokens: detail.maxOutputTokens ?? SNIPPET_MAX_TOKENS,
    compat: {
      supportsUsageInStreaming: true,
      ...(reasoning ? { supportedReasoningEfforts: efforts } : {}),
    },
  };
}

export function getOpenClawSnippet(
  baseUrl: string,
  apiKey: string,
  virtualModels: readonly string[] = [],
  details?: readonly SnippetModelDetail[],
): string {
  // Chat Completions is the surface every provider behind Thinker serves
  // without translation. OpenClaw only attaches images when `input` lists
  // them, and assumes an unknown `openai-completions` endpoint reports no
  // usage while streaming unless `supportsUsageInStreaming` says so (then it
  // estimates the context instead of counting it).
  const providerJson = JSON.stringify({
    baseUrl,
    api: 'openai-completions',
    apiKey,
    models: details
      ? snippetModelDetails(virtualModels, details).map(openClawDetailedModel)
      : modelIds(virtualModels).map((id) => ({
          id,
          name: modelLabel(id),
          input: ['text', 'image'],
          contextWindow: SNIPPET_CONTEXT_WINDOW,
          maxTokens: SNIPPET_MAX_TOKENS,
          compat: { supportsUsageInStreaming: true },
        })),
  });
  return `openclaw config set models.providers.thinker '${providerJson}'
openclaw config set agents.defaults.model.primary thinker/auto
openclaw gateway restart`;
}

/**
 * The JSON block to paste into ~/.claude/settings.json. Claude Code reads
 * `env` keys from settings.json on every startup, so this is the persistent
 * configuration path — no shell rc edits, no Node required, no command-line
 * gymnastics. Pin the default model to Thinker's `auto` route so Claude
 * Code does not send its built-in Anthropic model IDs to the gateway, and
 * declare the window behind it: for an id it does not know it assumes 1M.
 * Anthropic SDK auto-appends /v1/messages to baseURL, so we strip a trailing
 * /v1 from the rendered URL.
 */
export function getClaudeCodeSettingsSnippet(
  baseUrl: string,
  apiKey: string,
  contextWindow: number = SNIPPET_CONTEXT_WINDOW,
): string {
  const url = stripV1Suffix(baseUrl);
  return `{
  "model": "auto",
  "env": {
    "ANTHROPIC_BASE_URL": "${url}",
    "ANTHROPIC_AUTH_TOKEN": "${apiKey}",
    "CLAUDE_CODE_MAX_CONTEXT_TOKENS": "${contextWindow}"
  }
}`;
}

/** `~/.claude/settings.json` for `/login` against the gateway (no key on disk). */
export function getClaudeCodeLoginSnippet(baseUrl: string): string {
  return `{
  "forceLoginMethod": "gateway",
  "forceLoginGatewayUrl": "${stripV1Suffix(baseUrl)}/claude-code"
}`;
}

/**
 * The JSON block to merge into ~/.nanobot/config.json. Nanobot only accepts its
 * predefined provider keys; "custom" is the built-in slot for arbitrary
 * OpenAI-compatible endpoints, so we use that rather than an arbitrary name.
 */
export function getNanobotConfigSnippet(baseUrl: string, apiKey: string): string {
  return `{
  "agents": {
    "defaults": {
      "provider": "custom",
      "model": "auto"
    }
  },
  "providers": {
    "custom": {
      "apiKey": "${apiKey}",
      "apiBase": "${baseUrl}"
    }
  }
}`;
}

/** The `~/.codex/config.toml` block. Codex CLI and Desktop both read this file. */
export function getCodexConfigSnippet(baseUrl: string): string {
  return `model = "auto"
model_provider = "thinker"
# Without Thinker's model catalog (plain HTTP, or Codex before 0.174) Codex
# assumes a 272K window for "auto" and compacts too late on smaller routes. Set
# this to the smallest context window behind the model (harness Models tab).
model_context_window = ${SNIPPET_CONTEXT_WINDOW}

[model_providers.thinker]
name = "Thinker"
base_url = "${baseUrl}"
env_key = "THINKER_AGENT_KEY"
wire_api = "responses"`;
}

/** The same block with a browser login (`gateway_oauth`) in place of the key. */
export function getCodexLoginConfigSnippet(baseUrl: string): string {
  const origin = stripV1Suffix(baseUrl);
  return `${getCodexConfigSnippet(baseUrl).replace('env_key = "THINKER_AGENT_KEY"\n', '')}

[model_providers.thinker.gateway_oauth]
authorization_url = "${origin}/connect"
token_url = "${origin}/connect/oauth/token"
device_authorization_url = "${origin}/connect/oauth/device_authorization"
client_id = "codex"`;
}

export function getCodexKeyExportSnippet(apiKey: string): string {
  return `export THINKER_AGENT_KEY="${apiKey}"`;
}

/** CLI-facing combined Codex setup (config block + key export). */
function getCodexSnippet(baseUrl: string, apiKey: string): string {
  return `# Add to ~/.codex/config.toml
${getCodexConfigSnippet(baseUrl)}

# Then, in the terminal that launches Codex:
${getCodexKeyExportSnippet(apiKey)}`;
}

/**
 * CLI-facing n8n guidance. The dashboard renders these as copyable credential
 * fields; the CLI emits the same values as a pasteable comment block.
 */
function getN8nSnippet(baseUrl: string, apiKey: string): string {
  return `# In n8n, add the built-in OpenAI Chat Model node to your AI Agent / Basic
# LLM Chain. Create an OpenAI credential with:
#   Base URL: ${baseUrl}
#   API Key:  ${apiKey}
#   Model:    auto
# n8n sends no session id: in the credential, use "Add Custom Header" with
#   Name:  x-session-key
#   Value: a name for this workflow (one credential per workflow keeps
#          each workflow's requests together).
# Node version 1.3 turns "Use Responses API" on by default and calls
# /v1/responses. Turn it off when your providers have no Responses API: the
# node then sends Chat Completions, which Thinker forwards without
# translation. The built-in web_search, file_search and code_interpreter
# tools only work on providers that serve Responses natively.`;
}

/**
 * `~/.copilot/providers.json` for Copilot CLI BYOK. The key is literal (the
 * file does not expand `$VAR`), and an unknown model defaults to a
 * 128000-token prompt, so the limits are declared. `completions` keeps
 * Copilot on HTTP Chat Completions.
 */
export function getCopilotCliProvidersSnippet(
  baseUrl: string,
  apiKey: string,
  virtualModels: readonly string[] = [],
): string {
  return JSON.stringify(
    {
      providers: [{ name: 'thinker', type: 'openai', baseUrl, apiKey, wireApi: 'completions' }],
      models: modelIds(virtualModels).map((id) => ({
        id,
        provider: 'thinker',
        maxPromptTokens: SNIPPET_CONTEXT_WINDOW,
        maxOutputTokens: SNIPPET_MAX_TOKENS,
      })),
    },
    null,
    2,
  );
}

function getCopilotCliSnippet(baseUrl: string, apiKey: string): string {
  return `# Save as ~/.copilot/providers.json (the key is stored as plain text)
${getCopilotCliProvidersSnippet(baseUrl, apiKey)}

# Then start Copilot CLI with the Thinker model:
copilot --model thinker/auto`;
}

/** Pi levels a reasoning model always offers, unless mapped to null. */
const PI_BASE_LEVELS = ['minimal', 'low', 'medium', 'high'] as const;
/** Pi levels that exist only when the map gives them a string. */
const PI_EXTRA_LEVELS = ['xhigh', 'max'] as const;

/**
 * One model of the detailed Pi `models.json`. `thinkingLevelMap` leaves only
 * the levels Thinker accepts: null hides a level, a string is what Pi sends
 * in `reasoning_effort` (`off` sends `none` when the model takes it, and is
 * hidden otherwise, so Pi never claims to turn reasoning off when it cannot).
 */
function piDetailedModel(detail: SnippetModelDetail) {
  const efforts = detail.efforts ?? [];
  const reasoning = efforts.some((level) => level !== 'none');
  const map: Record<string, string | null> = { off: efforts.includes('none') ? 'none' : null };
  for (const level of PI_BASE_LEVELS) if (!efforts.includes(level)) map[level] = null;
  for (const level of PI_EXTRA_LEVELS) if (efforts.includes(level)) map[level] = level;
  return {
    id: detail.id,
    name: modelLabel(detail.id),
    contextWindow: detail.contextWindow ?? SNIPPET_CONTEXT_WINDOW,
    maxTokens: detail.maxOutputTokens ?? SNIPPET_MAX_TOKENS,
    input: inputModalities(detail),
    reasoning,
    ...(reasoning ? { thinkingLevelMap: map } : {}),
  };
}

/**
 * Agent Pi `models.json`. Pi does not call `/v1/models` and defaults each
 * model to 128000 context, 16384 output and text only, so the metadata is
 * declared. `sendSessionAffinityHeaders` makes Pi send its session id in
 * `x-session-affinity`, which Thinker reads as the session.
 */
export function getPiModelsSnippet(
  baseUrl: string,
  apiKey: string,
  virtualModels: readonly string[] = [],
  details?: readonly SnippetModelDetail[],
): string {
  return JSON.stringify(
    {
      $schema: 'https://pi.dev/schemas/models.schema.json',
      providers: {
        thinker: {
          name: 'Thinker',
          baseUrl,
          api: 'openai-completions',
          apiKey,
          // Pi 1.5.x sends the system prompt as `developer` to a reasoning
          // model of an unknown host; 1.6+ already sends `system`.
          compat: details
            ? { sendSessionAffinityHeaders: true, supportsDeveloperRole: false }
            : { sendSessionAffinityHeaders: true },
          models: details
            ? snippetModelDetails(virtualModels, details).map(piDetailedModel)
            : modelIds(virtualModels).map((id) => ({
                id,
                name: modelLabel(id),
                contextWindow: SNIPPET_CONTEXT_WINDOW,
                maxTokens: SNIPPET_MAX_TOKENS,
                input: ['text', 'image'],
                reasoning: false,
              })),
        },
      },
    },
    null,
    2,
  );
}

function getPiSnippet(baseUrl: string, apiKey: string): string {
  return `# Save as ~/.pi/agent/models.json
${getPiModelsSnippet(baseUrl, apiKey)}

# Then pick the model with /model, or start Pi with:
pi --model thinker/auto`;
}

type DeepSeekRoute = 'native' | 'pi-ai';

/**
 * The model list of a dsh route. With `details`, each model declares its own
 * window, output limit and modalities, and on the pi-ai route the effort
 * levels its selector offers (`reasoningEfforts` maps each level to what goes
 * on the wire; `off` sends `none`, `false` declares a model without effort).
 * The native route has one global effort setting, so it lists none.
 */
function yamlModels(
  virtualModels: readonly string[],
  indent: string,
  route: DeepSeekRoute,
  details?: readonly SnippetModelDetail[],
): string {
  if (!details) {
    return modelIds(virtualModels)
      .map((id) =>
        [
          `${indent}- id: ${JSON.stringify(id)}`,
          `${indent}  contextWindow: ${SNIPPET_CONTEXT_WINDOW}`,
          `${indent}  maxTokens: ${SNIPPET_MAX_TOKENS}`,
        ].join('\n'),
      )
      .join('\n');
  }
  return snippetModelDetails(virtualModels, details)
    .map((detail) => {
      const lines = [
        `${indent}- id: ${JSON.stringify(detail.id)}`,
        `${indent}  contextWindow: ${detail.contextWindow ?? SNIPPET_CONTEXT_WINDOW}`,
        `${indent}  maxTokens: ${detail.maxOutputTokens ?? SNIPPET_MAX_TOKENS}`,
        `${indent}  ${route === 'native' ? 'inputModalities' : 'input'}: [${inputModalities(detail).join(', ')}]`,
      ];
      if (route === 'pi-ai' && detail.efforts) {
        if (detail.efforts.length === 0) {
          lines.push(`${indent}  reasoningEfforts: false`);
        } else {
          lines.push(`${indent}  reasoningEfforts:`);
          for (const level of detail.efforts) {
            lines.push(`${indent}    ${level === 'none' ? 'off' : level}: ${level}`);
          }
        }
      }
      return lines.join('\n');
    })
    .join('\n');
}

/**
 * DeepSeek Harness native route (Anthropic Messages), a plugin entry for
 * `$DSH_HOME/profiles/<profile>/cordis.patch.yml`. dsh appends `/v1/messages`
 * itself, and with a custom `baseURL` it lists no models, so they are
 * declared.
 */
export function getDeepSeekHarnessNativeSnippet(
  baseUrl: string,
  virtualModels: readonly string[] = [],
  details?: readonly SnippetModelDetail[],
): string {
  return `- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
  config:
    baseURL: ${stripV1Suffix(baseUrl)}
    apiKeyEnv: THINKER_AGENT_KEY
    models:
${yamlModels(virtualModels, '      ', 'native', details)}`;
}

/**
 * DeepSeek Harness pi-ai route (Chat Completions), the provider the dsh UI
 * "Custom model API" writes.
 */
export function getDeepSeekHarnessPiAiSnippet(
  baseUrl: string,
  virtualModels: readonly string[] = [],
  details?: readonly SnippetModelDetail[],
): string {
  return `- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      thinker:
        displayName: Thinker
        api: openai-completions
        baseURL: ${baseUrl}
        apiKeyEnv: THINKER_AGENT_KEY
        models:
${yamlModels(virtualModels, '          ', 'pi-ai', details)}`;
}

function getDeepSeekHarnessSnippet(baseUrl: string, apiKey: string): string {
  return `# Native route (Anthropic Messages): add to
# $DSH_HOME/profiles/<profile>/cordis.patch.yml (the Web UI profile is "web")
${getDeepSeekHarnessNativeSnippet(baseUrl)}

# Or the Chat Completions route (what Settings > Models > Custom model API writes):
${getDeepSeekHarnessPiAiSnippet(baseUrl)}

# Then, in the environment that starts dsh:
${getCodexKeyExportSnippet(apiKey)}`;
}

/** Open WebUI connection headers: one Thinker session per chat. */
export const OPEN_WEBUI_SESSION_HEADERS = '{"x-session-key": "{{CHAT_ID}}"}';

function getOpenWebUISnippet(baseUrl: string, apiKey: string): string {
  return `# Open WebUI: Admin Settings > Connections > OpenAI API > Add Connection
#   URL:       ${baseUrl}
#              (Open WebUI in Docker, Thinker on the host: host.docker.internal)
#   API Key:   ${apiKey}
#   Headers:   ${OPEN_WEBUI_SESSION_HEADERS}
#   Model IDs: leave empty; Open WebUI lists auto and the virtual models
#              from /v1/models.
# Or by environment:
OPENAI_API_BASE_URL=${baseUrl}
OPENAI_API_KEY=${apiKey}`;
}

/** Nod `.env` for its OpenAI-compatible connection (source or self-host install). */
export function getNodEnvSnippet(baseUrl: string, apiKey: string): string {
  return `LLM_PROVIDER=compatible
OPENAI_COMPATIBLE_BASE_URL=${baseUrl}
OPENAI_COMPATIBLE_API_KEY=${apiKey}
LLM_MODEL=auto`;
}

function getNodSnippet(baseUrl: string, apiKey: string): string {
  return `# Nod: Settings > Models > Add connection > OpenAI-compatible
#   Server address: ${baseUrl}
#                   (Nod in Docker, Thinker on the host: host.docker.internal;
#                   use the final address, Nod refuses redirects)
#   API key:        ${apiKey}
# Connect, then pick auto or a virtual model: Nod lists them from /v1/models.
# Or in Nod's .env (source or self-host install):
${getNodEnvSnippet(baseUrl, apiKey)}
# Nod sends no session id: all its conversations share one Thinker session.
# It treats every model of this connection as text only and without a price.`;
}

function getChatwootSnippet(baseUrl: string, apiKey: string): string {
  return `# Chatwoot: Super Admin > Settings (App Configs) > Captain
#   OpenAI API Key:      ${apiKey}
#   OpenAI API Endpoint: ${stripV1Suffix(baseUrl)}
#                        (no /v1: Chatwoot appends /v1 itself)
#   OpenAI Model:        auto
# Captain embeddings and audio transcription use the same endpoint and pass
# through Thinker; set the Embedding Model to one your providers serve.`;
}

/**
 * Claude Desktop third-party inference in gateway mode. Model discovery only
 * shows Claude ids, so `auto` and the virtual models are declared in
 * `inferenceModels`; `behavesAs` lends them that model's Effort controls and
 * context window, so it is a 1M model only when every route takes 1M, and a
 * 200K one otherwise.
 */
export function getClaudeAppConfigSnippet(
  baseUrl: string,
  apiKey: string,
  virtualModels: readonly string[] = [],
  details: readonly SnippetModelDetail[] = [],
): string {
  const behavesAs = (name: string) =>
    (details.find((detail) => detail.id === name)?.contextWindow ?? 0) >= 1_000_000
      ? 'claude-sonnet-5-5'
      : 'claude-haiku-4-5';
  return JSON.stringify(
    {
      inferenceProvider: 'gateway',
      inferenceGatewayBaseUrl: stripV1Suffix(baseUrl),
      inferenceGatewayApiKey: apiKey,
      inferenceGatewayAuthScheme: 'bearer',
      inferenceModels: modelIds(virtualModels).map((name) => ({
        name,
        labelOverride: `Thinker ${name}`,
        behavesAs: behavesAs(name),
      })),
    },
    null,
    2,
  );
}

function getClaudeAppSnippet(baseUrl: string, apiKey: string): string {
  return `# Claude Desktop: Help > Troubleshooting > Enable Developer Mode, then
# Developer > Configure Third-Party Inference, Inference provider "Gateway".
# The same keys work in the configuration JSON or an MDM profile:
${getClaudeAppConfigSnippet(baseUrl, apiKey)}
# Apply Changes, then quit and reopen Claude Desktop.`;
}

function getLangflowSnippet(baseUrl: string, apiKey: string): string {
  return `# Langflow server environment: its SSRF guard blocks private and plain-HTTP
# hosts until they are allowed (hostname, IP or CIDR; no scheme, no port).
LANGFLOW_SSRF_ALLOWED_HOSTS=${hostOf(baseUrl)}
# Then Settings > Model Providers > OpenAI Compatible:
#   Base URL: ${baseUrl}
#   API Key:  ${apiKey}
# Enable the discovered models (auto and the virtual models) and pick one in
# a Language Model or Agent component. Langflow in a container reaches a
# Thinker on the host through host.docker.internal.`;
}

/** Request body for a Webhooks by Zapier Custom Request (no streaming). */
export const ZAPIER_REQUEST_BODY = `{
  "model": "auto",
  "messages": [{ "role": "user", "content": "Your prompt" }]
}`;

function getZapierSnippet(baseUrl: string, apiKey: string): string {
  return `# Zapier: add a "Webhooks by Zapier" action with the "Custom Request" event.
# Zaps run in Zapier's cloud: the URL must be public (HTTPS), not localhost.
#   Method:  POST
#   URL:     ${baseUrl}/chat/completions
#   Headers: Authorization  Bearer ${apiKey}
#            Content-Type   application/json
#            x-session-key  a name for this Zap (optional)
#   Data:
${ZAPIER_REQUEST_BODY}
# Leave "stream" off: Zapier does not read SSE and stops an action after 30 s.
# Read the reply from choices[0].message.content.`;
}

/** Which platforms have a first-class setup snippet, and which function renders it. */
export const PLATFORM_SETUP_SNIPPETS: Readonly<
  Record<string, (baseUrl: string, apiKey: string) => string>
> = {
  openclaw: (baseUrl, apiKey) => getOpenClawSnippet(baseUrl, apiKey),
  'claude-code': (baseUrl, apiKey) => getClaudeCodeSettingsSnippet(baseUrl, apiKey),
  'claude-app': getClaudeAppSnippet,
  nanobot: getNanobotConfigSnippet,
  codex: getCodexSnippet,
  'copilot-cli': getCopilotCliSnippet,
  pi: getPiSnippet,
  'deepseek-harness': getDeepSeekHarnessSnippet,
  n8n: getN8nSnippet,
  'open-webui': getOpenWebUISnippet,
  nod: getNodSnippet,
  chatwoot: getChatwootSnippet,
  langflow: getLangflowSnippet,
  zapier: getZapierSnippet,
};
