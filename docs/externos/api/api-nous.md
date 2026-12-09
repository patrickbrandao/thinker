---
id: api-nous
categoria: api
entidade: NousResearch API
agente: api-nous
thinker_ids: [nous]
revisado_em: 2026-12-09
versao_observada: gateway inference-api.nousresearch.com /v1/models 2026-12-09 (414 entradas); OpenAPI do Portal 1.0.0 (2026-12-09); hermes-agent v1.0.0 (2026-12-08)
---

# NousResearch API (acesso por API)

Especificação mantida pelo agente `api-nous` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md). Dossiê irmão (assinatura OAuth): [sub-nous](../assinatura/sub-nous.md). Harness: [harness-hermes](../harness/harness-hermes.md).

## Resumo

- O gateway de inferência da Nous (`https://inference-api.nousresearch.com/v1`) é um agregador compatível com OpenAI Chat Completions (e, por modelo, Completions, Anthropic Messages e Responses). O catálogo público (414 entradas em 2026-12-09) segue o formato do OpenRouter e aceita ids no estilo OpenRouter.
- **Chave de API cobra créditos pré-pagos por token, nunca a franquia do plano** (agora em fonte primária: página oficial de comparação do Portal, 2026-12-07). A chave só é criada depois de adicionar créditos ou assinar um plano.
- Limites por chave publicados no OpenAPI do Portal: de 50 RPM / 500 mil TPM (Free) a 1.600 RPM / 16 M TPM (Ultra).
- **Não há endpoint de saldo para chave de API.** A leitura de conta (`/api/oauth/account`) exige o JWT do OAuth; o próprio Hermes, com chave opaca, nem tenta e marca `portal_oauth_missing`. O que dá para ler com a chave: cabeçalhos `x-ratelimit-*` na resposta (formato Nous) e, se vierem, `x-nous-credits-*` (não confirmado para chave).
- O Thinker usa só `/v1/chat/completions` com Bearer, descobre modelos com o parser OpenRouter e declara um endpoint de decisões `/v1/decisions` que nenhuma fonte documenta (G6, aberta). Desde v0.48.5/v0.49.0 esfria a conexão nos sinais de saldo zerado (G5 resolvida) e lê `x-ratelimit-*`/`x-nous-credits-*` passivamente no painel Quota.
- Hermes v1.0.0 (2026-12-08): 403 da Nous passa a ser bloqueio de política, não chave ruim ("bad key = 401"); 429 só agenda espera pelo balde esgotado **daquele** 429, confirmando que 429 sem balde zerado é capacidade de upstream (G7).
- Confiança: média-alta em limites e cobrança (OpenAPI e página oficial), alta nos sinais de erro e cabeçalhos lidos pelo cliente oficial (código v0.23.6); baixa em qualquer coisa que só a chave real mostraria (cabeçalhos de crédito, corpo do 402/401 de saldo).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Catálogo vivo (público, sem chave) | <https://inference-api.nousresearch.com/v1/models> | 2026-12-09 (414 entradas) |
| OpenAPI da API de inferência (público) | <https://portal.nousresearch.com/api/openapi> | 1.0.0, relido em 2026-12-09 (sem mudança de paths nem limites) |
| `llms.txt` do Portal (lista de endpoints anônimos) | <https://portal.nousresearch.com/llms.txt> | 2026-12-07 |
| Comparação oficial Nous Portal vs OpenRouter (cobrança da chave) | <https://portal.nousresearch.com/compare/openrouter.md> | 2026-12-09 (texto datado de 2026-11-11, sem mudança) |
| Fatos oficiais do Hermes (planos e créditos mensais) | <https://nousresearch.com/hermes.md> | 2026-12-07 (tabela "listada em 26/10/2026") |
| Referência renderizada do Portal | <https://portal.nousresearch.com/api-docs> | 2026-12-07: só casca; o conteúdo é o OpenAPI acima |
| Docs do Hermes: integração Nous Portal (mudou de host) | <https://hermesagent.com/docs/integrations/nous-portal> | 2026-12-07 (o host antigo `hermes-agent.nousresearch.com` redireciona 301) |
| Código do cliente oficial (Hermes Agent) | <https://github.com/NousResearch/hermes-agent>, cópia local `tmp/fontes/hermes-agent` (mapa mantido pelo `sub-nous`) | v1.0.0 (2026-12-08); diff v0.23.6...v1.0.0 lido em `agent/error_classifier.py`, `agent/nous_rate_guard.py`, `agent/credits_tracker.py`; `plugins/model-providers/nous/` e `hermes_cli/providers.py` sem mudança |

