---
id: harness-n8n
categoria: harness
entidade: n8n
agente: harness-n8n
thinker_ids: [n8n]
revisado_em: 2026-12-09
versao_observada: n8n 3.5.5 (stable, commit 43405b09d4567063082d3b8582f8273c9de64a45); v2 = 2.50.8; beta = 3.6.0
---

# n8n (harness)

Especificação mantida pelo agente `harness-n8n` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Identificação: o harness é o **n8n** (`n8n-io/n8n`, plataforma de automação de workflows). Não é um agente de código: chama o Thinker a partir de nodes de IA (AI Agent, Basic LLM Chain, Embeddings) que usam a **credencial OpenAI com Base URL personalizada**, e, desde a linha 3.x, também pelo módulo "Agents" (runtime `@n8n/agents`, AI SDK).
- Versões em 2026-12-09: `stable` = `n8n@3.5.5`; linha `v2` = `2.50.8` (manutenção); `beta` = `3.6.0`; `1.123.x` ainda recebe correções. A 3.0.0 saiu em 2026-10-27.
- O node **OpenAI Chat Model** (`lmChatOpenAi` 1 a 1.3, `@langchain/openai` 1.4.4, `openai` 6.46.0) continua com "Use Responses API" ligado por padrão na 1.3, então chama `POST {Base URL}/responses`. Exceção nova: o **AI Agent 2.x** (ToolsAgent V2), com Base URL fora de `api.openai.com`, troca para Chat Completions quando não há recurso exclusivo de Responses. O AI Agent padrão (3.1) não faz essa troca.
- Novo na 3.x: a opção **Model Supports Reasoning** libera `reasoning_effort` para ids que o n8n não reconhece (como `auto`); o uso de tokens em modo Responses passa a vir do `usage` do provedor; credencial sem API Key falha antes da chamada; modelo padrão do node virou `gpt-6.1-terra`.
- O n8n segue **sem id de sessão**; só há o cabeçalho fixo por credencial (`x-session-key`), que o Thinker já ensina.
- O Thinker já serve `/models`, `/chat/completions`, `/responses`, `/embeddings` e `/audio/transcriptions`; faltam imagens, fala, arquivos e conversations (G3).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| n8n repository (código dos nodes e credenciais) | <https://github.com/n8n-io/n8n> | tag `n8n@3.5.5` (commit 43405b09d45, 2026-12-09); `master` 9eae374643 (2026-12-09) |
| Releases | <https://github.com/n8n-io/n8n/releases> | 2026-12-09: stable 3.5.5, v2 2.50.8, beta 3.6.0, 1.123.105 |
| Credencial OpenAI (fonte) | `packages/nodes-base/credentials/OpenAiApi.credentials.ts` | `n8n@3.5.5` (só mudou o ícone) |
| Node OpenAI Chat Model (fonte) | `packages/@n8n/nodes-langchain/nodes/llms/LMChatOpenAi/` | `n8n@3.5.5` |
| Runtime de Agents (fonte) | `packages/@n8n/agents/src/runtime/model/` (`@n8n/agents` 1.5.4) | `n8n@3.5.5` |
| OpenAI credentials docs (semente) | <https://docs.n8n.io/integrations/builtin/credentials/openai/> | 2026-11-03: desatualizada (sem Base URL); a verdade é o código da credencial |

## Contrato

### Configuração do gateway

- Credencial `openAiApi` ("OpenAI"): `apiKey` (obrigatório; desde 3.x um valor vazio gera "The credential has no API key" antes de qualquer chamada, `getRequiredApiKey` em `nodes-langchain/utils/helpers.ts`), `organizationId`, `url` ("Base URL", padrão `https://api.openai.com/v1`), `header`, `headerName`, `headerValue`. (sdk n8n-io/n8n@n8n@3.5.5 `OpenAiApi.credentials.ts`)
- Autenticação: `Authorization: Bearer <apiKey>`, `OpenAI-Organization`, e o cabeçalho fixo `<headerName>: <headerValue>` se "Add Custom Header" estiver ligado.
- A Base URL inclui o prefixo (`http://<host>:2099/v1`); o n8n concatena `/models`, `/chat/completions`, `/responses`, `/embeddings` etc. O teste da credencial faz `GET {url}/models`.
- "Base URL" por node (`options.baseURL`) só vale se a credencial permitir o domínio (`assertOpenAiCredentialAllowsUrl`).
- Endpoint "custom": qualquer hostname fora de `api.openai.com` e `ai-assistant.n8n.io` (`isOpenAiCustomEndpoint`, `@n8n/ai-utilities/src/model-discovery/providers/openai.ts`). O Thinker sempre é custom.
- **n8n em Docker:** `localhost` no contêiner não alcança o Thinker no host (`host.docker.internal` ou rede do Compose). A proteção SSRF do n8n (`N8N_SSRF_PROTECTION_ENABLED`, desligada por padrão) bloqueia faixas privadas; liberar em `N8N_SSRF_ALLOWED_HOSTNAMES`/`N8N_SSRF_ALLOWED_IP_RANGES`. O node passa pelo `getSecureEgressFilter` no dispatcher.

