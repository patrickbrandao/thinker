---
id: api-moonshot
categoria: api
entidade: Moonshot (Kimi API)
agente: api-moonshot
thinker_ids: [moonshot]
revisado_em: 2026-12-09
versao_observada: docs platform.kimi.ai 2026-12-09 (kimi-k3.1-pro, kimi-k3; K2 em aposentadoria; Admin API 2026-10-20-beta)
---

# Moonshot (Kimi API) (acesso por API)

Especificação mantida pelo agente `api-moonshot` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md). A assinatura Kimi Code é outro dossiê (`sub-moonshot`).

## Resumo

- Docs em `platform.kimi.ai` (`platform.moonshot.ai` redireciona). API em `https://api.moonshot.ai`. Chaves de `platform.kimi.ai` e de `platform.kimi.com` (China, `api.moonshot.cn`) são independentes: chave de uma plataforma na outra dá 401.
- Linha atual: **K3** (`kimi-k3.1-pro`, `kimi-k3.1-pro-highspeed`, `kimi-k3`), 1M de contexto, thinking sempre ligado, `reasoning_effort` `low|high|max`. **K2** (`kimi-k2.6`, `kimi-k2.7-code`, `kimi-k2.7-code-highspeed`) só para contas anteriores a 2026-11-01, retirada prevista no fim de dezembro de 2026. `moonshot-v1-*` e `kimi-k2.5` aposentados em 2026-08 (404).
- Cobrança **pré-paga em USD**, sem plano. Saldo consultável com a própria chave de inferência em `GET /v1/users/me/balance`. Limites de taxa por tier de recarga acumulada (Tier0 a Tier5).
- Três protocolos: Chat Completions (o que o Thinker usa), Responses e Anthropic Messages.
- Revisão 2026-12-09: nada mudou na fonte desde 2026-12-07 (changelog sem entradas de dezembro; só Hosted Agents e política de privacidade em novembro). No código, G5 (saldo zerado) e G8 (consulta de saldo) foram resolvidas; segue aberta G6 (preços semeados).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice das docs | <https://platform.kimi.ai/docs/llms.txt> | 2026-12-09 |
| Platform docs (overview) | <https://platform.kimi.ai/docs/overview> | 2026-12-07 |
| Introdução (rate limits) | <https://platform.kimi.ai/docs/introduction.md> | 2026-12-07 |
| Chat Completions (OpenAPI embutida) | <https://platform.kimi.ai/docs/api/chat.md> | 2026-12-07 |
| Saldo | <https://platform.kimi.ai/docs/api/balance.md> | 2026-12-07 |
| Pricing | <https://platform.kimi.ai/docs/pricing/chat> (tabelas só no HTML, não no `.md`) | 2026-12-09 (tabelas ainda vazias no fetch; valores do HTML lido em 2026-12-07, avisos de K2/batch/cache inalterados) |
| Recarga e limites (tiers) | <https://platform.kimi.ai/docs/pricing/limits> (tabela só no HTML) | 2026-12-07; tabela lida no HTML |
| Erros | <https://platform.kimi.ai/docs/api/errors.md> | 2026-12-07 |
| Modelos | <https://platform.kimi.ai/docs/models.md>, <https://platform.kimi.ai/docs/api/list-models.md> | 2026-12-09 |
| Changelog da plataforma | <https://platform.kimi.ai/docs/platform-changelog.md> | 2026-12-09 (último item: nov/2026, só Hosted Agents e privacidade) |
| Admin API (OpenAPI) | <https://platform.kimi.ai/docs/admin-api/openapi.yaml> | `2026-10-20-beta` |
| Ajuda: saldo e uso | <https://www.kimi.com/help/kimi-api/api-balance-and-usage> | 2026-12-07 |
| Terceiro: OpenUsage (leitor de saldo) | <https://github.com/janekbaraniewski/openusage> `internal/providers/moonshot/moonshot.go` | v0.26.3 (`887c087`) |

Sem agente próprio para este modo de acesso (o `kimi-cli` é da assinatura, mapa mantido por `sub-moonshot`).

## Contrato

### Endpoints e protocolos

Fonte: API overview e `llms.txt`, 2026-12-07.

