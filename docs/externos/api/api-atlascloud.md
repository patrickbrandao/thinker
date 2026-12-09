---
id: api-atlascloud
categoria: api
entidade: Atlas Cloud
agente: api-atlascloud
thinker_ids: [atlascloud]
revisado_em: 2026-12-09
versao_observada: docs atlascloud.ai 2026-12-09 (changelog até 2026-08) + atlascloud-mcp 2.11.7
---

# Atlas Cloud (acesso por API)

Especificação mantida pelo agente `api-atlascloud` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

Agregador pré-pago (USD) com chave `apikey-...` que serve modelos abertos (DeepSeek, Qwen, GLM, Kimi, MiniMax) e fechados (Claude, GPT, Gemini, Grok) pelos protocolos OpenAI (Chat Completions, Completions, Responses, Images), Anthropic Messages e Gemini. Base OpenAI: `https://api.atlascloud.ai/v1`. Desde a última revisão, `GET /v1/models` **exige chave** (401 sem credencial, sonda 2026-12-07). Saldo é consultável sem inferência por `GET /public/v1/balance` com a mesma chave de modelo. O Coding Plan (assinatura com teto semanal que zera segunda 00:00 UTC) usa chave própria e cota separada, sem endpoint documentado de consulta. As respostas de inferência não trazem cabeçalhos de limite.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice da doc para LLMs | <https://www.atlascloud.ai/docs/llms.txt> | 2026-12-09 |
| Docs (protocolos LLM) | <https://www.atlascloud.ai/docs/llm-protocols.md> | 2026-12-09 (sem mudança relevante) |
| Docs (chaves, erros, cobrança) | `/docs/api-keys.md`, `/docs/errors.md`, `/docs/billing.md`, `/docs/billing/credits.md`, `/docs/billing/model-billing.md` | 2026-12-07 |
| Billing Public API (OpenAPI embutido na página) | <https://www.atlascloud.ai/docs/public-api.md>, <https://www.atlascloud.ai/docs/public-api/balance.md>, `/docs/public-api/model-usage.md` | 2026-12-09 |
| Management API keys | <https://www.atlascloud.ai/docs/management-api-keys.md> | 2026-12-07 |
| Coding Plan | <https://www.atlascloud.ai/docs/coding-plan/quick-start.md>, `/docs/coding-plan/api.md`, <https://www.atlascloud.ai/coding-plan> | 2026-12-09 |
| Changelog | <https://www.atlascloud.ai/docs/changelog.md> | 2026-12-09 (última entrada ainda 2026-08) |
| Catálogo de modelos | <https://api.atlascloud.ai/v1/models> (com chave) | sonda 2026-12-09 (401 sem chave, igual) |
| Catálogo do console (não documentado) | <https://console.atlascloud.ai/api/v1/models> | sonda 2026-12-07 (657 entradas, 131 com `openai.chat.completions`) |
| MCP server oficial (npm, JS compilado) | `atlascloud-mcp@2.11.7` (`dist/services/api-client.js`, `dist/services/billing-account.js`, `dist/services/protocols.js`, `dist/utils/error-handler.js`); repo <https://github.com/AtlasCloudAI/mcp-server> só tem README | 2.11.7 (npm 2026-12-09; série 2.x desde 2026-12-01) |
| CLI oficial (mídia, binário) | <https://github.com/AtlasCloudAI/cli> | v0.1.55 (`54070a26`), sem fonte |
| Repositórios oficiais | <https://github.com/AtlasCloudAI> (atividade recente só em `cli` e repositórios `awesome-*-prompts` de mídia) | 2026-12-09 |

Mapa de código-fonte: sem agente próprio de inferência/código. O CLI e o MCP server são ferramentas de geração de mídia; o MCP só foi lido como pista (strings âncora abaixo).

## Contrato

### Endpoints e protocolos