### Seleção de modelo

- Node OpenAI Chat Model 1.2+: `model` resource locator ("From List" ou "ID"). Padrão **`gpt-6.1-terra`** desde 2026-12-07 (PR #46574; antes `gpt-5-mini`); o usuário troca por `auto` ou um virtual.
- Listagem `GET {Base URL}/models` com Bearer, lê `data[].id`; em host custom inclui todos os ids, ordenados por nome (sem mudança em 3.5.5).
- Reasoning: "Reasoning Effort" (`low|medium|high`) aparece sozinho só para ids `o1`, `o3+`, `gpt-5*`, `gpt-6*`. Para outros ids (como `auto`), a nova opção **Model Supports Reasoning** (padrão desligada) libera o campo (PR #43450, 2026-11-11). Em Chat Completions vai `reasoning_effort`; em Responses vai por `prepareAdditionalResponsesParams`.

### Escolha de API (Chat Completions x Responses)

| Consumidor | Base URL custom (Thinker) | Fonte |
|---|---|---|
| OpenAI Chat Model 1.3, "Use Responses API" ligado (padrão) | `POST /responses` | `LmChatOpenAi.node.ts` |
| OpenAI Chat Model ≤1.2 ou toggle desligado | `POST /chat/completions` | idem |
| AI Agent 2.x (ToolsAgent V2) com o modelo acima em Responses | troca para `ChatOpenAICompletions` (`/chat/completions`), exceto se houver ferramentas nativas ou `conversation`, `text`, `prompt` ou `reasoning` | `custom-endpoint-chat-openai.ts` (PRs #43550, #43646, 2026-11-11/12) |
| AI Agent 3.x (padrão 3.1, ToolsAgent V3) | mantém a escolha do node (Responses por padrão) | `ToolsAgent/V3` não usa o adaptador |
| Módulo Agents (`@n8n/agents`, AI SDK) com credencial `openAiApi` | tenta `/responses`; em 404/405 (ou 400/501 com corpo citando a rota) refaz em `/chat/completions` e lembra o estilo por endpoint | `openai-api-style.ts`, `model-factory.ts` |

### Cabeçalhos e sessão

| Cabeçalho | Valor | Quando |
|---|---|---|
| `Authorization` | `Bearer <apiKey>` | sempre |
| `OpenAI-Organization` | `organizationId` | sempre (pode ir vazio) |
| `openai-platform` | `org-qkmJQuJ2WnvoIKMr2UJwIJkZ` (fixo, `AiConfig.openAiDefaultHeaders`) | nodes de chat e embeddings |
| cabeçalho da credencial | `headerName: headerValue` | só com "Add Custom Header" |
| `User-Agent`, `x-stainless-*` | `OpenAI/JS 6.46.0` e metadados do SDK | nodes LangChain |

- Sem id de sessão, workflow ou execução. `x-session-key` fixo por credencial dá uma sessão por workflow.
- Responses: "Prompt Cache Key" envia `prompt_cache_key`; "Conversation ID" envia `conversation` (opcionais).
- O módulo Agents usa o AI SDK (`@ai-sdk/openai` 4.0.104); o `User-Agent` dele não foi verificado (não confirmado). Se ele repassa o cabeçalho customizado da credencial: há leitura de `headerName` no lookup de modelos do builder, mas no runtime não confirmado.

### Outros endpoints

- `GET /models`: teste da credencial e dropdown; falha impede a lista, mas o id pode ser digitado.
- `POST /embeddings`: node Embeddings OpenAI (mesma credencial, API Key obrigatória desde 3.x).
- Node OpenAI (vendor): `/audio/transcriptions`, `/audio/translations`, `/audio/speech`, `/images/*`, `/files`, `/conversations`, vídeo e `/responses` em `{url}{endpoint}`.
- Sem token counting, telemetria ou health check dirigidos ao provedor.

### Recursos usados

- Tool calling nativo no AI Agent; `supportsStrictToolCalling: false` (não envia `strict`).
- Streaming: AI Agent 3.x com `enableStreaming` padrão `true`; Basic LLM Chain sem stream por padrão.
- Opções: `temperature`, `maxTokens`, `frequencyPenalty`, `presencePenalty`, `topP`, `timeout` (60000 ms), `maxRetries` (2), `responseFormat` (`json_object`, só Chat), `reasoningEffort`, **Extra Body** (JSON mesclado ao corpo).
- Responses: ferramentas nativas opcionais (`web_search`, `file_search`, `code_interpreter`), prompt salvo, `service_tier`, `safety_identifier`, `metadata`, `top_logprobs`, só se configurados.
- Uso de tokens (3.x, PR #43129): `openAiTokensUsageParser` lê `tokenUsage` do provedor (Chat) ou `usage_metadata` da mensagem (Responses); sem esses campos, o n8n cai para estimativa local.

### Erros e retentativas

- `maxRetries: 2` e `timeout` 60 s por tentativa (headers e body timeout no dispatcher). Cadeia de fallback longa no Thinker pode estourar 60 s e disparar nova tentativa.
- `openAiFailedAttemptHandler`: 404 "not a chat model" sugere ligar Responses; 429 vira mensagem amigável (`insufficient_quota`, `rate_limit_exceeded`); o resto segue o retry do SDK `openai` (conexão, 408, 409, 429, >=500).
- O módulo Agents só cai para `/chat/completions` em 404/405, ou em 400/501 com corpo nomeando a rota; 401/403/429/5xx sobem sem fallback.

### Snippet de setup do Thinker

O snippet (`setup-snippets.ts:199`) e o guia continuam corretos para conexão, `auto`, `x-session-key` e o toggle de Responses. Faltam: aviso Docker/SSRF e timeout/retries (G4); a opção "Model Supports Reasoning" para usar `reasoning_effort` com `auto`, e a nuance do AI Agent 2.x que volta a Chat Completions (G5).

### Formato na rede

Bases: [Chat Completions e Responses em api-openai](../api/api-openai.md#formato-na-rede). O n8n é cliente; abaixo só o que ele envia além da base e o que exige na resposta. Nenhuma captura existe ainda.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` (id digitado ou da lista), `messages`, opcionais `temperature`, `max_tokens`, `top_p`, penalidades, `response_format:{type:"json_object"}`, `reasoning_effort`, mais as chaves livres do Extra Body no topo do corpo | sdk n8n-io/n8n@n8n@3.5.5 `LmChatOpenAi.node.ts` | não verificado em produção |
| Stream | AI Agent 3.x envia `stream:true`; o LangChain pede `stream_options.include_usage` (não confirmado na 1.4.4 corrigida pelo patch do n8n) | sdk n8n-io/n8n@n8n@3.5.5 `ToolsAgent/V3/description.ts` | não verificado em produção |
| Uso | lê `usage.prompt_tokens`/`completion_tokens`; sem eles estima localmente | sdk n8n-io/n8n@n8n@3.5.5 `ai-utilities/src/utils/n8n-llm-tracing.ts` | não verificado em produção |
| Ferramentas | `tools[].function` sem `strict`; chamadas paralelas aceitas pelo agente LangChain | sdk n8n-io/n8n@n8n@3.5.5 `LmChatOpenAi.node.ts` | não verificado em produção |
| Erro | espera corpo `{error:{type,code,param,message}}`; usa `param:"model"` + "not a chat model" e `code` de 429 para mensagens | sdk n8n-io/n8n@n8n@3.5.5 `LMChatOpenAi/common.ts` | não verificado em produção |

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model`, `input`; opcionais `prompt_cache_key`, `conversation`, `prompt`, `text`, `reasoning`, `service_tier`, `safety_identifier`, `metadata`, `top_logprobs`, `tools` nativas (`web_search`, `file_search`, `code_interpreter`) e Extra Body | sdk n8n-io/n8n@n8n@3.5.5 `LMChatOpenAi/common.ts` | não verificado em produção |
| Uso | lê `usage` da resposta (via `usage_metadata` do LangChain) para o custo exibido no n8n | sdk n8n-io/n8n@n8n@3.5.5 `n8n-llm-tracing.ts` (PR #43129) | não verificado em produção |
| Erro (módulo Agents) | 404/405, ou 400/501 com a rota no corpo, fazem o runtime trocar para Chat Completions | sdk n8n-io/n8n@n8n@3.5.5 `@n8n/agents/src/runtime/model/openai-api-style.ts` | não verificado em produção |

#### GET /v1/models

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | só lê `data[].id`; em host custom não filtra | sdk n8n-io/n8n@n8n@3.5.5 `ai-utilities/src/model-discovery/providers/openai.ts` | não verificado em produção |

## Como o Thinker implementa hoje

- Superfície declarada: `responses` (`packages/shared/src/agent-type.ts:85`); id `n8n` (`agent-type.ts:31`); rótulo (`:114`); categoria `automation` (`:138`); ícone `/icons/n8n.svg` (`:150`).
- Snippet: `getN8nSnippet` (`packages/shared/src/setup-snippets.ts:199-214`), registrado em `:560`: Base URL, API Key, modelo `auto`, `x-session-key` por credencial e explicação do toggle "Use Responses API".
- Dashboard: `packages/frontend/src/components/N8nSetup.tsx` (campos da credencial, link para a doc do n8n, bloco do toggle Responses em `:55`); textos em `packages/frontend/src/i18n/locales/en/harnesses.ts:292-305`; dica de modelos em `en/models.ts:216`. Sem aviso de Docker/SSRF, timeout ou "Model Supports Reasoning".
- Guia: `docs/usuario/conectar-harnesses.md:345-349` (toggle Responses) e `:452` (`x-session-key`).
- Rotas: `GET /v1/models` (`proxy.controller.ts:318`), `POST /v1/embeddings` (`:455`, passthrough), `POST /v1/audio/transcriptions` (`:467`), `POST /v1/chat/completions` (`:645`), `POST /v1/responses` (`:653`, adaptador `responses-adapter.ts` para provedores sem Responses). Sem `/v1/images/*`, `/v1/audio/speech`, `/v1/audio/translations`, `/v1/files`, `/v1/conversations`.
- Sessão: `x-session-key` lido em `packages/backend/src/routing/proxy/harness-session.ts:23`; sem ele, sessão `default`.
- Atribuição de cliente: `caller-classifier.ts:107-110` classifica `OpenAI/JS 6.46.0` como `openai-js`; o n8n não aparece pelo nome.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/responses-adapter.ts`
- `packages/frontend/src/components/N8nSetup.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | n8n não envia cabeçalho de sessão; snippet/guia não ensinavam `x-session-key`. | frontend-dev | [#383](https://github.com/patrickbrandao/thinker/issues/383) | resolvida (snippet e guia com x-session-key) |
| G2 | degradação | Node 1.3 usa `/v1/responses` por padrão; Thinker declarava Chat Completions. | frontend-dev | [#384](https://github.com/patrickbrandao/thinker/issues/384) | resolvida (guia do toggle Responses e superfície responses) |
| G3 | oportunidade | Rotas da credencial OpenAI do n8n ausentes no Thinker: `/images/*`, `/audio/speech`, `/audio/translations`, `/files`, `/conversations`. Embeddings e transcrição já existem (`proxy.controller.ts:455`, `:467`). | backend-dev | #365, #366 (fechadas, cobriram embeddings e transcrição) | aberta (parcial) |
| G4 | oportunidade | Guia/snippet sem aviso de n8n em Docker (`host.docker.internal`), proteção SSRF e `timeout` 60 s / `maxRetries` 2 frente a cadeias de fallback longas. Arquivos: `N8nSetup.tsx`, `harnesses.ts`, `conectar-harnesses.md`. | frontend-dev | [#740](https://github.com/patrickbrandao/thinker/issues/740) | aberta |
| G5 | oportunidade | n8n 3.x esconde "Reasoning Effort" para `auto` e virtuais; só aparece com "Model Supports Reasoning". O guia não cita a opção, nem que o AI Agent 2.x volta a Chat Completions em Base URL custom. Arquivos: `N8nSetup.tsx`, `conectar-harnesses.md:349`. | frontend-dev | [#740](https://github.com/patrickbrandao/thinker/issues/740) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra n8n 2.47.0 (`master`, commit 44bc5b0fec5) e `stable` 2.46.4. Identidade confirmada; fonte semente de docs marcada como desatualizada (sem Base URL). Lacunas G1 e G2 abertas (#383, #384); G3 ligada a #365/#366 (comentário em #365); G4 sem issue.
- 2026-12-09: revisão periódica contra `n8n@3.5.5` (stable, commit 43405b09d45). Novidades: linha 3.x estável; "Model Supports Reasoning" para ids custom; AI Agent 2.x troca para Chat Completions em Base URL custom; uso de tokens do provedor em modo Responses; API Key obrigatória; modelo padrão `gpt-6.1-terra`; módulo Agents (`@n8n/agents`) com fallback `/responses` para `/chat/completions`. G3 atualizada (embeddings e transcrição já existem); G5 nova; issue aberta para G4/G5. Formato na rede escrito (doc).
