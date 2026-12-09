---
id: api-edenai
categoria: api
entidade: Eden AI
agente: api-edenai
thinker_ids: [edenai]
revisado_em: 2026-12-09
versao_observada: docs edenai.co/docs (v3) 2026-12-09 + OpenAPI v3 3.0.0 + catálogo ao vivo api.edenai.run/v3/models 2026-12-09
---

# Eden AI (acesso por API)

Especificação mantida pelo agente `api-edenai` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

Gateway francês (UE) que revende mais de mil modelos de vários fornecedores com uma chave só. A API v3 é compatível com OpenAI em `https://api.edenai.run/v3` (Chat Completions e Responses) e aceita Anthropic Messages em `/v3/v1/messages`. Há um host UE (`https://api.eu.edenai.run`). O catálogo `GET /v3/models` é público e, **desde a revisão de 2026-12-07, devolve por padrão a visão agrupada** (um nome roteável sem fornecedor por modelo, 554 entradas em 2026-12-09); a lista plana `fornecedor/modelo` (1.331) exige `?view=endpoints` ou o cabeçalho `x-edenai-view: endpoints`. Cobrança pré-paga em créditos USD; cada resposta traz `cost` em USD no nível superior. Saldo só é legível com uma **chave de gestão** (`mgmt-eden-…`), não com a chave de inferência.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs v3 (Mintlify) | <https://www.edenai.co/docs> (`/docs/llms.txt`, `/docs/llms-full.txt`) | 2026-12-09 |
| Chat Completions | <https://www.edenai.co/docs/v3/llms/chat-completions.md> | 2026-12-09 |
| Listagem de modelos | <https://www.edenai.co/docs/v3/llms/listing-models.md> | 2026-12-09 (visão agrupada por padrão; objeto `reasoning` por modelo) |
| Prompt caching | <https://www.edenai.co/docs/v3/llms/prompt-caching.md> | 2026-12-09 |
| Créditos e auto-refill | <https://www.edenai.co/docs/v3/general/buying-credits.md> | 2026-12-07 |
| Saldo via API | <https://www.edenai.co/docs/v3/general/credit-balance.md> | 2026-12-09 |
| Monitoramento de uso | <https://www.edenai.co/docs/v3/general/monitoring.md> | 2026-12-07 |
| Chaves com orçamento | <https://www.edenai.co/docs/v3/general/custom-api-keys.md> | 2026-12-07 |
| Guardrails (orçamento e limite por membro) | <https://www.edenai.co/docs/v3/organization/guardrails.md> | 2026-12-07 |
| Rate limits | <https://www.edenai.co/docs/v3/overview/rate-limits.md> | 2026-12-09 |
| Planos | <https://www.edenai.co/docs/v3/overview/plans-prices.md> | 2026-12-09 |
| OpenAPI inferência | <https://api.edenai.run/v3/docs/openapi.json> | 2026-12-09 (`info.version` 3.0.0, 48 rotas) |
| Server tools e web search | <https://www.edenai.co/docs/v3/llms/server-tools.md>, <https://www.edenai.co/docs/v3/llms/web-search.md> | 2026-12-09 (nova fonte) |
| Streaming | <https://www.edenai.co/docs/v3/llms/streaming.md> | 2026-12-09 |
| Rerank | <https://www.edenai.co/docs/v3/llms/rerank.md>, <https://www.edenai.co/docs/api-reference/rerank/create-rerank.md>, <https://api.edenai.run/v3/rerank/models> | 2026-12-09 (nova fonte) |
| OpenAPI gestão | <https://api.edenai.run/v2/info/splitted-schema/management_api/openapi.json> | 2026-12-07 |
| Catálogo público | <https://api.edenai.run/v3/models> | 2026-12-09 (554 agrupados; 1.331 com `view=endpoints`) |
| ~~`/docs/api-reference/cost-monitoring/my-credits`~~ | página v2 esvaziada; hoje só remete a `/v3/manage/billing/` | removida 2026-12-07 |

Agente próprio: nenhum (sem CLI ou extensão oficial com fonte pública; o Eden documenta apenas integrações com clientes de terceiros).

## Contrato

### Endpoints e protocolos