- Base URL: `https://api.moonshot.ai` (OpenAI: `/v1`; Anthropic: `/anthropic`). China: `https://api.moonshot.cn`, conta e chaves separadas, saldo em CNY (OpenUsage, não confirmado na doc global).
- Auth: `Authorization: Bearer <chave>` (`MOONSHOT_API_KEY`). Chaves criadas em <https://platform.kimi.ai/console/api-keys>.

| Endpoint | Método | Protocolo |
|---|---|---|
| `/v1/chat/completions` | POST | OpenAI Chat Completions |
| `/v1/responses` | POST | OpenAI Responses (usado pelo Codex, guia `codex-kimi.md`) |
| `/anthropic/v1/messages` | POST | Anthropic Messages |
| `/v1/models` | GET | lista de modelos |
| `/v1/tokenizers/estimate-token-count` | POST | estimativa de tokens |
| `/v1/users/me/balance` | GET | saldo (ver Cotas) |
| `/v1/files` (+ `/{id}`, `/{id}/content`) | POST/GET | upload (100MB); ids novos com prefixo `file_` |
| `/v1/batches` (+ cancel) | | batch a 60% do preço; K3 também paga escrita de cache |
| `/v1/tools/search`, `/search_pro`, `/fetch` | POST | ferramentas Kimi, QPS próprio |
| `/v1/signatures/verify` | POST | verifica assinatura de requisição (abaixo) |
| `/v1/admin/organizations/*` | vários | Admin API, chave `sk-admin-*` (ver Cotas) |

- Request Signature (opcional): o cliente envia `X-Msh-Request-Nonce` (UUID v4) e recebe `Msh-Request-Timestamp` e `Msh-Request-Signature` (`reqsigv1_...`), verificáveis em `/v1/signatures/verify`. Fonte: OpenAPI em `api/chat.md`, 2026-12-07.
- Extensões: `thinking` no corpo (K2); `partial: true` na mensagem assistant; `prompt_cache_options` (K3).

### Modelos

- `GET /v1/models`: `{object:"list", data:[{id, object, created, owned_by, context_length, supports_image_in, supports_video_in, supports_reasoning}]}`.

| Id | Contexto | Estado |
|---|---|---|
| `kimi-k3.1-pro` | 1.048.576 | atual, carro-chefe; `max_completion_tokens` padrão 131072 |
| `kimi-k3.1-pro-highspeed` | 1.048.576 | atual, 2 a 3 vezes mais rápido |
| `kimi-k3` | 1.048.576 | geração anterior |
| `kimi-k2.7-code`, `kimi-k2.7-code-highspeed` | 262.144 | só contas anteriores a 2026-11-01; retirada fim de dez/2026 |
| `kimi-k2.6` | 262.144 | idem |

- Aposentados (404 "model not found"): `kimi-k2.5`, toda a série `moonshot-v1-*` (2026-08), `kimi-k2-*preview`, `kimi-k2-thinking*` (2026-05), `kimi-latest`, `kimi-thinking-preview`. Fonte: `models.md` e changelog, 2026-12-07.
- `k3`, `k3-256k`, `kimi-for-coding` são ids do Kimi Code (assinatura).

### Capacidades

- Visão: K3, K3.1 Pro e K2.x aceitam imagem e vídeo; `content` em array; imagem por data URL base64 ou `ms://<file-id>` (URL pública não aceita).
- Reasoning:
  - K3 / K3.1 Pro: thinking e Preserved Thinking sempre ligados; sem objeto `thinking`; `reasoning_effort` top-level `low|high|max` (padrão `max`).
  - `kimi-k2.6`: `thinking.type` `enabled` (padrão) ou `disabled`; `thinking.keep` `null` (padrão, descarta reasoning anterior) ou `"all"`.
  - `kimi-k2.7-code(-highspeed)`: só `thinking.type:"enabled"`; `disabled` retorna erro. Fonte: `api/chat.md`, 2026-12-07.
  - Com thinking e tools em K2, `tool_choice` só `auto` ou `none`.
- Parâmetros fixos: `temperature`, `top_p` 0.95, `n` 1, `presence_penalty` 0, `frequency_penalty` 0. K2 rejeita outros valores; K3 manda omitir.
- Multi-turno: devolver a mensagem assistant inteira, com `reasoning_content` e `tool_calls`.
- Structured output (`response_format` `json_object`/schema): suportado; não misturar com Partial Mode.
- Prompt caching: automático; K3 aceita `prompt_cache_options: {mode:"implicit", ttl:"5m"|"1h"}` (padrão `5m`). `prompt_cache_breakpoint` em `content` dá 400. `prompt_cache_key` não é documentado (não confirmado se é aceito ou ignorado).