- Base OpenAI: `https://api.atlascloud.ai/v1` (o `/v1` é obrigatório). SDKs Anthropic e Gemini usam a raiz `https://api.atlascloud.ai`. Mídia em `https://api.atlascloud.ai/api/v1`; Billing Public API em `https://api.atlascloud.ai/public/v1`. Um host só; sem regiões documentadas. Fonte: `llm-protocols.md`, `public-api.md` (2026-12-07).
- Autenticação: `Authorization: Bearer <chave>` (vale para tudo); `x-api-key` (desde 2026-02); `x-goog-api-key` e `?key=` só no Gemini. Respostas 401 trazem `www-authenticate: Bearer resource_metadata="https://api.atlascloud.ai/.well-known/oauth-protected-resource", scope="tasks:read"` (sondas 2026-12-07 e 2026-12-09). O MCP oficial 2.x usa tokens OAuth com escopos `tasks:read` e `billing:read` (`atlascloud-mcp@2.11.7 dist/services/billing-account.js`); fluxo sem doc pública, irrelevante para uma chave `apikey-` (não confirmado).
- Tipos de chave: modelo `apikey-...` (inferência, `/public/v1/balance|model-usage|model-costs`, `/tasks`); gestão `mgmt-...` (só Team Owner; projetos, orçamentos, allowance e uso por chave); id público `ak_...` (não autentica). Chaves têm escopo (2026-04); chave do Coding Plan é separada e dá 403 em modelo fora do plano. Chave mostrada uma vez só (2026-08).

| Protocolo | Caminho |
|---|---|
| OpenAI Chat Completions (padrão, maior cobertura) | `POST /v1/chat/completions` |
| OpenAI Completions (poucos modelos) | `POST /v1/completions` |
| OpenAI Responses | `POST /v1/responses` |
| OpenAI Images (poucos modelos) | `POST /v1/images/generations`, `/v1/images/edits` (multipart) |
| Anthropic Messages | `POST /v1/messages` |
| Gemini | `POST /v1beta/models/{m}:generateContent` e `:streamGenerateContent?alt=sse` (rejeita ids com `nano`, `banana`, `omni`) |

- Não existem: `/v1/embeddings`, `/v1/rerank`, `/v1/audio/*`, `/v1/messages/count_tokens`.
- Reescritas do gateway: insere o system "You are a helpful assistant." quando falta (Chat, Messages, Responses); troca `max_completion_tokens` por `max_tokens`; normaliza `enable_thinking`, `thinking.type` e `reasoning_effort:"none"`; força `stream_options.include_usage`; envia comentários SSE `:` de keep-alive; corpo acima de 50 MB dá 413. Fonte: `llm-protocols.md` "Gateway behavior" (2026-12-07).
- Cabeçalhos opcionais do pedido: retenção de dados por requisição (dois cabeçalhos, `data-retention.md`); `X-Source-From` é a etiqueta de origem usada pelos clientes oficiais (`atlascloud-mcp@2.11.7 dist/services/api-client.js`, valor `atlas-mcp`); sem efeito documentado em cobrança.

### Modelos

- `GET /v1/models` **exige chave** desde algum momento após 2026-11-12: sem credencial devolve `401 {"code":401,"msg":"invalid token"}` (sonda 2026-12-07). Com chave, o envelope documentado na revisão anterior era `{"code":200,"msg":"succeed","data":[...]}` (não reverificado; precisa de captura).
- Campos por modelo (revisão 2026-11-12): `id`, `name`, `context_length`, `max_output_length`, `quantization`, `input_modalities`, `output_modalities`, `pricing`, e em parte `supported_features` (`tools`, `reasoning`, `json_mode`, `structured_outputs`; ausente nos modelos Anthropic, OpenAI, Google e xAI), `supported_sampling_parameters`, `is_ready`.
- A doc manda ler `supported_apis` (lista ordenada; o primeiro é o recomendado). O catálogo do console chama o campo `supported_protocols` (`openai.chat.completions` 131, `gemini.generate` 19, `openai.images` 1; nenhum declara `claude.messages`, logo `/v1/messages` é tradução). O MCP oficial usa `supported_protocols` (`atlascloud-mcp@2.11.7 dist/services/protocols.js`, `resolveChatProtocol`).
- Ids `vendor/modelo`, em geral minúsculos; o id vai inteiro, com a barra.