- Base OpenAI: `https://api.edenai.run/v3`; chat em `POST /v3/chat/completions`. Fonte: `chat-completions.md`, OpenAPI.
- Host UE: `https://api.eu.edenai.run`, mesma chave e formatos; só fornecedores aprovados para a UE, e o `/v3/models` de lá já vem filtrado. Fonte: `data-governance/eu-endpoint.md`.
- Autenticação: `Authorization: Bearer <chave>`.
- Tipos de chave (agora explícitos na doc): inferência `sk-eden-…` (`custom-api-keys.md`, campo `masked: "sk-eden-…8a90"`; detalhe do 401 cita "`sk-eden-...` key"); gestão `mgmt-eden-…` (só `/v3/manage/*`, escopos `manage:read`, `manage:write`, `manage:mint`). Tipo `sandbox_api_token` devolve respostas simuladas sem custo. Chave de inferência em `/v3/manage/*` → 401 (exceto `/v3/manage/routing-policies`).
- Protocolos: `POST /v3/chat/completions`; `POST /v3/responses` (+ `GET/DELETE /v3/responses/{id}`); `POST /v3/v1/messages` e `/v3/v1/messages/count_tokens` (Anthropic). Também embeddings, rerank, imagens, áudio, vídeo, batches e `POST /v3/alpha/decisions` (formato System One).
- `model` aceita: nome agrupado (`gpt-5.6-sol`, Eden escolhe o fornecedor), alias `~nome` (`~claude-sonnet-latest`), `fornecedor/modelo` (fixa o fornecedor), sufixo de região `@eu`/`@us`, e `policy/{nome}` (política de roteamento da conta). Fonte: `chat-completions.md`, `listing-models.md`, `routing-policies.md`.
- Cabeçalhos opcionais: `x-edenai-metadata: enabled` (bloco `edenai_metadata` com fornecedor, tentativas e status, região, `is_byok`, tags; também em stream); `X-EdenAI-Tags: k=v,...` (tags de uso).
- Fallback no corpo: `fallbacks: [...]`.
- Métricas públicas anônimas de latência e uptime em `/v3/observatory/models` (`model-leaderboard.md`); não utilizáveis pelo Thinker em tempo de execução (fora da exceção da ADR 0003).

### Modelos

- `GET /v3/models` é público ("the key is optional"); com chave, a visão agrupada acrescenta as `policy/*` da conta e modelos de implantações privadas.
- **Visão agrupada (padrão)**: entrada por nome roteável, com `id`, `owned_by` (laboratório autor), `mode`, `endpoint_count`, `endpoints[]`, `context_length` (maior entre endpoints), `max_input_tokens`, `max_output_tokens` (menor), `capabilities` (união), `pricing` (tabela do endpoint mais barato, nomeado em `pricing_endpoint`), `regions`, `alias_of`, e campos do modelo em si: `description`, `created`, `hugging_face_id`, `open_weights`, `knowledge_cutoff`, `reasoning` (`null` quando os endpoints divergem). Sem `list_pricing`/`discount` no nível superior. A chamada é cobrada pelo fornecedor que atendeu. Sonda 2026-12-09: 554 entradas, nenhuma com `/`, 18 com `~`.
- **Visão por endpoint** (`?view=endpoints` ou `x-edenai-view: endpoints`; `view` vence; valor desconhecido → 422): entrada por `fornecedor/modelo` com `model_name`, `owned_by` (vendedor), `capabilities`, `pricing`, `list_pricing`, `discount`, `discount_ends_at`, `regions`, `zero_data_retention`, `quantization`, `retirement_date`, `supported_parameters`, `alias_of`, `source`, `reasoning`. Sonda 2026-12-09: 1.331 entradas; 92 com `retirement_date`, 58 delas já vencidas e ainda listadas (ex.: modelos `mistral/*-latest` com data 2026-07-31); 810 com `supported_parameters` (ex.: `["temperature","top_p","max_tokens","stop","response_format"]`).
- `reasoning` por modelo/endpoint: `{mandatory, supported_efforts[], default_effort, supports_max_tokens}` (sonda 2026-12-09: 743 endpoints preenchidos; ex.: `glm-5.4` com `["low","high","max"]`, padrão `max`, obrigatório). Fonte: `listing-models.md` (2026-12-09).
- Filtros: `owned_by`, `capabilities`, `context`, `region`, `zero_data_retention`, `sort=price`, `q`.
- `capabilities`: `input_modalities`, `output_modalities`, `supports_reasoning`, `supports_function_calling`, `supports_tool_choice`, `supports_prompt_caching`, `supports_response_schema`, `supports_parallel_function_calling`, `supports_native_streaming` etc.; pode ser `null`.

### Capacidades

- Ferramentas: `tools`, `tool_choice` (`auto`, `required`, `none` ou nomeada).
- Server tools: `{"type":"edenai:web_search", "parameters":{...}}` em `tools` funciona em Chat, Responses e Messages, com qualquer modelo; o Eden executa a busca (ou usa a do fornecedor) e devolve só a resposta final, sem laço de ferramenta no cliente. Busca também por `web_search_options` (Chat), `web_search` tool (Responses) ou `web_search_20250305` (Messages). Quando o Eden executa, o stream só começa com a resposta inteira pronta. Cobrança por busca (`search_context_cost_per_query`/`web_search_cost_per_call`). Fonte: `server-tools.md`, `web-search.md` (2026-12-09).
- Raciocínio: `reasoning_effort`; `thinking: {type, budget_tokens}` só Claude (ignora `top_p`). Texto de raciocínio sai em `choices[].message.reasoning_content` (OpenAPI `ChatCompletionMessage`).
- Cache de prompt: automático em OpenAI/DeepSeek; em Claude via Chat o Eden insere `cache_control` efêmero de 5 min se o cliente não mandar; repassa `prompt_cache_key`/`prompt_cache_retention`; roteamento preso ao fornecedor do cache por 10 min (`routing.sticky: false` desliga).
- Cache de **resposta** (pedido idêntico devolve resultado anterior grátis) é ligado por padrão por projeto, mas a doc diz que é pouco útil para chat; o bloco `edenai_metadata` some quando a resposta vem desse cache. Fonte: `general/caching.md`.