### Streaming e uso

- `usage.prompt_tokens` é o total de entrada; `prompt_tokens_details.cached_tokens` (leitura) e `prompt_tokens_details.cache_write_tokens` (escrita) são disjuntos e somam com o restante não cacheado. O OpenAPI também lista `usage.cached_tokens` top-level. `completion_tokens_details.reasoning_tokens` traz o raciocínio.
- Em stream, uso só no chunk final com `choices: []`, exigindo `stream_options.include_usage: true`. A resposta Chat Completions não ecoa o TTL aplicado.
- 504 após 900 s sem resposta (página HTML): usar stream. A introdução fala em timeout de 2 h para a requisição.

### Preços

Fonte: HTML de <https://platform.kimi.ai/docs/pricing/chat>, 2026-12-07 (oficial). USD por MTok, sem impostos.

| Modelo | Input | Output | Cache hit | Escrita 5m | Escrita 1h |
|---|---|---|---|---|---|
| `kimi-k3.1-pro` | 2,00 | 10,00 | 0,20 | 2,00 | 4,00 |
| `kimi-k3.1-pro-highspeed` | 4,00 | 20,00 | 0,20 | 4,00 | 8,00 |
| `kimi-k3` | 3,00 | 15,00 | 0,30 | 3,00 | 6,00 |
| `kimi-k2.7-code` | 0,95 | 4,00 | 0,19 | n/a | n/a |
| `kimi-k2.7-code-highspeed` | 1,90 | 8,00 | 0,38 | n/a | n/a |
| `kimi-k2.6` | 0,95 | 4,00 | 0,16 | n/a | n/a |

- K3: escrita de cache cobrada pelo TTL (5m = preço de input, 1h = 2x input); tokens lidos do cache pagam só o preço de hit. Sem tiers por tamanho de contexto. Batch: 60%. Arquivos temporariamente grátis.

### Limites e erros

Ver `### Cotas, créditos e saldo` para tiers e erros de saldo.

| HTTP | `error.type` | Significado | Retentável |
|---|---|---|---|
| 400 | `invalid_request_error` / `content_filter` | requisição inválida, contexto excedido, filtro de segurança | não |
| 401 | `invalid_authentication_error` / `incorrect_api_key_error` | chave inválida, ausente ou de outra plataforma | não |
| 403 | `permission_denied_error` | API não liberada, IP fora da allowlist da organização | não |
| 404 | `resource_not_found_error` | modelo inexistente, aposentado ou sem acesso | não |
| 429 | `engine_overloaded_error` | sobrecarga do servidor (recarga não resolve) | sim, `Retry-After` e backoff |
| 429 | `exceeded_current_quota_error` | saldo insuficiente, conta desativada ou cota de tokens insuficiente | não (só após recarga) |
| 429 | `rate_limit_reached_error` | concorrência, RPM, TPM ou TPD da organização | sim após espera (TPD: no dia seguinte) |
| 499 | `client_closed_request` | cliente desconectou | condicional |
| 500 / 503 | `server_error`, `unexpected_output` / `server_unavailable` | falha do servidor | sim |
| 504 | HTML de gateway | 900 s sem resposta | condicional (usar stream) |

Fonte: `api/errors.md`, 2026-12-07.

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Pré-pago em USD (CNY em `.cn`), pay-as-you-go, sem plano nem janelas. Recarga mínima de US$1; ao acumular US$5 de recarga a conta ganha voucher de US$5. Desde 2026-09 o consumo é debitado 50% do saldo em dinheiro e 50% do voucher (quando um acaba, tudo sai do outro; contratos assinados seguem usando voucher primeiro). Há recarga automática e orçamento diário/mensal por projeto (pedidos do projeto são recusados ao atingir; aplicação com até ~10 min de atraso). Fontes: `pricing/limits`, changelog, ajuda `api-balance-and-usage`, 2026-12-07.

Limites de taxa por **recarga acumulada** (vouchers não contam), por usuário/organização (não por chave), compartilhados entre todos os modelos. Tabela do HTML de `pricing/limits`, 2026-12-07:

| Tier | Recarga acumulada | Concorrência | RPM | TPM | TPD | Web Search QPS |
|---|---|---|---|---|---|---|
| Tier0 | US$1 | 1 | 3 | 500.000 | 1.500.000 | 1 |
| Tier1 | US$10 | 15 | 100 | 2.000.000 | ilimitado | 3 |
| Tier2 | US$20 | 40 | 100 | 3.000.000 | ilimitado | 5 |
| Tier3 | US$100 | 50 | 200 | 3.000.000 | ilimitado | 10 |
| Tier4 | US$1.000 | 60 | 200 | 4.000.000 | ilimitado | 20 |
| Tier5 | US$3.000 | 100 | 300 | 5.000.000 | ilimitado | 50 |

- O TPM é contado com tokens de entrada **mais `max_completion_tokens`** (ou o padrão do modelo, 131072 em K3.1 Pro), não com a saída real. Em Tier0 um único pedido K3.1 Pro sem `max_completion_tokens` já reserva boa parte dos 500k TPM. Fonte: `introduction.md`, 2026-12-07.
- Limites podem ser reduzidos temporariamente sob carga; detecção de abuso aplica limitação irreversível.

**2. Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Documentado |
|---|---|---|---|
| `GET https://api.moonshot.ai/v1/users/me/balance` | a mesma chave de inferência (Bearer) | `{code:0, data:{available_balance, voucher_balance, cash_balance}, scode:"0x0", status:true}`; números em **USD** (float). `available_balance` = dinheiro + voucher; `<= 0` bloqueia inferência. `cash_balance` pode ser negativo (dívida), e então `available_balance` = `voucher_balance`. 401 com `{error:{message,type,code}}` | sim (`api/balance.md`) |
| `GET https://api.moonshot.ai/v1/users/me` | chave de inferência | `data.organization.{id, max_concurrency, max_request_per_minute, max_token_per_minute, max_token_quota}`, `data.project.id`, `data.access_key.id`, `data.user.{id, user_state, user_group_id}` | **não documentado**; visto só no OpenUsage v0.26.3 `internal/providers/moonshot/moonshot.go:32,77-96` (não confirmado) |
| `GET https://api.moonshot.ai/v1/admin/organizations/account` | Admin Key `sk-admin-*` com escopo `billing:read` (beta, só organizações verificadas) | `{available_balance, total_consume, total_recharge_amount, total_voucher_amount}` em **milli-cent** (int64) | sim (Admin API `2026-10-20-beta`) |
| `GET .../v1/admin/organizations/rate_limits` | Admin Key, `org:read` | `{max_concurrency, max_requests_per_minute, max_token_per_minute, max_token_per_day}` | sim |
| `GET .../v1/admin/organizations/projects/{pid}/spend_limits` | Admin Key, `org:read` | limites diário/mensal/total do projeto em milli-cent (`null` = ilimitado) | sim |
| `.../billings/daily_bills`, `product_bills`, `request_details`, `usage/{usage_type}` | Admin Key, `billing:read` | contas em milli-cent; dados do dia T só às 07:00 UTC+8 de T+1 | sim |

- Nenhum desses endpoints consome inferência. A doc não publica limite próprio para `/users/me/balance` (não confirmado se conta no RPM); a Admin API limita leituras a 60/min por organização. O OpenUsage consulta a cada 30 s; 1 a 5 min basta para saldo.
- A Admin API não aceita chave de inferência e vice-versa.

**3. Cabeçalhos da inferência.** A doc não publica `x-ratelimit-*` para Chat Completions; só cita `X-RateLimit-Limit`/`-Remaining`/`-Reset` nos 429 dos endpoints de busca web, e `Retry-After` no `engine_overloaded_error`. A sonda sem credencial (401) devolveu só `msh-request-id`, `x-msh-trace-id`, `msh-trace-mode` e cabeçalhos do Cloudflare, sem `x-ratelimit-*`. Se uma resposta 200 traz cabeçalhos de limite, só uma captura dirá.

