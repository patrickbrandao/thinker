---
id: api-xai
categoria: api
entidade: xAI
agente: api-xai
thinker_ids: [xai]
revisado_em: 2026-12-09
versao_observada: docs.grok.com 2026-12-09 (release notes até nov/2026, sem entrada de dezembro); @grok/sdk 0.2.13; xai-sdk 1.21.0
---

# xAI (acesso por API)

Especificação mantida pelo agente `api-xai` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

API em `https://api.x.ai/v1` (global) ou `https://us.api.x.ai/v1` (região EUA, +10%), chave `xai-...` em `Authorization: Bearer`. A documentação mudou para `docs.grok.com` (o xAI agora assina "SpaceXSI"; `docs.x.ai` redireciona com 301). A Responses API é o protocolo principal; Chat Completions é "legacy" e conta tokens de raciocínio **fora** de `completion_tokens`. Catálogo de texto atual: `grok-4.7` (recomendado), `grok-4.6`, `grok-4.5`, `grok-4.3`, `grok-4.20-0309-*`; `grok-build-0.1` saiu do ar em 2026-11-19. Cobrança pré-paga (créditos) com fatura mensal opcional; limites por modelo em RPS e TPM por tier de gasto. Saldo só é legível com **chave de management** separada; a chave de inferência só informa se está bloqueada (`GET /v1/api-key`). Escopo da assinatura (Grok OAuth, Grok Build) fica em `sub-xai`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice da doc (llms.txt, páginas em `.md`) | <https://docs.grok.com/llms.txt> | 2026-12-09 |
| Models and pricing | <https://docs.grok.com/developers/models.md>, <https://docs.grok.com/developers/pricing.md> | 2026-12-09 |
| Release notes | <https://docs.grok.com/developers/release-notes.md> | 2026-12-09 (até "November"; nada novo em dezembro) |
| Rate limits | <https://docs.grok.com/developers/rate-limits.md> | 2026-12-09 |
| Debugging errors (códigos HTTP) | <https://docs.grok.com/developers/debugging.md> | 2026-12-07 |
| Cost tracking (`cost_in_usd_ticks`) | <https://docs.grok.com/developers/cost-tracking.md> | 2026-12-07 |
| Billing (console) | <https://docs.grok.com/console/billing.md>, <https://docs.grok.com/developers/faq/billing.md> | 2026-12-07 |
| REST: Chat Completions | <https://docs.grok.com/developers/rest-api-reference/inference/chat-completions.md> | 2026-12-07 |
| REST: Responses | <https://docs.grok.com/developers/rest-api-reference/inference/responses.md> | 2026-12-07 |
| REST: Models | <https://docs.grok.com/developers/rest-api-reference/inference/models.md> | 2026-12-07 |
| REST: Account (`/v1/api-key`, tokenize) | <https://docs.grok.com/developers/rest-api-reference/inference/other.md> | 2026-12-07 |
| REST: Legacy (`/v1/messages` deprecado) | <https://docs.grok.com/developers/rest-api-reference/inference/legacy.md> | 2026-12-09 |
| Management API (auth, billing) | <https://docs.grok.com/developers/rest-api-reference/management/billing.md>, <https://docs.grok.com/developers/rest-api-reference/management/auth.md>, <https://docs.grok.com/developers/management-api-guide.md> | 2026-12-07 |
| Streaming, function calling, tool call ids | <https://docs.grok.com/developers/model-capabilities/text/streaming.md>, <https://docs.grok.com/developers/tools/function-calling.md>, <https://docs.grok.com/developers/advanced-api-usage/troubleshooting-tool-call-ids.md> | 2026-12-07 |
| Regional endpoints, priority | <https://docs.grok.com/developers/advanced-api-usage/regions.md>, <https://docs.grok.com/developers/advanced-api-usage/priority-processing.md> | 2026-12-07 |
| SDK TypeScript oficial | npm `@grok/sdk` (repo `xai-org/xai-sdk-ts`) | 0.2.13 (2026-12-01) |
| SDK Python oficial | <https://github.com/xai-org/xai-sdk-python> (PyPI `xai-sdk`) | 1.21.0 (2026-10-23; não relido em detalhe) |
| Grok Build (cliente oficial, código aberto) | <https://github.com/xai-org/grok-build>; mapa e pesquisa ficam com `sub-xai` | main 2026-09-29 (só `api_key_probe.rs` lido) |
| Status | <https://status.x.ai> (RSS `feed.xml`) | 2026-12-09 (incidentes de 07/12 só em Grok Build/Grok Bot, nenhum na API) |

