---
id: api-huggingface
categoria: api
entidade: Hugging Face Inference Providers
agente: api-huggingface
thinker_ids: [huggingface]
revisado_em: 2026-12-07
versao_observada: docs 2026-12-07 (roteador via OpenRouter; /v1/models com 103 modelos; Hub OpenAPI 0.0.1; huggingface_hub v2.6.0)
---

# Hugging Face Inference Providers (acesso por API)

Especificação mantida pelo agente `api-huggingface` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Desde 2026-11-16 as requisições a modelos de linguagem em `https://router.huggingface.co` são roteadas pelo **OpenRouter** (blog HF `openrouter.md`). O HF continua cuidando de autenticação e cobrança; o OpenRouter escolhe o provedor e faz failover. Imagem, vídeo e áudio seguem pelo roteador antigo.
- O roteador agora serve **Chat Completions** (`/v1/chat/completions`), **Responses** (`/v1/responses`, beta) e **Anthropic Messages** (`/v1/messages`) para todo modelo de chat. Autenticação sempre `Authorization: Bearer hf_...` (Messages não aceita `x-api-key`).
- Sufixos no id: sem sufixo = roteamento padrão do OpenRouter (preço efetivo + velocidade + confiabilidade); `:fastest`; `:cheapest`; `:<provedor>` fixa o provedor (sem failover). `:preferred` saiu da doc.
- Chaves próprias de provedor ("custom provider keys") deixaram de valer para LLMs.
- Cobrança: repasse sem markup. Free sem créditos; PRO US$ 2/mês; Team/Enterprise US$ 2 por assento. Saldo legível por `GET /api/settings/billing/credits` com token que tenha permissão de leitura de cobrança.
- O Thinker usa só Chat Completions e precifica pelo provedor mais rápido, que não é mais o padrão (G7); ignora preço de cache (G8).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Inference Providers docs | <https://huggingface.co/docs/inference-providers/index> | 2026-12-07 |
| Routing and Providers | <https://huggingface.co/docs/inference-providers/routing> | 2026-12-07 |
| Chat completion task | <https://huggingface.co/docs/inference-providers/tasks/chat-completion> | 2026-12-07 |
| Messages API guide | <https://huggingface.co/docs/inference-providers/guides/messages-api> | 2026-12-07 |
| Responses API guide (beta) | <https://huggingface.co/docs/inference-providers/guides/responses-api> | 2026-12-07 |
| Prompt caching | <https://huggingface.co/docs/inference-providers/prompt-caching> | 2026-12-07 |
| Pricing and billing | <https://huggingface.co/docs/inference-providers/pricing> | 2026-12-07 |
| Hub API (listagem) | <https://huggingface.co/docs/inference-providers/hub-api> | 2026-11-04 |
| Integrações Claude Code / Codex | <https://huggingface.co/docs/inference-providers/integrations/claude-code>, <https://huggingface.co/docs/inference-providers/integrations/codex> | 2026-12-07 |
| Blog "Hugging Face and OpenRouter join forces" | <https://github.com/huggingface/blog/blob/main/openrouter.md> | 2026-11-16 |
| Hub OpenAPI (whoami, billing) | <https://huggingface.co/.well-known/openapi.json> (versão Markdown em `/.well-known/openapi.md`) | info.version 0.0.1, baixado 2026-12-07 |
| SDK Python `huggingface_hub` (mapa: [fontes/huggingface-hub.md](../fontes/huggingface-hub.md)) | <https://github.com/huggingface/huggingface_hub> | v2.6.0 (`43e9e10`) |
| SDK JS `huggingface.js` | <https://github.com/huggingface/huggingface.js> | main `59ed4df` (2026-12-07) |
| `GET /v1/models` ao vivo (sem chave) | <https://router.huggingface.co/v1/models> | 2026-12-07 (103 modelos, 446 entradas) |

Removida: a página "rate-limits" redireciona para pricing (não há doc de limites).

## Contrato

### Endpoints e protocolos

- Base: `https://router.huggingface.co`. Sem regiões. Fonte: docs index, 2026-12-07.
- Superfícies de texto (todas aceitam qualquer modelo de chat; blog `openrouter.md`, 2026-11-16):
  - `POST /v1/chat/completions` (Chat Completions);
  - `POST /v1/responses` (Responses, marcada "beta"; usada pelo Codex com `wire_api = "responses"`);
  - `POST /v1/messages` (Anthropic Messages; base `https://router.huggingface.co` para SDK Anthropic e Claude Code).
