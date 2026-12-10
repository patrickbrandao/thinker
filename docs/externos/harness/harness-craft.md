---
id: harness-craft
categoria: harness
entidade: Craft Agent
agente: harness-craft
thinker_ids: [craft]
revisado_em: 2026-12-09
versao_observada: craft-agents-oss v0.16.3 (commit 4c7a8ea), pi-ai/pi-coding-agent 1.6.1
---

# Craft Agent (harness)

Especificação mantida pelo agente `harness-craft` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **Identificação:** "Craft Agent" é o app open source Craft Agents (Apache-2.0, da Craft Docs). O repositório mudou de dono: hoje é `craft-ai-agents/craft-agents-oss` (o antigo `lukilabs/craft-agents-oss` redireciona). Última release `v0.16.3` (2026-12-04).
- Para um gateway, o Craft usa uma **conexão "Custom"** (chave de API + URL base), executada no backend **Pi** (`@earendil-works/pi-ai` e `pi-coding-agent` **1.6.1**, antes 1.1.0) com protocolo `openai-completions` (padrão) ou `anthropic-messages`.
- **Seleção de modelo:** o usuário digita o id (obrigatório). O Craft não chama `GET /v1/models`. Desde a v0.16.1, um modelo que a conexão não lista é registrado na hora e também roda no endpoint.
- **Desde a v0.16.1 todo o tráfego auxiliar fica no endpoint:** títulos, resumos e a ferramenta `call_llm` vão para o Thinker (antes podiam cair num modelo OpenAI/Anthropic embutido). A busca na web de um endpoint personalizado usa DuckDuckGo, e não manda mais a chave `thk_` para a OpenAI.
- **Sessão:** nenhum cabeçalho de sessão nem `prompt_cache_key` sai para um endpoint personalizado (inalterado no pi-ai 1.6.1). Toda sessão do Craft cai em `default` (G1).
- **User-Agent mudou** com o pi-ai 1.6.1: `pi/1.6.1 (<plataforma>; node/<v>; <arch>)` (antes `pi (<plataforma> <release>; <arch>)`). É o mesmo UA do harness Pi. O que diferencia o Craft na rede são os campos `_intent` e `_displayName` que ele injeta em todo esquema de ferramenta (G4).
- Padrões do modelo registrado inalterados: contexto 131072, saída 8192, sem imagens, `reasoning: false`. O guia do Thinker já avisa e dá o trecho de `config.json` (G2 resolvida).
- O preset de marca "Manifest" continua no Craft; não existe preset Thinker (G3).
- O snippet do Thinker (Custom, OpenAI Completions, URL base `<origem>/v1`, modelo `auto`, chave `thk_`) continua **correto**.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Craft Agents (código, README) | <https://github.com/craft-ai-agents/craft-agents-oss> (antigo `lukilabs/craft-agents-oss`, redireciona) | tag `v0.16.3` (2026-12-04, commit 4c7a8ea3b180) |
| Releases do Craft Agents | `gh api repos/craft-ai-agents/craft-agents-oss/releases` | v0.16.3; desde o corte: 0.15.9 (11-11), 0.15.10 (11-16), 0.15.11 (11-18), 0.16.0 (11-24), 0.16.1 e 0.16.2 (11-26), 0.16.3 (12-04) |
| Pi SDK usado pelo Craft (`@earendil-works/pi-ai`: `api/openai-completions.js`, `api/anthropic-messages.js`, `utils/identity.js`, `utils/provider-retry.js`) | npm `@earendil-works/pi-ai@1.6.1` (pacote lido em disco, sem executar) | 1.6.1 |
| Agente Pi (`@earendil-works/pi-coding-agent`: `core/client-identity.js`, `core/sdk.js`) | npm `@earendil-works/pi-coding-agent@1.6.1` | 1.6.1 |
| Docs do produto | README do repositório e <https://thecraftagents.com/docs> | v0.16.3 |
| Dossiê irmão do Pi (mesmo SDK) | [harness-pi](harness-pi.md) | Pi v1.8.0 (o Craft fixa 1.6.1) |

## Contrato

### Configuração do gateway

