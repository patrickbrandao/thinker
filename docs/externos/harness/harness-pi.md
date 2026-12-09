---
id: harness-pi
categoria: harness
entidade: Agent Pi
agente: harness-pi
thinker_ids: [pi]
revisado_em: 2026-12-09
versao_observada: pi v1.8.0 (commit 867444a)
---

# Agent Pi (harness)

Especificação mantida pelo agente `harness-pi` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **Identificação (alta confiança):** "Pi" é o agente de código em terminal do projeto `pi`, site <https://pi.dev>, pacote npm `@earendil-works/pi-coding-agent` (binário `pi`, Node 22.19+), mais a biblioteca de LLM `@earendil-works/pi-ai` e o núcleo `pi-agent-core`. Repositório: `earendil-works/pi` (a semente `badlogic/pi-mono` redireciona para ele). Última versão: **v1.8.0** (2026-12-03, commit `867444a`), também a `latest` no npm.
- Para um gateway, o Pi usa uma entrada em `~/.pi/agent/models.json` (`providers.<id>` com `baseUrl`, `api`, `apiKey`, `models[]`). Fala **Chat Completions** (`api: "openai-completions"`); também aceita `openai-responses`, `anthropic-messages` e `google-generative-ai` para o mesmo endpoint.
- **Modelos são escritos à mão** em `models.json`; o Pi não chama `GET /v1/models` de endpoint customizado. Tudo o que ele sabe de um modelo do Thinker (janela, saída, imagem, raciocínio e níveis) vem desse arquivo.
- **Raciocínio:** sete níveis (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`). `reasoning: true` liga `off` a `high`; `thinkingLevelMap` esconde níveis (`null`), liga `xhigh`/`max` (string) e define o valor enviado em `reasoning_effort`. Com `reasoning: false` (o trecho atual do Thinker) o Pi nunca manda `reasoning_effort` (lacuna G5).
- **Sessão:** só com `compat.sendSessionAffinityHeaders: true` o Pi manda o id da sessão (`x-session-affinity`, `x-client-request-id`, `session_id`). O Thinker já lê esses cabeçalhos (G1 resolvida) e o trecho já liga o `compat` (G2 resolvida).
- **Mudou desde a v1.5.0:** o prompt de sistema deixou de ir como `role: "developer"` para hosts que não são `api.openai.com` (v1.6.0); `"tools": []` deixou de ser enviado (v1.5.1). Cabeçalhos, padrões de `contextWindow`/`maxTokens` e a regra dos níveis de pensamento não mudaram.
- O mesmo código `pi-ai` é embutido por outros harnesses (OpenClaw, DeepSeek Harness, Nod): o corpo e os cabeçalhos abaixo valem para eles quando usam esse caminho, na versão do `pi-ai` que cada um fixa.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório do Pi (substitui a semente `badlogic/pi-mono`, que redireciona) | <https://github.com/earendil-works/pi> | tag `v1.8.0` (2026-12-03, commit `867444a`); comparada com `v1.5.0` (commit `f9a2636`) |
| Código dos provedores (`packages/ai/src/api/openai-completions.ts`, `api/simple-options.ts`, `models.ts`, `providers/model-schema.ts`, `utils/identity.ts`, `utils/provider-retry.ts`, `utils/retry.ts`, `utils/overflow.ts`) | repositório, tag `v1.8.0` | v1.8.0 |
| Leitura do `models.json` (`packages/coding-agent/src/core/model-config.ts`, `provider-composer.ts`, `agent-session.ts`, `defaults.ts`) | repositório, tag `v1.8.0` | v1.8.0 |
| Docs no fonte (`packages/coding-agent/docs/models.md`, `models-configuration.md`, `settings.md`, `configuration.md`, `cli.md`) | repositório, tag `v1.8.0` | v1.8.0 |
| Schema público do `models.json` | <https://pi.dev/schemas/models.schema.json> | sonda 2026-12-09: HTTP 200, 48683 bytes, idêntico byte a byte a `packages/coding-agent/schemas/models.schema.json` da `v1.8.0` (sha256 `efc75d98…`) |
| Changelogs (`packages/ai/CHANGELOG.md`, `packages/coding-agent/CHANGELOG.md`) | repositório, tag `v1.8.0` | entradas de 1.5.1 a 1.8.0 |
| Releases | <https://github.com/earendil-works/pi/releases> | v1.8.0 (2026-12-03), ainda a última em 2026-12-09 (`main` em `31e801b`, seção `Unreleased` só com campos `rank`/`label` de modelo e mudanças de codemode/llama.cpp, nada de rede); antes: v1.7.0 (11-27), v1.6.1 (11-25), v1.6.0 (11-20), v1.5.2 (11-10), v1.5.1 (11-09), v1.5.0 (11-02) |
| Registro npm | <https://registry.npmjs.org/@earendil-works%2Fpi-coding-agent> | `latest` = 1.8.0 (sonda 2026-12-09) |
| SDK `openai` JS que o `pi-ai` embute | <https://github.com/openai/openai-node> | `v7.59.0` (`src/client.ts`, `src/internal/detect-platform.ts`); a `v1.5.0` do Pi fixava 7.19.0 |
| Site e catálogo de modelos | <https://pi.dev>, <https://pi.dev/models> | não lido (dados vistos só pelo fonte) |

## Contrato

Salvo indicação, os caminhos são da tag `v1.8.0` de `earendil-works/pi`. Abreviações: **oc** = `packages/ai/src/api/openai-completions.ts`, **ca** = `packages/coding-agent`.

### Configuração do gateway

- Arquivo `<agent-dir>/models.json`; o diretório do agente é `~/.pi/agent` por padrão e muda com `PI_CODING_AGENT_DIR` (`ca/docs/configuration.md:3-16`). Recarrega ao abrir `/model` (`ca/docs/models.md:67`). Aceita comentários e BOM (`ca/src/core/model-config.ts:185`).
- **Um erro de schema descarta o arquivo inteiro**: o Pi fica sem nenhum provedor do `models.json` e mostra `Invalid models.json schema` (`model-config.ts:193-200`). Um tipo errado num só modelo (por exemplo `"contextWindow": "128000"`) derruba todos. Campos desconhecidos são tolerados: os objetos do schema são abertos (nenhum `additionalProperties: false`).
- Provedor customizado = qualquer `providers.<id>` que não seja built-in; exige `baseUrl` e `api` (no provedor ou no modelo). Campos do provedor: `name`, `baseUrl`, `apiKey`, `api`, `oauth`, `headers`, `compat`, `authHeader`, `models`, `modelOverrides` (`ca/docs/models-configuration.md:13-24`).
- `baseUrl` é a raiz com `/v1` (exemplo oficial `http://localhost:11434/v1`); o SDK `openai` acrescenta `/chat/completions`. Para o Thinker: `http://<host>:2099/v1`.
- `apiKey`: literal, `$NAME`/`${NAME}` ou `!comando` (executado a cada requisição). No caminho `openai-completions` a chave vai ao SDK `openai` e sai como `Authorization: Bearer` (`oc:710-716`; openai-node `v7.59.0` `src/client.ts:892`). `authHeader` (padrão `false`) controla o `Authorization: Bearer` das demais APIs; a semântica por API não foi conferida (não confirmado).
- `headers` (provedor ou modelo): cabeçalhos **estáticos** (valores resolvem como `apiKey`); não há interpolação do id de sessão.
- Chave em ordem de precedência: `--api-key`, `auth.json`, `apiKey` do `models.json`, variáveis de ambiente (`ca/docs/models.md:23`).

### Schema de um modelo em `models.json`

Fonte: schema público (`properties.providers…models.items`, linhas 64-202, e `$defs` nas linhas 387-1253), `ca/src/core/model-config.ts:49-70` (validação) e `ca/src/core/provider-composer.ts:214-252` (padrões aplicados). Só `id` é obrigatório.

| Campo | Tipo | Padrão | Efeito |
|---|---|---|---|
| `id` | string não vazia | obrigatório | Enviado como `model` no corpo |
| `name` | string não vazia | o `id` | Nome exibido; também casa com `--model` |
| `api` | string | o do provedor | `openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai`… |
| `baseUrl` | string | o do provedor | |
| `reasoning` | boolean | `false` | Liga os níveis de pensamento (abaixo) |
| `thinkingLevelMap` | objeto; chaves `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; cada valor **string ou `null`** | ausente | Quais níveis existem e o valor enviado por nível (abaixo). Outro tipo (boolean, número) invalida o arquivo |
| `input` | lista de `"text"` \| `"image"` | `["text"]` | Sem `"image"` o Pi não anexa imagens (inclusive as de resultado de ferramenta, `oc:1350`) |
| `inputLimits` | `{maxRequestBytes?, images?: {resize?: {maxWidth?, maxHeight?, maxBytes?, jpegQuality?}, maxPerMessage?, maxPerRequest?}}`, inteiros ≥ 1 (`jpegQuality` 1 a 100) | ausente | Só `images.resize` tem efeito hoje (redimensiona antes de gravar no histórico) |
| `cost` | `{input, output, cacheRead, cacheWrite}` (os quatro **obrigatórios** se `cost` existe), mais `imageOutput?` e `tiers?: [{inputTokensAbove, input, output, cacheRead, cacheWrite}]`; USD por milhão de tokens | tudo `0` | Só o custo que o Pi mostra |
| `promptCache` | `{short?, long?}` em segundos, > 0 | ausente | Declarar habilita o "cache warming" (requisições extras para manter o cache; `ca/docs/settings.md:24-26`). Não declarar para o Thinker |
| `contextWindow` | número > 0 | `128000` | Compactação e teto de saída |
| `maxTokens` | número > 0 | `16384` | Vira `max_completion_tokens` (abaixo) |
| `samplingParams` | objeto livre | ausente | Mesclado no corpo por último (sobrescreve campos nomeados); só APIs OpenAI |
| `samplingParamsByThinkingLevel` | objeto por nível do Pi (as sete chaves) com objeto livre | ausente | Mesclado sobre `samplingParams` conforme o nível efetivo |
| `headers` | objeto string para string | ausente | Cabeçalhos estáticos |
| `compat` | objeto aberto (`$defs.ProviderCompat`, 47 campos conhecidos) | ausente | Mescla com o `compat` do provedor campo a campo (`provider-composer.ts:125-131`) |

Não existe `thinkingFormat` no nível do modelo: ele é **`compat.thinkingFormat`**.

`compat` para `openai-completions`: tipo e valor que o Pi assume para um `baseUrl` **desconhecido** como o do Thinker (`oc:1537-1636`, `detectCompat`; `ca/docs/models-configuration.md:111-144`):

| Campo | Tipo | Valor para URL desconhecido | Efeito |
|---|---|---|---|
| `thinkingFormat` | `"openai"` \| `"openrouter"` \| `"deepseek"` (alias obsoleto `"ant-ling"`) \| `"together"` \| `"baseten"` \| `"zai"` \| `"qwen"` \| `"chat-template"` \| `"qwen-chat-template"` \| `"string-thinking"` | `"openai"` | `openai` usa `reasoning_effort`; `openrouter` usa `reasoning.effort`; os demais mandam campos próprios (`thinking`, `enable_thinking`, `chat_template_kwargs`) |
| `supportsReasoningEffort` | boolean | `true` | `false` nunca envia `reasoning_effort` |
| `supportsDeveloperRole` | boolean | `false` (só `api.openai.com` é `true`) | `true` manda o prompt de sistema de modelo com `reasoning` como `developer` |
| `supportsStore` | boolean | `true` | Envia `store: false` |
| `maxTokensField` | `"max_completion_tokens"` \| `"max_tokens"` | `"max_completion_tokens"` | |
| `supportsUsageInStreaming` | boolean | `true` | Envia `stream_options.include_usage` |
| `supportsFinishReason` | boolean | `true` | Stream sem `finish_reason` vira erro |
| `supportsStrictMode` | boolean | `false` | Sem `strict` nas ferramentas |
| `sendSessionAffinityHeaders` | boolean | `false` | Cabeçalhos de sessão |
| `sessionAffinityFormat` | `"openai"` \| `"openai-nosession"` \| `"openrouter"` | `"openai"` | |
| `promptCacheKeyMode` | `"auto"` \| `"enabled"` \| `"disabled"` | `auto` | `enabled` manda `prompt_cache_key` sempre que há cache |
| `supportsLongCacheRetention` | boolean | `true` | Com `PI_CACHE_RETENTION=long`: `prompt_cache_retention: "24h"` |
| `requiresToolResultName`, `requiresAssistantAfterToolResult`, `requiresNonNullAssistantContent`, `requiresToolsWithToolHistory`, `requiresThinkingAsText`, `requiresReasoningContentOnAssistantMessages` | boolean | `false` | Ajustes de histórico |
| `supportsMidConvoSystemMessages`, `supportsMidConvoToolAdditions`, `supportsOpenAIGrammarTools`, `zaiToolStream`, `supportsThinkingTokenBudget` | boolean | `false` | |
| `thinkingTokenBudgetField` | `"thinking_token_budget"` \| `"thinking_budget"` \| `"thinking_budget_tokens"` | ausente | Teto de tokens de raciocínio em campo de topo |
| `cacheControlFormat` | `"anthropic"` | ausente | Marcadores `cache_control` |
| `chatTemplateKwargs`, `chatTemplateArgs`, `openRouterRouting`, `vercelGatewayRouting` | objeto | `{}` | |
| `vllmPriority` | número | ausente | Campo `priority` |

### Níveis de pensamento

- **Níveis do Pi:** `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, nessa ordem (`packages/ai/src/providers/model-schema.ts:16-17`). O nível de partida é `medium` (`ca/src/core/defaults.ts:3`; ajustável por `defaultThinkingLevel` e `modelThinkingLevels` em `settings.json`, `ca/docs/settings.md:15-16`). O usuário troca com `/thinking`, `--thinking <nível>` ou o sufixo `:<nível>` em `--model` (`ca/docs/cli.md:68-72`).
- **Quais níveis um modelo oferece** (`packages/ai/src/models.ts:1316-1327`, `getSupportedThinkingLevels`; `ca/docs/models.md:114-126`):
  - `reasoning: false`: só `off`.
  - `reasoning: true`: cada nível cujo valor no mapa é `null` some; `xhigh` e `max` só existem quando o mapa lhes dá uma **string**; `off`, `minimal`, `low`, `medium` e `high` existem salvo `null`.
  - Logo, `reasoning: true` **sem** `thinkingLevelMap` oferece `off`, `minimal`, `low`, `medium`, `high`.
- **Nível pedido que o modelo não tem** é ajustado: primeiro o próximo nível disponível acima, depois o mais próximo abaixo (`models.ts:1329-1348`, `clampThinkingLevel`). O ajuste ocorre na sessão (`ca/src/core/agent-session.ts:2834-2836`) e de novo antes de montar o corpo (`oc:663-664`).
- **Valor enviado** (formato `openai`): `reasoning_effort = thinkingLevelMap[nível] ?? nível` (`oc:887-889`). Qualquer string é aceita, então um nível do Pi pode valer `"max"`, `"none"` ou outro nome.

| Entrada em `thinkingLevelMap` | `/thinking` oferece o nível? | `reasoning_effort` enviado |
|---|---|---|
| `off` ausente | sim | campo **omitido** |
| `"off": "none"` (qualquer string) | sim | `"none"` (a string) |
| `"off": null` | não (pedir `off` cai no menor nível disponível) | n/a |
| `minimal`, `low`, `medium`, `high` ausente | sim | o nome do nível |
| `"low": "<valor>"` | sim | `"<valor>"` |
| `"minimal": null` (ou outro de `minimal` a `high`) | não | n/a |
| `xhigh`, `max` ausente ou `null` | não | n/a |
| `"xhigh": "xhigh"`, `"max": "max"` | sim | a string (`"max": "max"` manda `max`; `"xhigh": "max"` também é válido e manda `max` no nível `xhigh` do Pi) |

- Não deixar os sete níveis escondidos com `reasoning: true`: a lista fica vazia e o comportamento não foi conferido. Sem nível algum, usar `reasoning: false`.
- Compactação e resumos mandam o nível que recebem da sessão quando o modelo tem `reasoning` e o nível não é `off` (`ca/src/core/compaction/compaction.ts:597-610`).
- A regra é a mesma na `v1.5.0` (`models.ts:1259-1270` naquela tag); a descrição do schema dizia "xhigh and max are unsupported" e foi corrigida na v1.6.1 (issue 12281 do Pi), sem mudança de código.

### Corpo enviado (`openai-completions`, `baseUrl` desconhecido)

Montado em `buildParams` (`oc:719-928`):

- Sempre: `model`, `messages`, `stream: true`, `stream_options: {include_usage: true}`, `store: false`, `max_completion_tokens`.
- `max_completion_tokens` = `maxTokens` do modelo, reduzido ao espaço livre da janela: `contextWindow` menos a entrada estimada menos uma margem de 15% da entrada (mínimo 4096 tokens) (`packages/ai/src/api/simple-options.ts:26-36,59`). Declarar a saída real de um modelo faz esse número chegar em toda requisição.
- Prompt de sistema: `role: "system"`. Só vira `developer` quando o modelo tem `reasoning: true` **e** `supportsDeveloperRole` é `true` (`oc:1153`).
- Raciocínio com `reasoning: true` (`oc:887-895`):

| Nível do Pi | Sem `thinkingLevelMap` | Com mapa |
|---|---|---|
| `off` | sem `reasoning_effort` | `reasoning_effort: <mapa.off>` se string; senão omitido |
| `minimal` | `"minimal"` | `<mapa.minimal>` ou `"minimal"` |
| `low` | `"low"` | `<mapa.low>` ou `"low"` |
| `medium` | `"medium"` | `<mapa.medium>` ou `"medium"` |
| `high` | `"high"` | `<mapa.high>` ou `"high"` |
| `xhigh` | não oferecido | `<mapa.xhigh>` |
| `max` | não oferecido | `<mapa.max>` |

- Com `reasoning: false` nenhum campo de raciocínio é enviado, em nível nenhum.
- `tools` só quando há ferramentas ativas; `tool_choice` só quando pedido; `temperature` só quando configurada. Sem `parallel_tool_calls`, `user`, `metadata`, `response_format`.
- `prompt_cache_key` (id da sessão cortado) só com `promptCacheKeyMode: "enabled"`, ou com `PI_CACHE_RETENTION=long`, que também traz `prompt_cache_retention: "24h"` (`oc:740-755`).

### Seleção de modelo

- Modelos de provedor customizado vêm de `models[]`. Sem chamada a `/v1/models`; descoberta dinâmica só para o roteador llama.cpp (`ca/src/extensions/llama/client.ts:212`).
- Seleção: `/model`, `--model`, `Ctrl+P`. O seletor só lista modelos com autenticação resolvida.
- Pi tem "virtual models" próprios (extensões; `virtual-models.md`), sem relação com os virtuais do Thinker.

### Cabeçalhos e sessão

Montados em `createClient` (`oc:673-717`):

| Cabeçalho | Valor | Quando |
|---|---|---|
| `User-Agent` | `pi/<versão> (<plataforma>; node/<v> ou bun/<v>; <arch>)`, por exemplo `pi/1.8.0 (darwin; node/v22.19.0; arm64)`; `pi` no modo `short`; ou valor custom | sempre (`packages/ai/src/utils/identity.ts:75-83`); sobrescreve o do SDK |
| `Authorization` | `Bearer <apiKey>` | sempre |
| `X-Stainless-Lang: js`, `X-Stainless-Package-Version`, `X-Stainless-OS`, `X-Stainless-Arch`, `X-Stainless-Runtime`, `X-Stainless-Runtime-Version`, `X-Stainless-Retry-Count`, `X-Stainless-Timeout` | do SDK `openai` 7.59.0 | sempre (openai-node `v7.59.0` `src/client.ts:2480-2484`, `src/internal/detect-platform.ts:51-56`) |
| `x-session-affinity`, `x-client-request-id` | id da sessão do Pi | só com `compat.sendSessionAffinityHeaders: true`, formato `openai` ou `openai-nosession`, e retenção de cache diferente de `none` (`oc:268,693-703`) |
| `session_id` | id da sessão do Pi | idem, só no formato `openai` (padrão fora do OpenRouter) |
| `x-session-id` | id da sessão | só no formato `openrouter` |
| `HTTP-Referer`, `X-OpenRouter-Title`, `X-OpenRouter-Categories` | atribuição | só alvo OpenRouter |
| `x-opencode-client`, `x-opencode-session` | nome do app; id da sessão | só alvo OpenCode (`identity.ts:107-135`) |

- Em `openai-responses` o cabeçalho é `session-id` (com hífen, desde a v1.5.1) e `x-client-request-id` (`packages/ai/src/api/openai-responses.ts:313-318`); em `anthropic-messages`, `x-session-affinity` (`anthropic-messages.ts:1205`).
- O id é o da sessão do Pi, estável na conversa. Subagentes por extensão são processos e sessões próprios; **não há cabeçalho de sessão-mãe**.

### Outros endpoints

- Contra o gateway, só a rota de inferência (`POST {baseUrl}/chat/completions`, ou `/responses`, `/messages` conforme `api`). Sem token counting, health ou listagem de modelos.
- Fora do gateway: o Pi consulta `pi.dev` (catálogo e versão) e pode enviar telemetria; `PI_OFFLINE` e `PI_TELEMETRY` controlam (`ca/docs/environment-variables.md`).

### Recursos usados

- Streaming sempre, tool calls (`read`, `bash`, `edit`, `write`; MCP), imagens em `image_url` com data URL, compactação automática pela `contextWindow`, raciocínio em `reasoning_content`/`reasoning`/`reasoning_text`.
- Espera o chunk final de `usage`. Sem ele os custos e o uso de contexto da sessão ficam zerados.

### Erros e retentativas

- Retry de provedor (`packages/ai/src/utils/provider-retry.ts:34-72,119`): 408, 409, 429, 5xx e erros de rede, respeitando `x-should-retry`, `retry-after-ms` e `retry-after`; mas `retry.provider.maxRetries` é **0** por padrão. Atraso pedido acima de `retry.provider.maxRetryDelayMs` (60 s) falha direto.
- Retry do agente (`retry.maxRetries` 3, base 2000 ms, teto 60000 ms; `ca/docs/settings.md:131-137`): decide pelo **texto** do erro (`packages/ai/src/utils/retry.ts:7-135`). Repete quando o texto tem `429`, `500`, `502`, `503`, `504`, `rate limit`, `too many requests`, `overloaded`, `temporarily unavailable`, `server error`, `timeout`, `connection closed`, `ended without`, `provider returned error`. **Não repete** quando tem `insufficient_quota`, `quota exceeded`, `out of budget`, `billing` ou `available balance`, mesmo com 429.
- Estouro de contexto é detectado por texto e dispara compactação (`packages/ai/src/utils/overflow.ts:41-70`): `context_length_exceeded`, `maximum context length is N tokens`, `exceeds the context window`, `too many tokens`, ou HTTP 413.
- Para o Thinker: limites de orçamento com texto de quota (o Pi desiste, que é o certo); 429/5xx transitórios com `retry-after` curto; nunca `retry-after` acima de 60 s.

### Diferenças por versão do Pi (o que um gateway vê)

Diff das tags `v1.5.0` e `v1.8.0` em `openai-completions.ts`, `simple-options.ts`, `model-schema.ts`, `identity.ts`, `provider-retry.ts`, do schema e dos changelogs.

| Desde | Mudança | Efeito no Thinker |
|---|---|---|
| v1.5.1 | `"tools": []` deixou de ser enviado quando não há ferramentas mas o histórico tem chamadas; o campo é omitido. Volta com `compat.requiresToolsWithToolHistory: true` | Rotas Anthropic traduzidas podem exigir `tools` com histórico de ferramentas; conferir (captura 5 em "Formato na rede") |
| v1.5.1 | Margem do `max_completion_tokens`: de 4096 tokens fixos para 15% da entrada estimada | Valor menor com contexto cheio |
| v1.5.1 | Novos `compat.promptCacheKeyMode` e `compat.requiresNonNullAssistantContent` | Opcionais |
| v1.5.1 | `openai-responses`: cabeçalho `session-id` no lugar de `session_id` | O Thinker lê os dois |
| v1.5.1 | `anthropic-messages`: "message threads" (envia só as mensagens novas) ligado só para `api.anthropic.com`; `compat.supportsMessageThreads` liga para gateways | Desligado para o Thinker por padrão |
| v1.6.0 | Prompt de sistema como `developer` só para `api.openai.com`. Até a v1.5.2, um modelo com `reasoning: true` num URL desconhecido mandava `developer` (`oc:1640` na `v1.5.0`) | Com `reasoning: true` no trecho, Pi 1.5.x manda `developer`; `"supportsDeveloperRole": false` no `compat` evita |
| v1.6.1 | Mais textos de erro de gateway repetidos pelo agente ("The provider is temporarily unavailable. Retry shortly." e outros) | |
| v1.7.0 | `reasoning_opaque` guardado e devolvido; `usage.reasoning_tokens` de topo lido; `cost.imageOutput`; `thinkingFormat: "ant-ling"` vira alias de `deepseek`; modos print, JSON e RPC passam a avisar de `models.json` inválido | |
| v1.8.0 | Deltas `reasoning_details` só com assinatura deixam de ser descartados; `upstream_error: upstream SSE stream failed` passa a ser repetido | |
| entre v1.5.0 e v1.8.0 | SDK `openai` de 7.19.0 para 7.59.0 | `X-Stainless-Package-Version` muda |

**Não mudou:** formato do `User-Agent`, cabeçalhos de sessão de `openai-completions`, padrões `contextWindow` 128000, `maxTokens` 16384, `input: ["text"]`, `reasoning: false`, os sete níveis e a regra do `thinkingLevelMap`, o nível de partida `medium`, `store: false`, `max_completion_tokens`, `stream_options.include_usage`.

### Snippet de setup do Thinker

O trecho atual (128000/16384, `reasoning: false`) é válido, mas desliga o raciocínio (G5). Configuração detalhada, validada contra o schema público e contra o da `v1.5.0`:

```json
{
  "$schema": "https://pi.dev/schemas/models.schema.json",
  "providers": {
    "thinker": {
      "name": "Thinker",
      "baseUrl": "http://localhost:2099/v1",
      "api": "openai-completions",
      "apiKey": "thk_SUA_CHAVE",
      "compat": { "sendSessionAffinityHeaders": true, "supportsDeveloperRole": false },
      "models": [
        { "id": "raciocinio", "name": "Thinker raciocinio", "contextWindow": 400000, "maxTokens": 128000, "input": ["text", "image"], "reasoning": true, "thinkingLevelMap": { "off": null, "minimal": null, "max": "max" } },
        { "id": "completo", "name": "Thinker completo", "contextWindow": 1000000, "maxTokens": 64000, "input": ["text", "image"], "reasoning": true, "thinkingLevelMap": { "off": "none", "xhigh": "xhigh", "max": "max" } },
        { "id": "rapido", "name": "Thinker rapido", "contextWindow": 131072, "maxTokens": 8192, "input": ["text"], "reasoning": false }
      ]
    }
  }
}
```

`raciocinio` oferece só `low`, `medium`, `high`, `max`; `completo` oferece os sete níveis e manda `none` em `off`; `rapido` só tem `off` e nunca manda `reasoning_effort`.

Regra da lista de esforços do Thinker (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`) para o Pi:

| Lista do Thinker | `models.json` |
|---|---|
| vazia ou desconhecida | `"reasoning": false`, sem `thinkingLevelMap` |
| tem `none` | `"off": "none"` |
| não tem `none` | `"off": null` (esconde `off`), ou omitir `off` (o Pi oferece `off` e não manda o campo, e o Thinker usa o padrão do modelo) |
| tem `minimal`, `low`, `medium` ou `high` | omitir a chave (ou repetir a string, `"low": "low"`; o efeito é o mesmo) |
| não tem um de `minimal` a `high` | `"<nível>": null` |
| tem `xhigh` ou `max` | `"xhigh": "xhigh"`, `"max": "max"` |
| não tem `xhigh` ou `max` | omitir a chave |
| só tem `none` | `"reasoning": false` |

- `"supportsDeveloperRole": false` não muda nada no Pi 1.6.0+ e evita `developer` no Pi 1.5.x.
- Não declarar `promptCache` (ligaria requisições de aquecimento de cache) nem `cost` parcial (os quatro campos são obrigatórios).
- Não executado contra um Pi real (capturas 1 e 2 em "Formato na rede").

### Formato na rede

Variante de harness: o que o Pi manda além do protocolo base e o que exige da resposta. Fontes abreviadas: **pi** = `sdk earendil-works/pi@v1.8.0`, **oai** = `sdk openai/openai-node@v7.59.0`. O Pi é cliente: não há endpoint para sondar e não há captura em `docs/externos/capturas/harness-pi/`, então todo `Ao vivo` é `não verificado em produção`.

#### `POST {baseUrl}/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `{model, messages, stream:true, stream_options:{include_usage:true}, store:false, max_completion_tokens}`; opcionais `tools`, `tool_choice`, `temperature`, `reasoning_effort`, `prompt_cache_key`, `prompt_cache_retention`, e as chaves de `samplingParams` (mescladas por último). Nunca `parallel_tool_calls`, `user`, `metadata`, `response_format`. Instruções em `role:"system"` (`developer` só com `reasoning:true` e `supportsDeveloperRole:true`), `content` string. Usuário: `content` string ou lista de `{type:"text", text}` e `{type:"image_url", image_url:{url:"data:<mime>;base64,..."}}`. Assistente: `content` string ou `null`, mais `tool_calls` | pi `packages/ai/src/api/openai-completions.ts:747-794,1153-1321` | não verificado em produção |
| Cabeçalhos | `User-Agent: pi/<versão> (<plataforma>; node/<v>; <arch>)`, `Authorization: Bearer`, `X-Stainless-*` do SDK com `X-Stainless-Retry-Count: 0`; com `compat.sendSessionAffinityHeaders:true`: `session_id`, `x-client-request-id` e `x-session-affinity`, os três com o id da sessão | pi `openai-completions.ts:291-295,673-717`, `utils/identity.ts:75-83`; oai `src/client.ts:2480-2484` | não verificado em produção |
| Resposta | Só lê stream. Guarda `id` do primeiro chunk e `model` quando difere do pedido. Usa só `choices[0]` | pi `openai-completions.ts:462-477` | não verificado em produção |
| Uso | Do chunk com `usage` (ou de `choices[0].usage`): `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens` (ou `prompt_cache_hit_tokens`, ou `cached_tokens` de topo), `prompt_tokens_details.cache_write_tokens`, `completion_tokens_details.reasoning_tokens` (ou `reasoning_tokens` de topo). Entrada = `prompt_tokens` menos cache lido e escrito. O último chunk com `usage` vale (não soma). Sem ele, tudo zero | pi `openai-completions.ts:472-483,1457-1504` | não verificado em produção |
| Stream | `data:`-only SSE pelo SDK. **Exige `finish_reason`** em algum chunk; sem ele, erro "Stream ended without finish_reason". Aceita `stop`, `end`, `length`, `tool_calls`, `function_call`; `content_filter`, `network_error` e qualquer outro valor viram erro. Texto em `delta.content` (string). Chunks que não são objeto e campos desconhecidos são ignorados | pi `openai-completions.ts:462-626,1506-1529` | não verificado em produção |
| Ferramentas | Definição `{type:"function", function:{name, description, parameters}}`, sem `strict`. Chamadas em `delta.tool_calls[]`, agrupadas por `index` (ou por `id` quando falta `index`); argumentos concatenados de `function.arguments`. Paralelas: vários `index` no mesmo turno, todas executadas; não há campo para desligar. Id: o do servidor, devolvido igual (ids com `\|` são normalizados para até 40 caracteres). Resultado: uma mensagem `role:"tool"` por chamada com `tool_call_id` e `content` string (`"(no tool output)"` quando vazio); imagens de resultado seguem numa mensagem `user` extra ("Attached image(s) from tool result:") | pi `openai-completions.ts:405-460,570-599,1128-1144,1274-1296,1322-1390,1420-1455` | não verificado em produção |
| Raciocínio | Pedido: `reasoning_effort` conforme "Níveis de pensamento". Resposta: primeiro campo não vazio entre `delta.reasoning_content`, `delta.reasoning`, `delta.reasoning_text`, nessa ordem; `delta.reasoning_details[]` e `delta.reasoning_opaque` guardados. Turnos seguintes devolvem o texto no **mesmo campo em que chegou** na mensagem do assistente, e `reasoning_details` ou `reasoning_opaque` sem alteração | pi `openai-completions.ts:502-553,887-895,1232-1308,1403-1418`, `openai-completions-reasoning.ts:6` | não verificado em produção |
| Erro | HTTP não 2xx: mensagem do SDK (`<status> <mensagem>`) com o corpo do erro; classificação por texto (ver "Erros e retentativas"). `finish_reason` desconhecido no stream vira "Provider finish_reason: <valor>" | pi `openai-completions.ts:628-646`, `utils/retry.ts:7-135`, `utils/overflow.ts:41-70` | não verificado em produção |

**Capturas pedidas ao mantenedor** (Pi 1.8.0 apontado para o Thinker, `api: "openai-completions"`); até elas chegarem, nada acima foi visto na rede:

1. Stream simples com `reasoning: true` e `"max": "max"` no mapa, nível `max`: confirma `reasoning_effort: "max"`, `role: "system"`, `store: false`, `max_completion_tokens`.
2. O mesmo modelo no nível `off` com `"off": "none"`, e outro sem a chave `off`: confirma `reasoning_effort: "none"` e a ausência do campo.
3. Stream com duas chamadas de ferramenta paralelas e o turno seguinte com os dois resultados: confirma `index`, ids e mensagens `role: "tool"`.
4. Turno seguinte a uma resposta com raciocínio: confirma em que campo o Pi devolve o texto (`reasoning_content` ou `reasoning`).
5. Conversa com histórico de ferramentas e todas as ferramentas desligadas, numa rota Anthropic traduzida: confirma que a falta de `tools` não quebra.
6. Cabeçalhos de uma requisição com `sendSessionAffinityHeaders: true` (lista de nomes, sem valores).

## Como o Thinker implementa hoje

Estado do commit `ee8669e6` (guia **Detalhada** da aba Conexão, #680).

Plataforma: `pi` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:40`), superfície `chat_completions` (`:96`), nome `Agent Pi` (`:123`), categoria `coding` (`:140`), ícone `/icons/pi.svg` (`:159`).

Setup:
- `getPiModelsSnippet` (`packages/shared/src/setup-snippets.ts:284-320`): `$schema` público, provedor `thinker`, `api: "openai-completions"`.
  - Trecho **simples** (sem detalhes): `compat: { sendSessionAffinityHeaders: true }`; para `auto` e cada virtual, `contextWindow: 128000`, `maxTokens: 16384` (`SNIPPET_CONTEXT_WINDOW`/`SNIPPET_MAX_TOKENS`, `:20-21`), `input: ["text","image"]`, `reasoning: false` (`:306-315`).
  - Trecho **detalhado** (com `SnippetModelDetail`): `compat` com `supportsDeveloperRole: false` (`:302`) e cada modelo por `piDetailedModel` (`:261-277`): `contextWindow`/`maxTokens` do modelo, `input` pelas modalidades, `reasoning` = a lista de esforços tem algo além de `none`, e `thinkingLevelMap` com `off` = `"none"` ou `null`, `null` para `minimal`..`high` ausentes, e `"xhigh"`/`"max"` quando presentes. Bate com a regra de "Snippet de setup do Thinker".
- `getPiSnippet` (`:322-328`, registrado em `:558`) para a CLI; `PiSetup.tsx` no painel (chamado com `modelDetails` em `packages/frontend/src/components/SetupStepAddProvider.tsx:137`), textos `harnesses.guides.pi` e `piReasoning` (`packages/frontend/src/i18n/locales/en/harnesses.ts:315-316`).
- Guia: seção "Agent Pi" de `docs/usuario/conectar-harnesses.md:213`.

Sessão do chamador: `detectHarnessSession` lê, nesta ordem, entre outros, `session-id`, `session_id`, `x-session-id` e `x-session-affinity` (`packages/backend/src/routing/proxy/harness-session.ts:22-37`); `x-client-request-id` só ao lado de `originator` (`:72`). Usado em `proxy.controller.ts:694,1414`. Os três cabeçalhos do Pi trazem o mesmo id, então `session_id` vence sem efeito.

Corpo:
- Esforços por modelo: `GET /v1/models` publica `reasoning.supported_efforts` (`packages/backend/src/routing/proxy/model-list-facts.ts:203-225`); a escala é `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` (`packages/shared/src/param-fit.ts:22`).
- `reasoning_effort` do chamador é ajustado por rota: nível fora da lista da rota vai para o mais próximo, e é removido quando a rota não aceita esforço (`packages/backend/src/routing/proxy/param-fit.ts:111-135`; `fitEffortLevel` em `packages/shared/src/param-fit.ts:39-58`).
- `max_completion_tokens` acima do máximo da rota é reduzido (`param-fit.ts:46,171`).
- `role: "developer"`: tratado como sistema nos adaptadores Anthropic, Google, ChatGPT, Kiro e Responses (`anthropic-adapter.ts:192`, `google-adapter.ts:418`, `chatgpt-adapter.ts:75`, `kiro-adapter.ts:435`, `responses-adapter.ts:131`). Para provedores OpenAI-compatíveis não encontrei troca para `system` (grep em `packages/backend/src/routing/proxy`, sem teste) (não confirmado).
- `prompt_cache_key`: o do chamador é mantido; sem ele o Thinker gera o seu a partir da sessão (`provider-client.ts:329-332`).

Classificação do chamador (`packages/backend/src/routing/proxy/caller-classifier.ts:93-151`): reconhece `OpenAI/...`, `Anthropic/...`, `nod` (`:129`), curl e outros; não reconhece `pi/<versão> (...)`. O Pi cai na detecção por Stainless (`stainless-js`, `:144-151`).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/shared/src/param-fit.ts`
- `packages/frontend/src/components/PiSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`, `pt-BR/harnesses.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/param-fit.ts`
- `packages/backend/src/routing/proxy/model-list-facts.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Com `compat.sendSessionAffinityHeaders: true` o Pi envia o id da sessão em `x-session-affinity` e `x-client-request-id` (e `session_id`); sem isso não envia nada. O Thinker só lia `x-session-key`. Mesma causa de [#318](https://github.com/patrickbrandao/thinker/issues/318). | backend-dev | [#318](https://github.com/patrickbrandao/thinker/issues/318) (comentário) | resolvida (sessão lida dos cabeçalhos do harness, `harness-session.ts`) |
| G2 | degradação | Sem snippet nem seção de guia para o Pi. | frontend-dev | [#390](https://github.com/patrickbrandao/thinker/issues/390) | resolvida (PiSetup e guia com models.json) |
| G3 | oportunidade | `caller-classifier.ts` não reconhece o `User-Agent` `pi/<versão> (...)`; reconhecer registraria `pi` e a versão como cliente (como já se faz com `nod`). | backend-dev | — | aberta |
| G4 | oportunidade | O Pi aceita também `openai-responses` e `anthropic-messages` para o mesmo endpoint; avaliar documentar a opção Responses. | frontend-dev | — | aberta |
| G5 | degradação | O trecho declara todo modelo com `reasoning: false`, 128000 de janela e 16384 de saída, sem `thinkingLevelMap` (`setup-snippets.ts:198-227`). O Pi então só oferece `off`, nunca manda `reasoning_effort`, e não recebe a janela e a saída reais do modelo virtual. Sugestão: configuração detalhada por modelo conforme "Snippet de setup do Thinker" (`reasoning`, `thinkingLevelMap` derivado da lista de esforços, `contextWindow`, `maxTokens`, `input`), mais `"supportsDeveloperRole": false` no `compat` para o Pi 1.5.x, e atualizar `piReasoning`/`contextHint` e o guia. | frontend-dev | [#680](https://github.com/patrickbrandao/thinker/issues/680) | resolvida na guia **Detalhada** da aba Conexão (`piDetailedModel` em `setup-snippets.ts`); o trecho simples segue com os valores seguros |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra a tag `v1.5.0` de `earendil-works/pi` (clone raso): cabeçalhos em `openai-completions.ts`, `identity.ts`, retry, docs de `models.json`. Semente `badlogic/pi-mono` substituída (repositório movido). G1 registrada em comentário no #318 (mesma causa); G2 aberta como [#390](https://github.com/patrickbrandao/thinker/issues/390); G3 e G4 como oportunidade, sem issue.
- 2026-12-09: revisão contra a tag `v1.8.0` (commit `867444a`), com diff contra a `v1.5.0`. Schema público sondado e idêntico ao da tag. Documentados o schema completo de um modelo, os sete níveis de pensamento, a regra do `thinkingLevelMap` (`null` esconde, `xhigh`/`max` só com string) e o `reasoning_effort` por nível. Corrigido: para URL desconhecido o prompt de sistema vai como `system` desde a v1.6.0 (a revisão anterior registrava `developer`, verdadeiro só até a v1.5.2 e só com `reasoning: true`); `"tools": []` deixou de ser enviado na v1.5.1; caminho `~/.pi/agent` confirmado em `configuration.md`. `### Formato na rede` preenchido (nível `doc`). G5 aberta como [#680](https://github.com/patrickbrandao/thinker/issues/680). G1 e G2 já estavam resolvidas no código.
- 2026-12-09 (revisão periódica): nenhum lançamento após a `v1.8.0`; o `Unreleased` do `main` (`31e801b`) não muda nada na rede. "Como o Thinker implementa hoje" atualizado para o commit `ee8669e6`, que entregou a guia Detalhada (G5 resolvida, #680 fechada). G3 e G4 seguem abertas como oportunidade, sem issue.
