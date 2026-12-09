---
id: harness-anthropic-sdk
categoria: harness
entidade: Anthropic SDK
agente: harness-anthropic-sdk
thinker_ids: [anthropic-sdk]
revisado_em: 2026-12-09
versao_observada: "@anthropic-ai/sdk 1.18.0 (sdk-v1.18.0) e anthropic (PyPI) 2.18.0 (v2.18.0), API 2026-10-21"
---

# Anthropic SDK (harness)

Especificação mantida pelo agente `harness-anthropic-sdk` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Identificação: "Anthropic SDK" = os SDKs oficiais da Anthropic para **TypeScript** (`@anthropic-ai/sdk`) e **Python** (`anthropic`), gerados pela Stainless. Há SDKs irmãos (Go, Java, C#, PHP, Ruby, CLI `ant`) com o mesmo comportamento de cabeçalhos; não lidos no código. Confiança: alta.
- Superfície: **Anthropic Messages** (`POST /v1/messages`). Aponta-se para o gateway com `base_url` / `baseURL` (ou `ANTHROPIC_BASE_URL`) **sem `/v1`** e uma credencial, que nas versões atuais sempre vai em `Authorization: Bearer`.
- Cabeçalhos estáveis desde a revisão anterior: `anthropic-version: 2026-10-21`, `User-Agent` `Anthropic/JS <v>` / `(Async)Anthropic/Python <v>`, `X-Stainless-*`. O SDK continua **sem cabeçalho de sessão** (G6).
- Mudanças desde 2026-11-03 que importam ao gateway (TS 1.5 a 1.18, Python 2.5 a 2.18):
  - **Retentativa de POST com corpo cortado** (TS 1.17, Py 2.17/2.18): uma resposta não streaming cuja conexão cai no meio do corpo é reenviada, salvo `x-should-retry: false`. Reforça G8 (#704).
  - **`input_json_delta` estrito** (TS 1.9): fragmentos de argumentos que não formam JSON derrubam o stream. Nova G9 (#705).
  - Erros tipados por `error.details.error_code` (TS 1.5, Py 2.5): opcional; sem `details` o SDK cai na classe do status HTTP.
  - Modelos: `claude-fable-5-2` e `claude-mythos-5-2` adicionados (TS 1.7, Py 2.7); Sonnet 4.5 removido dos tipos (1.15 / 2.15); Opus 4.5 marcado descontinuado, fim em 2027-01-22 (1.13 / 2.13). Detalhes de modelos são do `api-anthropic`.
  - Novo parâmetro beta `billing_policy` + cabeçalho `anthropic-user-profile-id` (TS 1.10, Py 2.10). Valores antigos de `anthropic-beta` (`token-counting-2024-11-01`, `prompt-caching-2024-07-31` e outros) marcados obsoletos (1.9 / 2.9), mas o `countTokens` beta ainda envia `token-counting-2024-11-01`.
  - OpenTelemetry (TS 1.18): com um provider OTel registrado no app, o SDK passa a enviar `traceparent`/`tracestate`/`baggage`; desliga com `ANTHROPIC_OPEN_TELEMETRY=false`.
- Cadência: duas a três versões menores por semana, TS e Python em paralelo, quase todas sobre Admin API, Managed Agents e ferramentas locais (fora do escopo do gateway).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| anthropic-sdk-typescript (código na tag; `src/client.ts`, `src/core/error.ts`, `src/core/streaming.ts`, `src/resources/`, releases) | <https://github.com/anthropics/anthropic-sdk-typescript> | `sdk-v1.18.0` (commit `e737745`, 2026-12-07; clone raso lido; comparado com `sdk-v1.4.0`) |
| anthropic-sdk-python (código na tag; `_client.py`, `_base_client.py`, releases) | <https://github.com/anthropics/anthropic-sdk-python> | `v2.18.0` (commit `c7000d8`, 2026-12-07; clone raso lido) |
| Guia de migração para a versão de API 2026-10-21 | <https://platform.claude.com/docs/en/api/migration-2026-10-21.md> | 2026-11-03 (sem releitura; o código confirma o que importa) |
| Referência `POST /v1/messages` | <https://platform.claude.com/docs/en/api/messages/create.md> | 2026-11-03 |
| Erros da API | <https://platform.claude.com/docs/en/api/errors.md> | 2026-11-03 |
| Visão geral da API (cabeçalhos) | <https://platform.claude.com/docs/en/api/overview.md> | 2026-11-03 |
| Página do SDK TypeScript | <https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/typescript.md> | 2026-11-03 |
| npm `@anthropic-ai/sdk` | <https://www.npmjs.com/package/@anthropic-ai/sdk> | 1.18.0 (release GitHub 2026-12-07) |
| PyPI `anthropic` | <https://pypi.org/project/anthropic/> | 2.18.0 (`_version.py` na tag) |

Repositórios clonados em `--depth 1` no scratchpad e só lidos. O repositório TypeScript é monorepo (`bedrock-sdk`, `vertex-sdk`, `foundry-sdk`, `aws-sdk`, `google-cloud-sdk`) com tags `sdk-vX.Y.Z` para o SDK principal.

## Contrato

### Configuração do gateway

- **URL base:** `baseURL` (TS) / `base_url` (Python) ou `ANTHROPIC_BASE_URL`; padrão `https://api.anthropic.com`. O SDK acrescenta `/v1/messages`, `/v1/messages/count_tokens`, `/v1/models`; a URL base **não** leva `/v1`. Precedência: construtor, variável, perfil de credencial.
- **Credencial (TS ≥ 1.0, Python ≥ 2.0):** uma só credencial por cliente. `apiKey`/`api_key` (`ANTHROPIC_API_KEY`) e `authToken`/`auth_token` (`ANTHROPIC_AUTH_TOKEN`) **ambos viram `Authorization: Bearer <valor>`**; não há `x-api-key`. Fonte: sdk-v1.18.0 `src/client.ts:1442-1464`; v2.18.0 `src/anthropic/_client.py:358-365`. Se o app pôs `X-Api-Key` ou `Authorization` em `defaultHeaders`, o SDK não exige credencial (`src/client.ts:1380`). Sem credencial nenhuma, TS 1.17 lança `CredentialsError`.
- **Versões anteriores (TS < 1.0, Python < 2.0):** `apiKey` em `x-api-key`, `authToken` em Bearer, podendo enviar os dois (origem do `M006`). O gateway deve continuar aceitando ambos.
- `ANTHROPIC_CUSTOM_HEADERS` (linhas `Nome: Valor`) é lida pelo construtor e, desde TS 1.12, mesclada com `defaultHeaders` em qualquer formato; Python 2.7 lê também nos clientes Bedrock/Vertex. `defaultHeaders`/`default_headers` por cliente e `headers`/`extra_headers` por chamada. É assim que um app envia `x-session-key`.
- Retentativas e tempo: `maxRetries`/`max_retries` padrão **2**; `timeout` padrão **10 min**. Não streaming com `max_tokens` grande é recusado no cliente se o tempo esperado passar de 10 min, então apps com saída longa usam `stream`.

### Seleção de modelo

- O app informa `model` (string livre no tipo `Model`); `model: "auto"` do Thinker passa sem reclamação. O SDK só avisa no console para ids em `DEPRECATED_MODELS` (agora gerados de dados da API, `src/internal/data`) e para `thinking.type=enabled` em alguns modelos.
- Ids nos tipos em sdk-v1.18.0 incluem `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`, `claude-mythos-5-2`; `claude-sonnet-4-5*` saiu. A lista autoritativa de modelos é do dossiê `api-anthropic`.
- Listagem: `models.list()` (`GET /v1/models`, paginação `after_id`/`before_id`/`limit`; TS 1.18 continua paginando após página vazia se `last_id` vier) e `models.retrieve(id)` (`GET /v1/models/{id}`); `ModelInfo` com `id`, `type`, `display_name`, `created_at`, `deprecated_at`, `capabilities`.

### Cabeçalhos e sessão

Enviados em toda requisição (TS `src/client.ts:2210-2230`; Py `_client.py:373`, `_base_client.py`):

| Cabeçalho | Valor | Observação |
|---|---|---|
| `Authorization` | `Bearer <chave>` | antes de TS 1.0 / Py 2.0, `x-api-key` para `api_key` |
| `anthropic-version` | `2026-10-21` | o app pode sobrescrever |
| `User-Agent` | `Anthropic/JS <v>`; `Anthropic/Python <v>` ou `AsyncAnthropic/Python <v>` | |
| `Accept` | `application/json` | |
| `X-Stainless-Lang`, `-Package-Version`, `-OS`, `-Arch`, `-Runtime`, `-Runtime-Version` | `js`/`python`, versão, SO, arquitetura, runtime | |
| `X-Stainless-Retry-Count`, `X-Stainless-Timeout` | contador e tempo limite (s) | Python também `x-stainless-read-timeout`, `X-Stainless-Async` |
| `anthropic-beta` | lista por vírgula dos `betas` do app em `client.beta.*` | `countTokens` beta acrescenta `token-counting-2024-11-01`; `beta.messages.batches` deixou de enviar `message-batches-2024-09-24` (1.9 / 2.9) |
| `anthropic-user-profile-id` | id de perfil | só se o app passar `user_profile_id` em `beta.messages.create` (`src/resources/beta/messages/messages.ts:291`) |
| `traceparent`, `tracestate`, `baggage` | contexto OTel | só com OpenTelemetry registrado no app (`src/internal/trace-headers.ts`); `ANTHROPIC_OPEN_TELEMETRY=false` desliga |
| `anthropic-dangerous-direct-browser-access` | `true` | só no navegador com `dangerouslyAllowBrowser` |

- **Sessão / subagente:** nenhum cabeçalho de sessão, conversa ou agente. Só o que o app puser (`x-session-key` via `defaultHeaders`).
- **Query `?beta=true`:** não enviada desde TS 1.3 / Py 2.3; o gateway casa pelo caminho.

### Outros endpoints

| Endpoint | Quando | Se falhar |
|---|---|---|
| `POST /v1/messages` | sempre (`stream: true` para SSE) | erro tipado pela classe do status ou de `error.details.error_code` |
| `POST /v1/messages/count_tokens` | `messages.countTokens` / `count_tokens` (e beta) | 404 → `NotFoundError` |
| `GET /v1/models`, `GET /v1/models/{id}` | `models.list` / `models.retrieve` | 404 em `retrieve` |
| `/v1/messages/batches`, `/v1/files`, Skills, Admin API, Managed Agents, Environments | recursos específicos da Anthropic | não servidos pelo Thinker; fora do escopo |

O SDK não chama saúde, telemetria própria nem atualização. Fora da base URL só há tráfego de token (federação de identidade / login salvo).

### Recursos usados

Streaming SSE; `cache_control` em `system`, `messages` e `tools`; `thinking` (`adaptive`, `enabled` com `budget_tokens`, `disabled`); ferramentas client e server; `tool_choice` com `disable_parallel_tool_use`; imagens, `document`, `search_result`, `citations`; `output_config` (formato estruturado, `effort`, `task_budget`); `metadata.user_id`; `stop_sequences`; `service_tier`; `speed`; campos beta por `anthropic-beta` (`fallbacks`, `billing_policy` novo, entre outros). Os helpers de saída estruturada (TS 1.17) passaram a enviar `description` ao lado de `$ref` no esquema; muda o corpo e invalida o cache de prompt uma vez.

API 2026-10-21 (sem mudança desde a revisão anterior): `temperature`/`top_p`/`top_k` fora dos tipos; `messages[]` aceita `role: "system"`; `stop_reason` em `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`, `model_context_window_exceeded`.

### Erros e retentativas

- Forma lida: `{type:"error", error:{type, message, details?:{error_code, ...}}, request_id}`. O SDK usa `error.message` como mensagem (TS 1.17 / Py 2.17: não mais o corpo inteiro), acrescenta código, `request-id`, caminho e tipo, e escolhe uma subclasse por `details.error_code` quando conhecida; sem `details` usa a classe do status (400, 401, 402, 403, 404, 408, 409, 412, 413, 422, 429, 431, 499, 501, 503 `ServiceUnavailableError`, 504, 529 `OverloadedError`; outro ≥ 500 vira `InternalServerError`). Fonte: sdk-v1.18.0 `src/core/error.ts:56-141` e `:286-361`; `ErrorType` em `src/resources/shared.ts:551` (soma `conflict_error` e erros de memória).
- **Retentativa automática** (2 por padrão, backoff 0,5 a 8 s com jitter): conexão, 408, 409, 429, ≥ 500. Ordem: `x-should-retry` (`true`/`false`) primeiro, depois `retry-after-ms`, depois `retry-after`. Fonte: `src/client.ts:2063-2110`; `_base_client.py:963-1016`.
- **Novo:** corpo cortado no meio de uma resposta não streaming é tratado como erro de conexão e **reenviado** (TS 1.17, Py 2.17/2.18), exceto se a resposta trazia `x-should-retry: false`, após `.asResponse()` ou em stream. Pode repetir um POST que já foi cobrado.
- Queda no meio de um stream entregue ao chamador vira `APIConnectionError` (TS 1.17, Py 2.17) e **não** é reenviada.

### Snippet de setup do Thinker

Esperado: `base_url`/`baseURL` sem `/v1`, `auth_token`/`authToken` (ou `api_key`; ambos viram Bearer nas versões atuais), `model: "auto"`, opcionalmente `default_headers={"x-session-key": "<id>"}`. O snippet do Thinker continua **correto**.

### Formato na rede

Protocolo base: [Anthropic Messages, seção canônica em api-anthropic](../api/api-anthropic.md#formato-na-rede). Variante harness: o que o SDK envia além do base e o que exige da resposta.

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo é o do base, sem campos próprios do SDK. Não envia `temperature`/`top_p`/`top_k` (removidos dos tipos). Pode trazer `role:"system"` em `messages[]`. Beta: `billing_policy:{type:"billing_policy", bill_to:"self"\|"user_profile"}` com cabeçalho `anthropic-user-profile-id`. Sem query `?beta=true`. Cabeçalhos na tabela acima. | sdk anthropic-sdk-typescript@sdk-v1.18.0 `src/resources/beta/messages/messages.ts:291,9587`, `src/client.ts:2210-2230` | não verificado em produção |
| Resposta | Desserializa o `Message` do base; Python 2.18 escolhe variantes de união pelo discriminador (`type`), então blocos com `type` desconhecido viram tipo genérico em vez de falhar. | sdk anthropic-sdk-python@v2.18.0 (CHANGELOG "pick the variant by its discriminator") | não verificado em produção |
| Uso | Sem diferenças conhecidas; o SDK só lê `usage` do base. | sdk anthropic-sdk-typescript@sdk-v1.18.0 `src/resources/messages/messages.ts` | não verificado em produção |
| Stream | SSE `event:` + `data:`. Linhas sem `event:` são **ignoradas** (um stream `data:`-only chega vazio); `ping` ignorado; `event: error` vira `APIError` com `error.type` do corpo; eventos de nome desconhecido são entregues ao app; `data` que não é JSON lança erro. | sdk anthropic-sdk-typescript@sdk-v1.18.0 `src/core/streaming.ts:68-93` | não verificado em produção |
| Ferramentas | `input_json_delta.partial_json` concatenado precisa ser JSON válido ou prefixo truncado de JSON válido; texto estranho, `{}{...}` ou números separados por espaço derrubam o stream (desde TS 1.9). | sdk anthropic-sdk-typescript@sdk-v1.9.0 CHANGELOG "reject characters that aren't JSON in streamed tool input" | não verificado em produção |
| Raciocínio | Sem diferenças conhecidas; repassa `thinking`/`redacted_thinking` e assinaturas que o app guarda. | sdk anthropic-sdk-typescript@sdk-v1.18.0 | não verificado em produção |
| Erro | Lê `error.type`, `error.message`, `error.details.error_code` (opcional), `request_id` do corpo e `request-id` do cabeçalho; obedece `x-should-retry`, `retry-after-ms`, `retry-after`. `x-should-retry: false` também impede o reenvio de resposta 2xx cortada. | sdk anthropic-sdk-typescript@sdk-v1.18.0 `src/core/error.ts:56-141`, `src/client.ts:1875,2063-2110` | não verificado em produção |

#### POST /v1/messages/count_tokens e GET /v1/models (diferenças em relação a Anthropic Messages)

Sem diferenças conhecidas; o SDK usa o formato do base (`{input_tokens}`; `ModelInfo` paginado). Fonte: sdk anthropic-sdk-typescript@sdk-v1.18.0 `src/resources/messages/messages.ts`, `src/resources/models.ts`. Ao vivo: não verificado em produção.

## Como o Thinker implementa hoje

Lido em `main` (`ee8669e6`), 2026-12-09.

- Superfície: `anthropic-sdk` usa `messages` (`packages/shared/src/agent-type.ts:100`), rótulo "Anthropic SDK" (`:127`), grupo `app` (`:139`), ícone (`:163`).
- Snippets: Python `Anthropic(base_url=<sem /v1>, auth_token=<chave>)` e TS `new Anthropic({ baseURL, authToken })`, `model: "auto"`, `max_tokens: 1024` (`packages/frontend/src/services/framework-snippets.ts:181-225`; seleção em `:449-452`). Cabeçalhos personalizados entram por `default_headers`/`defaultHeaders`. Corretos.
- Documentação: `docs/usuario/conectar-harnesses.md:426` ainda diz que `api_key` "vira `x-api-key`" (G7, #706); comentário igual em `agent-key-auth.guard.ts:194`.
- Autenticação: `agent-key-auth.guard.ts:192-214` aceita Bearer e `x-api-key`; valores diferentes dão `M006`.
- Rotas: `@Controller('v1')` (`proxy.controller.ts:264`) com `GET models` (`:318`, formato Anthropic), `GET models/:id` (`:435`), `POST messages/count_tokens` (`:503`, repassa à Anthropic ou estima) e `POST messages` (`:661`).
- Tradução Messages → Chat Completions: `role:"system"` em `messages[]` vira `system` (`anthropic-messages-adapter.ts:385-393`); stream traduzido emite `event:` + `data:` (`formatMessagesEvent`, `:919-921`) e repassa cada fragmento `function.arguments` como `input_json_delta` sem validação (`:760-768`, G9, #705).
- Erros: corpo `{type:"error", error:{type, message, param, code, ...}}` sem `details` (`proxy-response-handler.ts:292-303`, `:400-410`); fallback esgotado adiciona `X-Thinker-Fallback-Exhausted` (`:382`). Nenhuma resposta do proxy define `x-should-retry` nem `request-id` (G8, #704); `retry-after` só em cooldown local (`proxy-fallback.service.ts:202-206`).
- Versão da API: o Thinker envia `anthropic-version: 2023-06-01` aos provedores Anthropic (`provider-endpoints.ts:201,210,218`) e ignora o recebido. Benigno.
- Beta: `anthropic-beta` do chamador só é mesclado para `api.anthropic.com` (`anthropic-beta.ts`).
- Sessão: `detectHarnessSession` (`harness-session.ts:22-80`), usado em `proxy.controller.ts:680` e `:1400`, lê `x-session-key` e cabeçalhos de outros harnesses; o SDK não envia nenhum, então cai em `default` (G6).
- Atribuição: `classifyCaller` reconhece `(Async)Anthropic/(Python|JS) <v>` como `anthropic-python`/`anthropic-js` (`caller-classifier.ts:113-118`).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/otlp/guards/agent-key-auth.guard.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/services/framework-snippets.ts`
- `packages/frontend/src/components/FrameworkSnippets.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `POST /v1/messages/count_tokens` não existia; `countTokens` recebia 404. | backend-dev | [#371](https://github.com/patrickbrandao/thinker/issues/371) | resolvida (`proxy.controller.ts:503`) |
| G2 | degradação | `GET /v1/models` só em formato OpenAI e sem `GET /v1/models/{id}`. | backend-dev | [#372](https://github.com/patrickbrandao/thinker/issues/372) | resolvida (`proxy.controller.ts:318`, `:435`) |
| G3 | degradação | `classifyCaller` não reconhecia `Anthropic/Python`, `AsyncAnthropic/Python`, `Anthropic/JS`. | backend-dev | [#373](https://github.com/patrickbrandao/thinker/issues/373) | resolvida (`caller-classifier.ts:113-118`) |
| G4 | degradação | `role:"system"` em `messages[]` virava `user` em rotas traduzidas. | backend-dev | [#374](https://github.com/patrickbrandao/thinker/issues/374) | resolvida (`anthropic-messages-adapter.ts:385-393`) |
| G5 | degradação | Blocos `document` e `search_result` descartados em rotas traduzidas. | backend-dev | [#375](https://github.com/patrickbrandao/thinker/issues/375) | resolvida |
| G6 | oportunidade | O SDK não envia cabeçalho de sessão: tudo cai em `default` (sem afinidade de cache nem momentum). O snippet poderia mostrar `default_headers={"x-session-key": ...}` e a doc explicar quando usar. | frontend-dev | — | aberta |
| G7 | oportunidade | `docs/usuario/conectar-harnesses.md:426` e o comentário em `agent-key-auth.guard.ts:194` dizem que `api_key` vira `x-api-key`; desde TS 1.0 / Py 2.0 vira Bearer. | docs-ptbr / backend-dev | [#706](https://github.com/patrickbrandao/thinker/issues/706) | aberta |
| G8 | oportunidade | Proxy não envia `x-should-retry` nem `request-id`. O SDK repete até 2 vezes um 5xx de cadeia de fallback esgotada e, desde TS 1.17 / Py 2.17, **reenvia um POST 2xx cujo corpo caiu no caminho** (cobrança dupla no provedor). Enviar `x-should-retry: false` em 2xx não streaming e erros definitivos, e `request-id`. | backend-dev | [#704](https://github.com/patrickbrandao/thinker/issues/704) | aberta |
| G9 | degradação | SDK TS ≥ 1.9 rejeita `input_json_delta` que não forma JSON; rotas traduzidas repassam fragmentos de `function.arguments` sem validar (`anthropic-messages-adapter.ts:760-768`). Provedor que manda `{}` + argumentos, JSON duplicado ou texto em volta derruba o stream. Validar/reparar o buffer antes de emitir. `(não confirmado em captura)` | backend-dev | [#705](https://github.com/patrickbrandao/thinker/issues/705) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (TypeScript 1.4.0, Python 2.4.0, API 2026-10-21). `api_key` passou a Bearer e `anthropic-version` a `2026-10-21`. Abertas G1-G5 (#371-#375); G6-G8 como oportunidade.
- 2026-12-09: revisão periódica (TypeScript 1.18.0, Python 2.18.0; comparado código de sdk-v1.4.0 e sdk-v1.18.0). G1-G5 confirmadas resolvidas no código. Novidades: reenvio de POST com corpo cortado (G8 reforçada, issue #704), `input_json_delta` estrito (nova G9, #705), erros por `details.error_code`, `billing_policy`/`anthropic-user-profile-id`, propagação OTel, modelos `claude-fable-5-2`/`claude-mythos-5-2`. G7 ganhou issue (#706). `### Formato na rede` escrito pela primeira vez (só fontes escritas).