- UI: nova conexão por chave de API, preset **Custom**, campos chave, URL base, protocolo (`openai-completions` padrão / `anthropic-messages`), modelo padrão (obrigatório) e lista de modelos (`apps/electron/src/renderer/components/apisetup/ApiKeyInput.tsx:126,211,408` em v0.16.3).
- `openai-completions`: a URL base vira o `baseURL` do SDK OpenAI e a rota é `{baseURL}/chat/completions`; para o Thinker, `http(s)://host:2099/v1` (`pi-ai/dist/api/openai-completions.js` `createClient`).
- `anthropic-messages`: o SDK Anthropic acrescenta `/v1/messages` ao `baseURL` (chamada `client.beta.messages.create`), então a URL base deve ser a origem **sem** `/v1`; o teste de conexão chama `POST {baseUrl}/v1/messages` com `max_tokens: 16` (`packages/shared/src/agent/backend/internal/drivers/pi.ts:186,201`).
- Auth: `Authorization: Bearer <chave>` (`authHeader: true`, `packages/pi-agent-server/src/index.ts:528`) em `openai-completions`; `x-api-key` em `anthropic-messages`. Sem chave, `localhost`/`127.0.0.1`/`::1` usam o placeholder `not-needed` (`index.ts:469-473`).
- Persistência: `~/.craft-agent/config.json`, `llmConnections[]` com `providerType: pi_compat`, `baseUrl`, `models` (string ou `{id, contextWindow?, supportsImages?}`), `defaultModel`, `customEndpoint: {api, supportsImages?, maxTokens?}`.
- Desde a v0.15.10 cada conexão Claude usa só as próprias credenciais e variáveis do shell (`ANTHROPIC_AUTH_TOKEN` etc.) não sobrepõem a conexão; desde a v0.16.1 as credenciais de uma conexão Claude não vazam para sessões Pi. Não muda nada para uma conexão Custom apontada ao Thinker.

### Seleção de modelo

- Modelo padrão obrigatório; lista digitada. O driver Pi não chama `/v1/models` (`drivers/pi.ts:246`, `fetchModels` usa o catálogo estático do SDK).
- Prefixo `pi/` removido antes do envio (`custom-endpoint-models.ts`, `stripPiPrefix`); `auto` e modelos virtuais do Thinker passam como estão.
- Modelo ausente da lista (sessão, `set_model`, atualização em execução) é registrado na hora no endpoint (`index.ts` `registerCustomEndpointModel`, v0.16.1). Sem fallback para modelos embutidos.
- Padrões por modelo (`buildCustomEndpointModelDef`): `contextWindow` 131072, `maxTokens` 8192 (`DEFAULT_CUSTOM_ENDPOINT_MAX_TOKENS`; só aceita inteiro positivo), `input` só texto, `reasoning: false`, custo zero, `compat.supportsStore = false` em `openai-completions`. Sobrescritas: `contextWindow`/`supportsImages` por modelo, `customEndpoint.maxTokens`/`supportsImages` por conexão.

### Cabeçalhos e sessão

| Cabeçalho | Valor | Quando |
|---|---|---|
| `Authorization` | `Bearer <chave>` | sempre (`openai-completions`) |
| `x-api-key` | `<chave>` | `anthropic-messages` |
| `User-Agent` | `pi/1.6.1 (<plataforma>; node/<versão>; <arch>)`, ex. `pi/1.6.1 (darwin; node/v22.x; arm64)` | sempre; identidade `detailed` do pi-coding-agent (`core/client-identity.js`), formatada em `pi-ai/dist/utils/identity.js` `formatUserAgent`. O subprocesso roda em Node (`packages/shared/src/agent/pi-agent.ts`, `spawn(nodePath, ...)`) |
| `X-Stainless-*` | do SDK `openai`/`@anthropic-ai/sdk` | sempre (não confirmado que todos sobrevivem ao UA próprio) |
| `anthropic-beta` | `fine-grained-tool-streaming-2025-05-14` só se o modelo não aceitar `eager_input_streaming` (padrão aceita, então normalmente ausente) | `anthropic-messages` (`anthropic-messages.js` `getBetaFeatures`) |

