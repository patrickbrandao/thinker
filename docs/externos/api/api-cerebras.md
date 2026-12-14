---
id: api-cerebras
categoria: api
entidade: Cerebras
agente: api-cerebras
thinker_ids: [cerebras]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (change log até 2026-11-09; SDK Node 1.92.0)
---

# Cerebras (acesso por API)

Especificação mantida pelo agente `api-cerebras` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

API OpenAI-compatível em `https://api.cerebras.ai` (Bearer). O Shared Inference (o que uma API key comum alcança) tem só dois modelos: `gpt-oss-120b` e `qwen-3.8-27b`. Kimi K2.7 Code, Kimi K3, Kimi K3.1 Pro, GLM 5.3 Flash e Gemma 4 31B são apenas Dedicated Inference. Preços públicos por modelo agora existem (página do modelo e catálogo público `GET /public/v1/models`); cache não tem desconto. Cobrança pré-paga (créditos), com Free Trial de US$ 5 por 30 dias. Não há endpoint de saldo ou cota para API key; a única leitura passiva são cabeçalhos `x-ratelimit-*` não documentados. O Thinker usa o adaptador OpenAI genérico, normaliza `reasoning` para `reasoning_content` e não lê cabeçalhos de cota.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice da doc (llms.txt) | <https://inference-docs.cerebras.ai/llms.txt> | 2026-12-09 |
| Models | <https://inference-docs.cerebras.ai/models/overview> | 2026-12-09 |
| Páginas de modelo (preço, max output, limites) | <https://inference-docs.cerebras.ai/models/openai-oss>, <https://inference-docs.cerebras.ai/models/qwen-3.8-27b> | 2026-12-07 |
| Catálogo público sem chave | <https://inference-docs.cerebras.ai/api-reference/models/public-models> (`GET https://api.cerebras.ai/public/v1/models`) | sonda 2026-12-09 (sem mudança) |
| Deprecations | <https://inference-docs.cerebras.ai/support/deprecation> | 2026-12-09 (última entrada 2026-09-03) |
| Change log | <https://inference-docs.cerebras.ai/support/change-log> | 2026-12-09 (última entrada 2026-11-09) |
| Rate limits | <https://inference-docs.cerebras.ai/support/rate-limits> | 2026-12-09 |
| Usage & Monitoring (console) | <https://inference-docs.cerebras.ai/console/usage-monitoring> | 2026-12-07 |
| Account & Billing (console) | <https://inference-docs.cerebras.ai/console/account-billing> | 2026-12-07 |
| Reasoning | <https://inference-docs.cerebras.ai/capabilities/reasoning> | 2026-12-07 |
| OpenAI Compatibility | <https://inference-docs.cerebras.ai/resources/openai> | 2026-12-07 |
| Tool Calling | <https://inference-docs.cerebras.ai/capabilities/tool-use> | 2026-12-07 |
| Prompt Caching | <https://inference-docs.cerebras.ai/capabilities/prompt-caching> | 2026-12-07 |
| Errors | <https://inference-docs.cerebras.ai/support/error> | 2026-12-07 |
| API reference (chat, OpenAPI embutido) | <https://inference-docs.cerebras.ai/api-reference/chat-completions> | 2026-12-07 |
| SDK Node oficial | <https://github.com/Cerebras/cerebras-cloud-sdk-node> | `main@9c275652b6` = 1.92.0 (2026-11-26; repo sem tags; sem commit novo em 2026-12-09) |
| Cerebras Code (plano) | <https://www.cerebras.ai/code> | 2026-12-07 (Pro e Max "sold out"; página ainda cita GLM 4.7) |
| Pricing (site) | <https://www.cerebras.ai/pricing> | 2026-12-07 (sem tabela por modelo; usar páginas de modelo) |
| Catálogo de parâmetros usado pelo Thinker | <https://www.npmjs.com/package/modelparams> | `0.0.73` (2026-11-29): para `cerebras` só `zai-glm-4.7` |
| Terceiro: cerebras-code-monitor | <https://github.com/nathabonfim59/cerebras-code-monitor> | `main@27ee6c1` (pista para GraphQL do console e cabeçalhos) |
| Removida | FAQ Cerebras Code em `support.cerebras.net/articles/9996007307` | 404 em 2026-12-07 |