### Streaming e uso

- SSE `data: {chunk}` terminando em `data: [DONE]`; `finish_reason` `stop`, `length`, `tool_calls`, `content_filter`, `function_call` (OpenAPI).
- Com `stream_options.include_usage: true`, o evento final de usage traz cache normalizado e `cost` antes do `[DONE]` (`prompt-caching.md`); posição exata do `cost` no chunk (não confirmado).
- Usage Chat: `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.{cached_tokens,cache_write_tokens}`, `completion_tokens_details.reasoning_tokens`. Responses: `input_tokens_details.cached_tokens`/`cache_write_tokens`. Messages: `cache_read_input_tokens`, `cache_creation_input_tokens`.
- Resposta não streaming: `cost` (USD, já com desconto, cache e fornecedor real) e `provider` no nível superior, fora de `usage` (exemplo em `prompt-caching.md`; o schema OpenAPI não declara esses campos).

### Preços

- USD por token com chaves do LiteLLM: `input_cost_per_token`, `output_cost_per_token`, `cache_read_input_token_cost`, `cache_creation_input_token_cost`, faixas `_above_200k_tokens`/`_above_272k_tokens`, variantes `_priority`, `_flex`, `_batches` (OpenAI, Anthropic, Mistral), `output_cost_per_reasoning_token`, `search_context_cost_per_query`.
- Faixas de contexto longo vistas no catálogo (sonda 2026-12-09, visão por endpoint): `_above_100k_tokens` (Claude Haiku 5.5 em Anthropic/Vertex/Bedrock/Databricks), `_above_128k_tokens` (Grok 4.x, Seed 2.0), `_above_200k_tokens` (22), `_above_272k_tokens` (101); 22 entradas com `tiered_pricing: [{range:[ini,fim], input_cost_per_token, output_cost_per_token}]` (Qwen). Escrita de cache longa: `cache_creation_input_token_cost_above_1hr`, `_above_12hr`. Também `input_dbu_cost_per_token` (Databricks), custos por token de áudio e imagem.
- Sem margem sobre o fornecedor; taxa de plataforma de 5,5% na compra de créditos (plano Self-serve). BYOK: tráfego precificado mas nunca cobrado pelo Eden.

### Limites e erros

| HTTP | Significado | Corpo | Classe |
|---|---|---|---|
| 400 | `Model(s) not found or inactive` | OpenAI | modelo |
| 401 | chave errada/revogada (`Invalid API key`), expirada (`Custom token has expired.`), outro formato (`Invalid token`) | `{"detail": ...}` | chave ruim |
| 402 | saldo da organização esgotado (abaixo de `-credit_overdraft_limit`), orçamento da chave zerado, orçamento de membro estourado, ou limite mensal pós-pago | `{"error":"Insufficient credits"}` (doc de créditos; outras variantes não documentadas) | saldo |
| 403 | sem cabeçalho de auth (`{"detail":"Not authenticated"}`, sonda), guardrail, `no_compliant_provider`, `stored_state_not_allowed` | `{"detail"}` ou OpenAI | não retentar |
| 422 | corpo inválido | FastAPI `{"detail":[...]}` | não retentar |
| 429 | limite de taxa da conta, do membro (guardrail) ou da chave; `Retry-After` indica a espera | `{"detail": ...}` | retentar com espera |
| 451 | `region_not_allowed` | OpenAI | não retentar |
| 5xx/502/504 | falha do fornecedor; contas do Eden no fornecedor com 401/402/403 viram 502 genérico | OpenAI | retentar/fallback |

- Limite padrão: 10 req/s por conta, compartilhado entre chaves (`rate-limits.md`); a página de planos ainda diz 7 req/s (15 sob pedido). Divergência na própria doc.
- Chaves em <https://app.edenai.run/settings/api-keys>.

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago em créditos USD (Stripe, PayPal, transferência; pagamento em USD ou EUR, saldo sempre em USD), com auto-refill opcional (limiar, valor, teto mensal). Pós-pago por fatura mensal só no plano Advanced, com teto mensal opcional. Sem janelas de plano nem tier gratuito; chaves sandbox são grátis e simuladas. Limites que bloqueiam:

| Limite | Onde se define | Reset | Erro |
|---|---|---|---|
| Saldo da organização | compra/auto-refill | não reseta | 402 |
| Orçamento da chave (`balance`, `active_balance`) | dashboard ou `/v3/manage/keys` | `balance_reset_period` `none`/`daily`/`weekly`/`monthly`, à meia-noite **Europe/Paris** (semanal na segunda, mensal no dia 1) | 402 (a chave "para de funcionar") |
| Orçamento de membro (guardrail) | guardrail em membro/papel/padrão | início do dia/semana/mês **UTC** | 402 (doc de batches e da integração Claude Desktop) |
| Rate limit | conta 10 req/s; guardrail `N/second\|minute\|hour\|day` | janela | 429 + `Retry-After` |
| Teto mensal pós-pago | contrato | próximo período | bloqueio (status não documentado) |

Fontes: `buying-credits.md`, `custom-api-keys.md`, `guardrails.md`, `rate-limits.md`, `batches.md` (2026-12-07).

**Endpoints de consulta.** Nenhum aceita a chave de inferência.

| Endpoint | Credencial | Resposta | Custo/frequência |
|---|---|---|---|
| `GET https://api.edenai.run/v3/manage/billing/` | chave de gestão `mgmt-eden-…` com `manage:read` | `billing_mode` (`prepaid`/`postpaid`), `currency` (moeda de pagamento, não do saldo), `balance` (USD, inclui cobranças não liquidadas, exclui reservas em curso; pode ser negativo), `postpaid_unbilled_usage`, `credit_overdraft_limit` (bloqueio em `balance <= -limite`), `auto_refill{enabled,threshold,amount,monthly_limit,credits_bought_this_month,status,last_failure}` | grátis; 60 req/min por chave de gestão (somado aos endpoints de uso); doc sugere no máximo 1/min |
| `GET /v3/manage/keys/` e `/v3/manage/keys/{id}/` | gestão, `manage:read` | por chave: `balance` restante (USD ou `null` sem teto), `active_balance`, `balance_reset_period`, `balance_reset_amount`, `expire_time`, `masked` (`sk-eden-…xxxx`) | idem; o id da chave não sai da chave de inferência, casar por `masked` |
| `GET /v3/manage/usage/` e `/v3/manage/keys/{id}/usage/` | gestão, `manage:read` | `usage[{token, data{<data>:{<feature>:{total_cost,details,cost_per_provider}}}}]`; `step` obrigatório (1 dia … 4 ano); cache de 60 s | idem |
| `GET /v3/manage/members/` | gestão | limites e guardrail do membro | idem |
| `GET https://api.edenai.run/v2/cost_management/credits/` | chave da API v2 (legado, não documentado no índice v3) | `credits` (número) segundo resultado de busca | (não confirmado); sonda sem chave → 401 `www-authenticate: Bearer`, então a rota ainda existe |

Fontes: `credit-balance.md`, OpenAPI de gestão (`ManageBilling`, `ManageAutoRefill`), `custom-api-keys.md`, `monitoring.md` (2026-12-07). Sonda 2026-12-07 em `/v3/manage/billing/` sem chave: 401 `{"detail":"Authentication credentials were not provided."}`, `www-authenticate: Bearer`, servidor `granian`.

**Cabeçalhos de resposta da inferência.** A doc não publica `x-ratelimit-*` nem cabeçalho de saldo. Há `Retry-After` no 429 (doc dos SDKs). `x-edenai-cost` e `x-edenai-provider` são documentados só para `/v3/audio/speech` e `/v3/search` (corpo binário ou fora do padrão); em chat o custo vem no corpo (`cost`). Se chat também manda `x-edenai-cost` (não confirmado). O bloco opcional `edenai_metadata` não traz saldo.

**Erros de cota/saldo.** 402 cobre saldo, orçamento de chave e de membro sem distinção documentada no corpo (a doc só mostra `{"error":"Insufficient credits"}`); nenhum traz horário de reset. 429 é rate limit comum com `Retry-After` e corpo `{"detail": ...}`. O reset de um orçamento periódico só é calculável sabendo o período da chave (meia-noite Paris) ou do membro (UTC), o que exige a chave de gestão.

**Terceiros.** Nenhuma ferramenta pública conhecida lê o saldo do Eden (busca 2026-12-07). LiteLLM/OmniRoute não têm leitor de saldo do Eden (não confirmado).