- **Sem cabeçalho de sessão.** Em `openai-completions`, `sendSessionAffinityHeaders` só é verdadeiro para OpenRouter (`detectCompat`); o Craft só define `compat.supportsStore`. `prompt_cache_key` só sai para `api.openai.com` ou com `cacheRetention: "long"` (padrão `short`; só a variável `PI_CACHE_RETENTION=long` no ambiente do subprocesso mudaria isso, não confirmado que o Craft a repassa). Em `anthropic-messages`, sem afinidade e sem `thread` (só `api.anthropic.com`).
- Cabeçalhos de atribuição (`HTTP-Referer`, `X-OpenRouter-Title`, `x-opencode-client`) só para OpenRouter, NVIDIA NIM e OpenCode; nunca para o Thinker.
- `LlmConnection` não tem campo de cabeçalhos próprios.

### Outros endpoints

- Contra o gateway, só `POST {baseURL}/chat/completions` (ou `POST {base}/v1/messages`). Sem token counting, model listing, health ou telemetria para o gateway.
- Requisições auxiliares (títulos, resumos de continuação, `call_llm`, compactação) vão ao mesmo endpoint, por sessões efêmeras `queryLlm`, com o mesmo formato e sem sessão (`index.ts:1152`, release v0.16.1). Várias `call_llm` da mesma mensagem saem em paralelo (`PREFETCHABLE_TOOLS`, `index.ts:325-328`).
- Busca na web em endpoint personalizado: DuckDuckGo, nunca o gateway (v0.16.1).

### Recursos usados

- Streaming, tool calls com ferramentas, fontes MCP/API e skills; imagens só com `supportsImages` (o redimensionamento de imagens do Pi voltou a funcionar na v0.16.0; antes, desde ~v0.11.1, toda imagem virava texto "[Image omitted ...]"); compactação limitada por `maxTokens`; fila e steering de mensagens; várias sessões simultâneas e sessões que iniciam outras sessões (`spawn_session`).
- Interceptador de rede do Craft (`packages/shared/src/unified-network-interceptor.ts`, carregado com `--require` no subprocesso Pi) reescreve o pedido e a resposta. Detalhes em "Formato na rede".

### Erros e retentativas

- A UI traduz 401, 402, 403, 404, 429 e 5xx (`packages/shared/src/config/llm-validation.ts` `parseValidationError`), mostrando o corpo truncado.
- Camada HTTP do pi-ai 1.6.1 (`utils/provider-retry.js`): repete 408, 409, 429 e 5xx e erros de rede; obedece `x-should-retry`, `retry-after-ms` e `retry-after`; se o atraso pedido passar de 60 s, desiste com erro. `maxRetries` vem do chamador (padrão 0 na camada HTTP). Retentativa no nível do agente (pi-coding-agent, `settings.retry`) existe; valores efetivos no Craft não confirmados.
- O interceptador pode recusar o envio sem tocar a rede se o histórico estiver quebrado: `missing_tool_call_id`, `duplicate_tool_call_id`, `empty_tool_name`, `orphaned_function_call_output` (`validateOpenAiChatBody`).

### Snippet de setup do Thinker

Correto para v0.16.3: preset Custom, OpenAI Completions, URL base `<origem>/v1`, modelo `auto`, chave `thk_...`, mais o trecho `config.json` que levanta saída e imagens. Para quem escolher `anthropic-messages`, a URL base é a origem sem `/v1` (o guia não cobre esse caso).

### Formato na rede

Variante de harness: o que o Craft manda além do protocolo base e o que exige da resposta. Fontes abreviadas: **craft** = `sdk craft-ai-agents/craft-agents-oss@v0.16.3`, **pi** = `sdk @earendil-works/pi-ai@1.6.1 dist/`. O Craft é cliente: não há endpoint dele para sondar e não há captura em `docs/externos/capturas/harness-craft/`.