Mapa de código-fonte: sem agente próprio (a Cerebras não tem CLI/agente oficial; só SDKs Stainless).

## Contrato

### Endpoints e protocolos

- Base URL `https://api.cerebras.ai`; auth `Authorization: Bearer <key>`. Chave criada em <https://cloud.cerebras.ai>. Sem regiões selecionáveis para Shared Inference.
- Superfícies (llms.txt, 2026-12-07): `POST /v1/chat/completions` (principal), `POST /v1/completions`, `GET /v1/models`, `GET /v1/models/{id}`, Batch e Files (`/v1/batches`, `/v1/files`), e `GET /public/v1/models` sem chave. Métricas Prometheus e Management API são só Dedicated. Sem Anthropic Messages nem Responses.
- Corpo pode ir `application/json` ou `application/vnd.msgpack`; `Content-Encoding: gzip` aceito.
- Versão de API: v2 é padrão desde 2026-07-22 (validação mais estrita de structured outputs e de tool calls multi-turno, `reasoning_logprobs` separado). Header `X-Cerebras-Version-Patch` escolhe versão ([versions](https://inference-docs.cerebras.ai/api-reference/versions), change log 2026-07-22).
- `service_tier` (`priority`, `default`, `auto`, `flex`) e `queue_threshold`: indisponíveis no Shared Inference do Developer Tier ([openai](https://inference-docs.cerebras.ai/resources/openai)).

### Modelos

Shared Inference (o que o Thinker alcança com API key):

| Id | Contexto free / pago | Max output free / pago | Preço in / out por 1M | Observação |
|---|---|---|---|---|
| `gpt-oss-120b` | 65k / 131k | 32k / 40k | US$ 0,35 / 0,75 | ~3000 tok/s; `system` e `developer` mapeados para nível developer; não combina `tools` com `response_format` |
| `qwen-3.8-27b` | 64k / 128k | 32k / 40k | US$ 0,99 / 1,49 | ~1850 tok/s; visão (PNG/JPEG base64, 2 imagens free, 10 pago, 10 MiB); parallel tool calls |

Fonte: páginas de modelo e catálogo público (sonda 2026-12-07). O catálogo público informa `limits.max_context_length` 131072 / 65536 e `max_completion_tokens` 40960 / 32768 (valor do tier pago para gpt-oss e do free para qwen; inconsistente, prevalece a página do modelo).

Só Dedicated (não chegam pela API key comum; id do modelo é o endpoint id atribuído): `kimi-k2.7-code`, `kimi-k3`, `kimi-k3.1-pro` (adicionado 2026-11-09), `zai-glm-5.3-flash`, `gemma-4-31b`, Inkling, Reflection AI Beam, MiMo V2.6 Pro (change log 2026-10-28).

Aposentadorias (deprecation, 2026-12-07):

| Data | Modelo | Substituto |
|---|---|---|
| 2026-09-03 | `gemma-4-31b` (só Shared; segue em Dedicated) | `qwen-3.8-27b` |
| 2026-08-17 | `zai-glm-4.7` | não informado |
| 2026-05-27 | `llama3.1-8b`, `qwen-3-235b-a22b-instruct-2507` | `gpt-oss-120b` |
| 2026-02-16 | `qwen-3-32b`, `llama-3.3-70b` | `gpt-oss-120b` |
| anteriores | `zai-glm-4.6`, `qwen-3-235b-a22b-thinking-2507`, `qwen-3-coder-480b`, `llama-4-*` etc. | ver página |

### Capacidades

- Reasoning: `reasoning_effort` (`gpt-oss-120b`: `low`/`medium`/`high`, padrão `medium`, não desliga; `qwen-3.8-27b`: `none`/`low`/`medium`/`high`, padrão `high`). `reasoning_format` (`parsed` padrão, `raw`; `hidden` não suportado no qwen) e `clear_thinking` (qwen, padrão `false`) são parâmetros Cerebras. Texto em `message.reasoning` / `delta.reasoning`. Tokens de reasoning contam em `completion_tokens` e em `max_completion_tokens`.
- Não enviar `disable_reasoning`, `enable_thinking`, `thinking_budget`.
- Tools: `tool_choice` `none`/`auto`/`required`/função nomeada; strict mode; `parallel_tool_calls` padrão `true`. Divergência: a doc de tool use diz que `gpt-oss-120b` faz chamadas paralelas, o catálogo público diz `parallel_tool_calls: false` para ele (não confirmado qual vale).
- Structured outputs (`json_object`, `json_schema`); `json_object` não combina com `stream: true`.
- Prompt caching automático; `prompt_cache_key` opcional. **Cache lido custa o preço cheio de input** (sem desconto, FAQ de prompt caching); a vantagem é só no limite de TPM sem cache.
- `prediction` (Predicted Outputs): só Dedicated, com preview para `gpt-oss-120b`.
- Imagens: só data URI base64; URL HTTPS dá 400; lado máximo 15.000 px (413).

### Streaming e uso

- SSE `data:`-only, terminador `[DONE]` (padrão OpenAI). O chunk final traz `usage` e `time_info` mesmo sem `stream_options` (exemplo da referência). `stream_options` não é documentado (não confirmado se aceito ou ignorado).
- `usage.prompt_tokens_details.cached_tokens`, `image_tokens` (subconjunto de `prompt_tokens`), `completion_tokens_details.reasoning_tokens` / `accepted_prediction_tokens` / `rejected_prediction_tokens`. Sem cache write.

### Preços

- Pré-pago: créditos comprados na aba Billing do console; auto-recharge opcional (limiar e valor configuráveis). Primeira compra move a org para o Developer tier.
- Free Trial: US$ 5 de crédito após cadastrar meio de pagamento, expira em 30 dias; sem tier gratuito permanente.
- Preço por token: tabela de modelos acima; input em cache cobra igual ao input normal; sem taxa por requisição.
- Assinaturas mensais por modelo existem na aba Subscriptions do console ("multiple tiers at different monthly rates"; uso sob assinatura ativa não entra na cobrança por uso). Valores não publicados.
- Cerebras Code (site): Pro US$ 50/mês (até 24M tokens/dia), Max US$ 200/mês (até 120M tokens/dia), ambos "sold out" em 2026-12-07; a página ainda cita GLM 4.7, aposentado no Shared em 2026-08-17. Usa a mesma API key e o mesmo endpoint (não confirmado). Status real do produto não confirmado.

### Limites e erros

| Tier | Modelo | RPM | TPM sem cache | TPM total | TPH | TPD |
|---|---|---|---|---|---|---|
| Free Trial | `gpt-oss-120b` | 5 | 30K | 90K | 1M | 1M |
| Free Trial | `qwen-3.8-27b` | 300 | 150K | 750K (temporário; padrão 450K) | — | — |
| Developer (PAYG) | `gpt-oss-120b` | 1K | 500K | 1,5M | — | — |
| Developer (PAYG) | `qwen-3.8-27b` | 300 | 150K | 750K (temporário) | — | — |

- Limites por organização e por modelo; um admin pode impor limite por projeto (mais baixo). Algoritmo token bucket com reposição contínua, sem reset em horário fixo. Estimativa prévia inclui `max_completion_tokens`, então valores altos geram 429 cedo.
- Erros: 400, 401 (chave inválida), 402 PaymentRequired (sem crédito), 403, 404, 408, 413 (payload/imagens), 422, 429, 500, 503. O SDK oficial retenta conexão, 408, 429 e >=500 duas vezes, respeitando `retry-after-ms`/`retry-after` e `x-should-retry` (`cerebras-cloud-sdk-node@9c275652b6 src/core.ts:588,616,626`).
- Parâmetros: `n` só `1`; `max_tokens` é alias de `max_completion_tokens` (não enviar os dois); `stop` até 4.

### Cotas, créditos e saldo

1. **Modelo de cobrança/limite:** pré-pago em créditos (USD) + rate limits por modelo (RPM, TPM sem cache, TPM total; no Free Trial também TPH/TPD para `gpt-oss-120b`). Sem janelas de plano (5 h, semanal). Developer não tem teto diário. Assinaturas mensais por modelo (console) e Cerebras Code (24M/120M tokens/dia) são tetos diários, mas sem doc técnica.
2. **Endpoints de consulta:**
   - Documentado para API key: **nenhum**. Saldo, histórico de créditos, custo por modelo e "Limits" ficam só no console web (Billing > Overview; Analytics > Usage com "Show quotas"; Limits com cota por minuto e dia). Custo pode atrasar até 10 min.
   - Catálogo público `GET /public/v1/models` traz `limits.requests_per_minute`/`tokens_per_minute`, mas vem `null` (sonda 2026-12-07); não serve para cota da conta.
   - Não documentado (terceiro, não confirmado): GraphQL do console `POST https://cloud.cerebras.ai/api/graphql` com cookie `authjs.session-token`, queries `ListMyOrganizations`, `ListOrganizationUsageQuotas(organizationId, modelId?, regionId?)` → `requestsPerMinute/Hour/Day`, `tokensPerMinute/Hour/Day`, `maxSequenceLength`, `maxCompletionTokens`, e `ListOrganizationUsage(organizationId)` → `rpm, tpm, rph, tph, rpd, tpd` (uso corrente) (`cerebras-code-monitor@27ee6c1 internal/cerebras/graphql/queries.go:4-49`, `internal/cerebras/client.go:28,73`). Não expõe saldo de créditos conhecido. Exige cookie de sessão do navegador, que o Thinker não guarda.
3. **Cabeçalhos de resposta da inferência** (não documentados pela Cerebras; vistos por terceiros, não confirmado em 2026):
   - `x-ratelimit-limit-requests-day`, `x-ratelimit-remaining-requests-day`, `x-ratelimit-reset-requests-day` (segundos até o reset, float).
   - `x-ratelimit-limit-tokens-minute`, `x-ratelimit-remaining-tokens-minute`, `x-ratelimit-reset-tokens-minute` (segundos, float).
   - `retry-after` (segundos inteiros) no 429.
   - Evidência: dump de 429 em 2025 com os seis cabeçalhos e `retry-after: 11726` igual ao reset diário ([HF forum](https://discuss.huggingface.co/t/cerebras-inference-error/154757)); parsers em `cerebras-code-monitor internal/cerebras/metrics.go:322-353`, `danielkov/agentkit crates/agentkit-provider-cerebras/src/rate_limit.rs:10-15` ("presentes só quando o balde é aplicado"), `tashfeenahmed/freellmapi server/src/services/provider-quota.ts:252-255`.
   - Em aberto: se vêm em respostas 200 e em stream (os parsers leem em toda resposta, inclusive 429), e se o modelo de dois baldes (sem cache/total, desde 2026-07-16) mudou os nomes. No Developer, sem teto diário, os `*-day` podem não vir.
4. **Erros de cota/saldo:**
   - 402 PaymentRequired: créditos esgotados ou Free Trial expirado (corpo não documentado).
   - 429: qualquer balde (RPM/RPH/RPD/TPM/TPH/TPD, sem cache ou total); a mensagem diz qual balde, sem corpo documentado. Corpo de erro Cerebras é de nível superior `{message, type, param, code}` (sonda no 401). Strings de 429 (`token_quota_exceeded` etc.) não confirmadas.
   - Horário de reset: só por `retry-after` / `x-ratelimit-reset-*` (relativo, segundos). Token bucket: o RPM/TPM volta aos poucos, não num instante fixo.
5. **Terceiros:** `cerebras-code-monitor` (GraphQL do console + chamada de inferência para ler cabeçalhos), `freellmapi` (leitura passiva dos cabeçalhos, estratégia `token_bucket` para o balde por minuto), `agentkit`, `pi_agent_rust` (perfil cita os mesmos 6 cabeçalhos). Nenhum código oficial da Cerebras lê esses cabeçalhos.
6. **Recomendação para o Thinker:**
   - Monitorável: headroom por minuto (tokens) e, no Free Trial, por dia (requisições), por **leitura passiva** dos `x-ratelimit-*` nas respostas do proxy, com a API key que já está guardada. Custo zero, sem chamada extra. Mostrar como "restante / limite, reset em N s" por conexão e modelo.
   - Usar `x-ratelimit-reset-*-day` / `retry-after` no 429 para fazer o cooldown durar até o reset (G5).
   - Saldo em USD: **não dá** com API key. Alternativa: contagem local de custo (o Thinker já calcula) contra um saldo informado pelo usuário. Não usar o GraphQL do console: exige cookie de sessão, é interno e instável, e tirar cookie do navegador fere a regra de credenciais.
   - Não fazer polling com inferência para ler cabeçalhos (gasta crédito e conta no RPM).
7. **O que o Thinker já faz:**
   - 429 da Cerebras com balde diário zerado (`x-ratelimit-remaining-{requests,tokens}-day <= 0`) ou texto "per day/daily/RPD/TPD" vira cota esgotada no escopo do modelo, com reset por `x-ratelimit-reset-*-day` (`packages/backend/src/routing/proxy/quota-reset.ts:511-523`, registrada em `:722`).
   - 402 vira `payment_required` no escopo da conexão inteira (`quota-reset.ts:736-745`, `:832-836`).
   - Leitura passiva dos `x-ratelimit-*` de toda resposta do proxy, gravada como retrato por conexão e exibida no painel Quota (`packages/backend/src/quota/quota-header-reader.ts:242`, `:352`). Sem poller de saldo para `cerebras` (correto: não há endpoint).
   - Custo local: preço do models.dev inclui `cache_read` igual ao input (sync em `packages/backend/src/database/models-dev-sync.service.ts:31`); sem o sync, o fallback estima cache a 25% do input (`packages/backend/src/common/utils/cost-calculator.ts:68-71`), abaixo do real (G4).

### Formato na rede

Base: [OpenAI Chat Completions](api-openai.md#formato-na-rede) (seção canônica em `api-openai`). Só diferenças.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `reasoning_format` (`parsed`/`raw`/`hidden`), `clear_thinking` (bool), `prompt_cache_key`, `service_tier`+`queue_threshold` (indisponíveis no Developer Shared), `prediction` (Dedicated). `n` só `1`; não mandar `max_tokens` e `max_completion_tokens` juntos. Papel `developer` só em `gpt-oss-120b`. Imagem só como data URI base64. `gpt-oss-120b` rejeita `tools` + `response_format` juntos. | doc <https://inference-docs.cerebras.ai/api-reference/chat-completions> (2026-12-07); doc <https://inference-docs.cerebras.ai/resources/openai> (2026-12-07) | não verificado em produção |
| Resposta | Igual a OpenAI, mais `message.reasoning` (string) e `choices[].reasoning_logprobs`; `time_info {queue_time, prompt_time, completion_time, total_time, created}` no topo; `service_tier` efetivo opcional. `finish_reason`: `stop`, `length`, `content_filter`, `tool_calls`. Id `chatcmpl-<uuid>`. | doc chat-completions (2026-12-07) | não verificado em produção |
| Uso | `usage.prompt_tokens_details {cached_tokens, image_tokens}`, `completion_tokens_details {reasoning_tokens, accepted_prediction_tokens, rejected_prediction_tokens}`. Sem cache write. No stream, `usage` final vem no último chunk (o exemplo da doc traz `usage` junto do `finish_reason`, sem `stream_options`). | doc chat-completions (2026-12-07) | não verificado em produção |
| Stream | `data:`-only SSE, `[DONE]`. Raciocínio em `delta.reasoning` (não `reasoning_content`). `time_info` no chunk final. Erro depois do 200: não documentado. | doc chat-completions, reasoning (2026-12-07) | não verificado em produção |
| Ferramentas | Definição e `tool_choice` iguais a OpenAI. Id da chamada é hex curto sem prefixo (ex. `efa96a7b1`), gerado pelo servidor. Paralelas: `parallel_tool_calls` padrão `true`; catálogo público diz `false` para `gpt-oss-120b`. Resultado: papel `tool` com `tool_call_id`. API v2 valida mais estritamente a ordem das mensagens de tool (erro 400/422, texto não documentado). | doc <https://inference-docs.cerebras.ai/capabilities/tool-use> (2026-12-07); `GET /public/v1/models` | sonda 2026-12-07 (só a flag `parallel_tool_calls` do catálogo) |
| Raciocínio | `message.reasoning` / `delta.reasoning`. `clear_thinking: false` (padrão no qwen) preserva raciocínio anterior enviado no histórico; nada criptografado nem assinatura. | doc reasoning (2026-12-07) | não verificado em produção |
| Erro | Corpo de nível superior, **sem** envelope `error`: `{message, type, param, code}`. Sem chave em `POST /v1/chat/completions`: 401 `{"message":"Wrong API Key","type":"invalid_request_error","param":"api_key","code":"wrong_api_key"}`, atrás de Cloudflare, sem `x-request-id` nem `x-ratelimit-*` na resposta. 429 traz `retry-after` (segundos) e possivelmente `x-ratelimit-*` (não confirmado). | doc errors (2026-12-07) | sonda 2026-12-07 (POST sem credencial, `max_tokens: 1`) |

#### GET /v1/models (diferenças em relação a OpenAI)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{object:"list", data:[{id, object:"model", created, owned_by}]}` | doc <https://inference-docs.cerebras.ai/api-reference/models/list-models> (2026-12-07) | não verificado em produção |
| Erro | Sem chave: **403** (não 401) `{"detail":"Not authenticated"}`, shape diferente do chat | — | sonda 2026-12-07 (GET sem credencial) |

#### GET /public/v1/models (nativo, sem chave)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{object:"list", data:[{id, object, created, owned_by, name, description, hugging_face_id, pricing:{prompt, completion} (USD por token, string), capabilities:{streaming, function_calling, structured_outputs, vision, json_mode, tools, tool_choice, parallel_tool_calls, response_format, reasoning}, supported_parameters:{...bool}, architecture:{modality, tokenizer, instruct_type}, limits:{max_context_length, max_completion_tokens, requests_per_minute, tokens_per_minute}, datacenter_locations, deprecated, preview, quantization}]}`. `?format=openrouter` e `?format=huggingface` mudam o shape. | doc public-models (2026-12-07) | sonda 2026-12-09 (2 modelos, sem mudança desde 2026-12-07; preços 0.00000035/0.00000075 e 0.00000099/0.00000149, `limits.*_per_minute: null`) |

## Como o Thinker implementa hoje

- Provider `cerebras`, exige API key, sem prefixo, tamanho mínimo 20 (`packages/shared/src/providers.ts:167-177`).
- Proxy: base URL `https://api.cerebras.ai`, `openaiHeaders` (Bearer + `Content-Type`), `openaiPath`, formato `openai`, `streamUsageReporting: 'openai_stream_options'` (`packages/backend/src/routing/proxy/provider-endpoints.ts:395-401`, helpers em `:126-128`). Envia `stream_options.include_usage`, não documentado pela Cerebras (aceito na prática; não confirmado).
- Reasoning: para `cerebras`, lê `reasoning_content` e `reasoning` no stream e entrega `reasoning_content` ao cliente (`packages/backend/src/routing/proxy/reasoning-format.ts:30-34`, `:139`). O ajuste de parâmetros por rota (`packages/backend/src/routing/proxy/param-fit.ts:27-41`) depende do catálogo `modelparams` (`packages/backend/src/routing/routing-core/provider-param-spec.service.ts:30-31`, `modelparams@^0.0.72` em `packages/backend/package.json:54`), que para `cerebras` só tem `zai-glm-4.7` (aposentado): `gpt-oss-120b` e `qwen-3.8-27b` passam sem ajuste de `reasoning_effort` nem de `max_completion_tokens` (G3).
- Descoberta de modelos: `https://api.cerebras.ai/v1/models`, Bearer, parser OpenAI (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1508-1512`).
- Preços: nenhuma entrada em `known-model-prices.ts`; o sync do models.dev mapeia `cerebras` (`packages/backend/src/database/models-dev-sync.service.ts:31`) e o models.dev tem `gpt-oss-120b` 0,35/0,75 e `qwen-3.8-27b` 0,99/1,49 com `cache_read` igual ao input (conferido 2026-12-07), gravado em `:748`. Sem o sync, o custo de cache cai no fallback de 25% (`packages/backend/src/common/utils/cost-calculator.ts:68-71`, `:241`).
- Cota/limite: regra própria `cerebrasRule` para 429 diário (`packages/backend/src/routing/proxy/quota-reset.ts:511-523`); 402 esfria a conexão (`quota-reset.ts:736-745`); demais 429 seguem o cooldown curto por `retry-after` (`packages/backend/src/routing/proxy/proxy-fallback.service.ts`). Leitura passiva de `x-ratelimit-*` em toda resposta (`packages/backend/src/quota/quota-header-reader.ts:352`); o Playground também repassa os cabeçalhos (`packages/backend/src/playground/playground-response-headers.ts:18`).
- Decisions: `cerebras` marcado sem API nativa de decisões (`packages/shared/src/decision-capabilities.ts:402-407`).
- URL para obter a chave: `https://cloud.cerebras.ai` (`packages/frontend/src/services/provider-api-key-urls.ts:6`); campos de URL básicos (`packages/shared/src/provider-urls.ts:279`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/param-fit.ts`
- `packages/backend/src/routing/routing-core/provider-param-spec.service.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/common/utils/cost-calculator.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/cli/src/provider-catalog.gen.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Cerebras devolve reasoning em `message.reasoning` / `delta.reasoning`, não `reasoning_content`. | backend-dev | #416 | resolvida (normalização em `reasoning-format.ts:30-34,139`) |
| G2 | oportunidade | Sem preços conhecidos para Cerebras. | providers | — | descartada (preços agora públicos e o models.dev traz input/output/cache_read corretos; conferido 2026-12-07) |
| G3 | oportunidade | `reasoning_effort` por modelo não é validado: `none` só vale em `qwen-3.8-27b`; `gpt-oss-120b` aceita só `low`/`medium`/`high`. Valores de outros harnesses (`none`, `minimal`, `xhigh`) podem dar 400. Kimi/GLM saíram do escopo (só Dedicated). O `param-fit` existe, mas o catálogo `modelparams` (0.0.72 instalado, 0.0.73 no npm) só tem `zai-glm-4.7` para `cerebras`; sugestão: specs locais para os dois modelos do Shared. | providers | #692 | aberta |
| G4 | oportunidade | Cerebras cobra cache lido pelo preço cheio de input; com `THINKER_CATALOG_SYNC=false` (sem preço de cache), `fallbackCacheReadRatio` estima 25% e subestima o custo. Sugestão: razão 1.0 para `cerebras` em `cost-calculator.ts:68` ou entradas em `known-model-prices.ts`. | providers | — | aberta |
| G5 | degradação | 429 por teto diário (Free Trial `gpt-oss-120b`: 1M TPD/TPH) é tratado como rate limit curto: cooldown máx. 5 min em vez de até o reset informado em `retry-after` / `x-ratelimit-reset-*-day`. `quota-reset.ts` não reconhece o corpo de nível superior da Cerebras. Sugestão: para `cerebras`, `remaining-*-day == 0` ou mensagem "per day/hour" → cota esgotada com reset dos cabeçalhos. Precisa de captura. | backend-dev | #647 | resolvida em e6e5667a (#668) |
| G6 | oportunidade | Monitorar headroom por leitura passiva de `x-ratelimit-{limit,remaining,reset}-{requests-day,tokens-minute}` nas respostas do proxy (hoje só o Playground repassa). Sem endpoint de saldo para API key; saldo só por contagem local. | backend-dev | — | resolvida em 536d6ffa (#669) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs 2026-11-04). Contrato preenchido; 3 lacunas registradas. Preços e shape de `/v1/models` não confirmados.
- 2026-12-07: revisão completa + rodada de cotas. Kimi/GLM/Gemma confirmados só Dedicated; preços por modelo publicados (cache sem desconto); limites Developer do `gpt-oss-120b` corrigidos para 500K/1,5M TPM; Free Trial do qwen igual ao Developer; novas superfícies (`/v1/completions`, Batch, Files, `/public/v1/models`); API v2 padrão. Nova seção "Cotas, créditos e saldo" e "Formato na rede" (doc+sonda). G1 resolvida, G2 descartada; G4, G5 (#647) e G6 novas.
- 2026-12-09: revisão periódica. Fonte sem mudança desde 2026-12-07 (change log, deprecations, rate limits, catálogo público e SDK iguais). Thinker: G5 resolvida (#668) e G6 resolvida (#669); G3 ganhou issue #692 (catálogo `modelparams` sem os modelos atuais da Cerebras).