**Recomendação para o Thinker.**
- Sem credencial extra: (a) contagem local somando o `cost` de nível superior de cada resposta (já lido desde v0.49.0), que é o valor exato debitado; (b) tratar 402 como saldo/orçamento esgotado (já faz) e 429 pelo `Retry-After` (já faz).
- Com credencial extra opcional: campo "chave de gestão (`mgmt-eden-…`, só `manage:read`)" na conexão e polling de `GET /v3/manage/billing/` a cada 5 a 15 min para exibir saldo disponível = `balance + credit_overdraft_limit` e alertar falha de auto-refill; `GET /v3/manage/keys/` para o orçamento restante da chave de inferência (casar pelo sufixo de `masked`) e o próximo reset (meia-noite Europe/Paris do período). Endpoint documentado, grátis, não conta como uso.
- Riscos: guardar uma segunda credencial; uma chave `manage:read` lê dados da organização inteira (membros, chaves, faturas), mais poder que o necessário; 60 req/min compartilhados com outras automações da organização. O endpoint v2 legado não deve ser usado.

**O que o Thinker já faz.** Qualquer 402 vira cooldown de cota (padrão 1 h, máximo 24 h, ou o `Retry-After`) em `packages/backend/src/routing/proxy/proxy-fallback.service.ts:1069-1077` e `:1095-1100` (constantes em `:206`, `:212`, `:213`); o corpo `Insufficient credits` não casa com `QUOTA_EXHAUSTED_RE` (`packages/backend/src/routing/proxy/quota-reset.ts:22-23`), mas o status 402 basta. 429 entra no cooldown curto pelo `retry-after` (máx. 5 min). O `cost` de nível superior já é lido como custo exato (v0.49.0); não há leitura de saldo nem adaptador do Eden no consultor de cota.

### Formato na rede

#### POST /v3/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `fallbacks: [model...]`, `thinking: {type, budget_tokens}` (só Claude), `routing: {sticky, sort, zero_data_retention, ...}`, `tags`; `model` aceita nome agrupado, `~alias`, `fornecedor/modelo[@região]`, `policy/{nome}`. `user`/`safety_identifier` só repassados em BYOK. | doc chat-completions.md, provider-routing.md (2026-12-07) | não verificado em produção |
| Resposta | Extras no nível superior: `cost` (número USD), `provider` (string); `edenai_metadata` com o cabeçalho opt-in. Raciocínio em `message.reasoning_content`. `finish_reason` inclui `function_call`. | doc prompt-caching.md (2026-12-07); openapi api.edenai.run/v3 3.0.0 `ChatCompletionMessage` | não verificado em produção |
| Uso | `prompt_tokens_details.cache_write_tokens` além de `cached_tokens`; `completion_tokens_details.reasoning_tokens`. | doc prompt-caching.md (2026-12-07) | não verificado em produção |
| Stream | Igual ao base (`data:` + `[DONE]`); com `include_usage`, último chunk de usage traz cache e `cost` (posição exata no chunk não documentada). `edenai_metadata` também em stream. | doc streaming.md, prompt-caching.md, request-metadata.md (2026-12-07) | não verificado em produção |
| Ferramentas | `tool_calls` repassados do fornecedor (formato do id depende de quem atendeu). Extra: tipo de ferramenta `edenai:web_search` (com `parameters`) e `web_search_options`, executados no servidor; a resposta traz só a resposta final, fontes em `message.annotations[]` `url_citation`, e `usage.server_tool_use.web_search_requests`. Ferramentas próprias e server tools convivem no mesmo pedido. | openapi 3.0.0 `ChatCompletionMessage.tool_calls`; doc server-tools.md, web-search.md (2026-12-09) | não verificado em produção |
| Raciocínio | `reasoning_content` (string) na mensagem; deltas de raciocínio no stream (não confirmado); assinaturas Claude não documentadas. | openapi 3.0.0 | não verificado em produção |
| Erro | Auth ausente/inválida e 429 usam `{"detail": ...}` (não o envelope OpenAI); 402 `{"error":"Insufficient credits"}`; demais `{"error":{message,type,param,code}}`. 429 com `Retry-After`. Sem `x-ratelimit-*`. Erro após 200 no stream: não documentado. | doc search.md/openai-sdk-python.md/buying-credits.md (2026-12-07) | sonda 2026-12-07: `POST /v3/chat/completions` sem auth, corpo trivial → 403 `{"detail":"Not authenticated"}`, `server: uvicorn`, sem cabeçalhos de rate limit |

#### POST /v3/v1/messages (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido/Resposta/Stream | Repasse nativo; `model` no formato Eden; `cost`/`provider` extras (não confirmado nesta superfície). Server tool `edenai:web_search` aparece como bloco `server_tool_use` + `web_search_tool_result`. | doc anthropic-messages (2026-11-12), server-tools.md (2026-12-09); openapi 3.0.0 `AnthropicUsage` | não verificado em produção |
| Erro | Auth e 429 em `{"detail": ...}`; 402 saldo. | doc (2026-12-07) | não verificado em produção |

#### POST /v3/rerank (Cohere v2 rerank + extensões Eden; sem protocolo canônico)

