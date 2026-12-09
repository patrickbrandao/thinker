---
id: api-fireworks
categoria: api
entidade: Fireworks AI
agente: api-fireworks
thinker_ids: [fireworks]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (Gateway REST API 10.90.0; changelog até 2026-12-02; nexus-cli v0.12.7)
---

# Fireworks AI (acesso por API)

Especificação mantida pelo agente `api-fireworks` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

Fireworks AI é um provedor de inferência serverless (e deployments dedicados) com API compatível com OpenAI Chat Completions, Responses e Anthropic Messages, mais a API de decisões System One (modelo Rune). Autenticação por Bearer `fw_...`. O Thinker usa Chat Completions, decisões (System One/Decisions) e descoberta de modelos pela API de gestão; funciona. Mudanças desde 2026-11-04: novos modos serverless Spot, Flex e Ultra-fast (GA) selecionados por `service_tier` ou por ids de **router** (`accounts/fireworks/routers/...`), tetos de TPM triplicados para modelos médios e grandes, Rune em serverless, aposentadorias de 2026-11-07 concluídas. Cobrança pré-paga em créditos, sem endpoint público de saldo; há endpoints documentados de estado da conta (`suspendState`), cotas (`monthly-spend-usd`) e gasto avaliado. Desde 2026-12-07: nenhuma mudança de API ou modelo no changelog (só validação de upload de modelos próprios, 2026-12-02); achado novo é o **Fire Pass** (chave `fpk_`, só routers, hoje `kimi-fast-latest`), que o cadastro do Thinker recusa. Confiança: média-alta (docs oficiais e código do Nexus CLI v0.12.7; sondas sem credencial; nada testado com chave real).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs (índice) | <https://docs.fireworks.ai/llms.txt> | 2026-12-09 |
| Chat Completions | <https://docs.fireworks.ai/api-reference/post-chatcompletions> | 2026-12-07 |
| Anthropic compat | <https://docs.fireworks.ai/tools-sdks/anthropic-compatibility> | 2026-12-07 |
| Responses | <https://docs.fireworks.ai/guides/response-api> | 2026-12-09 |
| System One / Decisions | <https://docs.fireworks.ai/api-reference/post-systemone>, <https://docs.fireworks.ai/api-reference/post-decisions> | 2026-12-07 |
| List models | <https://docs.fireworks.ai/api-reference/list-models> | 2026-12-07 (Gateway REST API 10.90.0) |
| Serverless overview (cabeçalhos) | <https://docs.fireworks.ai/serverless/overview> | 2026-12-07 |
| Rate limits | <https://docs.fireworks.ai/serverless/rate-limits> | 2026-12-07 |
| Account quotas | <https://docs.fireworks.ai/guides/quotas_usage/account-quotas> | 2026-12-07 |
| Get Account / List Quotas / List Accounts | <https://docs.fireworks.ai/api-reference/get-account>, <https://docs.fireworks.ai/api-reference/list-quotas>, <https://docs.fireworks.ai/api-reference/list-accounts> | 2026-12-07 |
| Billing (usage, summary, usageCosts) | <https://docs.fireworks.ai/accounts/exporting-usage-and-costs> | 2026-12-07 |
| Códigos de erro | <https://docs.fireworks.ai/guides/inference-error-codes> | 2026-12-07 |
| Prompt caching | <https://docs.fireworks.ai/guides/prompt-caching> | 2026-11-04 (sem mudança relevante vista) |
| Pricing | <https://docs.fireworks.ai/serverless/pricing> | 2026-12-07 |
| Changelog | <https://docs.fireworks.ai/updates/changelog> | entrada de 2026-12-02 |
| Fire Pass | <https://docs.fireworks.ai/firepass> | 2026-12-09 |
| Serverless modes (ids de router) | <https://docs.fireworks.ai/serverless/serverless-modes> | 2026-12-09 |
| List Routers | <https://docs.fireworks.ai/api-reference/list-routers> | 2026-12-09 |
| Nexus (planos, gateways) | <https://docs.fireworks.ai/nexus/plans>, <https://docs.fireworks.ai/nexus/llm-gateways> | 2026-12-07 |
| Nexus CLI (cliente oficial, Apache-2.0) | <https://github.com/fw-ai-external/nexus-cli>; mapa em [`fontes/nexus-cli.md`](../fontes/nexus-cli.md) | v0.12.7 (`34da9c28`) |
| Models | <https://fireworks.ai/models> | não lido (página dinâmica) |

## Contrato

### Endpoints e protocolos