Fontes mortas: `https://docs.x.ai/docs/...` (301 para `docs.grok.com/docs/...`, conferido 2026-12-09; vários caminhos antigos, como `key-information/consumption-and-rate-limits`, dão 404 no destino).

Mapa de código-fonte: sem agente próprio para a API. O cliente oficial com código aberto (`grok-build`) pertence a `sub-xai`.

## Contrato

### Endpoints e protocolos

- Base URL global `https://api.x.ai/v1`; o xAI pode rotear entre regiões. Região EUA: `https://us.api.x.ai/v1`, mesmas chaves, só `grok-4.7` e `grok-4.6`, tokens 10% mais caros ([regions](https://docs.grok.com/developers/advanced-api-usage/regions.md), 2026-12-07).
- Auth: `Authorization: Bearer <XAI_API_KEY>`. Sem credencial: 401 `{"code":"unauthenticated:no-credentials","error":"No credentials presented."}` (sonda 2026-12-07).
- `POST /v1/responses` (principal; também `GET/DELETE /v1/responses/{id}`, `POST /v1/responses/compact`, modo WebSocket). `POST /v1/chat/completions` (legacy, sem data de desligamento). `grok-4.20-multi-agent-0309` só na Responses.
- `POST /v1/messages` (Anthropic) e `POST /v1/complete`: **deprecados** ([legacy](https://docs.grok.com/developers/rest-api-reference/inference/legacy.md)). `POST /v1/completions` legacy.
- Outros: `GET /v1/api-key`, `POST /v1/tokenize-text`, Batch, Files, deferred completions, imagem/vídeo/voz.
- Campos recentes: `service_tier` (`default|priority|fast`; resposta informa o tier aplicado, prêmio só quando `priority` é confirmado), `safety_identifier` (o `user` continua aceito), `guidelines` (moderação), `prompt_cache_key` (ou cabeçalho `x-grok-conv-id`) para afinidade de cache.

### Modelos

`GET /v1/models` lista os modelos da chave e agora traz metadados ricos: `context_length`, preços em centavos de USD por 100M tokens (`prompt_text_token_price`, `cached_prompt_text_token_price`, `completion_text_token_price` e as variantes `_long_context`), `long_context_threshold`, `capabilities.reasoning_effort` e `default_reasoning_effort`, `aliases` ([models REST](https://docs.grok.com/developers/rest-api-reference/inference/models.md), 2026-12-07). Há também `/v1/language-models`, `/v1/image-generation-models`, `/v1/video-generation-models`.

| Id | Contexto | Observações |
|---|---|---|
| `grok-4.7` | 500k | recomendado; esforço `low|medium|high|xhigh` (padrão `high`); sempre devolve `reasoning.encrypted_content` na Responses; servido na região EUA |
| `grok-4.6` | 500k | esforço igual ao 4.7; região EUA |
| `grok-4.5` | 500k | `low|medium|high` |
| `grok-4.3` | 1M | |
| `grok-4.20-0309-reasoning` / `-non-reasoning` | 1M | `logprobs` ignorado |
| `grok-4.20-multi-agent-0309` | 1M | só Responses; esforço controla 4 ou 16 agentes |

Retirados: `grok-build-0.1` (fim de vida 2026-11-19), `grok-imagine-image-quality`/`-pro` (servidos por `grok-imagine-image-2.0` low), `grok-voice-transcribe-1.0`. `grok-voice-2.0` deprecado. "Grok 4.7 Fast" existe só no Cursor e no Grok Build, não na API pública. Aliases: `<modelo>` = estável, `<modelo>-latest`, `<modelo>-<data>` fixo. Sem limite de saída de texto publicado; `max_completion_tokens`/`max_output_tokens` padrão 128.000 e não contam raciocínio.

### Capacidades

- Ferramentas: function calling com chamadas paralelas por padrão (`parallel_tool_calls: false` desliga); server-side Web Search, X Search, code execution, MCP, file search.
- Visão: JPEG, PNG, WebP e ICO, até 25 MiB por imagem, mínimo 8 px por lado e 512 px no total, URLs `https://` que baixem em 5 s ([models](https://docs.grok.com/developers/models.md)).
- Raciocínio: não desliga nos modelos de raciocínio; `presence_penalty`, `frequency_penalty` e `stop` são rejeitados neles. Chat Completions expõe `reasoning_content`; Responses expõe resumo (`reasoning_summary_text`) e `encrypted_content`, que deve voltar inalterado nos turnos seguintes. Responses aceita `reasoning.effort` e `reasoning.summary` (este "só por compatibilidade", sempre `detailed`); `reasoning_effort` no topo é alternativa lida só se `reasoning` faltar.
- Structured outputs: suportado (página própria; detalhes não relidos).
- Prompt caching automático; `prompt_cache_key` ou `x-grok-conv-id` aumenta acerto; sem garantia de hit.

### Streaming e uso

- Chat Completions: `usage` com `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.{text_tokens,audio_tokens,image_tokens,cached_tokens}`, `completion_tokens_details.{reasoning_tokens,...}`, `server_side_tool_usage_details`, `cost_in_usd_ticks`. **`completion_tokens` não inclui `reasoning_tokens`**: no exemplo oficial 32 + 9 + 94 = 135 = `total_tokens` ([chat-completions REST](https://docs.grok.com/developers/rest-api-reference/inference/chat-completions.md); LiteLLM faz a mesma leitura em `litellm/llms/xai/chat/transformation.py`, `fold_reasoning_tokens_into_completion`).
- Responses: `input_tokens`, `input_tokens_details.cached_tokens`, `output_tokens` (inclui raciocínio: exemplo de stream 294 com 252 de raciocínio), `output_tokens_details.reasoning_tokens`, `total_tokens`, `cost_in_usd_ticks`.
- `cost_in_usd_ticks`: custo real cobrado (descontos e ferramentas incluídos), 1 USD = 1e10 ticks; vem em toda resposta e no último chunk de stream ([cost tracking](https://docs.grok.com/developers/cost-tracking.md)).

### Preços

Por 1M tokens (entrada / entrada em cache / saída); a partir de 200k tokens no prompt a requisição inteira usa a faixa longa ([models](https://docs.grok.com/developers/models.md), 2026-12-07):

| Modelo | Curta | Longa (>=200k) |
|---|---|---|
| `grok-4.7`, `grok-4.6` | 2,00 / 0,50 / 6,00 | 4,00 / 1,00 / 12,00 |
| `grok-4.5` | 2,00 / 0,30 / 6,00 | 4,00 / 0,60 / 12,00 |
| `grok-4.3`, `grok-4.20-*` | 1,25 / 0,20 / 2,50 | 2,50 / 0,40 / 5,00 |

Tokens de raciocínio são cobrados como saída. Região EUA: +10%. Prioridade: tarifa premium (ver pricing). Imagem US$0,02 a 0,04 por imagem; vídeo US$0,02 a 0,08 por segundo.

### Limites e erros

- Limites por modelo: RPS (RPM/48, mínimo 2) e TPM, por tier de gasto acumulado desde 2026-01-01: T0 US$0, T1 US$50, T2 US$250, T3 US$1.000, T4 US$5.000, Enterprise sob consulta; tiers não regridem ([rate limits](https://docs.grok.com/developers/rate-limits.md)).
  - `grok-4.7`/`4.6`/`4.5`: RPS 150 a 500, TPM 50M a 100M (T0 a T4).
  - `grok-4.3`/`4.20-0309-*`: RPS 37 a 208, TPM 10M a 85M.
  - `grok-4.20-multi-agent-0309`: RPS 9 a 56, TPM 2,5M a 21M.
- Todo token conta no TPM (inclusive cache e raciocínio). Chaves podem ter `qps`, `qpm` e `tpm` próprios definidos pela Management API.
- Códigos ([debugging](https://docs.grok.com/developers/debugging.md)): 400 (argumento inválido, **ou chave incorreta**), 401 (sem/invalid token), 403 (sem permissão, chave ou time bloqueado), 404 (modelo ou URL), 405, 415, 422, 429 (rate limit). O SDK TS trata 529 como "overloaded" e retenta 429 respeitando `Retry-After` (`@grok/sdk@0.2.13` `dist/http.js` `retryDelayMs`, `dist/constants.js` `RETRYABLE_STATUS`).
- Créditos esgotados: ver "Cotas, créditos e saldo".

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Pré-pago por time: créditos comprados no console (auto top-up opcional, mínimo US$5) e consumidos na hora de cada requisição; ordem: créditos promocionais/gratuitos, pré-pagos, depois fatura mensal se o "invoiced spending limit" for maior que US$0 (padrão US$0: requisições são rejeitadas quando os créditos acabam) ([billing](https://docs.grok.com/console/billing.md), [FAQ](https://docs.grok.com/developers/faq/billing.md)). Não há janelas (5 h, semanal) nem requisições premium; o único limite temporal é RPS/TPM por modelo e tier (acima). Sem tier gratuito documentado para a API.

**2. Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Uso |
|---|---|---|---|
| `GET https://api.x.ai/v1/api-key` | a mesma chave de inferência | `redacted_api_key`, `api_key_id`, `team_id`, `user_id`, `name`, `acls[]`, `create_time`, `modify_time`, `modified_by`, `team_blocked`, `api_key_blocked`, `api_key_disabled` (doc diz "Unix timestamp", exemplo mostra RFC 3339) | não informa saldo nem limites; diz se a chave/time está bloqueado e dá o `team_id`. Sem custo de inferência. O Grok Build o usa como sonda de 400 ms antes de anunciar a chave (`xai-org/grok-build` `crates/codegen/xai-grok-login/src/api_key_probe.rs`, blob `4f6355b`): 200 com algum flag `*_blocked`/`disabled` ou 400 a 403 = inutilizável; 429/5xx = retenta uma vez. SDK TS: `client.account.apiKey()` (`dist/resources/account.js`). |
| `GET https://management-api.x.ai/v1/billing/teams/{team_id}/prepaid/balance` | **chave de management** (console > Settings > Management Keys; exige permissão "Management Keys") | `total.val` (centavos de USD, string; negativo = crédito disponível, ex. `"-1000"` = US$10) e `changes[]` (`changeOrigin` PURCHASE/SPEND/REFUND/MANUAL/AUTO_PURCHASE, `amount.val`, `createTime`) | saldo pré-pago ([billing REST](https://docs.grok.com/developers/rest-api-reference/management/billing.md)) |
| `GET .../billing/teams/{team_id}/postpaid/invoice/preview` | management | `coreInvoice.{amountAfterVat, prepaidCredits.val, prepaidCreditsUsed.val, lines[]}`, `effectiveSpendingLimit`, `billingCycle{year,month}` (centavos de USD) | gasto do mês e limite efetivo |
| `GET .../billing/teams/{team_id}/postpaid/spending-limits` | management | `spendingLimits.{softSl, effectiveSl, effectiveHardSl, hardSlAuto, hardSlOverride}.val` (centavos) | teto mensal pós-pago; a API para quando créditos acabam e o pós-pago atinge o soft limit |
| `POST .../billing/teams/{team_id}/usage` | management | séries `timeSeries[].{group, dataPoints[].{timestamp, values}}`, `limitReached`; valores `usd`, `units`, `items`, `transactions`; agrupa por `unit_type`, `description`, `api_key_id`, `unit_price` | uso histórico (mesmos dados do Usage Explorer) |
| `GET https://management-api.x.ai/auth/teams/{teamId}/models` | management | por modelo: `rps`, `rpm`, `tpm`, `rph`, `rpd`, `tier`, preços, `longContextThreshold` | limites efetivos do time ([auth REST](https://docs.grok.com/developers/rest-api-reference/management/auth.md)) |
| `GET https://management-api.x.ai/auth/management-keys/validation` | management | metadados da chave | validar a chave de management; sem credencial devolve 401 `{"code":16,"message":"No credentials presented. [WKE=unauthenticated:no-credentials]","details":[]}` (sonda 2026-12-07) |

Nenhum endpoint de saldo aceita a chave de inferência. Frequência: a doc não publica limite para a Management API; polling de minutos é razoável (não confirmado). Nenhum endpoint não documentado encontrado.

**3. Cabeçalhos de resposta.** A doc não publica cabeçalhos `x-ratelimit-*`. A sonda sem credencial (2026-12-07) e um 403 de créditos registrado por terceiro (`os-tack/find-the-needle` `smoke-logs/grok-4.3-native.log`, 2026-06-13) mostram só cabeçalhos do Cloudflare (`cf-ray`, `server`, `access-control-expose-headers: *`), sem `x-ratelimit-*` nem `retry-after`. O SDK TS lê `x-request-id` (erros) e envia `x-client-request-id`; honra `Retry-After` se vier. Em respostas 200 e 429 reais: não verificado.

**4. Erros de cota/saldo.**

| Situação | Status | Corpo | Reset |
|---|---|---|---|
| Rate limit (RPS/TPM do modelo ou da chave) | 429 | `{code, error}` com texto livre (não confirmado) | segundos; sem cabeçalho de reset documentado |
| Créditos esgotados ou limite mensal atingido | **403** (também visto como 429) | `{"code":"permission-denied"` ou `"The caller does not have permission to execute the specified operation"` (403) / `"Some resource has been exhausted"` (429)`,"error":"Your team <id> has either used all available credits or reached its monthly spending limit. ..."}` (não confirmado: só terceiros, `openclaw/openclaw` `src/agents/failover/failover-classification.billing.cases.ts`) | só com compra de créditos ou aumento de limite; sem horário |
| Time novo sem créditos | 403 | `"... does not have any credits or licenses ..."` (não confirmado) | idem |
| Chave/time bloqueado | 403 | — | manual |

O corpo de erro do xAI tem `error` como **string**, não objeto OpenAI.

**5. Terceiros.** LiteLLM prefere `cost_in_usd_ticks` ao cálculo local e dobra raciocínio em `completion_tokens`; OpenClaw classifica o 403/429 de créditos como "billing". Nenhum leitor de saldo de terceiros usando a chave de inferência foi achado.

**6. Recomendação para o Thinker.**
- Sem chave extra: (a) ler `GET /v1/api-key` ao salvar a chave e em polling lento (ex. 15 min) ou após um 403, para mostrar "chave/time bloqueado" e o `team_id`; não gasta inferência; (b) somar localmente `usage.cost_in_usd_ticks` por chave para "gasto real" (base para orçamento local); (c) tratar o 403/429 "used all available credits" como cota esgotada (G5).
- Com chave de management opcional (campo extra na conta, guardado cifrado): saldo pré-pago (`prepaid/balance` → `-total.val/100` USD), gasto do mês e limite (`invoice/preview`, `spending-limits`) e limites por modelo (`auth/teams/{id}/models`). Risco: chave de management dá poder de escrita (criar/apagar chaves, top-up); pedir chave com o menor escopo possível e só fazer GET; o `team_id` vem de `/v1/api-key`.
- Rate limit: sem cabeçalhos, só inferência por 429 e contagem local de RPS/TPM contra a tabela por tier.

**7. O que o Thinker já faz.** 403/429 com "used all available credits", "run out of credits" ou "free-usage-exhausted" vira cota `xai_credits` no escopo da conexão (`packages/backend/src/routing/proxy/quota-reset.ts:439-444`, `:718`), resolvendo G5. `usage.cost_in_usd_ticks` é lido como custo exato (`packages/backend/src/routing/proxy/stream-writer.ts:264-275`) e prevalece sobre a estimativa local (`packages/backend/src/routing/proxy/proxy-message-recorder.ts:548-554`). Não há adaptador de polling para conexão `xai` por chave de API: `/v1/api-key` e a Management API não são consultados (`packages/backend/src/quota/poll/client-adapters.ts:1119-1125` cobre só a assinatura) (G8).

### Formato na rede

Base: [OpenAI Chat Completions e Responses](api-openai.md#formato-na-rede). Só as diferenças.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Extras: `reasoning_effort` (`low|medium|high|xhigh` conforme modelo), `service_tier`, `safety_identifier`, `guidelines`, `search_parameters`/ferramentas server-side. `max_tokens` deprecado em favor de `max_completion_tokens` (padrão 128.000, não conta raciocínio). Modelos de raciocínio rejeitam `presence_penalty`, `frequency_penalty`, `stop`; `logprobs` ignorado em grok-4.20+. Papéis em qualquer ordem. | doc chat-completions REST (2026-12-07) | não verificado em produção |
| Resposta | `id` UUID; `message.reasoning_content`; `citations`, `output_files`; `service_tier` sempre presente (`default|priority|fast`); `finish_reason` `stop|length|end_turn` | doc chat-completions REST (2026-12-07) | não verificado em produção |
| Uso | `completion_tokens` **exclui** `reasoning_tokens` (total = prompt + completion + reasoning); `prompt_tokens_details.{text_tokens,image_tokens,audio_tokens,cached_tokens}`; `server_side_tool_usage_details`; `cost_in_usd_ticks` | doc chat-completions REST e cost-tracking (2026-12-07); LiteLLM `xai/chat/transformation.py` (main 2026-12-07) | não verificado em produção |
| Stream | `data:`-only SSE, `[DONE]`; chunks trazem `delta.reasoning_content` antes de `content`; exemplo da doc mostra `usage` em cada chunk; com `include_usage`, custo só no último chunk (`choices` vazio) | doc streaming e cost-tracking (2026-12-07) | não verificado em produção |
| Ferramentas | Chamada de função chega **inteira num único chunk**, não em pedaços; paralelas por padrão, `parallel_tool_calls: false` limita a uma. Formato do id em Chat: não documentado | doc function-calling (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` (texto/resumo); sem campo para conteúdo cifrado em Chat | doc reasoning/streaming (2026-12-07) | não verificado em produção |
| Erro | Corpo `{"code":"<string>","error":"<string>"}` (não `{error:{message,type}}`); 401 sem credencial `unauthenticated:no-credentials`; sem `x-ratelimit-*`; `x-request-id` lido pelo SDK | sonda 2026-12-07 (POST sem credencial: 401, corpo acima, só cabeçalhos Cloudflare/CORS); `@grok/sdk@0.2.13` `dist/errors.js` | sonda 2026-12-07 |

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `reasoning.effort` aceito; `reasoning.summary` só por compatibilidade; `reasoning_effort` no topo como alternativa; `prompt_cache_key`; `service_tier`; `safety_identifier`; `guidelines`; `max_output_tokens` (padrão 128.000, não conta raciocínio) | doc responses REST (2026-12-07) | não verificado em produção |
| Resposta | `grok-4.7` sempre devolve item de raciocínio com `encrypted_content`, mesmo sem `include` | doc models (2026-12-07) | não verificado em produção |
| Uso | `output_tokens` inclui raciocínio (como OpenAI); `cost_in_usd_ticks` extra | doc streaming (exemplo 294/252) e responses REST (2026-12-07) | não verificado em produção |
| Stream | `event:` + `data:` SSE com `sequence_number`; ordem: `response.created`, `response.in_progress`, `output_item.added`, `reasoning_summary_part.*`, `reasoning_summary_text.delta/.done`, `content_part.*`, `output_text.delta/.done`, `response.completed` (com `usage`); **sem `[DONE]`** | doc streaming (2026-12-07) | não verificado em produção |
| Ferramentas | `function_call` com `id` `fc_...` e `call_id` `call-<hex>-<n>` (ex. `call-5faadddf-0`); resultado `function_call_output` liga por `call_id`; `call_id` vazio é aceito (bug do cliente); cada chamada deve receber exatamente um resultado na mesma requisição | doc troubleshooting-tool-call-ids (2026-12-07) | não verificado em produção |
| Raciocínio | Reenviar itens de raciocínio com `encrypted_content` inalterados; 400 com menção a raciocínio indica item descartado (SDK reescreve a mensagem) | doc reasoning; `@grok/sdk@0.2.13` `dist/errors.js` `rewriteStatusMessage` | não verificado em produção |
| Erro | Mesmo corpo `{code, error}` da Chat | sonda 2026-12-07 (POST sem credencial: 401) | sonda 2026-12-07 |

## Como o Thinker implementa hoje

- Provider `xai`, prefixo `xai-`, tamanho mínimo 50, aliases OpenRouter `xai` e `x-ai` (`packages/shared/src/providers.ts:526-537`). Inferência de provider por `^grok-` (`packages/shared/src/provider-inference.ts:13`).
- Endpoint `xai`: `https://api.x.ai`, formato `openai`, Bearer, `/v1/chat/completions`, `stream_options` de uso OpenAI (`packages/backend/src/routing/proxy/provider-endpoints.ts:496-502`). Endpoint `xai-responses`: mesma base, `/v1/responses`, formato `chatgpt` (`provider-endpoints.ts:503-508`). URLs editáveis por conta (permite `us.api.x.ai`), commit 1d01902d.
- Seleção da Responses: `apiMode === 'responses'` ou modelo `^grok-.*multi-agent(-|$)` (`packages/backend/src/routing/proxy/provider-client.ts:756-771`, `packages/backend/src/common/constants/xai-models.ts:7`). Na Responses: `stream` do cliente, `max_output_tokens` mapeado, `prompt_cache_key` com hash; `reasoning` **não** mapeado porque `mapReasoningEffort` exige endpoint OpenAI ou `acceptsReasoningSummary` (`provider-client.ts:1024-1031`).
- `reasoning_effort` mantido no Chat (`REASONING_EFFORT_ENDPOINTS`, `provider-client-converters.ts:137-146`, `:506`); `service_tier` e `metadata` removidos para não-OpenAI (`OPENAI_ONLY_FIELDS`, `provider-client-converters.ts:125-135`). Política por modelo remove penalidades e `stop` em `grok-4.3+` e `grok-build` (`packages/backend/src/routing/proxy/param-policy.ts:135-136`, `:394-396`).
- Cabeçalho `x-grok-conv-id` com a chave de sessão (`packages/backend/src/routing/proxy/provider-hooks.ts:100`).
- Descoberta: `https://api.x.ai/v1/models`, `parseOpenAI` (só `id`), filtro `/imagine/i` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:531`, `:1578-1582`); contexto e preço vêm de catálogos (models.dev/OpenRouter), não do `/models`.
- Uso e custo: `outputTokens = usage.completion_tokens` (`packages/backend/src/routing/proxy/proxy-message-recorder.ts:529`, `:1293`), sem somar `reasoning_tokens` no xAI (G6). `cost_in_usd_ticks` vira `reported_cost_usd` (`stream-writer.ts:264-266`, 1e10 ticks por USD) e define o custo gravado (`proxy-message-recorder.ts:548-554`).
- Cota: regra própria `xaiRule` (`packages/backend/src/routing/proxy/quota-reset.ts:439-444`) classifica créditos esgotados como `xai_credits` e esfria a conexão (commit e6e5667a, #668).
- `grok-build-0.1` ainda listado no catálogo da assinatura (`packages/shared/src/subscription/configs.ts:340-343`), escopo de `sub-xai`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/proxy-message-recorder.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/common/constants/xai-models.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`

Código da assinatura (OAuth), tratado em `sub-xai`: `packages/backend/src/routing/oauth/xai/`, `packages/backend/src/routing/proxy/oauth-credentials.ts`, `packages/shared/src/subscription/configs.ts`.
- Leitura passiva de cota (`packages/backend/src/quota/quota-header-reader.ts`): o xAI não manda cabeçalho de cota; o retrato da conexão (`provider_quota_snapshots`) só recebe o custo exato e o estado de cota esgotada. Nenhuma chamada extra ao provedor para chave de API.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `presence_penalty`, `frequency_penalty` e `stop` repassados a modelos de raciocínio | providers | [#433](https://github.com/patrickbrandao/thinker/issues/433) | resolvida (política de parâmetros: `param-policy.ts:394`) |
| G2 | degradação | `xai-responses` descarta o esforço de raciocínio do cliente; a doc confirma `reasoning.effort` (e `reasoning.summary` por compatibilidade). Sugestão: `acceptsReasoningSummary` (ou flag de esforço) em `xai-responses` (`provider-client.ts:1024-1027`, `provider-endpoints.ts:503-508`) | providers | [#638](https://github.com/patrickbrandao/thinker/issues/638) | resolvida (2026-12-13, v0.58.0 a v0.60.0) |
| G3 | oportunidade | Faixa longa (>=200k) e `usage.cost_in_usd_ticks` (custo real, 1e10 ticks/USD) não usados; custo local subestima pedidos longos, região EUA (+10%) e prioridade | backend-dev | — | resolvida em 536d6ffa (#669): `cost_in_usd_ticks` lido como custo exato (`stream-writer.ts:264-266`). Resta só a estimativa local sem faixa longa quando o campo falta (raro) |
| G4 | oportunidade | `service_tier: "priority"` e `safety_identifier` não encaminhados; itens `reasoning.encrypted_content` do grok-4.7 não preservados entre turnos | providers | — | aberta |
| G5 | degradação | 403 (ou 429) "used all available credits or reached its monthly spending limit" não era reconhecido como cota esgotada | backend-dev | [#630](https://github.com/patrickbrandao/thinker/issues/630) | resolvida em e6e5667a (#668): `xaiRule` em `quota-reset.ts:439-444` |
| G6 | degradação | Chat Completions do xAI não inclui `reasoning_tokens` em `completion_tokens`; o Thinker registra só `completion_tokens` (`proxy-message-recorder.ts:526`, `:1284`) e subestima saída, custo e limites de token em grok-4.x | providers | [#634](https://github.com/patrickbrandao/thinker/issues/634) | aberta |
| G7 | oportunidade | `GET /v1/models` agora traz `context_length`, preços (curta e longa), `long_context_threshold` e `capabilities.reasoning_effort`; `parseOpenAI` só lê `id` (`provider-model-fetcher.service.ts:1578-1582`) | providers | — | aberta |
| G8 | oportunidade | Monitoramento: `GET /v1/api-key` (mesma chave; bloqueio de chave/time, `team_id`) e, com chave de management opcional, saldo pré-pago, fatura do mês, limite e limites por modelo. O poller de cota (#670/#671) não tem adaptador para `xai` por chave de API (`client-adapters.ts:1119-1125` só assinatura; nada em `documented-adapters.ts`) | backend-dev | — (sem issue; candidata a adaptador em `documented-adapters.ts`) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs.x.ai). Catálogo grok-4.3 a 4.7, build-0.1; G1 (#433) a G4.
- 2026-12-07: revisão completa e rodada de cotas. Doc migrou para docs.grok.com (llms.txt, páginas `.md`). `grok-build-0.1` fim de vida em 2026-11-19; `/v1/messages` deprecado; região EUA; `/v1/models` com metadados ricos; limites por tier e modelo; códigos HTTP e corpo `{code, error}` (sonda). Nova seção "Cotas, créditos e saldo" (`/v1/api-key`, Management API de billing). `Formato na rede` preenchido (doc+sonda). G1 resolvida; G2 com issue #638; novas G5 (#630), G6 (#634), G7, G8.
- 2026-12-09: revisão periódica. Fonte sem mudanças desde 07/12 (release notes sem dezembro, catálogo, preços, limites, `/v1/messages` deprecado sem data, SDKs `@grok/sdk` 0.2.13 e `xai-sdk` 1.21.0 iguais). No código: G5 resolvida (e6e5667a, `xaiRule`), G3 resolvida (536d6ffa, `cost_in_usd_ticks`); G8 continua aberta (poller sem adaptador `xai` por chave). Abertas: G2 (#638), G4, G6 (#634), G7, G8.