#### `POST {baseUrl}/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `{model, messages, stream:true, stream_options:{include_usage:true}}`; `max_completion_tokens` (= `maxTokens`, 8192 por padrão); sem `store`; opcional `temperature`. Nunca `reasoning_effort` (`reasoning:false`), `prompt_cache_key`, `parallel_tool_calls`, `user`, `metadata`. Instruções em `role:"system"` (nunca `developer`, que só vai a `api.openai.com`). Usuário: string ou `[{type:"text"},{type:"image_url", image_url:{url:"data:..."}}]` (imagem só com `supportsImages`) | pi `api/openai-completions.js` `buildParams`, `detectCompat`; craft `packages/pi-agent-server/src/custom-endpoint-models.ts` | não verificado em produção |
| Cabeçalhos | `Authorization: Bearer`, `User-Agent: pi/1.6.1 (<plataforma>; node/<v>; <arch>)`, `X-Stainless-*`; nenhum cabeçalho de sessão | pi `utils/identity.js`, `api/openai-completions.js` `createClient`; pi-coding-agent `core/client-identity.js` | não verificado em produção |
| Resposta | Só usa stream | pi `api/openai-completions.js` | não verificado em produção |
| Uso | Precisa do chunk final de `usage` (pedido por `include_usage`) | pi `buildParams` | não verificado em produção |
| Stream | Interceptador lê só linhas começadas por `data: ` (com espaço); outras passam intactas. Chunks com `tool_calls: []` têm a chave removida antes de chegar ao SDK. Todo delta de `tool_calls` é retido e reemitido como **um** chunk consolidado por chamada `{index, id, type, function:{name, arguments}}`, logo antes do chunk com `finish_reason` `tool_calls` ou `stop`, ou no `[DONE]`/fim do stream. Lê raciocínio em `reasoning_content`, `reasoning` ou `reasoning_text` | craft `packages/shared/src/unified-network-interceptor.ts:859-1158`; pi `api/openai-completions.js:385-403` | não verificado em produção |
| Ferramentas | Definição `{type:"function", function:{name, description, parameters}}` sem `strict` (`supportsStrictMode:false`). Com "Rich tool descriptions" (padrão ligado) e sempre para ferramentas `mcp__*`, o Craft acrescenta a `parameters.properties` os campos `_displayName` e `_intent` (strings) e os põe primeiro em `required`; `additionalProperties` fica como o Pi mandou. Nas chamadas do histórico, reinjeta `_displayName`/`_intent` nos `arguments`. **Exige da resposta:** `id` no primeiro delta de cada chamada (delta sem `id` e sem entrada aberta no mesmo `index` só é aproveitado no padrão "índice deslocado" do DeepSeek; senão os argumentos se perdem); `index` por chamada (na falta, usa a última chamada aberta). Ids únicos e não vazios: o histórico com id vazio é saneado, duplicado é recusado. Paralelas: várias chamadas com `index` distintos, reemitidas em ordem de `index`. Resultados: `role:"tool"` com `tool_call_id` existente | craft `unified-network-interceptor.ts:169-190,1161-1288,1521-1660`, `interceptor-common.ts:246-251,520-530`; pi `api/openai-completions.js:1159-1167,1310` | não verificado em produção |
| Raciocínio | Não pede raciocínio (`reasoning:false`); se a resposta trouxer `reasoning_content`, o Pi mostra como pensamento | pi `api/openai-completions.js:385-403` | não verificado em produção |
| Erro | Corpo de erro HTTP exibido truncado; retenta 408/409/429/5xx conforme `x-should-retry`/`retry-after(-ms)`, teto de 60 s | craft `llm-validation.ts`; pi `utils/provider-retry.js` | não verificado em produção |

#### `POST {base}/v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Via `client.beta.messages.create` (não confirmado se o SDK acrescenta `?beta=true` à URL). `x-api-key`; `cache_control:{type:"ephemeral"}` no system, na última ferramenta e na última mensagem; ferramentas com `eager_input_streaming:true`; sem `thread` nem beta de threads (só `api.anthropic.com`); `max_tokens` = `maxTokens` | pi `api/anthropic-messages.js:147-165,877-990,1361,1430` | não verificado em produção |
| Ferramentas | O interceptador acrescenta `_displayName`/`_intent` a `input_schema` e força `additionalProperties:false`; no stream, retém os `input_json_delta` e remove esses campos antes de o SDK ver | craft `unified-network-interceptor.ts:687-858` | não verificado em produção |

## Como o Thinker implementa hoje