- Auth: `Authorization: Bearer <chave>` (chaves `fw_...`, criadas em app.fireworks.ai/api-keys ou `firectl api-key create`). Chaves do Nexus (nexus.fireworks.ai) também são `fw_...` e servem a mesma API (doc nexus/llm-gateways, 2026-12-07).
- **Fire Pass** (doc firepass, 2026-12-09): passe experimental, fechado a novas assinaturas (só usuários existentes e cupons). Chave dedicada `fpk_...` que só funciona em rotas do passe; hoje `accounts/fireworks/routers/kimi-fast-latest` (Kimi K3 Fast, contexto 1.040.000, saída até 131.072, imagem aceita). Mesmas bases (OpenAI `.../inference/v1`, Anthropic `.../inference`). Não serve `auto`/Nexus Auto nem Responses; ids `claude-*` falham. Uso coberto enquanto ativo (preço 0); limites e reset não documentados. Se a chave `fpk_` lê os endpoints de conta/cota: não confirmado.
- Chat Completions: `POST https://api.fireworks.ai/inference/v1/chat/completions`; só `model` é obrigatório.
- Responses: `POST .../inference/v1/responses` (e list/get/delete), stateful (doc response-api).
- Anthropic Messages: `POST https://api.fireworks.ai/inference/v1/messages` (SDK usa base sem `/v1`). Só `POST /v1/messages`: `count_tokens` dá 404, sem batches, sem server tools (400), sem `cache_control`/`eager_input_streaming` em ferramentas, sem `output_config.speed`. Tool search e `defer_loading` do lado do cliente são suportados. `inference_geo: "us"` aceito.
- System One: `POST .../inference/v1/systemone` (nativo) e `POST .../inference/v1/decisions` (forma OpenAI Decisions), modelo `accounts/fireworks/models/rune`; texto apenas, até 256 perguntas, 208 opções por `choice`, corpo até 8 MiB, chat no Rune dá 400 (doc post-systemone, 2026-12-07). Protocolo canônico em [api-typesafe](api-typesafe.md#formato-na-rede).
- Região: `us.api.fireworks.ai/inference` para US-only; routers `-us` (ex.: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-us`).
- Listagem documentada: `GET https://api.fireworks.ai/v1/accounts/{account_id}/models` (sem `/inference`), `pageSize` (máx 200), `pageToken`, `filter` (AIP-160), `orderBy`, `readMask`. Resposta `models[]`, `nextPageToken`, `totalSize`. Campos: `name`, `displayName`, `contextLength`, `supportsImageInput`, `supportsTools`, `supportsServerless`, `deprecationDate` (data em que o serverless sai), `kind`, `state`.
- Routers: `GET /v1/accounts/{account_id}/routers` (documentado, `pageSize`, `filter` AIP-160; itens com `name` e `aliases`) lista os routers da conta. Se `accounts/fireworks/routers` (os routers públicos de serverless) é listável com chave de cliente: não confirmado.
- Listagem não documentada usada pelo cliente oficial: `GET https://api.fireworks.ai/v1/serverless/models[?use_cases=..&pageToken=..]` com Bearer; linhas `(modelo, serverless_mode)` com `usage_identifier` (router a chamar), `aliases` (routers `-latest`), `kind: router` para `auto`, preços por SKU (`LLM input tokens (uncached)`, `(cached)`, `LLM output tokens`) em `{units,nanos}` (sdk fw-ai-external/nexus-cli@v0.12.7 `packages/setup-cli/lib/fireworks/models.mjs:472-520,975-990,225-255`). Não documentado: pode mudar sem aviso.

### Modelos

- Id de uso: nome de recurso completo. Dois espaços: `accounts/fireworks/models/<id>` (modelos fixados, ex.: `glm-5p3`, `deepseek-v4p1-flash-1017`, `kimi-k3`, `rune`) e `accounts/fireworks/routers/<id>` (modos e aliases: `auto` do Nexus, `glm-latest`, `...-ultrafast`, `...-us`). Ids curtos de router dão 404 (doc nexus/llm-gateways).
- Modos serverless (doc serverless/overview, 2026-12-07): Standard; Priority (`service_tier: "priority"`); Fast e Ultra-fast (id de modelo/router próprio); Flex (id próprio, 50% do Standard; GLM 5.3, GLM 5.3 Flash, DeepSeek V4.1 Flash 1017); Spot (`service_tier: "spot"` ou id `-spot`, 50%, só contas Tier 3+, sem fallback automático para Standard). `service_tier` aceita `auto|default|flex|priority|spot`.
- Changelog desde 2026-11-04: Ultra-fast preview (11-03) e GA para DeepSeek V4.1 Flash 1017 (11-25); Kimi K3.1 Pro Ultra-fast preview (11-25); Flex GLM 5.3 (11-25); Spot GLM 5.3 (11-24) e Kimi K3 / DeepSeek V4.1 Flash (+1017) (12-01). Aposentadorias de 2026-11-07 (GPT OSS 120B, Inkling, Nemotron 3 Ultra e 3.5 Lightning, endpoints US de MiniMax M3/GLM 5.3 Flash) concluídas; a tabela de preços ainda lista Nemotron e Inkling 2 (não confirmado se seguem servidos).
- Rune 26B-A4B (decisões) em serverless desde 2026-10-27.
- Ids de router por modo (doc serverless-modes, 2026-12-09): Fast `kimi-k3-fast`, `glm-5p3-fast`; Ultra-fast `deepseek-v4p1-flash-1017-ultrafast`, `kimi-k3p1-pro-ultrafast` (preview, $5.00/$0.50/$25.00); Flex `deepseek-v4p1-flash-1017-flex`, `glm-5p3-flex`, `glm-5p3-flash-flex`; Spot também por id de modelo `accounts/fireworks/models/glm-5p3-spot`. Todos com prefixo `accounts/fireworks/routers/` salvo o Spot.
- Nenhum modelo novo, aposentadoria ou mudança de preço entre 2026-12-02 e 2026-12-09 (changelog).

### Capacidades

- Tools: `tools`/`tool_choice`, `parallel_tool_calls`; flag `supportsTools` por modelo.
- Visão: `supportsImageInput` por modelo.
- Raciocínio: `reasoning_effort` (`low|medium|high|xhigh|max|none|adaptive`, boolean ou inteiro); `thinking` estilo Anthropic aceito no Chat Completions (`thinking.effort` tem precedência); `reasoning_history` (`disabled|interleaved|preserved`). Saída em `reasoning_content`. Modelos só-thinking rejeitam `none`/`disabled`.
- `max_tokens` reduzido para caber no contexto; `max_completion_tokens` é alias.
- Saída estruturada: `response_format` (`json_object|json_schema|grammar|text`).

### Streaming e uso

- `stream_options.include_usage` ligado por padrão; uso num chunk final próprio com `choices: []` antes de `[DONE]`, não no chunk com `finish_reason` (doc post-chatcompletions, 2026-12-07).
- `usage.prompt_tokens_details.cached_tokens`; `usage.completion_tokens_details.reasoning_tokens`. O `usage` é a fonte de verdade da cobrança (doc serverless/overview).
- Messages: `message_start.usage` sempre zero; o único `message_delta` (antes de `message_stop`) traz as contagens reais.

### Preços

- Por 1M tokens, entrada / entrada em cache / saída. Exemplos Standard (pricing 2026-12-07): DeepSeek V4.1 Flash $0.30/$0.006/$1.20; GLM 5.3 $1.40/$0.26/$4.40; Kimi K3 $3.00/$0.30/$15.00; Kimi K3.1 Pro $2.00/$0.20/$10.00; Rune $0.042/$0.0084/$0. Priority ~+25 a 50%; US ~+50%; Fast/Ultra-fast com prêmio; Flex e Spot 50% do Standard.
- Sem taxa de escrita de cache. Modelos fora da tabela: preço por tamanho, sem tarifa de cache.

### Limites e erros

Detalhes de cota e saldo em "Cotas, créditos e saldo" abaixo.

- 429: limite de TPM por conta e modelo (serverless), saturação do deployment (dedicado), ou Spot sem capacidade (`Retry-After: 60` quando o limite Spot é 0). Respeitar `Retry-After`; sem ele, backoff exponencial com jitter.
- 503: load shedding mesmo dentro do limite.
- Códigos (doc inference-error-codes, 2026-12-07): 400; 401/403 chave (403 também = conta não elegível a Spot); 402 sem plano pago ou limite de uso excedido; 404 modelo/path/sem permissão; 408; 412 conta suspensa (ou LoRA que não carregou); 413; 429; 500; retentáveis 502, 503, 504, 520.
- No Messages, erros seguem a convenção Anthropic: cobrança vira `402 billing_error`, 422 vira 400.

### Cache de prompt

- Ligado por padrão; prefixo mais longo, por réplica. Afinidade por `x-session-affinity`, `prompt_cache_key` ou `user`; sem nenhum, roteamento best-effort ciente de KV. `prompt_cache_isolation_key` isola caches.

### Cotas, créditos e saldo

**Modelo de cobrança.** Créditos pré-pagos; pós-pago só para contratos (doc account-quotas, 2026-12-07). Tier de gasto por créditos acumulados: Tier 1 (meio de pagamento), Tier 2 ($50), Tier 3 ($500), Tier 4 ($5.000), Unlimited; o tier define os tetos de TPM serverless (máximos a partir do Tier 3) e libera Spot/Elastic Burst (Tier 3+). Limites:

- Requisições por conta: 10 RPM sem meio de pagamento ou sem créditos; 6.000 RPM fixos com créditos ativos (vale para toda a conta).
- TPM serverless por conta **e por modelo**, três métricas (prompt total, prompt sem cache, gerado), adaptativos: +25% no máximo a cada 15 min quando o uso passa de 50%; -20% após 3 dias abaixo de 33%; volta ao padrão após 72 h sem tráfego. Tetos (2026-11-25): Small (<800B) 216M/54M/2,16M; Medium 129,6M/32,4M/1,296M; Large (>=1,6T) 64,8M/16,2M/648k. Preview Ultra-fast e modelos sem tamanho conhecido: 21,6M/5,4M/216k. Spot tem limite próprio que pode ser 0. Fast e regular têm limites separados; Priority divide com regular.
- Limite mensal de gasto (`monthly-spend-usd`), configurável; em contas pré-pagas conta o valor do uso mesmo pago com créditos. Ao chegar em 100% todas as chamadas param (inferência, deployments, treino) até subir o limite; e-mail em 80%. Enterprise: só alerta.
- Créditos zerados: conta suspensa (`suspendState: CREDIT_DEPLETED`); reativa até 1 h após recarga.
- Sem plano com janelas na API por chave. O **Nexus** (produto separado, nexus.fireworks.ai) tem planos Pro ($8/mês) e Team ($10/assento) com uso incluso em janela móvel e mensal; Enterprise é por uso (doc nexus/plans, 2026-12-07).

**Endpoints de consulta** (base `https://api.fireworks.ai`, `Authorization: Bearer <a mesma chave de inferência>`; nenhum custa inferência):

| Endpoint | Documentado? | Resposta útil | Observações |
|---|---|---|---|
| `GET /v1/accounts` | sim | `accounts[].name` (`accounts/<slug>`) | Descobre o `account_id` da chave; várias contas possíveis. |
| `GET /verifyApiKey` | **não** (Nexus CLI `lib/keys/verify-api-key.mjs:40-62`) | 200 com corpo vazio; cabeçalhos `x-fireworks-account-id`, `x-fireworks-developer-email` | Identidade da chave; 401/403 para chave ruim. |
| `GET /v1/accounts/{id}` | sim | `suspendState` (`UNSUSPENDED`, `FAILED_PAYMENTS`, `CREDIT_DEPLETED`, `MONTHLY_SPEND_LIMIT_EXCEEDED`, `BLOCKED_BY_ABUSE_RULE`), `ratelimitTier` (int, 0 = mais restrito), `accountType`, `state` | Melhor sinal binário de "pode usar"; não traz saldo. |
| `GET /v1/accounts/{id}/quotas` (e `/quotas/{quota_id}`) | sim | `quotas[]{name, value, maxValue, usage, updateTime}`; `value`/`maxValue` int64 em string, `usage` double | Inclui `monthly-spend-usd` (doc account-quotas cita o id); unidade de `usage` presumida USD do mês (não confirmado). Mês de reset não documentado (presumido mês civil, fuso não confirmado). |
| `GET /v1/accounts/{id}/billing/summary?startTime&endTime[&granularity=DAILY]` | sim | `lineItems[]{category, totalCost{currencyCode,units,nanos}, series}`, `usageBuckets[]` | Gasto avaliado, agregado por dia (só a data conta, fim exclusivo). Não é saldo; difere da fatura após créditos/ajustes. |
| `GET /v1/accounts/{id}/billingUsage?startTime&endTime[&usageType&groupBy&timezone]` | sim | `serverlessCosts[]{promptTokens, cachedPromptTokens, completionTokens, group, costNanoUsd}` | Quantidades por modelo/chave; janela máx 31 dias; "qualquer chave da conta funciona" (doc). `costNanoUsd` em geral 0. |
| `POST /v1/accounts/{id}/usageCosts:query` | sim | `rows[]`, `subtotal` (Money), `evaluationTime` | `scope: ACCOUNT` exige admin; `SELF` só o usuário da chave. Agrupa por `HOUR`, `DAY`, `MODEL`, `API_KEY`... |
| `GET /v1/accounts/{a}/nexusPlans` | **não** (Nexus CLI `lib/fireworks/account-plan.mjs:90-104`) | `nexusPlans[]{tier (PRO, TEAMS, ...), state (ENDED, ...)}` | Só contas Nexus. |
| `GET /v1/accounts/{a}/users/{u}/nexusPlanUsage` | **não** (Nexus CLI `lib/fireworks/credit-standing.mjs:942-948`, parse `:360-371`) | `monthly.usedPercent`, `rollingWindow.usedPercent` (janela de 5 h), `overageStatus` (`OVERAGE_STATUS_ACTIVE|DISABLED|UNSPECIFIED`) | Só Nexus. `{u}` vem de `verifyApiKey` + `GET /v1/accounts/{a}/users?filter=email="..."` (`lib/fireworks/user-settings.mjs:107-184`). Sem horário de reset no que o CLI lê. Cliente oficial consulta a cada 60 s (5 min sem plano), timeout 5 s (`credit-standing.mjs:44-52`). |

Saldo de créditos em moeda: **não há endpoint** documentado nem usado pelo cliente oficial; o console (app.fireworks.ai/billing) é a única fonte. Terceiros confirmam (CodexBar `docs/fireworks.md`, pi-usage, sheprd, ai-usagebar: todos mostram gasto via `billing/summary`, nenhum saldo).

**Cabeçalhos da inferência** (doc serverless/overview, 2026-12-07): `X-Ratelimit-Limit-Tokens-Prompt`, `-Uncached-Prompt`, `-Generated` (último limite efetivo conhecido, em TPM, pode estar atrasado e incluir Elastic Burst) e `X-Ratelimit-Limit-Tokens-Cache-Adjusted-Prompt` (limite separado, sem Burst). Só **limite**, sem "restante" nem reset; nem toda resposta os traz; só em respostas serverless. Também `fireworks-prompt-tokens` e `fireworks-cached-prompt-tokens`. Streams não levam os cabeçalhos de desempenho (usar `perf_metrics_in_response`); se os de limite vêm no stream: não confirmado. Em 429: `Retry-After` (segundos).

**Erros de cota e saldo.**

| Situação | Status | Corpo / pista | Reset |
|---|---|---|---|
| TPM/RPM excedido (serverless) | 429 | corpo Fireworks (`error.code` não documentado) | `Retry-After`; senão backoff |
| Spot sem capacidade | 429 (`Retry-After: 60` se limite 0) ou 503 | — | `Retry-After`, ou mandar para Standard |
| Sem plano pago / limite de uso | 402 | Messages: `billing_error` | só após ação no console |
| Conta suspensa (créditos zerados, limite mensal, pagamento) | 412 (doc); qual status exato o limite mensal devolve não está documentado | — | até 1 h após recarga; ou subir o limite mensal |
| Spot não elegível | 403 | — | n/a |
| Treino | 403 `quota_exceeded` / `tier_required` | — | n/a |

Nenhum erro traz horário de reset além de `Retry-After`. Para o limite mensal, o reset seria a virada do mês (fuso não documentado).

**Recomendação para o Thinker.**

1. Erros (sem custo, já em parte): tratar 412 do Fireworks como parada de cobrança (cooldown longo, como o 402). 429 já respeita `Retry-After`.
2. Polling barato com a mesma chave (opt-in, a cada 5 a 15 min, só para provedores Fireworks cadastrados): `GET /v1/accounts` (uma vez, para achar o slug) → `GET /v1/accounts/{id}` (`suspendState`) + `GET /v1/accounts/{id}/quotas` (`monthly-spend-usd`: `usage`/`value` = % do limite mensal). Opcional: `billing/summary` do mês para gasto. Tudo documentado, sem custo de inferência, tráfego só para o provedor configurado (compatível com no-phone-home).
3. Leitura passiva: guardar `X-Ratelimit-Limit-Tokens-*` por modelo para mostrar o teto atual de TPM; não dá "restante" e por isso não serve para prever 429 sem contagem local.
4. Nexus: `nexusPlanUsage` daria % da janela de 5 h e do mês, mas é não documentado; só vale se o mantenedor usar chave Nexus, marcado como instável.
Riscos: chave de serviço sem e-mail não resolve usuário (Nexus); papel "Inference user" pode não ler cotas/billing (não confirmado); unidades de `quotas.usage` não documentadas; endpoints não documentados podem mudar.

### Formato na rede

Sonda 2026-12-07 sem credencial: `POST https://api.fireworks.ai/inference/v1/chat/completions` e `POST .../inference/v1/messages` com `{"model":"accounts/fireworks/models/glm-5p3","messages":[{"role":"user","content":"x"}],"max_tokens":1}` → 401 nos dois, cabeçalho `x-request-id`, sem cabeçalhos de rate limit.

Sonda 2026-12-09 sem credencial: `GET https://api.fireworks.ai/v1/accounts/fireworks/models?pageSize=1` → 401, `content-type: application/json`, corpo `{error:{message, param:null, code:"UNAUTHORIZED", type:"error"}, request_id}` com `x-request-id` = `request_id` em formato UUID (na inferência o id é `chatcmpl-<hex>`).

#### POST /inference/v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = nome de recurso completo (`accounts/.../models/...` ou `.../routers/...`). Extras: `service_tier` (`auto|default|flex|priority|spot`), `reasoning_effort` ampliado (`xhigh|max|none|adaptive`, boolean, inteiro), `thinking` estilo Anthropic, `reasoning_history`, `prompt_cache_key`, `prompt_cache_isolation_key`, `perf_metrics_in_response`, `raw_output`, `safe_tokenization`, `context_length_exceeded_behavior`; `response_format.type` aceita `grammar`. `functions`/`function_call` deprecados. | doc post-chatcompletions (2026-12-07) | não verificado em produção |
| Resposta | `choices[].message.reasoning_content` (string) ao lado de `content`. `finish_reason`: `stop|length|function_call|tool_calls`. Opcional `perf_metrics`, `raw_output`. | doc post-chatcompletions (2026-12-07) | não verificado em produção |
| Uso | `usage.prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`; sem campo de escrita de cache. Cabeçalhos `fireworks-prompt-tokens`, `fireworks-cached-prompt-tokens`. | doc post-chatcompletions, serverless/overview (2026-12-07) | não verificado em produção |
| Stream | `data:`-only SSE, `[DONE]`. Uso **ligado por padrão**, num chunk extra com `choices: []` depois do chunk com `finish_reason` e antes de `[DONE]`; `include_usage: false` desliga. `perf_metrics` no chunk final quando pedido. Reasoning em `delta.reasoning_content`. | doc post-chatcompletions (2026-12-07) | não verificado em produção |
| Ferramentas | Só `type: "function"`; `parallel_tool_calls` aceito. Formato do id das chamadas e chamadas paralelas no stream: não documentado. | doc post-chatcompletions (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` pode ser reenviado em mensagens `assistant`; `reasoning_history` decide se entra no prompt. Sem assinatura. | doc post-chatcompletions (2026-12-07) | não verificado em produção |
| Erro | `{error:{message, param, code, type:"error"}, request_id}`; `code` em maiúsculas (ex.: `UNAUTHORIZED`); `x-request-id` = `chatcmpl-<32 hex>`. Erros de cota (402/412/429): corpo não documentado. | sonda | sonda 2026-12-07 (401) |

#### POST /inference/v1/messages (diferenças em relação a [Anthropic Messages](api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `max_tokens` obrigatório (>0). Sem `cache_control` em ferramentas, sem server tools (400 cita `web_search_20250305`), sem `output_config.speed`, sem `caller`/`container`. `defer_loading` com tool search do cliente aceito. `inference_geo: "us"`. `anthropic-version` ignorado. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |
| Resposta | Igual à base para texto, `thinking`, `tool_use`. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |
| Uso | `message_start.usage` sempre 0; contagens reais só no único `message_delta`. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |
| Stream | Eventos da base; um `message_delta` por stream. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |
| Ferramentas | Ferramentas de cliente; resultados como na base. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |
| Raciocínio | `thinking` como na base; assinatura: não documentada. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |
| Erro | `{type:"error", error:{type, message}, request_id}`; tipos Anthropic incluindo `billing_error` (402); `x-request-id` UUID. Sem cabeçalhos `anthropic-ratelimit-*`. | doc + sonda | sonda 2026-12-07 (401 `authentication_error`) |
| Rotas | `POST /v1/messages/count_tokens` → 404; batches não existem. | doc anthropic-compatibility (2026-12-07) | não verificado em produção |

#### POST /inference/v1/responses (diferenças em relação a [OpenAI Responses](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = nome de recurso completo; `store` padrão true, `previous_response_id` (cache de armazenamento: pode sumir em ~1 h, 404 `Response not found` → reenviar histórico); `background: true` (status `queued`, polling por `GET /v1/responses/{id}`); `text.format` `json_schema`/`json_object`; `max_tool_calls`; `prompt_cache_key`. Rotas list/get/delete. Fire Pass não serve esta superfície. | doc response-api (2026-12-09), firepass (2026-12-09) | não verificado em produção |
| Resposta | Itens de saída da base; chamadas de servidor como itens `mcp_call` e `web_search_call`. | doc response-api (2026-12-09) | não verificado em produção |
| Uso | Não documentado além da base. | — | não verificado em produção |
| Stream | Vocabulário de eventos da base (`response.created`, `response.output_text.delta`, `response.reasoning_summary_text.*`, `response.web_search_call.*`, terminal `response.completed`). | doc response-api (2026-12-09) | não verificado em produção |
| Ferramentas | `function` do cliente mais ferramentas executadas no servidor: `mcp` (`server_url`), `sse`, `web_search`, `python`. Ferramentas `type: "namespace"` (Codex) são achatadas como `<namespace>__<tool>` e devolvidas como `{namespace, name}`; nomes colididos → rejeição; namespaces `multi_tool_use`, `functions`, `web`, `python` passam sem expansão. `defer_loading` sem efeito. Id das chamadas e paralelas: não documentado. | doc response-api (2026-12-09) | não verificado em produção |
| Raciocínio | `reasoning.effort`; itens `reasoning` com partes `summary_text`; `reasoning.summary` não configurável (sempre incluído). Conteúdo cifrado: não documentado. | doc response-api (2026-12-09) | não verificado em produção |
| Erro | Corpo de erro Fireworks (ver Chat Completions); 404 `Response not found` para id expirado. | doc response-api (2026-12-09) | não verificado em produção |

#### POST /inference/v1/systemone e /inference/v1/decisions (diferenças em relação a [System One](api-typesafe.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Igual ao System One; `/decisions` usa a forma OpenAI Decisions (`input`, `questions[]` com `predicate|choice|score`). Só texto (imagem → 400); `reasoning_effort` diferente de `none` → 400; até 256 perguntas, 208 opções por `choice`, corpo até 8 MiB. | doc post-systemone, post-decisions (2026-12-07) | não verificado em produção |
| Uso | `usage{input_tokens, cached_input_tokens, output_tokens:0}`. | doc post-systemone (2026-12-07) | não verificado em produção |
| Erro | Corpo de erro padrão Fireworks; 400 limite/campo, 413 corpo, 422 JSON/pergunta inválida, 429 com `Retry-After`, 502 retentável. | doc post-systemone (2026-12-07) | não verificado em produção |

## Como o Thinker implementa hoje

- Inferência: base `https://api.fireworks.ai/inference` (`packages/backend/src/routing/proxy/provider-endpoints.ts:247`), entrada `fireworks` com `openaiHeaders` (Bearer), path `/v1/chat/completions` (`openaiPath`, `:138`), formato `openai` (`:423-428`).
- Decisões: entrada em `DECISION_PROVIDER_ENDPOINTS` com base `https://api.fireworks.ai`, `/inference/v1/systemone` (formato `typesafe_systemone`) ou `/inference/v1/decisions` (`openai_decisions`), timeout 5 s (`provider-endpoints.ts:927-935`). Capacidade nativa em `packages/shared/src/decision-capabilities.ts:180-188`; perfil local com 256 perguntas, 208 opções, só texto (`packages/backend/src/routing/decisions/local-decision-profiles.ts:206-219`), igual à doc. Preço semente do Rune: entrada $0.042, saída 0, sem `cacheRead` (`packages/backend/src/model-prices/provider-price-seeds.ts:140-141`).
- Id do modelo preservado com barras (`packages/backend/src/routing/proxy/model-prefix.ts:26-32`).
- Envia `prompt_cache_key` com hash do `providerCacheKey` (`packages/backend/src/routing/proxy/provider-client.ts:1108-1110`, helper `:325`).
- `thinking` do Anthropic vira `reasoning_effort: none` só quando `disabled` e o modelo raciocina; o campo `thinking` é removido (`provider-client.ts:351-380`). Fireworks aceitaria `thinking` nativo.
- Descoberta: `GET https://api.fireworks.ai/v1/accounts/fireworks/models?filter=supports_serverless=true&pageSize=200[&pageToken]`, até 20 páginas, com Bearer (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:93-96,2208-2274`); parser lê `name`, `displayName`, `contextLength`, `supportsServerless`, `supportsTools` (`:735-751`); ignora `supportsImageInput` e `deprecationDate`; regex de não-chat (`:524-525`). Não lista routers (`accounts/fireworks/routers/...`).
- Chave: prefixo `fw_` (`packages/shared/src/providers.ts:211`), mínimo 20 caracteres, sem `legacyKeyPrefixes`; o dashboard recusa outro prefixo (`packages/frontend/src/services/provider-utils.ts:19-27`), logo chaves Fire Pass `fpk_` não entram; URL de criação `packages/frontend/src/services/provider-api-key-urls.ts:10`; URL base editável `apiKeyBasic` (`packages/shared/src/provider-urls.ts:289`).
- Preços via models.dev slug `fireworks-ai` (`packages/backend/src/database/models-dev-sync.service.ts:36`); normalizador remove `accounts/fireworks/models/` (`packages/backend/src/model-prices/model-name-normalizer.ts:48`), mas não `accounts/fireworks/routers/`.
- Cotas e erros (genéricos, nada específico do Fireworks):
  - `recordRateLimitCooldown` olha só 4xx: 429 → cooldown por `Retry-After` (padrão 15 s, máx 5 min); 402 ou corpo que casa `QUOTA_EXHAUSTED_RE` → cooldown de cota (padrão 1 h, máx 24 h) (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:205-213,1063-1100`; regex em `packages/backend/src/routing/proxy/quota-reset.ts:23-24`, `parseQuotaSignal` `:117`). 412 (conta suspensa) não entra em cooldown.
  - 401 marca a credencial como rejeitada (`proxy-fallback.service.ts:716-718`).
  - Playground repassa cabeçalhos `x-ratelimit-*` ao navegador (`packages/backend/src/playground/playground-response-headers.ts:18`); o proxy não os guarda nem mostra.
  - Limites locais de tokens/custo por regra (`packages/backend/src/notifications/services/limit-check.service.ts`), sem leitura de saldo do provedor.
- Erros de cota: regra `fireworksRule` trata 412 como `fireworks_suspended`, escopo da conexão (`packages/backend/src/routing/proxy/quota-reset.ts:570-573`, registro `:725`), desde v0.48.5.
- Consulta de cota (`packages/backend/src/quota/poll/documented-adapters.ts:515-560`, desde v0.50.0): `GET /v1/accounts` (primeira conta) → `GET /v1/accounts/{id}` (`suspendState` fora de `UNSUSPENDED`/vazio = indisponível) → `/quotas` (`monthly-spend-usd`: `usage/value` em %). Intervalo mínimo 5 min. Não lê `billing/summary` nem `ratelimitTier`.
- Cabeçalhos `X-Ratelimit-Limit-Tokens-*` caem no leitor genérico `x-ratelimit-*` (`packages/backend/src/quota/quota-header-reader.ts:286-330`), por modelo, como janelas só com limite (sem restante); rótulo genérico "Tokens per minute (tokens prompt)".
- Não usa Messages, Responses, `service_tier`, routers, nem `billing/summary`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-prices/model-name-normalizer.ts`
- `packages/backend/src/notifications/services/limit-check.service.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/services/provider-utils.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- Consulta de cota segue [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md): sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | Fireworks aceita `x-session-affinity` e `prompt_cache_isolation_key`; o Thinker só envia `prompt_cache_key` (suficiente segundo a doc). Avaliar o cabeçalho só se a taxa de cache for baixa. | providers | — | aberta |
| G2 | oportunidade | Descoberta ignora `supportsImageInput` (`provider-model-fetcher.service.ts:735-751`); mapear para a capacidade de visão. | providers | — | aberta |
| G3 | degradação (baixa) | `thinking: disabled` vira `reasoning_effort: none`, que modelos só-thinking rejeitam (400). GPT-OSS saiu do serverless; impacto restante não confirmado. Depende de teste com chave real. Alternativa: repassar `thinking` nativo, que o Fireworks aceita. | providers | — | aberta |
| G4 | informativa | Aposentadorias serverless de 2026-11-07. | providers | — | descartada (concluída em 2026-11-07; sem ação de código) |
| G5 | oportunidade | Routers (`accounts/fireworks/routers/...`: `auto`, `-latest`, Ultra-fast, Fast, `-us`, Flex, `kimi-fast-latest` do Fire Pass) não aparecem em `/v1/accounts/fireworks/models`, então não são descobertos nem têm preço (normalizador só remove `.../models/`). Opções: `GET /v1/accounts/fireworks/routers` (documentado, acesso com chave de cliente não confirmado), endpoint não documentado `GET /v1/serverless/models` (linhas por modo com `usage_identifier`, `aliases` e preços SKU), ou lista estática dos ids da doc serverless-modes. | providers | — | aberta |
| G6 | degradação | 412 (conta suspensa: créditos zerados, limite mensal, pagamento) não entra em cooldown; cada requisição tenta o Fireworks de novo antes do fallback. Tratar 412 do Fireworks como o 402 (cooldown de cota de 1 h). | backend-dev | [#662](https://github.com/patrickbrandao/thinker/issues/662) | resolvida em v0.48.5 (`e6e5667a`, `fireworksRule`) |
| G7 | oportunidade | Monitorar a conta com a mesma chave: `GET /v1/accounts` (slug), `GET /v1/accounts/{id}` (`suspendState`, `ratelimitTier`), `GET /v1/accounts/{id}/quotas` (`monthly-spend-usd`: uso e limite), `billing/summary` (gasto do mês); guardar `X-Ratelimit-Limit-Tokens-*` por modelo. Saldo em moeda não existe na API. | backend-dev, frontend-dev | — (rodada de cotas: sem issue) | resolvida em v0.50.0 (`8f032632`: conta e `monthly-spend-usd`) e v0.49.0 (`536d6ffa`: cabeçalhos por modelo); `billing/summary` não lido, fica como melhoria menor |
| G8 | oportunidade | `deprecationDate` da listagem não é lido; poderia avisar ou esconder modelos com saída marcada do serverless. | providers | — | aberta |
| G9 | oportunidade | Semente do Rune sem `cacheRead` ($0.0084/1M, 20% da entrada); hoje o cache é estimado em 25% ($0.0105). | providers | — | aberta |
| G10 | degradação (baixa) | Fire Pass usa chave `fpk_` (só routers do passe, hoje `kimi-fast-latest`, preço 0 enquanto ativo); o Thinker exige `fw_` (`packages/shared/src/providers.ts:211`, `packages/frontend/src/services/provider-utils.ts:19-27`), então a chave não pode ser cadastrada. Aceitar `fpk_` como prefixo alternativo, oferecer o router como modelo manual com preço 0 e pular polling de cota para `fpk_`. Fire Pass está fechado a novas assinaturas. | frontend-dev, providers | [#695](https://github.com/patrickbrandao/thinker/issues/695) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs oficiais, changelog ago-nov 2026). Contrato e lacunas preenchidos; nenhuma issue aberta.
- 2026-12-07: revisão completa + rodada de cotas. Modos Spot/Flex/Ultra-fast e routers, tetos de TPM novos, Rune/System One, endpoints de conta, cotas e billing, Nexus CLI v0.12.7 (mapa em `fontes/nexus-cli.md`), `### Formato na rede` com sondas. G4 descartada; novas G5-G9; issue #662 (G6).
- 2026-12-09: revisão periódica (corte 2026-12-07). Changelog sem mudanças de API/modelos (só upload de modelos, 12-02). Novo: Fire Pass (`fpk_`) → G10 (#695); List Routers documentado como opção para G5; ids de router por modo; Responses em `### Formato na rede`; sonda da listagem de modelos. G6 resolvida (v0.48.5), G7 resolvida (v0.49.0/v0.50.0).