A semente `portal.nousresearch.com` está confirmada como hub de conta, chave e cobrança. O Portal fica atrás do Vercel Security Checkpoint: algumas páginas (`/help.md`, `/terms.md`) responderam 429 de desafio a clientes não navegador em 2026-12-07.

## Contrato

### Endpoints e protocolos

- Base: `https://inference-api.nousresearch.com/v1`, região única (OpenAPI, `servers`, 2026-12-07). Auth: `Authorization: Bearer <chave do Portal>` (`securitySchemes.BearerAuth`).
- Alternativa sem conta: pagamento por requisição via **x402** (beta, USDC na Solana): sem `Authorization`, o gateway responde 402 com os requisitos de pagamento e o cliente repete com `X-PAYMENT`. Cobra pelo `max_tokens` pedido (ou um teto padrão alto), com sobretaxa (descrição do OpenAPI, 2026-12-07). Fora do escopo do Thinker, mas explica um 402 sem credencial.
- O OpenAPI só descreve `POST /chat/completions` e `POST /completions` (esquema mínimo da era Hermes 4). O catálogo indica, por modelo, `/api/v1/chat/completions`, `/completions`, `/messages` e `/responses` (261 modelos cada em 2026-12-09), `/batches` (65), `/embeddings` (40) e `/images` (3). O prefixo `/api` é do formato OpenRouter; no gateway o caminho é `/v1/...`.
- `POST /v1/messages` existe (400 `invalid_request_error` "model: field required" sem corpo válido, sonda 2026-11-04). O Hermes usa Chat Completions também para `anthropic/*` por padrão, porque a rota nativa reescrevia o turno anterior e invalidava cache em 14 a 20% das chamadas (`hermes_cli/providers.py:443`, v0.23.6; NousResearch/api#227).
- **Não há `/v1/decisions` em nenhuma fonte** (catálogo, OpenAPI, Hermes). Sonda sem credencial em 2026-12-07 devolveu 401, o que não prova que a rota exista (a chave é checada antes). Ver G6.
- Roteamento interno misto (OpenRouter e outros backends); extensões do OpenRouter (`provider`, `session_id`, `cache_control` de topo) "não fazem parte do contrato" e podem ser ignoradas (docs do Hermes, 2026-12-07). O plugin do Hermes, porém, manda `session_id` de topo como chave sticky e `provider: {data_collection, zdr}`, e diz que outros campos de roteamento dão 400 (`plugins/model-providers/nous/__init__.py:23-38`, v0.23.6).
- Cabeçalho `X-Nous-Token-Sharing` exposto via CORS em toda resposta (sonda); significado não confirmado.
- Camada gratuita anônima em host próprio `https://welcome-api.nousresearch.com/v1` (ver [sub-nous](../assinatura/sub-nous.md)).

### Modelos

- Listagem: `GET /v1/models`, **sem autenticação**, `{ "data": [...] }` de ~586 KB, formato OpenRouter. Campos novos desde 2026-11-04: `hugging_face_id`, `is_open_weight`, `per_request_limits` (sempre `null`), `supported_voices`, `links.details` (`/api/v1/models/<id>/endpoints`). Demais: `id`, `canonical_slug`, `name`, `created`, `description`, `context_length`, `architecture`, `pricing`, `top_provider`, `supported_parameters`, `default_parameters`, `reasoning`, `knowledge_cutoff`, `expiration_date`, `endpoints`, `aliases`, `frontier`, `synthesizedFreeVariant`.
- Distribuição (2026-12-09): openai 85, qwen 47, google 43, z-ai 24, anthropic 22, mistralai 19, deepseek 16, cohere 10, amazon 10, moonshotai 8, x-ai 8, meta 7. Novos desde 2026-12-07: `google/gemini-nano-banana-3` (imagem), `qwen/qwen4-35b-a3b` (e `:tee`), `z-ai/glm-5.4`, `amazon/ergo-1.0` (e `:tee`, `:US`), `stepfun/step-5`, aliases `~google/gemini-{hydrogen,carbon,neon}-latest`, `~moonshotai/kimi-pro-latest`, embeddings Cohere v3.
- Aliases móveis `~vendor/...-latest`: 24 (ex.: `~anthropic/claude-sonnet-latest`, `~openai/gpt-luna-latest`, variantes `:tee`).
- Gratuitos `:free`: só `upstage/solar-mini-4-5:free` na listagem.
- Aposentadorias por `expiration_date` (2026-12-09): `openai/gpt-5-pro`, `openai/o3`, `openai/o3-pro`, `openai/gpt-5-nano:batch` em 2026-12-11; `inclusionai/ling-3.0-flash-vl` em 2026-12-15; `z-ai/glm-4.5`, `z-ai/glm-4.5v`, `mistralai/codestral-2508` (e `:batch`) em 2026-12-31; `openai/gpt-4o-2024-05-13` em 2027-01-13. `mistralai/mistral-medium-3-5` perdeu a data de aposentadoria (adiada ou cancelada).
- Hermes 4.3 36B, Hermes 4 70B e 405B: o OpenAPI os lista como modelos disponíveis (ids `Hermes-4.3-36B`, `Hermes-4-70B`, `Hermes-4-405B`, contexto 128k), mas não aparecem em `/v1/models` (provavelmente só atrás de chave; não confirmado). O Hermes Agent remove ids "hermes" da sua lista por serem fracos em tool calling.

### Capacidades

- Por modelo em `supported_parameters` (414, em 2026-12-09): `tools` 372, `tool_choice` 369, `max_tokens` 363, `response_format` 347, `structured_outputs` 332, `reasoning` 319, `include_reasoning` 271, `reasoning_effort` 223, `verbosity` 91, `max_completion_tokens` 83, `parallel_tool_calls` 18, `web_search_options` 9, `strict_tool_schemas` 6.
- Raciocínio: objeto `reasoning` por modelo com `mandatory`, `default_enabled`, `default_effort`, `supported_efforts` (ex.: `["max","xhigh","high",...]`). Em modelo com `mandatory: true`, `reasoning: {enabled: false}` dá 400; o Hermes omite o campo nesses casos (`plugins/model-providers/nous/__init__.py:40-68`).
- Hermes 4: raciocínio por prompt de sistema; vem em `reasoning_content` ou entre `<think>` conforme o prefill (OpenAPI, descrição).
- Contexto e saída: `context_length`, `top_provider.max_completion_tokens`.
- Cache de prompt: o Portal mantém o tier de 1 h do Claude (escrita cobrada a 2x) e marcadores de cache funcionam em modelos com preço de escrita no catálogo (comentário em `plugins/model-providers/nous/__init__.py:73-79`, medição do time do Hermes).

### Streaming e uso

Não documentado pela Nous. O Hermes trata o gateway como Chat Completions genérico e normaliza `prompt_tokens_details.cached_tokens`, `prompt_tokens_details.cache_write_tokens` e `completion_tokens_details.reasoning_tokens` (`agent/usage_pricing.py:675-692`, v0.23.6); não há leitura específica da Nous (não confirmado quais desses campos o gateway preenche).

### Preços

- `pricing` em USD por token, como string: `prompt` e `completion` em todos; `input_cache_read` (313), `input_cache_write` (112), `input_cache_write_1h` (17), `web_search` (106, por chamada), `overrides` (57, lista `{min_prompt_tokens, prompt, completion, input_cache_read, input_cache_write}`: preço por faixa de contexto, ex. a partir de 272.000 tokens), `internal_reasoning` (34), `image`, `audio`, `input_audio_cache`, `original` (7), e novos `image_output`, `image_token` (4) e `audio_output` (2) nos modelos com saída de mídia (contagens de 2026-12-09).
- Exemplo (2026-12-07): `anthropic/claude-sonnet-5.5` prompt 1,6e-6, completion 8e-6, cache read 8e-8, cache write 2e-6; contexto 1.000.000.
- Cobrança por token consumido (OpenAPI). x402 tem sobretaxa.

### Cotas, créditos e saldo

**1. Modelo de cobrança e limites**

- Chave de API: **pré-pago**, debita créditos por token, "nunca a franquia incluída de um plano" ([compare/openrouter.md](https://portal.nousresearch.com/compare/openrouter.md), 2026-12-07). A chave só é emitida depois de adicionar créditos ou assinar.
- Origem dos créditos: top-up (US$ 10 a 200 via Stripe, ver sub-nous) e créditos mensais do plano segundo [hermes.md](https://nousresearch.com/hermes.md) (tabela de 26/10/2026): Plus US$ 20 com US$ 22 de crédito e rollover até US$ 10; Super US$ 100 / 110 / 50; Ultra US$ 200 / 220 / 100; Free sem crédito. As páginas mais novas descrevem os planos pagos como "janela de uso" diária/semanal/mensal; se os créditos mensais ainda existem e se a chave pode gastá-los (ou só top-up) **não está confirmado**.
- Limites de taxa por chave (OpenAPI, 2026-12-07): Free 50 RPM / 500.000 TPM; pago padrão (só créditos) 180 RPM / 720.000 TPM; Plus 400 / 4.000.000; Super 800 / 8.000.000; Ultra 1.600 / 16.000.000. O cliente oficial também lê baldes por hora (`-1h`), cujos valores não são publicados.
- Times (Hermes Business): saldo compartilhado com teto de gasto por membro (`member_spend_cap_*` no payload de conta); código `member_spend_cap_exceeded` é tratado como cobrança pelo Hermes (`agent/error_classifier.py:166-169`).

**2. Endpoints de consulta**

| Endpoint | Credencial | Resposta | Observação |
|---|---|---|---|
| `GET https://portal.nousresearch.com/api/oauth/account` | **JWT do OAuth** (`Authorization: Bearer <access_token>`), não a chave de API | `subscription {plan, tier, monthly_charge, monthly_credits, current_period_end, credits_remaining, rollover_credits}`, `paid_service_access {allowed, subscription_credits_remaining, purchased_credits_remaining, total_usable_credits, member_spend_cap_*...}` em USD (float), `usage_window {gauges[{id, scope, label, used_bp, resets_at_ms}], keep_going_on_credits, paused_reason, auto_top_up_enabled}` | Não documentado; usado pelo Hermes (`hermes_cli/nous_account.py:609-615`, dataclasses em `:33-80`, v0.23.6). Com chave opaca o Hermes **não chama** o endpoint e devolve `error="portal_oauth_missing"` (`nous_account.py:513-530`). Pertence ao [sub-nous](../assinatura/sub-nous.md). |
| `/api/billing/state`, `/api/billing/subscription` | JWT OAuth (escopo `billing:manage` para as que movem dinheiro) | estado de cobrança | Não documentado; sub-nous. |
| `GET /v1/models` | nenhuma | catálogo, `per_request_limits: null` | Não traz saldo nem limite. |

Conclusão: com a credencial que o Thinker guarda para `nous` por API key **não existe endpoint de saldo conhecido**. O Portal não publica API de gestão de chaves/saldo (`llms.txt` lista só OpenAPI, catálogo, JWKS e metadados OAuth como anônimos; "toda a API exige chave ou sessão").

**3. Cabeçalhos de resposta da inferência**

| Cabeçalho | Semântica | Quando | Fonte |
|---|---|---|---|
| `x-ratelimit-limit-requests`, `-remaining-requests`, `-reset-requests` | balde por minuto (RPM); reset em **segundos** | respostas do gateway (o Hermes lê em toda resposta e no 429) | `agent/rate_limit_tracker.py:1-20`, `:86-103` (v0.23.6), descrito como "formato Nous Portal" |
| `x-ratelimit-{limit,remaining,reset}-requests-1h` | balde por hora (RPH) | idem | idem; `agent/nous_rate_guard.py:47-55` |
| `x-ratelimit-{limit,remaining,reset}-tokens` e `-tokens-1h` | TPM e tokens por hora | idem | idem |
| `retry-after` | espera em segundos | 429 | `agent/nous_rate_guard.py:47-55` |
| `x-nous-credits-version` (=1) + `-remaining-micros`, `-remaining-usd`, `-subscription-micros`, `-purchased-micros`, `-purchased-usd`, `-rollover-micros`, `-as-of-ms`, `-paid-access`, `-denominator-kind` (`none`, `subscription_cap`, `usage_window`), `-subscription-limit-micros/-usd`, `-disabled-reason`, `-window-gauges`, `-spend-source`, `-keep-going-on-credits`, `-window-paused-reason`; `x-nous-tool-pool-micros`, `x-nous-tool-pool-gated-off` | saldo em micro-USD (inteiro) e USD formatado (`^-?\d+\.\d{2}$`); `paid-access: false` = sem acesso pago | respostas e 402 de contas Portal; o parser do Hermes roda em qualquer resposta Nous sem olhar o tipo de credencial | `agent/credits_tracker.py:544-648` (v0.23.6). **Não confirmado se vêm com chave de API.** |

Se vêm no stream: cabeçalhos HTTP chegam no início da resposta SSE, antes do primeiro chunk, então refletem o saldo antes da chamada (não confirmado ao vivo). As sondas sem credencial (401/404) não trouxeram `x-ratelimit-*` nem `x-nous-credits-*`.

**4. Erros de cota e saldo**

| Situação | Sinal | Reset | Fonte |
|---|---|---|---|
| Chave inválida, bloqueada **ou sem fundos** | 401 `{"status":401,"message":"Your API key is invalid, blocked or out of funds. Please go visit the portal ..."}` | nenhum; depende de top-up | sonda 2026-12-07 (sem credencial) |
| 403 da Nous | bloqueio de política (modelo ou conta sem permissão), **não** chave inválida; o cliente oficial não troca de credencial | nenhum | `agent/error_classifier.py` `_status_403` (hermes-agent v1.0.0, comentário "Nous: bad key = 401") |
| Modelo pago com saldo zerado | **404** `{"error":{"code":"insufficient_credits_for_paid_model","message":"Not Found"}}` | nenhum | `agent/error_classifier.py:175-176`, teste `tests/agent/test_credit_404_fallback.py` (regressão NousResearch #115702), v0.23.6 |
| Janela do plano esgotada sem créditos | 402 com `error.code` `usage_window_and_credits_exhausted`, `display_message` opcional; reset em `resets_at_ms` do medidor em `x-nous-credits-window-gauges` | sim (cabeçalho) | `agent/error_classifier.py:163`, `:1464-1490`. Só OAuth/plano (sub-nous); não deve ocorrer com chave |
| Sem pagamento (x402) | 402 sem `Authorization`, com requisitos de pagamento | n/a | OpenAPI |
| Rate limit da conta | 429; balde esgotado = `x-ratelimit-remaining-*` 0 com `reset` ≥ 60 s | `x-ratelimit-reset-requests-1h`, depois `-requests`, depois `retry-after` | `agent/nous_rate_guard.py:27`, `:47-55`, `:126-140` |
| 429 de capacidade de um modelo upstream | 429 sem balde esgotado; passa em segundos e **não** é cota da conta | `retry-after` curto | `agent/nous_rate_guard.py` (v1.0.0, `record_turn_rate_limit`: só o balde esgotado **do próprio 429** agenda a espera; o estado anterior não prova cota) |
| 429 do plano Free em modelo `:free` | 429 com balde esgotado numa conta sem plano pago; o cliente oficial mostra o link de cobrança | reset do balde | `agent/nous_rate_guard.py` v1.0.0 (`free_plan_fields`, depende do JWT do OAuth: sub-nous) |
| Códigos de cobrança genéricos que o Hermes aceita da Nous | `insufficient_credits`, `no_usable_credits`, `balance_depleted`, `member_spend_cap_exceeded`, `model_not_supported_on_free_tier` | n/a | `agent/error_classifier.py:166-177` (quais a Nous emite de fato: não confirmado) |

**5. Fontes de terceiros**

- Nenhum leitor de saldo de terceiros para chave Nous encontrado (CodexBar, ccusage e plugins de cota não citam a Nous nas buscas de 2026-12-07). Agregadores (free-llm.com, apis.io) só repetem que limites não são publicados, o que o OpenAPI já desmente (não confirmado, descartado).

**6. Recomendação para o Thinker**

- **Saldo em moeda: não dá** com a chave de API. Não há endpoint que aceite a chave; usar `/api/oauth/account` exigiria o OAuth do Hermes (`client_id=hermes-cli`), decisão do sub-nous.
- **Leitura passiva de cabeçalhos (recomendado, custo zero):** guardar o último `x-ratelimit-*` (minuto e hora, requisições e tokens) por conexão e mostrar "RPM/TPM restantes" e o reset. Se uma captura mostrar `x-nous-credits-remaining-usd`/`-paid-access` também com chave, ler o saldo dali (e `paid-access: false` como esgotado). Sem risco de ToS nem custo.
- **Inferência a partir de erros:** 404 `insufficient_credits_for_paid_model` e 401 "out of funds" significam saldo zerado; esfriar a rota (G5). Um 429 com balde horário zerado esfria até `x-ratelimit-reset-requests-1h`; um 429 sem balde zerado é capacidade de upstream e deve só passar ao próximo modelo, sem esfriar toda a conexão.
- **Contagem local:** o Thinker já calcula custo por requisição com o preço do catálogo; somar o gasto por conexão dá uma estimativa de consumo, mas sem o saldo inicial não dá saldo restante.
- Riscos: endpoints de conta não documentados e atrás do checkpoint da Vercel; cabeçalhos `x-nous-credits-*` com versão (`!= 1` deve ser ignorado, como faz o Hermes).

**7. O que o Thinker já faz hoje** (conferido em 2026-12-09)

- `nousRule` em `parseQuotaSignal` (`packages/backend/src/routing/proxy/quota-reset.ts:446-456`, desde v0.48.5): `usage_window_and_credits_exhausted` (reset pelo medidor cheio de `x-nous-credits-window-gauges`, `:459`), 404 `insufficient_credits_for_paid_model` e 401 "out of funds" esfriam os modelos pagos (`family`, `paid`). Todo 4xx passa pelo classificador (`proxy-fallback.service.ts:1115-1135`).
- Leitura passiva (desde v0.49.0): `readQuotaHeaders` junta `x-nous-credits-*` versão 1 e os baldes `x-ratelimit-*`, inclusive `-1h` (`packages/backend/src/quota/quota-header-reader.ts:195`, `:242-300`, `:366-367`), em toda resposta (`proxy-fallback.service.ts:724`); retrato por conexão no painel Quota.
- 401 continua marcando a credencial rejeitada por 5 min (`proxy-fallback.service.ts:736`); 403 só gira o pool de chaves (`:223`) e cai no fallback, sem cooldown, o que combina com "bloqueio de política" do Hermes v1.0.0.
- 429 sem regra da Nous: cooldown curto por rota a partir de `retry-after`; não distingue balde da conta zerado (esfriar a conexão até o reset horário) de capacidade de upstream (G7, resto).

### Limites e erros

- Limites por plano: ver "Cotas, créditos e saldo". Rate limit retryável após o reset; 429 de capacidade de upstream retryável em segundos.
- Corpo de erro do gateway para 401 e 404 de modelo é `{"status":<n>,"message":"..."}`, não o envelope OpenAI (sondas 2026-11-04 e 2026-12-07). O 404 de crédito usa `{"error":{"code","message"}}` (teste do Hermes).
- 403: bloqueio de política, não chave (hermes-agent v1.0.0); chave inválida ou sem fundos é sempre 401.
- Modelo inexistente: 404 "Model '...' not found. The requested model does not exist in our configuration or OpenRouter catalog." (validação de modelo antes da chave). 400 para campos de roteamento não aceitos e para desligar raciocínio obrigatório.

### Parâmetros

- OpenAPI antigo limita `max_tokens` a 1..32000 e `role` a `system|user|assistant` com `content` string; vale para os modelos Hermes. Para o resto do catálogo, use `supported_parameters` do modelo (formato OpenRouter).
- Campos de roteamento do chamador (exceto `provider.data_collection`/`provider.zdr`) dão 400 segundo o plugin do Hermes; a doc do Hermes diz que podem ser ignorados. Não enviar `provider` do OpenRouter.

### Formato na rede

#### POST /v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Base OpenAI com extensões OpenRouter aceitas por modelo (`reasoning: {enabled, effort}`, `include_reasoning`, `reasoning_effort`, `verbosity`); `model` com barra (`anthropic/...`). O cliente oficial acrescenta `tags: ["product=…","client=…","conversation=…"]` e `session_id` de topo (sticky). `provider` do OpenRouter: só `data_collection`/`zdr`; o resto dá 400. | openapi portal.nousresearch.com/api/openapi (2026-12-07); sdk NousResearch/hermes-agent@v0.23.6 `plugins/model-providers/nous/__init__.py` | não verificado em produção |
| Resposta | Sem diferenças conhecidas para modelos de terceiros. Hermes 4: raciocínio em `message.reasoning_content` (sem prefill) ou dentro de `<think>` no `content` (com prefill). | openapi (2026-12-07) | não verificado em produção |
| Uso | Sem diferenças conhecidas; o cliente oficial lê `prompt_tokens_details.cached_tokens`, `prompt_tokens_details.cache_write_tokens`, `completion_tokens_details.reasoning_tokens` genericamente. | sdk hermes-agent@v0.23.6 `agent/usage_pricing.py` | não verificado em produção |
| Stream | Sem diferenças conhecidas (não documentado). Cabeçalhos `x-ratelimit-*`/`x-nous-credits-*` chegam com a resposta HTTP, antes dos chunks. | sdk hermes-agent@v0.23.6 `agent/rate_limit_credits.py` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas; `parallel_tool_calls` declarado em só 18 modelos (`supported_parameters`). | catálogo `/v1/models` (2026-12-09) | sonda 2026-12-09: `GET /v1/models` sem chave → 200, 414 entradas |
| Raciocínio | `reasoning: {enabled:false}` dá 400 em modelos `reasoning.mandatory: true`; esforços válidos em `reasoning.supported_efforts`. Raciocínio de turno anterior viaja como campos OpenAI-style, não blocos assinados. | sdk hermes-agent@v0.23.6 `plugins/model-providers/nous/__init__.py`, `hermes_cli/providers.py` | não verificado em produção |
| Erro | Corpo do gateway `{"status":<n>,"message":"…"}` (401 chave/fundos, 404 modelo). 404 de crédito `{"error":{"code":"insufficient_credits_for_paid_model","message":"Not Found"}}`. 402 de janela `{"error":{"code":"usage_window_and_credits_exhausted","display_message"?}}` (só OAuth). 403 = bloqueio de política, não chave. Cabeçalho exposto `X-Nous-Token-Sharing`; sem `x-ratelimit-*` nos erros sem credencial. | sonda; sdk hermes-agent@v0.23.6 `tests/agent/test_credit_404_fallback.py`; sdk hermes-agent@v1.0.0 `agent/error_classifier.py` | sonda 2026-12-07: `POST /v1/chat/completions` sem chave, `model` inexistente, `max_tokens:1` → 404 `{"status":404,"message":"Model '…' not found…"}` |

#### POST /v1/messages (diferenças em relação a [Anthropic Messages](api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Só modelos com `/api/v1/messages` em `endpoints`; compatibilidade de `anthropic-version`/`x-api-key` não confirmada. | catálogo (2026-12-07) | sonda 2026-11-04: corpo vazio → 400 `invalid_request_error` "model: field required" |
| Cache | A rota nativa reescreveu o turno anterior em 14 a 20% das chamadas consecutivas (cache quebrado), medição de 2026-09-06; o cliente oficial evita a rota por isso. | sdk hermes-agent@v0.23.6 `hermes_cli/providers.py:443` | não verificado em produção |
| Demais itens | Sem diferenças conhecidas (não pesquisado a fundo; o Thinker não usa a rota). | — | não verificado em produção |

#### POST /v1/decisions (sem protocolo documentado)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Existência | Nenhuma fonte documenta a rota; o Thinker a usa (G6). | — | sonda 2026-12-07: `{"model":"openai/gpt-6-luna","input":"x"}` sem chave → 401 `{"status":401,"message":"Your API key is invalid, blocked or out of funds…"}` (não distingue rota inexistente) |

## Como o Thinker implementa hoje

Conferido no código em 2026-12-09 (Thinker v0.50.7):

- Registro: id `nous`, nome `NousResearch`, aliases `nousresearch`, `nous-research`, `nous research`, `requiresApiKey: true`, `minKeyLength: 10`, sem prefixo (`packages/shared/src/providers.ts:366-377`). Slots de URL `bothBasic` (inferência e modelos sobrescrevíveis, API e assinatura) (`packages/shared/src/provider-urls.ts:274`).
- Inferência: `NOUS_PORTAL_BASE = https://inference-api.nousresearch.com` (`packages/backend/src/routing/proxy/provider-endpoints.ts:241`); entrada `nous` com `openaiHeaders` (Bearer), `openaiPath` (`/v1/chat/completions`), formato `openai`, `stream_options.include_usage` (`provider-endpoints.ts:489-495`, `:126-138`). Sem `/v1/messages`, `/v1/responses` nem embeddings. Sem `tags`/`session_id`.
- Decisões: `DECISION_PROVIDER_ENDPOINTS.nous` → `POST https://inference-api.nousresearch.com/v1/decisions`, Bearer, `wireFormat: 'typesafe_systemone'`, timeout 5 s (`provider-endpoints.ts:1029-1035`); capacidade `partial`, nativa, para `api_key` e `subscription` (`packages/shared/src/decision-capabilities.ts:282-296`). Adicionado em 0.48.0 (#590) sem fonte para a Nous.
- Id do modelo com barra é preservado (`packages/backend/src/routing/proxy/model-prefix.ts:39`).
- Descoberta: `GET https://inference-api.nousresearch.com/v1/models` com Bearer, `parseOpenRouter` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:97`, `:1568-1572`, `:753-807`). Filtra `:batch`, `expiration_date` vencida e saídas não-texto; lê `prompt`, `completion`, `input_cache_read`, `input_cache_write` (`:813-829`); ignora `input_cache_write_1h`, `overrides` e `reasoning`; `capabilityReasoning: false`, `qualityScore: 3`.
- Cota e erro: regra `nousRule` para saldo zerado e janela esgotada, 402 genérico com 1 h, 401 credencial rejeitada 5 min, 429 por `retry-after`; leitura passiva de `x-nous-credits-*` e `x-ratelimit-*` (ver "Cotas, créditos e saldo", item 7).
- Frontend: link de chave `https://portal.nousresearch.com` (`packages/frontend/src/services/provider-api-key-urls.ts:48`), cartão do provedor (`packages/frontend/src/services/providers.ts:509-515`, `:731`), subtítulo "OpenRouter-backed models via NousResearch Portal" (`packages/frontend/src/i18n/locales/en/providerSetup.ts:366`).
- Assinatura `nous` = token colado (`packages/shared/src/subscription/configs.ts:215-226`); ver [sub-nous](../assinatura/sub-nous.md).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/credential-rejection-cooldown.ts`
- `packages/backend/src/routing/proxy/fallback-status-codes.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts` (sem entrada `nous`)
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `parseOpenRouter` só lia `prompt`/`completion`; custo de cache impreciso. | providers | [#417](https://github.com/patrickbrandao/thinker/issues/417) | resolvida (cache read/write lidos do catálogo) |
| G2 | degradação | Modelos com `expiration_date` vencida continuavam oferecidos. | providers | [#418](https://github.com/patrickbrandao/thinker/issues/418) | resolvida (filtro em `parseOpenRouter`) |
| G3 | oportunidade | `/v1/messages` e `/v1/responses` disponíveis em 253 modelos; o Thinker só fala Chat Completions. Para `anthropic/*` a rota nativa tem problema de cache conhecido (NousResearch/api#227), então não vale ainda. | providers | — | aberta |
| G4 | oportunidade | `pricing.overrides` (57 modelos, preço acima de N tokens de prompt), `input_cache_write_1h` e o objeto `reasoning` (`capabilityReasoning` fixo em `false`) não são usados. | providers | — | aberta |
| G5 | degradação | Saldo zerado num modelo pago volta como **404** `insufficient_credits_for_paid_model` (cliente oficial v0.23.6, `agent/error_classifier.py:175`). O Thinker faz fallback mas não esfria a rota (`quota-reset.ts:23`, `proxy-fallback.service.ts:1068`), então cada requisição paga uma ida à Nous antes de cair no próximo modelo. Sugestão: incluir `insufficient_credits_for_paid_model` (e `usage_window_and_credits_exhausted`) em `QUOTA_EXHAUSTED_RE` e deixar o 404 passar pelo `recordRateLimitCooldown` (já roda para 4xx). | backend-dev | [#657](https://github.com/patrickbrandao/thinker/issues/657) | resolvida em v0.48.5 (e6e5667a, `nousRule`) |
| G6 | degradação | O Thinker manda decisões da Nous para `POST /v1/decisions` (`provider-endpoints.ts:1029-1035`), rota que nenhuma fonte documenta (catálogo, OpenAPI, Hermes). Se não existir, toda decisão roteada à Nous falha e cai no fallback. Precisa de captura; se falhar, remover `nous` de `DECISION_PROVIDER_ENDPOINTS`/`decision-capabilities.ts`. (não confirmado) | providers | [#658](https://github.com/patrickbrandao/thinker/issues/658) | aberta |
| G7 | oportunidade | Leitura passiva de `x-ratelimit-*`/`x-nous-credits-*` feita em v0.49.0 (536d6ffa). Resta: num 429 da Nous, esfriar a **conexão** até o reset do balde só quando o próprio 429 traz `x-ratelimit-remaining-*` 0 (balde horário/minuto da conta), e tratar 429 sem balde zerado como capacidade de upstream (só pular o modelo). Hoje todo 429 vira cooldown curto por rota (`quota-reset.ts:446`, sem caso 429). Confirmado pelo cliente oficial v1.0.0 (`record_turn_rate_limit`). Sem issue. | backend-dev | — | aberta (parcial) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Catálogo público lido (383 modelos), `/v1/messages` e 404 de modelo desconhecido observados; docs da API do Portal indisponíveis (429). Issues #417 e #418 abertas.
- 2026-12-07: revisão completa + rodada de cotas. OpenAPI público do Portal encontrado (limites RPM/TPM por plano, x402, modelos Hermes); cobrança da chave confirmada como créditos pré-pagos, nunca a franquia do plano; catálogo com 405 entradas e campos novos; sinais de saldo/limite do Hermes v0.23.6 (`x-ratelimit-*`, `x-nous-credits-*`, 404 `insufficient_credits_for_paid_model`, 402 `usage_window_and_credits_exhausted`, 401 "out of funds" por sonda). Nova subseção "Cotas, créditos e saldo" e `### Formato na rede` preenchido. G1 e G2 confirmadas resolvidas; G5 (#657) e G6 (#658) novas com issue; G7 oportunidade.
- 2026-12-09: revisão periódica. Catálogo 414 entradas (modelos e aposentadorias novas, `mistral-medium-3-5` sem data), OpenAPI e página de cobrança sem mudança. Hermes v1.0.0: 403 da Nous = bloqueio de política; 429 só esfria pelo balde do próprio 429; limite do plano Free. G5 marcada resolvida (v0.48.5); G7 reduzida ao tratamento de 429 (leitura passiva feita em v0.49.0); G6 segue aberta.