### Capacidades

- Ferramentas: `tools`, `tool_choice`, `parallel_tool_calls` repassados nos modelos com `tools`.
- Multimodal: `image_url`, `video_url` (extensão Atlas), `input_audio` (só Base64).
- Saída estruturada: `response_format` `json_object` e `json_schema` (modelos com `json_mode`/`structured_outputs`).
- Raciocínio: `reasoning_effort` aceito e normalizado. Campo do texto de raciocínio na resposta Chat não documentado (não confirmado).
- Cache de prompt: cobrado com taxa de entrada em cache; ativação em Chat não documentada; `cache_control` ignorado em `/v1/messages` quando traduzido.

### Streaming e uso

- `stream_options.include_usage` forçado; chunk final traz usage. Chat termina com `data: [DONE]`.
- Erro depois que o stream abriu chega como evento dentro do HTTP 200 (`errors.md`).
- Usage documentado: só `prompt_tokens`, `completion_tokens`, `total_tokens`; o schema OpenAPI de `createChatCompletion` não traz `*_details` (2026-12-07). O MCP oficial lê só esses três (`dist/services/protocols.js`).

### Preços

- USD, pay-as-you-go, por milhão de tokens (entrada, entrada em cache, saída); cobrado pelo `usage`; falhas não são cobradas (`billing.md`). Preço de pico/fora de pico em alguns modelos (2026-07). Desconto aparece como preço de lista e efetivo (2026-02).
- `/v1/models`: strings por token em `pricing.prompt`, `completion`, `input_cache_read`, `image`, `request`; `pricing.overrides[{…, min_context: 200000}]` para contexto longo (revisão 2026-11-12).
- Console: `price.actual` e `price.origin` por milhão (`input_price`, `output_price`, `cache_price`) com `discount` (sonda 2026-12-07); antes também `cache_creation_price`.

### Limites e erros

| HTTP | Significado | Classe |
|---|---|---|
| 400 | requisição malformada | não retentar |
| 401 | chave ausente, desconhecida ou expirada; caminho errado também dá 401 | chave ruim |
| 402 | saldo insuficiente **ou** allowance do Coding Plan esgotada | cota/saldo |
| 403 | sem permissão; chave do Coding Plan em modelo fora do plano | não retentar |
| 404 | modelo inexistente ou indisponível para a conta | modelo |
| 413 | corpo acima de 50 MB | reduzir |
| 429 | limite de taxa por conta e por modelo | retentar com espera |
| 451 | bloqueado na região | não retentar |
| 500, 503, 504 | erro do servidor | retentar |

- Inferência e mídia **não** enviam `X-RateLimit-*` nem `Retry-After`; toda resposta tem `X-Request-ID` (`errors.md`, sonda 2026-12-07).
- Corpo de erro da inferência: `{"code":<http>,"msg":"...","request_id":"...","data":null}` (doc); a sonda 401 veio só `{"code":401,"msg":"invalid token"}`.
- Valores de RPM/TPM não publicados; aumento por contato.

### Cotas, créditos e saldo

**Modelo de cobrança.**