- Outras compatíveis com OpenAI, fora do escopo do Thinker: `/v1/audio/transcriptions`, `/v1/audio/speech`, `/v1/embeddings` (routing, 2026-12-07).
- Autenticação: `Authorization: Bearer hf_...`, token fine-grained com `inference.serverless.write` ("Make calls to Inference Providers"). O guia de Messages diz que `x-api-key` **não** é aceito. O SDK Python recusa chave que não começa com `hf_` (`inference/_providers/_common.py:301-306`, v2.6.0).
- Cabeçalhos opcionais:
  - `X-HF-Bill-To: <org | resource-group-id>`: cobra numa organização Team/Enterprise; aplica as configurações de provedores da organização (pricing).
  - `X-HF-Session-Id: <UUID>`: mantém a conversa no mesmo provedor para aproveitar o cache; valores que não são UUID são ignorados (prompt-caching).
- Sem token, as três superfícies respondem 401 com HTML do CloudFront (sonda 2026-12-07).
- Custom provider keys: não valem mais para modelos de linguagem (blog, "Breaking change"); continuam para imagem/vídeo (`fal-ai`, `replicate`, `wavespeed`, Hub OpenAPI `POST /api/settings/inference-providers/api-key`).
- Configurações do usuário em <https://hf.co/settings/inference-providers>: desligar provedores (o roteador nunca os usa e fixar um desligado dá erro) e desligar "Other OpenRouter providers" (provedores fora da lista, todos com ZDR).

### Modelos e roteamento

- Listagem: `GET /v1/models` (pública). `data[]` com `id`, `object`, `created`, `owned_by`, `architecture.{input,output}_modalities`, `reasoning` (opcional) e `providers[]`.
- `reasoning` (73 de 103 modelos, sonda 2026-12-07): `{mandatory, default_enabled?, supported_efforts?, default_effort?}`; valores de esforço vistos: `none`, `low`, `medium`, `high`, `xhigh`, `max`.
- Cada `providers[]` (446 entradas, todas com os campos abaixo salvo indicação): `provider`, `provider_name`, `status` (`live`), `context_length`, `max_completion_tokens`, `is_free`, `supports_tools`, `supports_structured_output`, `is_model_author`, `supported_parameters[]`, `pricing.{input, output, input_cache_read?, input_cache_write?}` (US$/milhão), `first_token_latency_ms`, `throughput`, `uptime_last_day_percent` (quase todas), `quantization` (315).
- Observado em 2026-12-07: 103 modelos, 48 provedores (os maiores: deepinfra 64, parasail 35, venice 26, coreweave 21, together 18, nebius 17). Nenhum `is_free` verdadeiro. 393 entradas com `input_cache_read`, 3 com `input_cache_write`. 47 modelos aceitam imagem. `supported_parameters` inclui `reasoning`, `include_reasoning`, `reasoning_effort` (279), `parallel_tool_calls` (17), `strict_tool_schemas` (77) — vocabulário do OpenRouter.
- Ids no formato do Hub (`org/nome`). Um modelo some da listagem quando nenhum provedor o serve; não há anúncio central de aposentadoria.
- Sufixos (routing, 2026-12-07):

| Id | Roteia para |
|---|---|
| `org/modelo` | roteamento padrão do OpenRouter: preço efetivo (com taxa real de cache), velocidade e confiabilidade, atualizado em tempo real; cache-aware |
| `org/modelo:fastest` | maior throughput |
| `org/modelo:cheapest` | menor preço |
| `org/modelo:<provedor>` | só esse provedor, erro se não servir; nunca substituído no failover |

- `:fastest`/`:cheapest` valem só para LLMs. Failover: falha num provedor é refeita em outro dentro da mesma chamada (exceto provedor fixado).

### Capacidades

| Capacidade | O que a fonte diz |
|---|---|
| Tools | Chat: `tools` (só `function`), `tool_choice` (`auto`/`none`/`required`/função). Messages: `tools` com `input_schema`, `tool_use`/`tool_result`. Responses: `function` e `mcp` remoto. Suporte por provedor em `supports_tools` |
| Visão | `image_url` (chat), `input_image` (Responses); `architecture.input_modalities` |
| Raciocínio | Chat: `reasoning_effort` (`none`..`xhigh`, depende do modelo). Responses: `reasoning.effort`. Messages: bloco `thinking` antes do texto, consumindo `max_tokens`. Por modelo: objeto `reasoning` em `/v1/models` |
| Saída estruturada | `response_format` (`text`, `json_object`, `json_schema` com `strict`); Responses `text.format` |
| Contexto e saída | `context_length` e `max_completion_tokens` por provedor |
| Cache de prompt | automático; `usage.prompt_tokens_details.cached_tokens`; afinidade com `X-HF-Session-Id`; preço `pricing.input_cache_read` |