- Plataforma `craft` (`packages/shared/src/agent-type.ts:28`), superfície `chat_completions` (`:79`), nome `Craft Agent` (`:111`), categoria `personal` (`:137`), ícone `/icons/craft.svg` (`:147`).
- Setup: `packages/frontend/src/components/CraftAgentSetup.tsx:14-29` traz o trecho `CRAFT_LIMITS` (`customEndpoint: {api:"openai-completions", maxTokens: SNIPPET_MAX_TOKENS, supportsImages:true}`, `models:[{id:"auto", contextWindow:200000, supportsImages:true}]`); URL base `${installOrigin()}/v1` (`packages/frontend/src/pages/AgentConnection.tsx:72`, `SetupModal.tsx:55`). Textos: `packages/frontend/src/i18n/locales/pt-BR/harnesses.ts:281` (passo a passo) e `:315` (`craftLimits`). Seletor: `SetupStepAddProvider.tsx:29,59,83,122`. Guia de usuário: `docs/usuario/conectar-harnesses.md:175-179`.
- Sessão: `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts:22-37`) lê `x-session-key`, cabeçalhos de vários harnesses e os genéricos `session_id`, `x-session-id`, `x-session-affinity`; o controller o usa em `buildProxySessionScope` (`proxy.controller.ts:677-680`, `:1397-1400`). O Craft não manda nenhum: sessão `default`, sem `providerCacheKey` nem momentum. `prompt_cache_key` do corpo não é lido como sessão.
- Classificação do chamador: `caller-classifier.ts:93-154` reconhece `OpenAI/...`, `Anthropic/...`, `nod` (`:129`), curl etc.; não reconhece `pi/<versão> (...)`, então o Craft cai na detecção por Stainless. Nada olha `_intent`/`_displayName` nas ferramentas.
- Rotas: `POST /v1/chat/completions` (`proxy.controller.ts:645`), `POST /v1/messages` (`:661`), `GET /v1/models` (`:318`).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/frontend/src/components/CraftAgentSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/pages/AgentConnection.tsx`
- `packages/frontend/src/i18n/locales/pt-BR/harnesses.ts`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | O Craft não manda identificador de sessão a endpoint personalizado (nem cabeçalho nem `prompt_cache_key`), inalterado no pi-ai 1.6.1, e a conexão não aceita cabeçalhos próprios. Desde a v0.16.1 também títulos, resumos e `call_llm` chegam ao Thinker, todos em `default`. Opções: (a) fallback do Thinker que derive uma chave de conversa do conteúdo (hash do system prompt + primeira mensagem do usuário) para chamadores sem sessão, a mesma necessidade do Nod ([#673](https://github.com/patrickbrandao/thinker/issues/673)); (b) PR upstream para o Craft definir `compat.sendSessionAffinityHeaders` nos modelos de endpoint personalizado (o Thinker já lê `session_id`/`x-session-affinity`). | backend-dev | — (comentado em #673) | aberta |
| G2 | degradação | O guia do Craft não avisava dos padrões de endpoint personalizado (131072/8192/sem imagens). | frontend-dev | [#379](https://github.com/patrickbrandao/thinker/issues/379) | resolvida (aviso e trecho `config.json` no guia) |
| G3 | oportunidade | O Craft traz o preset de marca "Manifest" (`app.manifest.build/v1`, `mnfst_`) e `opencode-go` em `OPENAI_COMPAT_CUSTOM_URL_PRESETS` (`ApiKeyInput.tsx:124,134`), mas não "Thinker". Avaliar PR upstream (preset sem URL fixa, Thinker é auto-hospedado). | frontend-dev | — | aberta |
| G4 | oportunidade | `caller-classifier.ts` não reconhece o UA `pi/<versão> (...)` (formato novo do pi-ai 1.6.1, compartilhado com o harness Pi, ver [harness-pi](harness-pi.md) G3). Para separar Craft de Pi, o único sinal na rede é a presença de `_intent`/`_displayName` nos esquemas das ferramentas (padrão ligado). Sugestão: reconhecer `pi/<versão>` e, com esses campos presentes, gravar o cliente como `craft`. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (`lukilabs/craft-agents-oss` v0.15.8, pi-ai 1.1.0). Aberta G2 (#379); G1, G3 e G4 como oportunidade.
- 2026-12-09: revisão periódica até v0.16.3 (commit 4c7a8ea), pi-ai/pi-coding-agent 1.6.1. Repositório agora em `craft-ai-agents`. Novidades: UA `pi/1.6.1 (...)`, tráfego auxiliar (títulos, resumos, `call_llm`) fixo no endpoint, busca na web fora do gateway, imagens do Pi consertadas, retentativa por `x-should-retry`/`retry-after`. Formato na rede escrito pela primeira vez (Chat Completions e Anthropic Messages, incluindo a reescrita de ferramentas e do stream pelo interceptador do Craft). G2 confirmada resolvida; G1 e G4 atualizadas; sem lacuna nova de quebra ou degradação.