**4. Erros de cota/saldo.** Todos chegam como **HTTP 429** com `error.type` distinto: `exceeded_current_quota_error` = saldo zerado/conta desativada (não volta sozinho; não há horário de reset, só recarga); `rate_limit_reached_error` = RPM/TPM/concorrência (segundos) ou TPD (reset no dia seguinte; fuso não documentado, provavelmente UTC+8, não confirmado); `engine_overloaded_error` = capacidade do servidor. Não há 402. A mensagem de saldo no fórum é "Your account is suspended due to insufficient balance, please recharge your account or check your plan and billing details" (não confirmado se é a atual). Orçamento de projeto atingido: código de erro não documentado (não confirmado).

**5. Terceiros.** OpenUsage v0.26.3 lê `/v1/users/me` e `/v1/users/me/balance` com a chave de API e usa um "high-water mark" local como teto do medidor, porque não há total recarregado no endpoint público. Nenhum outro (LiteLLM, ccusage) lê saldo Moonshot que eu tenha encontrado.

**6. Recomendação para o Thinker.**
- Viável e barato: polling de `GET /v1/users/me/balance` com a chave já guardada (a cada 5 a 15 min e logo após um `exceeded_current_quota_error`), mostrando `available_balance` em USD e a divisão dinheiro/voucher. Endpoint documentado, sem custo de inferência, sem questão de ToS. Não é phone-home: é tráfego para o provedor configurado.
- Passivo: classificar `exceeded_current_quota_error` como cota esgotada (cooldown longo) e `rate_limit_reached_error` com mensagem de TPD como esgotamento até o dia seguinte (G5).
- Opcional: `/v1/users/me` para mostrar tier (RPM/TPM/concorrência), mas é não documentado e pode mudar; usar só como enfeite, tolerando 404.
- Admin API: só para quem tiver chave admin; fora de escopo por exigir credencial extra.
- Riscos: `/users/me` não documentado; regiões `.ai`/`.cn` com moeda diferente; saldo atrasa em relação ao consumo real (dados de cobrança em tempo real "podem atrasar").

**7. O que o Thinker já faz.** `moonshotRule` classifica `exceeded_current_quota_error` como cota esgotada da conexão (`packages/backend/src/routing/proxy/quota-reset.ts:372-377`), e `moonshot` está em `BALANCE_ACCOUNT_SCOPE` para 402 (`quota-reset.ts:737-739`). `moonshotAdapter` consulta `GET /v1/users/me/balance` com a chave de inferência e expõe total, dinheiro e voucher, em CNY no host `.cn` (`packages/backend/src/quota/poll/documented-adapters.ts:310-338`). Não lê `/v1/users/me`. TPD (`rate_limit_reached_error` diário) não tem regra própria: o texto da mensagem não é documentado, então só uma captura dirá se a regra genérica o pega. O playground repassa cabeçalhos `x-ratelimit-*` se existirem (`packages/backend/src/playground/playground-response-headers.ts:18`).

### Formato na rede

#### `POST /v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `reasoning_effort` `low\|high\|max` (K3), `thinking:{type, keep}` (K2), `prompt_cache_options:{mode:"implicit", ttl}` (K3), `partial:true` em mensagem assistant. Amostragem fixa (ver Capacidades). Mensagem `system` com `tools` e sem `content` para tools dinâmicas. Imagem só data URL ou `ms://`. Cabeçalho opcional `X-Msh-Request-Nonce`. | doc <https://platform.kimi.ai/docs/api/chat.md> (2026-12-07) | não verificado em produção |
| Resposta | `choices[].message.{content, reasoning_content, tool_calls}`; `finish_reason` `stop\|length\|tool_calls`; `system_fingerprint` `fpv0_...`; id `chatcmpl-<24 hex>` | doc idem | não verificado em produção |
| Uso | `prompt_tokens` total; `prompt_tokens_details.{cached_tokens, cache_write_tokens}` disjuntos; `cached_tokens` também top-level (OpenAPI); `completion_tokens_details.reasoning_tokens`. Stream: só no chunk final (`choices:[]`), com `include_usage` | doc idem | não verificado em produção |
| Stream | SSE `data:`-only; primeiro delta `{role:"assistant", content:""}`, depois deltas `reasoning_content`, depois `content`; chunk de uso; `data: [DONE]` | doc idem | não verificado em produção |
| Ferramentas | Formato OpenAI. Id gerado pelo servidor no padrão `<nome>_<índice>_<8 hex>` (ex. `get_weather_0_4d9e2559`), não `call_...`. Resultado: `{role:"tool", tool_call_id, content}`. K2 com thinking: `tool_choice` só `auto`/`none`. Chamadas paralelas: não documentadas (não confirmado) | doc idem | não verificado em produção |
| Raciocínio | `reasoning_content` em texto, sem assinatura; deve voltar inalterado no histórico (K3 sempre preserva; K2.6 só com `thinking.keep:"all"`) | doc idem | não verificado em produção |
| Erro | `{error:{message, type}}` (sem `code` no 401 observado). Cabeçalhos `msh-request-id`, `x-msh-trace-id`, `msh-trace-mode`; sem `x-ratelimit-*` no 401. 504 em HTML. Erro dentro do stream após 200: não documentado | doc <https://platform.kimi.ai/docs/api/errors.md> (2026-12-07) | sonda 2026-12-07: POST sem credencial, `model:kimi-k3.1-pro`, `max_tokens:1` → 401 `{"error":{"message":"Incorrect API key provided","type":"incorrect_api_key_error"}}` |