### Streaming e uso

- Chat: SSE OpenAI; com `stream_options.include_usage` um chunk final com `choices: []` e `usage` antes de `data: [DONE]`.
- Uso documentado: `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens` (prompt-caching). Tokens de raciocínio e `cost` não documentados (não confirmado; o OpenRouter devolve `usage.cost` e `completion_tokens_details.reasoning_tokens`, mas não há evidência de que o HF repasse).
- Messages: eventos padrão `message_start` … `message_stop`.

### Preços

- Sem markup: preço do provedor (pricing). `pricing.input`/`output`/`input_cache_read`/`input_cache_write` em US$/milhão por provedor em `/v1/models`.
- Créditos mensais incluídos: Free nenhum; PRO US$ 2,00; Team/Enterprise US$ 2,00 por assento (compartilhado). São créditos de computação gerais (também Endpoints, Spaces, Jobs), aplicados antes do pay-as-you-go.
- `hf-inference` (CPU, tarefas clássicas) cobra tempo de computação × preço do hardware.

### Limites e erros

- Limites de taxa do roteador: não publicados (não confirmado).
- Sem token: 401 HTML (sonda). Créditos esgotados: 402 (relatos da comunidade de 2025, roteador antigo; não confirmado após a troca para OpenRouter).
- Provedor desligado nas configurações e fixado por sufixo: erro (código não documentado).
- Retries do SDK Python: 408, 429, 5xx (`utils/_http.py:467`, v2.6.0).

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Créditos em US$. Contas `billingMode` `prepaid` (compra créditos antes) ou `postpaid` (fatura); campo em `whoami-v2` e em `credits`. Saldo composto por `balances[]` de tipo `included` (mensal do plano, com `expiresAt`), `purchased` e `granted`. Free: só créditos comprados. PRO: US$ 2/mês. Team/Enterprise: US$ 2 por assento, pool da organização, com limite de gasto configurável pelo admin. Usuário pode definir limite de gasto próprio (`PUT /api/settings/inference-providers/usage-limits`, `spendingLimitCents` 0–200000). Não há janelas de 5 h/semana nem limites RPM publicados para o roteador.

**2. Endpoints de consulta** (base `https://huggingface.co`; Hub OpenAPI 0.0.1, baixado 2026-12-07; segurança `bearerAuth`):

| Endpoint | Credencial | Resposta | Notas |
|---|---|---|---|
| `GET /api/whoami-v2` | qualquer token válido (o mesmo `hf_` de inferência serve) | `{type:"user", name, isPro, canPay?, billingMode?, periodEnd? (unix s, fim do ciclo), auth:{type, accessToken:{role, fineGrained:{scoped[], global[]}}}, orgs:[{name, plan, canPay?, spendLimitReached?, billingMode?, periodEnd?, roleInOrg}]}` | não traz saldo; rate limit "intencionalmente estrito" (`hf_api.py:2451`): cachear |
| `GET /api/settings/billing/credits` | token com "Billing > Read billing usage and payment method status" (`user.billing.read`) ou OAuth `read-billing` (`hf_api.py:10440-10455`) | `{balanceUsd, billingMode, balances:[{type: included\|purchased\|granted, balanceUsd, name?, expiresAt?}]}` | saldo total em US$; usado por `hf billing credits info` (`cli/billing.py:49`) |
| `GET /api/organizations/{org}/billing/credits` | idem, com `org.billing.read` | mesmo formato | para `X-HF-Bill-To` |
| `GET /api/settings/billing/usage-by-inference-session?startDate&endDate` | leitura de cobrança (não confirmado) | `{currency, periods:[{period, sessions:[{id, requestCount, costCents}]}]}` | custo por sessão (provavelmente o `X-HF-Session-Id`, não confirmado) |
| `GET /api/settings/billing/usage-v2?startDate&endDate` (epoch) e `GET /api/settings/billing/usage/live` (stream) | leitura de cobrança (não confirmado) | sem schema publicado | não usar até capturar |
| `GET /api/organizations/{org}/billing/usage/inference` | Enterprise, leitura de cobrança da org | série diária `[{period, usage:[{user, model, provider, requestCount, costCents, inputTokens, outputTokens, cachedInputTokens}]}]`, paginação por `Link`, atraso até 2 h | doc pricing |