- Conta pré-paga em USD. Saldo = caixa (top-ups, expira em 365 dias) + bônus (promoções, podem expirar antes) + créditos de assinatura; débito na ordem assinatura → caixa → bônus. Saldo zero dá `402` imediato; contas enterprise com linha de crédito seguem em overdraft (2026-04). Fonte: `billing/credits.md` (2026-12-07).
- Allowance por chave: um Team Owner pode dar a uma chave de modelo um teto de gasto ilimitado, fixo ou periódico (`PUT /public/v1/api-keys/{ak_id}/allowance`, só chave `mgmt-`). Projetos têm orçamento (`PUT /projects/{id}/budget`). O erro ao estourar allowance ou orçamento não está documentado (provavelmente 402, não confirmado).
- **Coding Plan** (desde 2026-05): chave dedicada, cota em "pontos" separada do saldo. `pontos = input × mult_in + output × mult_out` (e multiplicadores de cache write/read em alguns modelos). Mensal: teto mensal + teto semanal que zera **segunda 00:00 UTC**, sem acumular; Packs pay-as-you-go: 90 dias, sem teto semanal, consumidos depois do semanal. Tiers (<https://www.atlascloud.ai/coding-plan>, 2026-12-07): Starter US$ 10 (16,5 M pts/semana), Lite 20 (33 M), Plus 50 (82,5 M), Max 100 (165 M), Ultra 200 (330 M), Enterprise 500 (825 M); teto mensal por tier não publicado. Packs: US$ 99/280 M, 299/850 M, 599/1.700 M pontos.
- Limites de taxa: por conta e por modelo, valores não publicados. Sem tier gratuito.

**Endpoints de consulta** (base `https://api.atlascloud.ai/public/v1`, documentados, schema OpenAPI na página da doc):

| Endpoint | Credencial | Resposta |
|---|---|---|
| `GET /balance` | a mesma chave de modelo `apikey-` (Bearer); exige permissão "account balance read" (dono da conta pessoal; em Team, papel Account Admin ou Finance), senão 403 | `{object:"balance", scope:"account", account:{id,name,type}, available, cash, bonus, subscription_bonus, frozen, credit_grant:{status, granted, used, remaining_overdraft, overdrawn}, request_id}`; cada valor é `Money {value:"125.500000", currency:"usd"}` (string com 6 casas) |
| `GET /model-usage` | chave de modelo; `scope=self` (padrão) ou `account` (permissão extra); sem `group_by[]` devolve totais diários | buckets diários `{date, start_at, end_at, covered_until, partial, results[{model_type, model, source, api_key, usage}]}`, `has_more`, `next_page`; `start_date`/`end_date` obrigatórios (≤ 180 dias), `timezone` IANA (padrão UTC) |
| `GET /model-costs` | idem | igual, com `amount: Money` por resultado |
| `GET /api-keys/{ak_id}/usage`, `GET /projects/{id}/usage` | só `mgmt-` | contagem de requisições e custo liquidado |
| `GET /account` (não documentado) | token com `tasks:read` | `{account:{id,name,type}, user?:{name,email}}`; usado pelo MCP 2.x só para nomear a conta (`atlascloud-mcp@2.11.7 dist/services/billing-account.js`); não serve para cota (não confirmado) |

- Chamadas não são inferência nem cobradas (nenhuma menção a custo). Erros no envelope OpenAI `{error:{type,code,message,param}, request_id}`; `429 rate_limit_error` com `Retry-After` em segundos (o único lugar com esse cabeçalho). Frequência: não publicada; o MCP oficial chama sob demanda, com timeout de 3 s e sem retentativa, e trunca `available` para centavos ao exibir (`atlascloud-mcp@2.11.7 dist/services/billing-account.js`). Algo como 1 chamada a cada 5 a 15 min por conexão é conservador.
- **Coding Plan**: nenhum endpoint documentado devolve pontos restantes nem o teto semanal (reconferido 2026-12-09; a chave do plano usa a mesma base `https://api.atlascloud.ai/v1`, `coding-plan/api.md`). Não está claro se `subscription_bonus` do `/balance` reflete o Coding Plan (a doc diz que a cota do plano é separada do saldo; não confirmado). O console mostra o uso, sem API pública.

**Cabeçalhos da inferência.** Nenhum de cota ou limite (`errors.md`: sem `X-RateLimit-*` nem `Retry-After`). Só `x-request-id` e cabeçalhos de infraestrutura (`req-cost-time`, `req-arrive-time`, `resp-start-time`, `x-envoy-upstream-service-time`; sonda 2026-12-07, sem semântica documentada).

**Erros de cota e saldo.**

- `402` = saldo insuficiente **ou** allowance do Coding Plan esgotada; corpo `{code:402, msg:"...", request_id, data:null}`; o texto de `msg` que distingue os dois casos não está documentado (precisa de captura). Não retentar; volta logo depois do top-up.
- `429` = rate limit comum, sem `Retry-After`; backoff exponencial pelo cliente.
- Nenhum erro traz horário de reset. Para o teto semanal do Coding Plan, o reset é deduzível: próxima segunda 00:00 UTC (doc), ou o fim do período de 30 dias para o teto mensal (data só no console).

**Fontes de terceiros.** Nenhum leitor de cota de terceiros encontrado para Atlas Cloud (busca 2026-12-07). O MCP oficial é a única referência de uso do `/balance` e trata `402` (ou "insufficient"/"balance" na mensagem) como saldo insuficiente (`atlascloud-mcp@2.11.7 dist/utils/error-handler.js`).

**Recomendação para o Thinker.**

- Saldo (conta pay-as-you-go): polling de `GET /public/v1/balance` com a chave já guardada, mostrando `available` (e `frozen`, `credit_grant.remaining_overdraft` se houver) em USD. Baixo risco: endpoint documentado, sem custo, mesma credencial. Tratar 403 como "chave sem permissão de leitura de saldo" (membro comum de Team) e esconder o painel, sem marcar a chave como inválida. Respeitar `Retry-After` no 429.
- Coding Plan: nada consultável. Monitorar só por contagem local de pontos (tokens × multiplicadores do plano, que mudam e não vêm por API) ou por inferência a partir do `402`. No `402` de chave do plano, o cooldown poderia ir até a próxima segunda 00:00 UTC em vez de 1 h, mas sem distinguir no corpo "plano" de "saldo" isso só é seguro se o Thinker souber que a conexão é Coding Plan (hoje não sabe).
- Rate limit: passivo, só pelo `429`; não há cabeçalhos para ler.

**O que o Thinker já faz.** Consulta `GET /public/v1/balance` (`packages/backend/src/quota/poll/documented-adapters.ts:349-380`): lê `available` (total), `cash`, `bonus`, `subscription_bonus` (como `included`) e `credit_grant.remaining_overdraft`; status diferente de 200 vira falha da consulta (403 não invalida a chave). `402` é classificado por `parseQuotaSignal` (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:1117-1135`) com escopo de conta (`BALANCE_ACCOUNT_SCOPE`, `packages/backend/src/routing/proxy/quota-reset.ts:737`) e cooldown padrão de 1 h (`QUOTA_COOLDOWN_DEFAULT_MS`, `proxy-fallback.service.ts:213`), sem hora de reset (a Atlas não manda). `429` sem `Retry-After` dá cooldown padrão de 15 s (`proxy-fallback.service.ts:205`, `:1095`). Uso por provedor no dashboard é contagem local (`packages/backend/src/analytics/controllers/provider-usage.controller.ts:18`).

### Formato na rede

Só Chat Completions é usado pelo Thinker; os outros protocolos vêm resumidos. Base canônica: [OpenAI Chat Completions](api-openai.md#formato-na-rede), [Anthropic Messages](api-anthropic.md#formato-na-rede), [Gemini](api-gemini.md#formato-na-rede).

#### `POST /v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` com id `vendor/modelo` inteiro; parte extra `{type:"video_url", video_url:{url}}`; `input_audio` só Base64; `max_completion_tokens` reescrito para `max_tokens`; sem system, o gateway insere "You are a helpful assistant."; amostragem por modelo (`supported_sampling_parameters`) | doc <https://www.atlascloud.ai/docs/llm-protocols.md> (2026-12-07) | não verificado em produção |
| Resposta | sem diferença documentada; campo do texto de raciocínio (`reasoning_content` ou outro) não documentado | doc `llm-protocols.md` (2026-12-07) | não verificado em produção |
| Uso | só `prompt_tokens`, `completion_tokens`, `total_tokens` documentados; nomes de cache e raciocínio desconhecidos | doc `createChatCompletion` (2026-12-07); `atlascloud-mcp@2.11.7 dist/services/protocols.js` | não verificado em produção |
| Stream | `data:`-only SSE + `data: [DONE]`; usage no último chunk sempre (`include_usage` forçado); comentários `:` de keep-alive; erro após 200 chega como evento no stream (forma não documentada) | doc `llm-protocols.md`, `errors.md` (2026-12-07) | não verificado em produção |
| Ferramentas | `tools`, `tool_choice`, `parallel_tool_calls` repassados em modelos com `tools`; formato de id e chamadas paralelas não documentados | doc `llm-protocols.md` (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_effort`, `enable_thinking`, `thinking.type` aceitos e normalizados | doc `llm-protocols.md` (2026-12-07) | não verificado em produção |
| Erro | corpo `{code:<http>, msg, request_id, data:null}`, não o `{error:{…}}` OpenAI; `x-request-id` em toda resposta; sem `Retry-After`/`X-RateLimit-*`; 401 também por caminho errado; 401 traz `www-authenticate: Bearer resource_metadata=…, scope="tasks:read"` | doc `errors.md` (2026-12-09) | sonda 2026-12-07: POST sem chave → `401`, `{"code":401,"msg":"invalid token"}` (sem `request_id` no corpo), cabeçalhos `x-request-id`, `www-authenticate` |

#### `GET /v1/models` (fora de protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Bearer obrigatório | — | sonda 2026-12-09: GET sem chave → `401 {"code":401,"msg":"invalid token"}`, cabeçalhos `x-request-id`, `www-authenticate` (igual a 2026-12-07) |
| Resposta | `{code:200, msg:"succeed", data:[{id, name, context_length, max_output_length, input_modalities, output_modalities, pricing{prompt, completion, input_cache_read, overrides[]}, supported_features?, …}]}` | revisão 2026-11-12 (então público) | não verificado em produção (com chave) |

#### `POST /v1/messages` (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `stop_sequences` cortado em 4; `tool_choice:"any"` vira `required`; `cache_control` ignorado quando traduzido (nenhum modelo declara `claude.messages` no console); system padrão inserido | doc `llm-protocols.md` (2026-12-07) | não verificado em produção |
| Stream | sem `[DONE]` | doc `llm-protocols.md` (2026-11-12) | não verificado em produção |
| Erro | mesmo corpo `{code, msg, …}` | doc `errors.md` | não verificado em produção |

#### `POST /v1/responses` (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | ignorados em silêncio: `previous_response_id`, `store`, `include`, `background`, `conversation`, `prompt`, `truncation`, `max_tool_calls`, `top_logprobs`, `reasoning.summary`; `metadata` ecoado e não repassado | doc `llm-protocols.md` (2026-12-07) | não verificado em produção |

#### `POST /v1beta/models/{m}:generateContent` (diferenças em relação a Gemini)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | só modelos que falam Gemini nativo; ids com `nano`, `banana`, `omni` rejeitados; chave por Bearer, `x-goog-api-key` ou `?key=` | doc `llm-protocols.md` (2026-12-07) | não verificado em produção |

## Como o Thinker implementa hoje

- Cadastro: `packages/shared/src/providers.ts:106` (id `atlascloud`, aliases `atlas-cloud` e `atlas cloud`, prefixo `apikey-`, mínimo 20 caracteres); URLs `apiKeyBasic` em `packages/shared/src/provider-urls.ts:283`; decisões nativas `unsupported` em `packages/shared/src/decision-capabilities.ts:386`.
- Proxy: `ATLAS_CLOUD_BASE = https://api.atlascloud.ai/v1` em `packages/backend/src/routing/proxy/provider-endpoints.ts:243`; endpoint em `:461` com formato `openai`, caminho `/chat/completions`, `openaiHeaders` (Bearer) e `openai_stream_options` (`:126`).
- O id do modelo vai com a barra (`packages/backend/src/routing/proxy/model-prefix.ts:36`); `reasoning_effort` repassado (`provider-client-converters.ts:143`); capacidade `stream` (`model-discovery/model-capabilities.ts:15`).
- Descoberta: `GET {base}/models` com Bearer (`provider-model-fetcher.service.ts:1528`, `bearerHeaders` em `:599`), `parseAtlasCloud` em `:1182`: descarta geradores de imagem pelo id e saídas não textuais; lê `context_length`, preços, `overrides[].min_context` como `longContextPricing`, `tools`/`reasoning` de `supported_features` e `input_modalities`. Como manda a chave, não é afetado pelo fim do acesso público.
- Cota e erros: `402` → cooldown de cota 1 h com escopo de conta; `429` → 15 s; consulta de saldo por `/public/v1/balance` (ver "Cotas, créditos e saldo").
- Dashboard: tile em `packages/frontend/src/services/providers.ts:289`, link da chave em `services/provider-api-key-urls.ts:3`.
- Testes: `packages/backend/src/model-discovery/provider-model-fetcher.aggregators.spec.ts`, `packages/backend/src/routing/proxy/__tests__/aggregator-endpoints.spec.ts`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/frontend/src/services/providers.ts`
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /public/v1/balance`: disponível, dinheiro, bônus e limite de crédito; 403 marca a consulta como indisponível. Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Nomes dos campos de cache e de raciocínio no usage do Chat Completions continuam não documentados (nem no OpenAPI de 2026-12-07); o Thinker lê os nomes OpenAI. Confirmar com captura. | `providers` | sem issue (precisa de captura) | aberta |
| G2 | oportunidade | Modelos Anthropic/OpenAI/Google/xAI sem `supported_features`, então `capabilityCode`/`capabilityReasoning` ficam `false` até o models.dev completar. Inferir pelo vendor ou ler `supported_protocols`/`supported_features` do catálogo do console. | `providers` | sem issue | aberta |
| G3 | oportunidade | Preço de escrita de cache e preço por horário não são lidos (só no console e no changelog). | `providers` | sem issue | aberta |
| G4 | oportunidade | Rota `POST /v1/messages` não usada; como nenhum modelo declara `claude.messages`, ela é tradução e ignora `cache_control`, então o ganho é pequeno. | `providers` | sem issue | aberta |
| G5 | oportunidade | `GET /public/v1/balance` devolve saldo em USD com a mesma chave `apikey-`; o Thinker não consulta saldo. Mostrar `available` por conexão (403 = chave sem permissão, não inválida). | `backend-dev` + `frontend-dev` | sem issue (rodada de cotas) | resolvida em 8f032632 (#670) |
| G6 | oportunidade | Chave do Coding Plan: `402` ao fim do teto semanal, que só volta segunda 00:00 UTC; o Thinker esfria 1 h e tenta de novo a cada hora. Com o tipo de chave conhecido (ou o `msg` do 402 capturado), esfriar até o reset. Continua após e6e5667a: o 402 agora tem escopo de conta, mas ainda sem reset. | `backend-dev` | sem issue (depende de captura do 402 do plano) | aberta |

## Histórico

- 2026-11-12: primeira revisão completa (docs e catálogo ao vivo) junto com o cadastro do provedor (issue #132). Registradas G1 a G4.
- 2026-12-07: rodada de cotas. `GET /v1/models` passou a exigir chave (sonda); novos protocolos OpenAI Images; Billing Public API (`/public/v1/balance`, `model-usage`, `model-costs`) e Management API keys documentadas; Coding Plan (teto semanal, reset segunda 00:00 UTC, tiers). Seção "Cotas, créditos e saldo" e "Formato na rede" (doc+sonda) escritas. Registradas G5 e G6.
- 2026-12-09: revisão periódica. Docs e changelog sem mudança relevante (última entrada 2026-08); sonda de `/v1/models` igual. `atlascloud-mcp` saltou para 2.11.7 (OAuth com escopos `tasks:read`/`billing:read`, `GET /public/v1/account` não documentado). G5 resolvida pela consulta de saldo (#670); G6 segue aberta.