URL completa com a base do Thinker (`EDEN_AI_BASE = https://api.edenai.run/v3`, `packages/backend/src/routing/proxy/provider-endpoints.ts:244`): `POST {EDEN_AI_BASE}/rerank`, ou seja `https://api.edenai.run/v3/rerank`. Mesmo `Authorization: Bearer <chave>` do resto da v3. Lista de modelos: `GET /v3/rerank/models` (pública, padrão `view=endpoints`). Não há rerank na v2 nem stream.

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, query, documents, top_n?, return_documents?, metadata?, routing?, extra_headers?, tags?}`. `model` obrigatório em `fornecedor/modelo[@região]` (ids reais: `vertex/semantic-ranker-default-004`, `amazon/amazon.rerank-v1:0`, `deepinfra/Qwen/Qwen3-Reranker-8B`, `dashscope/qwen3-rerank`, `fireworks_ai/qwen3-reranker-8b`...); nome sem fornecedor, `@edenai`, `policy/{nome}` ou modelo de chat → 400. `query` string não vazia. `documents`: **só array de strings**, 1 a 1000 (objetos `{text}` ou imagens → 422). `top_n` inteiro > 0 ou null (padrão: todos). `return_documents` padrão `false`. Repassados ao fornecedor só `max_chunks_per_doc`, `max_tokens_per_doc`, `rank_fields`, `truncation`; outros campos desconhecidos são descartados em silêncio. Recusados com 422: `api_key`/`api_base`/`base_url`/`timeout`/`max_retries`, `stream` ou `fallbacks` com valor verdadeiro/não vazio, valores `os.environ/`/`oidc/`, cabeçalho de credencial em `extra_headers`. `routing`: só `zero_data_retention` tem efeito. | doc v3/llms/rerank.md (2026-12-09); openapi api.edenai.run/v3 3.0.0 `RerankBody` (2026-12-09) | não verificado em produção |
| Resposta | `{status?:"success", id, results:[{index, relevance_score, document?:{text}}], meta, usage, cost, provider}`. `results` em ordem decrescente de relevância; `index` é a posição em `documents` do pedido; `document` só com `return_documents:true` (senão ausente/null). `id` é o do fornecedor (ex.: prefixo `vertex_ai_rerank_`), pode ser null. `meta` é o metadado de cobrança cru do fornecedor (ex.: `{billed_units:{search_units}}`). `status` aparece no exemplo da doc mas não no schema OpenAPI (`additionalProperties: true`). | doc rerank.md; openapi 3.0.0 `RerankResponse`/`RerankResult` (2026-12-09) | não verificado em produção |
| Uso | `usage: {search_units, total_tokens}`, exatamente um preenchido conforme a unidade do modelo, o outro `null`; ambos null quando o fornecedor não informa nada. Bedrock não informa uso: o Eden conta chunks pelo pedido. | doc rerank.md; openapi `RerankUsage` (2026-12-09) | não verificado em produção |
| Custo | `cost` (número USD ou `null`) no nível superior, omitido no exemplo da doc. `null` quando não dá para calcular (sem linha de preço, taxa inválida, sem contagem). Se o fornecedor reporta zero/nada, cobra-se a estimativa reservada antes da chamada e `cost` traz esse valor (em BYOK sem reserva: zero). | doc rerank.md; openapi `RerankResponse.cost` (2026-12-09) | não verificado em produção |
| Preço | Catálogo `GET /v3/rerank/models` → `pricing` traz **ou** `input_cost_per_query` (USD por search unit; Vertex = 1 unidade por 100 documentos, Bedrock = 1 por 100 chunks de até 500 tokens contando a query) **ou** `input_cost_per_token` (DeepInfra, Fireworks, Qwen/DashScope, GreenPT, IONOS, Infomaniak). Linha com as duas taxas ou nenhuma → 500. Em 2026-12-09: 16 modelos; Vertex e Bedrock a US$ 0,001/unidade; por token de 1e-8 a 2e-7. Cada entrada traz `regions[]` e `zero_data_retention`. | doc rerank.md (2026-12-09) | sonda 2026-12-09: `GET /v3/rerank/models` sem auth → 200 `{object:"list", data:[16 entradas]}`, `pricing` só com `input_cost_per_query` ou `input_cost_per_token` |
| Stream | n/a (sem stream; `stream` verdadeiro → 422). | doc rerank.md (2026-12-09) | não verificado em produção |
| Ferramentas / Raciocínio | n/a | — | — |
| Erro | 400 (roteamento `@edenai`, modelo sem fornecedor, região não oferecida, modelo não-rerank, falha de `zero_data_retention`); 403 (guardrail ou ZDR obrigatória da organização); 422 corpo inválido (schema `HTTPValidationError`, `{"detail":[...]}` no padrão FastAPI); 451 (endpoint regional não serve o modelo); 500 (preço mal configurado). Auth ausente → 403 `{"detail":"Not authenticated"}`; 402 saldo e 429 como no Chat (não confirmado nesta rota). | doc rerank.md; openapi 3.0.0 (2026-12-09) | sonda 2026-12-09: `POST /v3/rerank` sem auth, `{"model":"x","query":"x","documents":["x"]}` → 403 `{"detail":"Not authenticated"}`, `server: uvicorn`, sem cabeçalhos de rate limit ou request-id |

Divergência a observar: a descrição de `routing` no OpenAPI menciona `model='@edenai'`, mas a página de rerank diz que `@edenai` é recusado com 400; vale a página (mais específica) até haver captura. Para um proxy `/v1/rerank` estilo Cohere: o corpo Cohere v2 passa direto se `documents` já forem strings e o `model` estiver em `fornecedor/modelo`; `documents` como objetos precisam virar strings antes do envio.

O Thinker usa só `/v3/chat/completions`; Responses não pesquisado em detalhe.

## Como o Thinker implementa hoje

- Cadastro: `packages/shared/src/providers.ts:191` (id `edenai`, aliases `eden-ai`, `eden ai`; `keyPrefix: ''` com comentário dizendo que `sk-eden-` só aparece mascarado; mínimo 20; placeholder `sk-eden-...`). URLs editáveis por conta: `packages/shared/src/provider-urls.ts:284` (`apiKeyBasic`).
- Proxy: `EDEN_AI_BASE = https://api.edenai.run/v3` em `packages/backend/src/routing/proxy/provider-endpoints.ts:244`; endpoint em `:468` (formato `openai`, `/chat/completions`, Bearer, `stream_options.include_usage`). Host UE pela URL base editável.
- Decisions (System One): `provider-endpoints.ts:1015` (`https://api.edenai.run` + `/v3/alpha/decisions`, `typesafe_systemone`, timeout 5 s); `packages/backend/src/routing/decisions/local-decision-profiles.ts:283`; `packages/shared/src/decision-capabilities.ts:267`.
- Id com barra preservado (`packages/backend/src/routing/proxy/model-prefix.ts:37`); `reasoning_effort` repassado (`provider-client-converters.ts:144`); capacidade `stream` (`packages/backend/src/model-discovery/model-capabilities.ts:20`).
- Custo: `parseUsageWithEnvelope` (`packages/backend/src/routing/proxy/stream-writer.ts:287`) lê o `cost` de nível superior como `reported_cost_usd`, em resposta única e no chunk final do stream (G1 resolvida em v0.49.0).
- Cota: 402 → cooldown de cota 1 h no escopo da conexão inteira (`edenai` em `BALANCE_ACCOUNT_SCOPE`, `packages/backend/src/routing/proxy/quota-reset.ts:744`); 429 → cooldown pelo `retry-after` (`proxy-fallback.service.ts`). O consultor periódico de cota (`packages/backend/src/quota/poll/documented-adapters.ts`, v0.50.x) não tem adaptador do Eden, porque a chave de inferência não lê saldo (G6).
- Descoberta: `GET ${EDEN_AI_BASE}/models` com Bearer, **sem `view`** (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1533`); `parseEdenAi` em `:1249` assume a entrada plana: descarta saída não textual, lê `context_length`, preços base, cache, primeira faixa longa entre 200k e 272k (`EDEN_AI_LONG_CONTEXT_TIERS`, `:1238`), `supports_function_calling`, `supports_reasoning`, `input_modalities`. Ignora `reasoning`, `supported_parameters`, `retirement_date`, `tiered_pricing` e as faixas 100k/128k. Hoje recebe a visão agrupada (G5).
- Dashboard: tile em `packages/frontend/src/services/providers.ts:301`, link da chave em `packages/frontend/src/services/provider-api-key-urls.ts:9`, subtítulos i18n em `packages/frontend/src/i18n/locales/*/providerSetup.ts`.
- Testes: `packages/backend/src/model-discovery/provider-model-fetcher.aggregators.spec.ts`, `packages/backend/src/routing/proxy/__tests__/aggregator-endpoints.spec.ts`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts` (sem adaptador Eden)
- `packages/backend/src/routing/proxy/model-list-facts.ts` (níveis de esforço expostos aos harnesses)
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/frontend/src/services/providers.ts`
- Leitura passiva de cota (2026-12-07, `packages/backend/src/quota/quota-header-reader.ts`): sem cabeçalho de cota em chat. O `cost` de nível superior (fora de `usage`) passa a ser lido como custo exato da requisição, em resposta única e no chunk final do stream quando vier ao lado de `usage` (`stream-writer.ts` `parseUsageWithEnvelope`; fecha G1/#620). O retrato fica por conexão (`provider_quota_snapshots`, gravação a cada 30 s no máximo) e aparece no painel **Quota** do detalhe da conexão. Nenhuma chamada extra ao provedor.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | A doc confirma `cost` (USD debitado) no nível superior da resposta de chat e no chunk final de usage do stream; o Thinker só lê `usage.cost` (`stream-writer.ts:249`) e cai no preço do catálogo, errando com desconto, BYOK, cache de resposta e fornecedor real. Ler `cost` de nível superior para `edenai`. | `providers` | [#620](https://github.com/patrickbrandao/thinker/issues/620) | resolvida em v0.49.0 (`536d6ffa`, `parseUsageWithEnvelope`) |
| G2 | oportunidade | Host UE `https://api.eu.edenai.run` só pela URL base editável; não há seletor de região. | `frontend-dev` | sem issue | aberta |
| G3 | oportunidade | Faixas `_priority`, `_flex`, `_batches`, `output_cost_per_reasoning_token` e escrita de cache `_above_1hr`/`_above_12hr` não são modeladas. | `providers` | sem issue | aberta |
| G4 | oportunidade | A doc agora fixa o prefixo `sk-eden-` para inferência e `mgmt-eden-` para gestão; o cadastro poderia exigir `sk-eden-` (e recusar `mgmt-eden-` colada por engano). | `providers` | sem issue | aberta |
| G5 | degradação | `GET /v3/models` passou a devolver a visão agrupada por padrão (nomes sem fornecedor, `pricing` do endpoint mais barato, `policy/*` sem preço); a descoberta (`provider-model-fetcher.service.ts:1533`) não pede `view=endpoints`, perde os ids `fornecedor/modelo` e subestima custo. Pedir `?view=endpoints` ou `x-edenai-view: endpoints`; aproveitar para descartar endpoints com `retirement_date` vencida (58 ainda listados em 2026-12-09). | `providers` | [#618](https://github.com/patrickbrandao/thinker/issues/618) | aberta |
| G6 | oportunidade | Saldo e orçamento da chave só via chave de gestão (`GET /v3/manage/billing/`, `/v3/manage/keys/`); o Thinker não tem campo para ela nem painel de saldo. Ver "Cotas, créditos e saldo". | `backend-dev` | sem issue (rodada de cotas) | aberta (o consultor de cota da v0.50.x segue sem adaptador Eden) |
| G7 | degradação | O catálogo traz faixas `_above_100k_tokens` (Claude Haiku 5.5) e `_above_128k_tokens` (Grok 4.x, Seed 2.0) e `tiered_pricing` por intervalo (Qwen); `EDEN_AI_LONG_CONTEXT_TIERS` (`provider-model-fetcher.service.ts:1238`) só conhece 200k/272k e ignora `tiered_pricing`. Estimativas de custo e roteamento erram nesses modelos (o custo real já vem de `cost`). Acrescentar 100k/128k e derivar a faixa de `tiered_pricing`. Depende de G5. | `providers` | [#697](https://github.com/patrickbrandao/thinker/issues/697) | aberta |
| G8 | oportunidade | Objeto `reasoning` por modelo (`supported_efforts`, `default_effort`, `mandatory`) e `supported_parameters` por endpoint no catálogo; o Thinker só lê `supports_reasoning` e os níveis de esforço expostos aos harnesses (`model-list-facts.ts`) vêm de especificações estáticas. Usar os níveis do catálogo por modelo. | `providers` | [#698](https://github.com/patrickbrandao/thinker/issues/698) | aberta |
| G9 | oportunidade | Server tools (`edenai:web_search`, `web_search_options`) dão busca na web a qualquer modelo; o Thinker não expõe nem documenta isso (repasse no Chat não verificado). | `providers` | sem issue | aberta |

## Histórico

- 2026-11-12: primeira revisão completa (docs v3, OpenAPI e catálogo ao vivo) junto com o cadastro do provedor (issue #132). Registradas G1 a G4.
- 2026-12-07: revisão completa + rodada de cotas. Catálogo mudou para visão agrupada por padrão (G5, #618); `cost` de nível superior confirmado na doc (G1 ganhou issue #620); prefixos `sk-eden-`/`mgmt-eden-` documentados (G4); nova subseção "Cotas, créditos e saldo" (management API, orçamento por chave com reset em Europe/Paris, guardrails); `### Formato na rede` escrito com sondas (G6). Página v2 `my-credits` removida das fontes.
- 2026-12-09: revisão periódica. G1 resolvida em v0.49.0 (#620 fechada). Catálogo: 554/1.331 entradas, novo objeto `reasoning` por modelo, `supported_parameters`, 58 endpoints com `retirement_date` vencida ainda listados, faixas 100k/128k e `tiered_pricing`. Novas fontes server tools/web search. Novas G7 (#697), G8 (#698), G9.
- 2026-12-09 (pontual, issue #768): `### Formato na rede` ganhou `POST /v3/rerank` (doc + OpenAPI 3.0.0 + sondas sem auth em `/v3/rerank/models` e `/v3/rerank`).