As chamadas não consomem inferência. O Hub aplica limite próprio, informado pelos cabeçalhos IETF `RateLimit: "api";r=<restante>;t=<s até reset>` e `RateLimit-Policy: "fixed window";"api";q=<cota>;w=300` (sonda sem token em 2026-12-07: `q=10000`, `w=300`; o exemplo do SDK mostra `q=500`). Polling razoável: saldo a cada 5–15 min; `whoami-v2` uma vez por chave e em cache.

**3. Cabeçalhos da inferência.** Nenhum cabeçalho de cota/saldo documentado no roteador. Não se sabe se `retry-after` ou `x-ratelimit-*` vêm em 429 (não confirmado; precisa captura).

**4. Erros de cota/saldo.** Créditos esgotados: HTTP 402 (relatos de 2025, `(não confirmado)` após a troca): mensagens "You have exceeded your monthly included credits for Inference Providers" e "You have depleted your monthly included credits. Purchase pre-paid credits to continue using Inference Providers". Limite de gasto da org atingido: `orgs[].spendLimitReached` no whoami; erro de inferência correspondente não documentado. Rate limit comum: 429 (formato não documentado); o failover do OpenRouter tende a absorver 429 de provedor no roteamento padrão. Horário de reset: só `periodEnd` (fim do ciclo do plano, unix s) e `expiresAt` dos créditos `included`; nada no corpo do erro (não confirmado).

**5. Terceiros.** O próprio SDK oficial lê o saldo (`get_credits`, `hf billing credits info` com polling de saldo em `cli/billing.py:107-125`). Não achei CodexBar, plugins do OpenCode ou LiteLLM lendo créditos do HF (busca 2026-12-07).

**6. Recomendação.** Monitorável: saldo em US$ (total e por tipo, com expiração do mensal) via polling de `/api/settings/billing/credits`, e plano/ciclo via `whoami-v2` (`isPro`, `billingMode`, `periodEnd`, `canPay`). Exige que o usuário crie o token com a permissão extra de leitura de cobrança; com o token só de inferência, esperar 401/403 (não confirmado) e degradar para "saldo indisponível". Para `X-HF-Bill-To`, usar a rota da organização. Passivo: tratar 402 como saldo zerado (já feito). Riscos: endpoint do Hub, não do roteador (outro host, mesmo token); rate limit do `whoami-v2`; `usage-v2`/`usage/live` sem schema. Nada disso fere ToS: é o mesmo uso do `hf` CLI.

**7. O que o Thinker já faz.** Nenhuma consulta de saldo. Em erro 4xx, `parseQuotaSignal` (`packages/backend/src/routing/proxy/quota-reset.ts:117-134`) não reconhece texto do HF, mas `proxy-fallback.service.ts:1071-1077` trata qualquer 402 como cota esgotada e esfria a rota por 1 h (`QUOTA_COOLDOWN_DEFAULT_MS`, `:213`), ou até `retry-after` limitado a 24 h; 429 usa `retry-after` ou 15 s (`:205-206`, `:1095-1100`). Não lê cabeçalhos de cota do HF.

### Formato na rede