#### `POST /v1/responses` e `POST /anthropic/v1/messages`

Pendente: o Thinker não usa essas superfícies para `moonshot`; diferenças em relação a [OpenAI Responses](api-openai.md#formato-na-rede) e [Anthropic Messages](api-anthropic.md#formato-na-rede) não pesquisadas nesta rodada (docs em `api/responses.md` e `api/messages.md`).

## Como o Thinker implementa hoje

Estado conferido no código em 2026-12-09 (commit ee8669e6):

- Chat Completions em `https://api.moonshot.ai` + `/v1/chat/completions`, Bearer via `openaiHeaders`, `openaiStreamUsage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:553-559`). Não usa `/responses` nem `/anthropic`.
- Descoberta: `https://api.moonshot.ai/v1/models`, `bearerHeaders`, `parseOpenAI` genérico (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1558-1562`); campos `context_length`/`supports_*` ignorados (G3).
- Cadastro: id `moonshot`, alias `kimi`, prefixo OpenRouter `moonshotai`, chave `sk-`, mínimo 30 caracteres (`packages/shared/src/providers.ts:355-365`). Inferência por regex `^kimi-|^moonshot-|^k3(?:-|\.1-pro|$)` (`packages/shared/src/provider-inference.ts:20`). URL de chave `https://platform.moonshot.ai/` (`packages/frontend/src/services/provider-api-key-urls.ts:19`).
- Cache: não envia `prompt_cache_options`.
- Uso: `parseUsageObject` lê `prompt_tokens_details.cached_tokens` e `cache_write_tokens` (`packages/backend/src/routing/proxy/stream-writer.ts:157-189`).
- Reasoning: `reasoning_content` preservado no endpoint nativo (`packages/backend/src/routing/proxy/reasoning-format.ts:106`).
- Parâmetros: políticas `kimi-k3-fixed-params` (remove amostragem e `thinking`, mapeia esforço para `low|high|max`) e `kimi-k2-fixed-params` (remove amostragem, converte esforço em `thinking`, relaxa `tool_choice`) em `packages/backend/src/routing/proxy/param-policy.ts:127-131,332-375`. Esforço `none` vira `thinking.disabled` também em `kimi-k2.7-code`, que o rejeita (G7).
- Preços semeados: `kimi-k3` 3/15/0,3; `kimi-k3.1-pro` 2/10/0,2; `kimi-k3.1-pro-highspeed` 4/20/**0,4** (doc: 0,20); sem `cacheWrite`, sem K2 (`packages/backend/src/model-prices/provider-price-seeds.ts:109-115`). `KNOWN_PRICES` ainda tem `moonshot-v1-` (aposentado) (`packages/backend/src/model-discovery/known-model-prices.ts:40`).
- Cotas: 429 `exceeded_current_quota_error` esfria a conexão como cota esgotada (1 h padrão) via `moonshotRule` (`packages/backend/src/routing/proxy/quota-reset.ts:372-377`, e6e5667a). Saldo por `GET /v1/users/me/balance` sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga (`packages/backend/src/quota/poll/documented-adapters.ts:310-338`, 8f032632, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)).
- Cache: `prompt_cache_key` com hash ainda enviado a `moonshot` (`packages/backend/src/routing/proxy/provider-client.ts:1105-1107`), parâmetro não documentado pela Moonshot.
- O modo assinatura (`moonshot-subscription`, `api.kimi.com/coding`) pertence a `sub-moonshot`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/known-model-modalities.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sem preço conhecido para K3/K2. | providers | [#419](https://github.com/patrickbrandao/thinker/issues/419) | resolvida (preços semeados em provider-price-seeds.ts); resíduos em G6 |
| G2 | degradação | Parâmetros fixos e controle de raciocínio por família sem tratamento. | providers | [#420](https://github.com/patrickbrandao/thinker/issues/420) | resolvida (param-policy.ts) |
| G3 | oportunidade | Parser genérico ignora `context_length`, `supports_image_in`, `supports_video_in`, `supports_reasoning` de `/v1/models`. | backend-dev | — | aberta |
| G4 | oportunidade | `prompt_cache_options.ttl` (5m/1h), endpoint `/anthropic/v1/messages`; URL de chave no domínio antigo `platform.moonshot.ai` (`provider-api-key-urls.ts:19`, trocar por `https://platform.kimi.ai/console/api-keys`). | providers | — | aberta |
| G5 | degradação | 429 `exceeded_current_quota_error` (saldo zerado, só volta com recarga) não é reconhecido por `parseQuotaSignal` (`quota-reset.ts:23-24`) e recebe cooldown curto de rate limit, então a rota é retentada a cada poucos segundos. TPD (`rate_limit_reached_error` com "TPD") também só reseta no dia seguinte. Sugestão: incluir `exceeded_current_quota_error` em `QUOTA_EXHAUSTED_RE` e tratar TPD como esgotado. | backend-dev | [#639](https://github.com/patrickbrandao/thinker/issues/639) | resolvida em e6e5667a (#668) para saldo; resíduo TPD sem regra própria, aguarda captura com o texto da mensagem |
| G6 | degradação | Seed de `kimi-k3.1-pro-highspeed` com cache hit 0,40 (doc oficial: 0,20); sem `cacheWrite` (5m = input; 1h = 2x input) e sem K2 (`kimi-k2.6` 0,95/4/0,16, `kimi-k2.7-code` 0,95/4/0,19, `-highspeed` 1,90/8/0,38) em `provider-price-seeds.ts:109-115`. `moonshot-v1-` em `known-model-prices.ts:40` pode sair. | providers | [#642](https://github.com/patrickbrandao/thinker/issues/642) | aberta |
| G7 | quebra | `kimi-k2-fixed-params` converte esforço `none` em `thinking.disabled` também para `kimi-k2.7-code(-highspeed)`, que só aceita `enabled` (`param-policy.ts:362-367`). | providers | — | descartada (série K2 indisponível para contas novas e retirada no fim de 2026-12; só contas antigas, com esforço `none`) |
| G8 | oportunidade | Monitorar saldo via `GET /v1/users/me/balance` com a chave de inferência (USD, dinheiro/voucher) e, opcionalmente, tier via `/v1/users/me` (não documentado). | backend-dev, frontend-dev | — | resolvida em 8f032632 (#670) para `/v1/users/me/balance`; `/v1/users/me` (tier) segue fora, por não ser documentado |

Nota: a aposentadoria da K2 (fim de 2026-12) não exige mudança, pois a lista de modelos é dinâmica; usuários com rotas fixas em `kimi-k2.*` devem migrar.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Docs migradas para `platform.kimi.ai`; linha K3 e aposentadoria da K2; G1-G4; issues #419-#420.
- 2026-12-07: revisão completa + rodada de cotas. Preços e tiers lidos no HTML oficial (o `.md` vem com tabelas vazias); novo `kimi-k2.7-code-highspeed`; aposentadoria de `moonshot-v1-*`/`kimi-k2.5` (2026-08); débito 50/50 dinheiro/voucher; Admin API beta; Request Signature; seção `### Cotas, créditos e saldo`; `### Formato na rede` de Chat Completions (doc+sonda). G1/G2 resolvidas; G5-G8 novas.
- 2026-12-09: revisão periódica. Fonte sem mudanças desde 2026-12-07 (changelog só com Hosted Agents/privacidade em nov/2026; modelos, preços e avisos de K2 iguais). G5 resolvida (e6e5667a, #668) e G8 resolvida (8f032632, #670); G6 segue aberta (#642).