#### POST /v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos OpenAI; extras `tool_prompt` (TGI) e `reasoning_effort`; `stop` até 4; `top_logprobs` 0–5. Cabeçalhos extras opcionais `X-HF-Bill-To`, `X-HF-Session-Id`. `model` aceita sufixo `:fastest`/`:cheapest`/`:<provedor>` | doc tasks/chat-completion, prompt-caching, routing (2026-12-07) | não verificado em produção |
| Resposta | Igual à base; `system_fingerprint` documentado. Campo de raciocínio na mensagem não documentado (provável `reasoning` estilo OpenRouter; não confirmado) | doc tasks/chat-completion (2026-12-07) | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`; stream: chunk final só com `include_usage` | doc prompt-caching, tasks/chat-completion (2026-12-07) | não verificado em produção |
| Stream | SSE `data:` com `[DONE]`; erro após 200 chega como chunk `{"error": ...}` (o SDK oficial trata `json_payload.error`) | sdk huggingface/huggingface_hub@v2.6.0 `inference/_common.py:336-352` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas; suporte por provedor (`supports_tools`, `parallel_tool_calls` só em 17 entradas) | doc tasks/chat-completion; `/v1/models` | sonda 2026-12-07 (`/v1/models`) |
| Raciocínio | `reasoning_effort` depende de provedor/modelo; o que reenviar entre turnos não documentado | doc tasks/chat-completion | não verificado em produção |
| Erro | Sem token: 401 `text/html` do CloudFront (não JSON). 402 sem saldo (não confirmado). Corpo JSON de erro autenticado não documentado | — | sonda 2026-12-07 (POST sem credencial, corpo `{"model":"openai/gpt-oss-20b",...,"max_tokens":1}` → 401 HTML, `server: CloudFront`) |

#### POST /v1/messages (diferenças em relação a [Anthropic Messages](api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `max_tokens` obrigatório; autenticação só `Authorization: Bearer` (sem `x-api-key`); `model` com id do Hub e sufixos | doc guides/messages-api (2026-12-07) | não verificado em produção |
| Resposta | Blocos `thinking` antes de `text` em modelos de raciocínio; `stop_reason: "tool_use"` | doc guides/messages-api | não verificado em produção |
| Stream | Eventos padrão `message_start`, `content_block_start/delta/stop`, `message_delta`, `message_stop` | doc guides/messages-api | não verificado em produção |
| Ferramentas | `tool_use`/`tool_result` padrão; formato do `id` não documentado | doc guides/messages-api | não verificado em produção |
| Uso, Raciocínio | Não documentados (assinatura de `thinking`, cache_control); presumir que `signature` não é validada (não confirmado) | — | não verificado em produção |
| Erro | Sem token: 401 HTML do CloudFront | — | sonda 2026-12-07 |

#### POST /v1/responses (diferenças em relação a [OpenAI Responses](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Beta. `instructions`, `input` (string ou itens com `input_text`/`input_image`), `tools` (`function`, `mcp` remoto com `server_url`, `allowed_tools`, `require_approval`), `reasoning.effort`, `text.format`. `store`/`previous_response_id` não documentados | doc guides/responses-api (2026-12-07) | não verificado em produção |
| Stream | Eventos `response.*` (`response.created`, `response.output_text.delta`, `response.completed`) | doc guides/responses-api | não verificado em produção |
| Uso, Ferramentas, Raciocínio | Não documentados além da referência OpenAI | — | não verificado em produção |
| Erro | Sem token: 401 HTML do CloudFront | — | sonda 2026-12-07 |

## Como o Thinker implementa hoje

Estado conferido no código em 2026-12-07 (main `b357e722`):

- Registro: id `huggingface`, nome "Hugging Face", aliases `hugging-face`, `hugging face`, `hf`, prefixo `hf_`, mínimo 20 caracteres (`packages/shared/src/providers.ts:234-245`). Modo de acesso só API key (`packages/shared/src/provider-urls.ts:281`). Chave em <https://huggingface.co/settings/tokens> (`packages/frontend/src/services/provider-api-key-urls.ts:14`); o link não pré-seleciona a permissão `inference.serverless.write`.
- Inferência: só Chat Completions; base `https://router.huggingface.co` (`packages/backend/src/routing/proxy/provider-endpoints.ts:248`), `openaiHeaders`, `openaiPath`, formato `openai`, `stream_options` (`:436-442`). Nenhum cabeçalho `X-HF-Bill-To` ou `X-HF-Session-Id`.
- Nome do modelo: o prefixo `org/` é mantido (`packages/backend/src/routing/proxy/model-prefix.ts:26-34`); um sufixo `:...` digitado passa inalterado (não há split em `:` no roteamento).
- Parâmetros: `reasoning_effort` é repassado (`packages/backend/src/routing/proxy/provider-client-converters.ts:137-150`, G1 resolvida).
- Descoberta: `GET https://router.huggingface.co/v1/models` com Bearer (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:94,1518-1521`). `parseHuggingFace` (`:301-345`) escolhe o provedor `live` de maior `throughput` (`:281-299`) e tira dele contexto, `supports_tools` e preço; se faltar preço ou contexto, usa outro `live` (G2). Não lê `input_cache_read`/`input_cache_write`, `max_completion_tokens`, `reasoning`, `is_free`, `supports_structured_output`, `supported_parameters`. `capabilityReasoning` fixo `false`, `qualityScore` 3. Capacidades por id em `packages/backend/src/model-discovery/model-capabilities.ts:24`.
- Cota/saldo: nenhuma consulta; 402 e 429 tratados genericamente (ver "Cotas, créditos e saldo", item 7).
- Decisões: sem API nativa (`packages/shared/src/decision-capabilities.ts:426-431`).
- UI: descrição em `packages/frontend/src/i18n/locales/en/providerSetup.ts:356`; entrada de catálogo sem modelos fixos (`packages/frontend/src/services/providers.ts:392-398`).
- Testes: `provider-model-fetcher.service.spec.ts`, `provider-endpoints.spec.ts`, `provider-client-converters.spec.ts`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-fetcher.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-prices/model-pricing-cache.provider-scope.spec.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/i18n/locales/en/providerSetup.ts`
- `packages/cli/src/provider-catalog.gen.ts`
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET https://huggingface.co/api/settings/billing/credits`: créditos totais e por tipo; 401/403 (token sem permissão de billing) marca a consulta como indisponível. No mínimo 5 min entre consultas. Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `reasoning_effort` removido para `huggingface`. | providers | [#409](https://github.com/patrickbrandao/thinker/issues/409) | resolvida (normalização de reasoning na entrada e na saída) |
| G2 | degradação | Provedor mais rápido sem `pricing` gravava preço `null`. | providers | [#410](https://github.com/patrickbrandao/thinker/issues/410) | resolvida (preço e contexto de outro provedor live) |
| G3 | oportunidade | Suporte a `X-HF-Bill-To` (cabeçalho opcional por conexão) para cobrar numa org Team/Enterprise. | providers | — | aberta |
| G4 | oportunidade | Descoberta ignora `is_free` e `supports_structured_output`. | providers | — | aberta |
| G5 | oportunidade | Sufixos `:fastest`, `:cheapest`, `:<provedor>` passam sem tratamento; o custo usa sempre um único provedor. Expor a política como opção do provedor e precificar pelo provedor correspondente. `:preferred` saiu da doc. | providers | — | aberta |
| G6 | informativa | Limites de taxa, corpo do 402 e formato do 429 não documentados após a troca para OpenRouter; confirmar com captura antes de mapear erros. | providers | — | aberta |
| G7 | degradação | Roteamento padrão agora é o do OpenRouter (preço+velocidade+confiabilidade), mas a descoberta toma preço, contexto e `tools` do provedor de maior `throughput` (`provider-model-fetcher.service.ts:281-345`): custo e capacidades divergem do que o id sem sufixo entrega. Agregar os provedores `live`. | providers | [#644](https://github.com/patrickbrandao/thinker/issues/644) | aberta |
| G8 | degradação | `pricing.input_cache_read`/`input_cache_write` (393/3 de 446 entradas) ignorados; acertos de cache estimados a 25% do input em vez do preço real (ex.: 5%). Preencher `cacheReadPricePerToken`/`cacheWritePricePerToken` em `parseHuggingFace`. | providers | [#648](https://github.com/patrickbrandao/thinker/issues/648) | aberta |
| G9 | oportunidade | Enviar `X-HF-Session-Id` (UUID estável por conversa) para manter a conversa no provedor que tem o cache. | backend-dev | — | aberta |
| G10 | oportunidade | Roteador serve `/v1/messages` e `/v1/responses` para todo modelo de chat; o Thinker só usa Chat Completions. Passthrough nativo evitaria conversão para Claude Code e Codex. | providers | — | aberta |
| G11 | oportunidade | Descoberta ignora `max_completion_tokens` e o objeto `reasoning` (`capabilityReasoning` fixo `false`, esforços suportados). | providers | — | aberta |
| G12 | oportunidade | Monitorar saldo: `GET https://huggingface.co/api/settings/billing/credits` (ou da org) com token que tenha leitura de cobrança, mais `whoami-v2` (`isPro`, `billingMode`, `periodEnd`); exibir saldo e "saldo indisponível" sem a permissão. | backend-dev, frontend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (index, chat-completion, pricing, hub-api; `/v1/models` com 125 modelos). 6 lacunas; issues #409 e #410.
- 2026-12-07: roteador de LLMs passou a ser o do OpenRouter (2026-11-16): roteamento padrão novo, `:preferred` removido, custom provider keys sem efeito para LLMs, `/v1/messages` e `/v1/responses` servidos, `X-HF-Session-Id` e cache documentados. `/v1/models` com 103 modelos e campos novos (`max_completion_tokens`, `reasoning`, `input_cache_read`). Seção "Cotas, créditos e saldo" a partir do Hub OpenAPI e de `huggingface_hub` v2.6.0 (mapa em `fontes/huggingface-hub.md`). "Formato na rede" escrito (doc+sonda). G1 e G2 confirmadas resolvidas; G7–G12 novas; issues #644 (G7) e #648 (G8).
