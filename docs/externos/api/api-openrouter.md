---
id: api-openrouter
categoria: api
entidade: OpenRouter
agente: api-openrouter
thinker_ids: [openrouter]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (catálogo vivo: 475 modelos de texto, 762 com output_modalities=all)
---

# OpenRouter (acesso por API)

Especificação mantida pelo agente `api-openrouter` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

O OpenRouter é um agregador: uma chave `Authorization: Bearer` dá acesso a ~475 modelos de texto (762 contando imagem, voz, embeddings, rerank e vídeo) de dezenas de fornecedores, com roteamento entre provedores, fallback e cobrança unificada sem acréscimo sobre o preço do fornecedor. O Thinker o usa por Chat Completions (`/api/v1/chat/completions`), por System One (`/api/v1/systemone`, decisões) e consome o catálogo público (ADR 0003). A cobrança é pré-paga em créditos (USD); o que limita uma chave são o saldo da conta (402), o teto da própria chave e orçamentos de guardrail/workspace (403 com `resets_at`) e, só nos modelos `:free`, 20 req/min e 50 ou 1.000 req/dia (429 com `X-RateLimit-*`). `GET /api/v1/key` com a própria chave de inferência mostra teto, gasto por janela, orçamentos com `resets_at` e o contador diário dos `:free`; o saldo da conta (`GET /api/v1/credits`) exige chave de gestão. Desde 2026-12-07 o Thinker reconhece 402/403/429 do OpenRouter e consulta `GET /api/v1/key` (G7, G8, G9 resolvidas). Novidades de 2026-12-09: variante de catálogo `:tee` (13 modelos, não documentada) e `service_tier` documentado; sem impacto obrigatório.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs | <https://openrouter.ai/docs/quickstart> | 2026-12-09 |
| Índice para LLMs | <https://openrouter.ai/docs/llms.txt> (e `/docs/_llms/docs.txt`); toda página tem versão `.md` | 2026-12-07 |
| Models API | <https://openrouter.ai/api/v1/models> | 2026-12-09 (475 de texto; 762 com `output_modalities=all`; lido sem chave) |
| API reference | <https://openrouter.ai/docs/api/reference/overview> | 2026-11-04 |
| OpenAPI | `openapi.yaml` embutido nas páginas `.md` da referência | 2026-12-07 |
| Erros | <https://openrouter.ai/docs/api_reference/errors-and-debugging.md> | 2026-12-07 |
| Limites (créditos, orçamentos, taxa) | <https://openrouter.ai/docs/api_reference/limits.md> | 2026-12-07 |
| Chave atual | <https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key.md> | 2026-12-07 |
| Créditos | <https://openrouter.ai/docs/api/api-reference/credits/get-remaining-credits.md> | 2026-12-07 |
| Streaming | <https://openrouter.ai/docs/api_reference/streaming.md> | 2026-12-07 |
| Usage accounting | <https://openrouter.ai/docs/guides/administration/usage-accounting.md> | 2026-12-07 |
| Tool calling | <https://openrouter.ai/docs/guides/features/tool-calling.md> | 2026-12-07 |
| Roteamento de provedores | <https://openrouter.ai/docs/guides/routing/provider-selection.md> | 2026-12-09 (sem mudança de campos) |
| Variantes de modelo | <https://openrouter.ai/docs/guides/routing/model-variants.md> | 2026-12-09 |
| Service tiers | <https://openrouter.ai/docs/guides/features/service-tiers.md> | 2026-12-09 |
| Rerank | <https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md>, <https://openrouter.ai/api/v1/rerank/models> | 2026-12-09 |
| Reasoning | <https://openrouter.ai/docs/guides/best-practices/reasoning-tokens> | 2026-11-04 |
| Prompt caching | <https://openrouter.ai/docs/guides/best-practices/prompt-caching> | 2026-11-04 |
| Atribuição de app | <https://openrouter.ai/docs/app-attribution.md> | 2026-12-09 |
| System One / TypeSafe SDK | <https://openrouter.ai/docs/guides/community/typesafe-sdk.md> | 2026-12-07 |
| Assinatura própria (Claude Code/Codex via OpenRouter) | <https://openrouter.ai/docs/cookbook/coding-agents/bring-your-own-subscription.md> | 2026-12-07 |
| Announcements | <https://openrouter.ai/announcements> (posts em `/blog/announcements/`) | 2026-12-09 (última: 2026-12-09; posts editoriais, nenhum muda a API) |
| Entrada na Stripe | <https://openrouter.ai/blog/announcements/openrouter-is-joining-stripe/> | 2026-12-09 (post diz que nada muda na integração) |
| Autenticação | <https://openrouter.ai/docs/api_reference/authentication.md> | 2026-11-18 |
| API Keys (referência) | <https://openrouter.ai/docs/api/api-reference/api-keys/create-a-new-api-key.md> (e list/get/update/delete) | 2026-11-18 |
| Chaves de gestão | <https://openrouter.ai/docs/guides/overview/auth/management-api-keys.md> | 2026-11-18 |
| Security settings (allowlist de IP) | <https://openrouter.ai/docs/guides/overview/auth/security-settings.md> | 2026-11-18 |
| Guardrails e políticas | <https://openrouter.ai/docs/guides/features/guardrails.md>, <https://openrouter.ai/docs/guides/features/guardrails/policies.md> | 2026-11-18 |
| Workspaces | <https://openrouter.ai/docs/guides/features/workspaces.md> | 2026-11-18 |
| Rotação e auditoria | <https://openrouter.ai/docs/cookbook/administration/api-key-rotation.md>, <https://openrouter.ai/docs/cookbook/administration/api-key-audit.md> | 2026-11-18 |
| Terceiro: CodexBar (lê `/key` e `/credits`) | <https://github.com/steipete/CodexBar/blob/main/docs/openrouter.md> | `main` em 2026-12-07 (pista, não oficial) |

Agente próprio: o OpenRouter não tem CLI/agente oficial de código aberto que consuma a API de inferência; há SDKs (`@openrouter/sdk`, Python, Go) gerados do OpenAPI. Sem mapa de fontes.

## Contrato

### Endpoints e protocolos

- Base: `https://openrouter.ai/api/v1`. Autenticação: `Authorization: Bearer <chave>`; `x-api-key` também é aceito (clientes do SDK Anthropic) ([authentication](https://openrouter.ai/docs/api_reference/authentication.md)). Sem seleção de região no host comum; `eu.`/`us.` existem para contas Business/Enterprise com `allowed_data_regions`.
- Protocolos servidos: `POST /api/v1/chat/completions` (OpenAI-like), `POST /api/v1/responses`, `POST /api/v1/messages` (Anthropic Messages) e `POST /api/v1/completions`. O campo `endpoints` de cada modelo diz quais se aplicam (catálogo `all` lido em 2026-12-09): 383 listam os quatro; `/api/v1/batches` 102, `/api/v1/images` 68, `/api/v1/audio/speech` 49, `/api/alpha/decisions` 47, `/api/v1/embeddings` 42, `/api/v1/audio/transcriptions` 37, `/api/v1/videos` 32, `/api/v1/rerank` 13, `/api/alpha/extractions` 12.
- `POST /api/v1/systemone` (System One, compatível com os SDKs TypeSafe; modelos `typesafe/jev-*`, alias `~typesafe/jev-latest`) e a Decisions API alpha ([typesafe-sdk](https://openrouter.ai/docs/guides/community/typesafe-sdk.md)).
- Outros: `GET /api/v1/generation?id=` (estatísticas e custo de um pedido), `GET /api/v1/key` (a própria chave), `GET /api/v1/credits` (saldo da conta, chave de gestão), `GET /api/v1/activity` (30 dias, chave de gestão). Detalhes em "Cotas, créditos e saldo".
- Cabeçalhos de atribuição, todos opcionais ([app-attribution](https://openrouter.ai/docs/app-attribution.md), 2026-12-07): `HTTP-Referer` (URL do app, identificador único; sem ele não há página do app nem ranking), `X-OpenRouter-Title` (nome; `X-Title` segue aceito por compatibilidade; sozinho não cria app), `X-OpenRouter-Categories` (até 2 categorias reconhecidas por pedido, minúsculas com hífen, ≤30 caracteres cada; desconhecidas são descartadas sem erro; somam-se às já gravadas até 10 no total) e `X-OpenRouter-App-Visibility: hidden` (só vale quando o pedido **cria** o app; um `HTTP-Referer` que já resolve para um app existente mantém a visibilidade dele). Em `localhost` o título é obrigatório para rastrear. Um `HTTP-Referer` novo cria um app novo; não há como fundir dois apps pela API (só pelo suporte).
- Roteamento de provedores: objeto `provider` no corpo: `order`, `only`, `ignore`, `allow_fallbacks` (padrão `true`), `require_parameters` (padrão `false`), `data_collection` (`allow`|`deny`), `zdr`, `enforce_distillable_text`, `quantizations`, `sort` (`price`|`throughput`|`latency`, ou objeto `by`/`partition`), `preferred_min_throughput`, `preferred_max_latency`, `max_price` ([provider-selection](https://openrouter.ai/docs/guides/routing/provider-selection.md)). `models: []` dá fallback entre modelos.
- Service tiers ([service-tiers](https://openrouter.ai/docs/guides/features/service-tiers.md), 2026-12-09): `service_tier` no topo do corpo (`default`/`standard`, `flex`, `priority`/`fast`, `ultrafast`); `speed:"fast"` equivale a `priority`. `:nitro` admite endpoints `priority` e `:floor` endpoints `flex`. Cobra-se o preço do tier que de fato serviu; a resposta informa em `service_tier` no topo (Chat Completions e Responses) ou em `usage.service_tier` (Messages, com `standard` para o base). O tier prioritário da Anthropic e os modelos `*-fast` estão descontinuados.
- Afinidade de sessão: o mesmo provedor é mantido por 10 minutos de inatividade para manter o cache quente; `session_id` (corpo) ou `x-session-id` (cabeçalho) fixa a sessão desde o primeiro pedido; não vale com `provider.order` manual ([prompt-caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching)).
- Assinatura própria: Claude Code e Codex podem mandar o login `claude.ai`/ChatGPT pelo OpenRouter com a chave OpenRouter em `x-api-key`; modelos do dono da assinatura não gastam créditos e o limite do plano aparece como erro do próprio plano ([bring-your-own-subscription](https://openrouter.ai/docs/cookbook/coding-agents/bring-your-own-subscription.md)). Não afeta o Thinker, que usa chave comum.

### Modelos

- `GET /api/v1/models`: filtros opcionais `output_modalities` (padrão `text`; `all` lista tudo), `supported_parameters`, `region`, `q`, `sort`, `limit` (padrão 500, máx. 1000), `offset`. Resposta `{data, total_count, links}`. Responde sem chave (sonda 2026-12-09: 475 sem filtro, 762 com `all`); com chave, devolve só o que a chave pode usar (guardrails).
- Campos do modelo: `id`, `canonical_slug`, `name`, `created`, `context_length`, `architecture` (`input_modalities`, `output_modalities`), `pricing`, `top_provider` (`context_length`, `max_completion_tokens`), `supported_parameters`, `default_parameters`, `endpoints`, `reasoning` (`mandatory`, `default_enabled`, `default_effort`, `supported_efforts`), `expiration_date`, `knowledge_cutoff`, `alias_target`, `benchmarks`; também `hugging_face_id`, `is_open_weight`, `description`, `per_request_limits`, `supported_voices` e `links` (todos presentes no catálogo de 2026-12-09). Saídas em `output_modalities`: `text` 475, `image` 78, `speech` 49, `decisions` 48, `embeddings` 47, `transcription` 37, `video` 32, `rerank` 13.
- Ids `fornecedor/modelo`; aliases com `~` (ex.: `~recursive/flint-latest:free`). Sufixos de catálogo: `:free` (25 em 2026-12-09, dos quais 12 com saída texto: Nemotron 3/3.5, Gemma 4, LFM 3, Flint, Particle, ScaleDown, Muse Ember 1.1), `:batch` (102; só Batch API, 50% do preço) e `:tee` (13, novo, ex.: `qwen/qwen4-35b-a3b:tee`, `z-ai/glm-5.1:tee`, `google/gemma-4-31b-it:tee`; preço próprio; ausente da página de variantes, que lista só `:free`, `:batch`, `:thinking`, `:extended`; semântica presumida de execução em enclave confiável, não confirmado). A doc manda manter o sufixo de catálogo ao resolver a entrada e descartar só os de roteamento. Sufixos de roteamento: `:nitro`, `:floor`, `:exacto`; `:online`, `:thinking`, `:extended` descontinuados ([model-variants](https://openrouter.ai/docs/guides/routing/model-variants)). Roteadores próprios: `openrouter/auto`, `auto-code`, `auto-beta`, `fusion`, `pareto-code`, `free`, `bodybuilder`.
- Aposentadorias anunciadas pelo catálogo (`expiration_date`, lido em 2026-12-09): `openai/gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `gpt-5-pro`, `gpt-5-image`, `o3`, `o3-pro` (e variantes `:batch`) e `liquid/d1.2-ultra` em 2026-12-11; `inclusionai/ling-3.0-flash-vl`, `nace-ai/drex-v1.5`, `drex-v2.0` em 2026-12-15; `microsoft/mai-transcribe-1.5` em 2026-12-22; `z-ai/glm-4.5`, `glm-4.5v`, `microsoft/phi-4`, `mistralai/codestral-2508`, `fish-audio/s1`, `microsoft/mai-voice-2`/`-flash` em 2026-12-31; `openai/gpt-4o-2024-05-13` em 2027-01-13; `openai/gpt-image-2` em 2027-02-10. `mistralai/mistral-medium-3-5` saiu da lista (não traz mais data). Novos desde o corte: `meta/muse-ember-1.1:free`, `google/gemini-nano-banana-3`, `qwen/qwen4-35b-a3b` (e `:tee`), modelos de áudio Qwen/Cohere/AssemblyAI.

### Capacidades

- `supported_parameters` por modelo indica `tools`, `tool_choice`, `parallel_tool_calls`, `response_format`, `structured_outputs`, `reasoning`, `include_reasoning`, `reasoning_effort`, `verbosity`, `web_search_options` etc. (contagens de 2026-11-04 seguem representativas).
- Reasoning ([doc](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)): objeto `reasoning` com `effort` (`max`, `xhigh`, `high`, `medium`, `low`, `minimal`, `none`), `max_tokens`, `enabled`, `exclude`. Resposta em `message.reasoning` e `reasoning_details[]` (`reasoning.summary`, `reasoning.encrypted`, `reasoning.text`, com `id`, `format`, `index`); devolver inalterados e na mesma ordem num laço de ferramentas.
- Prompt caching: OpenAI, DeepSeek, Grok, Moonshot, Groq e Gemini 2.5+ implícito; Anthropic e Qwen exigem `cache_control` (até 4 pontos) ou, na Anthropic, `cache_control` no topo. Multiplicadores e mínimos como em 2026-11-04 ([prompt-caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching)).
- Faixas: `temperature` 0 a 2, `top_p` 0 a 1, `frequency_penalty`/`presence_penalty` -2 a 2, `top_logprobs` 0 a 20.

### Streaming e uso

- SSE `data:`-only com `[DONE]`; comentários `: OPENROUTER PROCESSING` como keep-alive ([streaming](https://openrouter.ai/docs/api_reference/streaming.md)).
- `usage` vem sempre; `usage: {include: true}` e `stream_options.include_usage` estão descontinuados e sem efeito ([usage-accounting](https://openrouter.ai/docs/guides/administration/usage-accounting.md)).
- Campos de `usage`: `prompt_tokens`, `completion_tokens`, `total_tokens`, `cost` (USD cobrado da conta, soma de todos os turnos e ferramentas de servidor), `is_byok`, `cost_details` (`upstream_inference_cost`, `upstream_inference_prompt_cost`/`_completion_cost`, `server_tool_cost`), `prompt_tokens_details` (`cached_tokens` = leitura, `cache_write_tokens` só em modelos com escrita cobrada, `audio_tokens`), `completion_tokens_details.reasoning_tokens`.
- Cancelar o stream só interrompe cobrança em provedores que suportam; pedidos não-stream são cobrados inteiros.

### Preços

- USD por token, string, em `pricing`: `prompt`, `completion`; opcionais `input_cache_read` (365 modelos), `input_cache_write` (131), `input_cache_write_1h` (38), `internal_reasoning`, `web_search`, `image`, `image_token`, `image_output`, `audio`, `input_audio_cache`, `audio_output`, `request`, `discount`, `overrides` (84; preços condicionais, ex. contexto longo) (catálogo 2026-12-09). Tiers `flex`/`priority` cobram o preço do endpoint que serviu, que pode diferir de `pricing`. `:free` tem preço zero.
- Sem acréscimo na inferência; compra de créditos tem taxa (percentual não confirmado). BYOK: US$ 25.000/mês sem taxa, depois 5%. Lote: metade do preço.

### Limites e erros

- Corpo de erro: `{error:{code, message, metadata?}}`, opcionalmente `openrouter_metadata` e `user_id` no topo; `error.metadata.error_type` traz o tipo canônico (`rate_limit_exceeded`, `payment_required`, `permission_denied`, `authentication`, `provider_overloaded`, `provider_unavailable`, `context_length_exceeded`, `content_policy_violation`, `refusal`, `timeout`, `server`, `unmapped`...) ([errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md), 2026-12-07).

| Status | Significado | Ação no gateway |
|---|---|---|
| 400 | parâmetros inválidos/ausentes, contexto excedido | erro do cliente, não repetir |
| 401 | chave inválida, desativada, vencida (`API key expired`) | chave ruim |
| 402 | créditos insuficientes (`limit_source`: `openrouter_credits`; ou `openrouter_in_flight_budget` com `Retry-After`) | saldo; só o caso em voo é transitório |
| 403 | orçamento/teto esgotado (`limit_source`, `resets_at`), guardrail, moderação, recusa | orçamento: descansar até `resets_at`; demais: não repetir |
| 408 / 504 | timeout | repetível |
| 429 | limite da plataforma (`:free`, gestão de chaves, rajada por IP) com `X-RateLimit-*`, ou do provedor (`metadata.provider_code`) | backoff; `Retry-After` quando vier |
| 502 | modelo fora do ar ou resposta inválida | repetível/fallback |
| 503 | nenhum provedor atende às restrições; sobrecarga | ajustar `provider`/repetir |

- Detalhes de cotas e erros de saldo/orçamento em "Cotas, créditos e saldo".

### Chaves de API (modelo de chave)

Pesquisado para comparar com as chaves de harness do Thinker (várias chaves por agente com validade própria; allowlist de IP/CIDR). Nada aqui exige mudança no adaptador; o uso pelo Thinker como provedor só depende de `GET /api/v1/key` e dos erros. Coluna `Evidência`: `doc` = só documentado (lido em 2026-11-18); `sonda` = visto na rede sem credencial.

**Tipos de credencial** ([authentication](https://openrouter.ai/docs/api_reference/authentication.md), [management-api-keys](https://openrouter.ai/docs/guides/overview/auth/management-api-keys.md)):

| Tipo | O que é | Evidência |
|---|---|---|
| Chave de inferência | `sk-or-v1-` + 64 hex minúsculos (73 caracteres). Aceita em `Authorization: Bearer` e, para clientes do SDK Anthropic, em `x-api-key`. Vive num workspace. Criada no painel, via API de gestão ou via OAuth PKCE. | doc |
| Chave de gestão (antes "provisioning key") | Mesmo formato. Não chama endpoints de inferência; só administração (`/api/v1/keys`, workspaces, guardrails, BYOK, analytics...). Escopo (organização inteira ou um workspace) e nível de acesso (`read/write` ou `read only`) são fixados na criação e não mudam. `GET /api/v1/key` expõe `is_management_key` e o alias legado `is_provisioning_key`. | doc |
| Access token (federação de identidade) | JWT `at+jwt` emitido por `https://openrouter.ai`, ES256, escopo `inference` ou `management`, validade máxima de 15 min; obtido trocando um JWT do IdP próprio. Tokens OIDC de `https://clerk.openrouter.ai` com escopo `inference` também valem. | doc |
| Chaves OAuth | Chave comum emitida no fluxo PKCE; a URL de consentimento pode pré-preencher `limit` (USD), `expiration` (`1-hour`, `1-day`, `7-days`, `30-days`, `90-days`, `180-days`, `1-year`, `never`) e `workspace_id`/`required_workspace_id` ([oauth](https://openrouter.ai/docs/guides/overview/auth/oauth.md)). Chaves do OpenRouter MCP (emitidas por consentimento OAuth) têm teto próprio de 7 dias. | doc |

Chaves criadas no onboarding saem com limite de US$ 100 e validade de 180 dias ([authentication](https://openrouter.ai/docs/api_reference/authentication.md)). O texto puro da chave só aparece na resposta de criação; depois a chave é identificada pelo `hash` (SHA-256 em hex) e mostrada como `label` mascarado (`sk-or-v1-0e6...1c96`).

**Endpoints** (todos exigem chave de gestão, exceto `GET /api/v1/key`):

| Método e caminho | Uso | Evidência |
|---|---|---|
| `GET /api/v1/keys` | Lista até 100 por página (`offset`); filtros `include_disabled`, `include_expired` (ambos `false` por padrão, valores string `"true"`/`"false"`) e `workspace_id` (padrão: workspace default; chave de escopo workspace só vê o próprio). Não lista chaves de gestão nem chaves OAuth. | doc |
| `POST /api/v1/keys` | Cria; responde `201 {data:<objeto>, key:"sk-or-v1-..."}`. | doc |
| `GET /api/v1/keys/{hash}` | Lê uma. | doc |
| `PATCH /api/v1/keys/{hash}` | Atualiza; campos desconhecidos são ignorados; corpo sem nenhum campo aceito dá `400 No update fields provided`; `409` se o criador não é membro do workspace de destino. | doc |
| `DELETE /api/v1/keys/{hash}` | Apaga; responde `{deleted:true}`. | doc |
| `GET /api/v1/key` | A própria chave (qualquer chave): objeto abaixo mais orçamentos efetivos. | doc; sonda 2026-11-18 (sem credencial: `401 {"error":{"message":"No cookie auth credentials found","code":401}}`, cabeçalho `x-openrouter-error-origin: client`, `cache-control: private, no-store`) |

Fontes: [list](https://openrouter.ai/docs/api/api-reference/api-keys/list-api-keys.md), [create](https://openrouter.ai/docs/api/api-reference/api-keys/create-a-new-api-key.md), [get](https://openrouter.ai/docs/api/api-reference/api-keys/get-a-single-api-key.md), [update](https://openrouter.ai/docs/api/api-reference/api-keys/update-an-api-key.md), [delete](https://openrouter.ai/docs/api/api-reference/api-keys/delete-an-api-key.md), [current](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key.md) (OpenAPI `openapi.yaml` embutido nas páginas, lido em 2026-11-18).

**Objeto da chave** (todos os campos são obrigatórios na resposta; `C` = aceito na criação, `U` = aceito no `PATCH`):

| Campo | Tipo e semântica | C | U |
|---|---|---|---|
| `hash` | id estável (hex de 64), usado nos caminhos e em guardrails/BYOK/observability | — | — |
| `name` | 1 a 256 caracteres; obrigatório na criação | sim | sim |
| `label` | rótulo legível; na prática o prefixo mascarado da chave | — | — |
| `disabled` | bool; desativação é reversível | — | sim |
| `expires_at` | ISO 8601 UTC ou `null` (nunca expira) | sim | **não** |
| `limit` | teto de gasto em USD, `0` ≤ x < 1.000.000, ou `null` (sem teto) | sim | sim |
| `limit_remaining` | USD restante no período atual, ou `null` | — | — |
| `limit_reset` | `daily`, `weekly`, `monthly` ou `null` (teto vitalício) | sim | sim |
| `include_byok_in_limit` | bool; se o gasto BYOK (o que o OpenRouter teria cobrado) conta no teto; padrão `false` | sim | sim |
| `usage`, `usage_daily`, `usage_weekly`, `usage_monthly` | gasto em créditos OpenRouter (USD): total, dia UTC, semana UTC (segunda a domingo), mês UTC | — | — |
| `byok_usage`, `byok_usage_daily`, `byok_usage_weekly`, `byok_usage_monthly` | idem para gasto BYOK | — | — |
| `created_at`, `updated_at` | ISO 8601; `updated_at` pode ser `null` | — | — |
| `last_used_at` | ISO 8601 UTC do último uso registrado, ou `null` (só registrado desde o fim de 2025) | — | — |
| `creator_user_id` | membro criador; em chave de organização, omitir na criação gera chave "do workspace" (sem dono) | sim | — |
| `workspace_id` | UUID do workspace | sim | sim (move a chave; ela mantém o valor) |
| `external_user` | id de usuário externo do parceiro, ou `null` | sim, via `external.user` (1 a 512 caracteres); `external.api_key` opcional (≥32 caracteres, guardado só como SHA-256) | — |

`GET /api/v1/key` acrescenta: `is_free_tier`, `is_management_key`, `is_provisioning_key`, `organization_id`, `free_model_daily_requests {limit, remaining, used}`, `allowed_data_regions` (`global`|`europe`|`us`), `budgets[]` e `effective_budget` (abaixo) e `rate_limit` (descontinuado, sempre `-1`, ignorar). Não traz `hash`, `name` nem `disabled`.

**Validade** ([management-api-keys](https://openrouter.ai/docs/guides/overview/auth/management-api-keys.md), [security-settings](https://openrouter.ai/docs/guides/overview/auth/security-settings.md)):

- `expires_at` na criação exige segundos (`YYYY-MM-DDTHH:MM:SSZ`, frações aceitas); precisão de minuto é rejeitada. Sem campo de validade no `PATCH`: a validade é imutável; para estender, cria-se outra chave e apaga-se a antiga. (doc)
- Depois de vencida, toda requisição com a chave recebe `401` com a mensagem `API key expired`. A chave continua listada no painel até ser apagada; na API, só com `include_expired=true`. (doc)
- "Vida máxima de chave" (configuração de privacidade da conta, no painel; não está na API de organização): rejeita requisições de chaves sem validade ou com validade além do máximo, inclusive chaves já existentes. (doc)

**Limites de gasto e orçamentos** ([limits](https://openrouter.ai/docs/api_reference/limits.md), [guardrails](https://openrouter.ai/docs/guides/features/guardrails.md), [capping-shared-agent-keys](https://openrouter.ai/docs/guides/best-practices/capping-shared-agent-keys.md)):

- Camadas verificadas em ordem a cada pedido pago: orçamentos de guardrail (padrão do workspace contra o agregado do membro e contra a chave, guardrail do membro, guardrail da chave), orçamento do workspace (diário, semanal, mensal e vitalício, cumulativos) e por fim o `limit` da própria chave. Vence o mais restrito. Janelas em UTC: dia às 00:00, semana na segunda, mês no dia 1. (doc)
- `budgets[]`/`effective_budget` em `GET /api/v1/key`: `{scope, limit_usd, spend_usd, remaining_usd, reset_interval, resets_at, include_byok, guardrail_id, budget_id}`, com `scope` em `workspace_default_member`, `workspace_default_key`, `member`, `api_key`, `workspace`, `key_limit`. `effective_budget` é o que bloqueia primeiro. (doc)
- Gasto da chave também conta no orçamento do membro que a criou; chave sem criador ("do workspace") escapa dos guardrails de membro. (doc)

**Limites de taxa por chave**: não existem. Criar chaves ou contas a mais não muda limites; a capacidade é global. Valem só: `:free` (20 req/min; 50 ou 1.000/dia), 10.000 operações de gestão de chaves por dia por conta (reset 00:00 UTC), rajada por IP em `/api/v1/keys`, `/api/v1/keys/{hash}`, `/api/v1/key` e `/api/v1/credits` (sem `X-RateLimit-*`) e o Cloudflare ([limits](https://openrouter.ai/docs/api_reference/limits.md)). (doc)

**Restrições por chave**:

| Restrição | Como funciona | Evidência |
|---|---|---|
| Allowlist de IP | Só no plano Enterprise e **por conta/organização, não por chave**: entradas de IPv4/IPv6 único ou CIDR (`10.0.0.0/8`), com rótulo opcional e escopo "todos os workspaces" ou até 100 workspaces. Lista vazia aceita qualquer IP; com entradas, IP fora recebe `403`. Vale para inferência e demais leituras/escritas com chave comum (créditos, activity, generations, arquivos, batches); não é verificada em endpoints só de gestão (`/api/v1/keys`, workspaces, guardrails), Vault, skills e provisioning. Chave de gestão de escopo organização precisa casar com entrada "todos os workspaces"; se nenhuma existir, fica sem restrição. Workspace sem entrada aplicável fica sem restrição. Mudança vale na hora; só pelo painel (sem endpoint documentado). Corpo exato do `403` não documentado. ([security-settings](https://openrouter.ai/docs/guides/overview/auth/security-settings.md)) | doc |
| Modelos e provedores permitidos | Não é campo da chave: vem de um guardrail ou política "model availability" atribuída à chave (`allowed_models`, `allowed_providers`, `ignored_models`, `ignored_providers`; vazio = tudo). Combinação entre camadas por interseção. Uma chave tem no máximo um guardrail direto e uma política de cada tipo. `GET /api/v1/models` chamado com chave devolve só o que aquela chave pode usar. ([guardrails](https://openrouter.ai/docs/guides/features/guardrails.md), [policies](https://openrouter.ai/docs/guides/features/guardrails/policies.md), [org settings](https://openrouter.ai/docs/api/api-reference/organization/update-organization-settings.md)) | doc |
| ZDR e política de dados | Por guardrail, por grupo de modelos: `enforce_zdr_anthropic`, `_openai`, `_google`, `_xai`, `_other` (OR entre camadas), `allow_safety_retention_google`/`_other`; `allowed_data_regions` restringe o host de entrada (`openrouter.ai`, `eu.`, `us.`; Business/Enterprise). Treino por provedor é configuração da conta, não da chave. ([guardrails](https://openrouter.ai/docs/guides/features/guardrails.md), [zdr](https://openrouter.ai/docs/guides/features/zdr.md)) | doc |
| Filtros de conteúdo | Por guardrail/política de moderação: injeção de prompt, PII (redigir ou bloquear) e regex próprias; bloqueio dá `403`. | doc |
| Harness | `enforce_first_party_harness_models` no guardrail: Codex lista só OpenAI e Claude Code/Desktop só Anthropic em `GET /models` (não bloqueia id pedido diretamente). | doc |
| Log de entrada/saída | Opt-in da conta (Observability), com filtro de chaves incluídas e excluídas (exclusão vence). Destinos de broadcast aceitam `api_key_hashes`. | doc ([input-output-logging](https://openrouter.ai/docs/guides/features/input-output-logging.md)) |
| BYOK por chave | Cada credencial BYOK aceita `allowed_api_key_hashes` (allowlist de chaves que podem usá-la; `null` = todas; `[]` dá `400`). | doc ([byok](https://openrouter.ai/docs/guides/overview/auth/byok.md)) |

**Rotação**: não há endpoint de rotação nem período de carência. O procedimento documentado é criar a nova chave, migrar e apagar a antiga; as duas valem ao mesmo tempo durante a troca ([api-key-rotation](https://openrouter.ai/docs/cookbook/administration/api-key-rotation.md)). O OpenRouter é parceiro do secret scanning do GitHub e avisa por e-mail quando detecta chave exposta. A página Security sinaliza chaves sem limite, sem validade, com limite ≥ US$ 1.000, validade > 365 dias ou ociosas há 90+ dias; "arquivar" é permanente, "desativar" é reversível ([security-settings](https://openrouter.ai/docs/guides/overview/auth/security-settings.md)). (doc)

**Erros de chave** (corpo `{error:{code, message, metadata?}}`, opcionalmente `openrouter_metadata` e `user_id` no topo):

| Situação | Status e mensagem | Evidência |
|---|---|---|
| Sem credencial | `401 No cookie auth credentials found` (endpoints que aceitam sessão) ou `401 Missing Authentication header` | sonda 2026-11-18 (`GET /api/v1/key`) |
| `Bearer` vazio / `undefined` | `401 No API key in the Authorization header` | doc |
| Chave de outro fornecedor (`sk-` sem `sk-or-`) | `401 Invalid API key: this is not an OpenRouter API key` | doc |
| Caracteres inválidos no cabeçalho | `401 Malformed authentication credential` | doc |
| Chave desativada, apagada ou inexistente | `401 Invalid API key` ou `401 User not found.` (a doc não distingue desativada de apagada) | doc |
| Chave vencida | `401 API key expired` | doc |
| Teto da chave esgotado | `403 Key limit exceeded`, `metadata.limit_source: "openrouter_key_limit"`, `scope: "key_limit"`, `limit_usd`, `spend_usd`, `resets_at`, `remedy_hint`; sem `Retry-After`. A página de limites também cita `openrouter_key_limit` sob "Handling 402"; as páginas divergem e o status real não foi confirmado (não confirmado). | doc |
| Orçamento de guardrail/workspace esgotado | `403` com mensagem terminando em `$X of $Y used; resets <ISO>.` e `limit_source` `openrouter_guardrail_budget` ou `openrouter_workspace_budget` | doc |
| Saldo da conta insuficiente / orçamento em voo | `402`, `limit_source` `openrouter_credits` ou `openrouter_in_flight_budget` (este com `Retry-After`) | doc |
| IP fora da allowlist | `403` (corpo não documentado) | doc |
| Bloqueio por guardrail (modelo, provedor, região, conteúdo) | `403`; em `/api/v1/messages` vira envelope Anthropic `permission_error`; em `/api/v1/responses` o código nativo colapsa e `error_type` no topo guarda a causa (`authentication` → `server_error`) | doc |
| Chave comum em rota de gestão | `403 Only management keys can perform this operation` | doc |
| Chave de gestão sem permissão / escopo errado | `403 Management key does not have permission for this request`, `... scoped to a workspace; this request requires an organization-scoped management key`, `... scoped to a different workspace` | doc |


### Cotas, créditos e saldo

Fontes principais: [limits](https://openrouter.ai/docs/api_reference/limits.md), [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md), [get-current-api-key](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key.md), [get-remaining-credits](https://openrouter.ai/docs/api/api-reference/credits/get-remaining-credits.md), todas lidas em 2026-12-07.

**Modelo de cobrança e limites.**

- Pré-pago: créditos em USD na conta (conta Enterprise/fatura é pós-paga e fica fora do orçamento em voo). Cada pedido pago é debitado ao terminar; `usage.cost` diz quanto.
- Três tipos de limite: **crédito** (saldo da conta, teto por chave, orçamento em voo) → `402`; **orçamento** (guardrail, workspace e o teto da própria chave já gasto) → `403`; **taxa** (`:free`, gestão de chaves, rajada por IP, Cloudflare) → `429`. Modelos pagos não têm RPM/TPM de plataforma; criar mais chaves ou contas não muda limites.
- Teto por chave: `limit` (USD) com `limit_reset` `daily`|`weekly`|`monthly`|`null`; orçamentos de guardrail/workspace com `reset_interval`. Janelas em UTC: dia 00:00, semana segunda 00:00, mês dia 1 00:00.
- Orçamento em voo: o custo estimado (entrada + `max_tokens`, ou um teto fixo quando ausente) de pedidos pagos em andamento fica reservado contra uma fração do saldo. Vale só para contas pré-pagas com saldo abaixo de um limiar (e contas novas durante a implantação); não vale para `:free`, BYOK puro, Enterprise ou fatura.
- Modelos `:free`: 20 req/min; 50 req/dia se a conta comprou menos de 10 créditos na vida, 1.000/dia a partir de 9 créditos (folga para taxas). O tier vem do total comprado, não de `is_free_tier`. Saldo negativo derruba até os `:free` com `402`.

**Endpoints de consulta.**

| Endpoint | Credencial | Campos e unidade | Reset | Custo/frequência | Evidência |
|---|---|---|---|---|---|
| `GET /api/v1/key` | a própria chave de inferência (qualquer chave) | `data.limit`, `limit_remaining` (USD ou `null` = sem teto), `limit_reset`, `usage`/`usage_daily`/`usage_weekly`/`usage_monthly` (USD gasto pela chave), `byok_usage*`, `include_byok_in_limit`, `is_free_tier` (nunca comprou créditos), `free_model_daily_requests {used, limit, remaining}`, `budgets[]` e `effective_budget {scope, limit_usd, spend_usd, remaining_usd, reset_interval, resets_at, include_byok}`, `expires_at`, `rate_limit` (descontinuado, ignorar). Não traz o saldo da conta. | `effective_budget.resets_at` (ISO UTC); `:free` no fim do dia UTC; `limit_reset` só dá o tipo da janela | grátis, não conta em limite de gestão; rajada por IP sem `X-RateLimit-*` (polling de minutos é seguro) | doc; sonda 2026-12-07 (sem credencial: `401 {"error":{"message":"No cookie auth credentials found","code":401}}`, `cache-control: private, no-store`, `x-openrouter-error-origin: client`) |
| `GET /api/v1/credits` | **chave de gestão** (doc: chave comum recebe `403 Only management keys can perform this operation`) | `data.total_credits` (USD comprado na vida), `data.total_usage` (USD gasto); saldo = diferença | n/a | grátis; mesma rajada por IP | doc; sonda 2026-12-07 (sem credencial: mesmo `401` acima). O CodexBar tenta com a chave comum "quando o OpenRouter permite" (não confirmado que chave comum funcione hoje) |
| `GET /api/v1/activity` | chave de gestão | uso por dia/modelo nos últimos 30 dias UTC completos | n/a | grátis | doc (via CodexBar e índice da referência) |
| `GET /api/v1/generation?id=gen-...` | a chave do pedido | custo e tokens de um pedido | n/a | grátis | doc |

**Cabeçalhos na resposta da inferência.**

- Respostas de sucesso **não** trazem `X-RateLimit-*` nem saldo. O custo vem no corpo (`usage.cost`), inclusive no último chunk do stream.
- 429 gerado pelo próprio OpenRouter (`:free` por minuto ou por dia, gestão de chaves) traz `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`. Para gestão de chaves a doc diz que o reset é epoch em **milissegundos**; para `:free` a unidade não está escrita (terceiros indicam ms, não confirmado).
- `Retry-After` (segundos) pode vir em 429 e 503 quando todos os provedores tentados deram dica, e em `402` com `limit_source: openrouter_in_flight_budget`. Nunca vem em `403` de orçamento.
- A sonda de 2026-12-07 mostrou `access-control-expose-headers` com `X-Generation-Id`, `X-Provider-Name`, `request-id`, `x-openrouter-error-origin`, `Retry-After`, `PAYMENT-REQUIRED`, `x-openrouter-subscription-passthrough` e `anthropic-ratelimit-unified-status` (este último só faz sentido no modo "assinatura própria"; não confirmado se aparece com chave comum).

**Erros que distinguem cota, saldo e taxa.**

| Caso | Status | Corpo | Reset |
|---|---|---|---|
| Saldo da conta insuficiente / pedido maior que o orçamento | 402 | `metadata.limit_source: "openrouter_credits"`, `reason` (ex.: `weight_exceeds_budget`, específico do pedido), `remedy_hint` | nenhum: só com compra de créditos |
| Orçamento em voo cheio | 402 | `limit_source: "openrouter_in_flight_budget"`, `reason: "in_flight_budget_exhausted"` | `Retry-After` (segundos) |
| Teto da chave gasto | 403 (a página de limites também lista em "Handling 402"; status real não confirmado) | `limit_source: "openrouter_key_limit"`, `scope: "key_limit"`, `limit_usd`, `spend_usd`, `resets_at`, mensagem termina com `$X of $Y used; resets <ISO>.` | `metadata.resets_at` (ISO UTC; `null` = vitalício) |
| Orçamento de guardrail/workspace gasto | 403 | `limit_source` `openrouter_guardrail_budget`/`openrouter_workspace_budget`, `scope`, `resets_at` | `metadata.resets_at` |
| `:free` por minuto ou por dia | 429 | `{code:429, message:"Rate limit exceeded...", metadata:{error_type:"rate_limit_exceeded"}}`; mensagem `free-models-per-day` só em relatos (não confirmado) | `X-RateLimit-Reset`; o diário vira 00:00 UTC |
| Limite do provedor | 429 | `metadata.provider_code`, às vezes `provider_name` | `Retry-After` se todos os provedores deram dica |
| Limite no meio do stream | 200 + chunk `error{code:429}` com `finish_reason:"error"` | idem | sem cabeçalho |

**Terceiros.** CodexBar ([docs/openrouter.md](https://github.com/steipete/CodexBar/blob/main/docs/openrouter.md), `main` 2026-12-07) mostra teto e gasto da chave via `/api/v1/key`, saldo via `/api/v1/credits` (`total_credits - total_usage`) e atividade via `/api/v1/activity` com chave de gestão. O fork Win-CodexBar registra a troca de um caminho errado `/api/v1/auth/credits` por `/api/v1/credits` (não confirmado). burnrate (crate Rust) também lê OpenRouter (não conferido).

**Recomendação para o Thinker.**

- Monitorável com a chave que o Thinker já guarda: teto da chave (`limit`, `limit_remaining`, `limit_reset`), gasto por dia/semana/mês, o orçamento que bloqueia primeiro (`effective_budget.remaining_usd` e `resets_at`), validade (`expires_at`) e o contador diário dos `:free` (`free_model_daily_requests.remaining`). Mecanismo: polling de `GET /api/v1/key` a cada poucos minutos (e ao cadastrar/testar a chave), sem custo de inferência. É tráfego para um provedor configurado, compatível com a regra de no-phone-home.
- Saldo da conta: só com chave de gestão em `GET /api/v1/credits`. Sem ela, o Thinker não sabe o saldo; pode inferir "sem saldo" pelo `402 openrouter_credits` e somar `usage.cost` localmente desde o último valor conhecido.
- Passivo: reagir ao `403` de orçamento usando `metadata.resets_at` e ao `429` dos `:free` usando `X-RateLimit-Reset` (G8, G9, já feito). Ao `402 openrouter_in_flight_budget`, honrar `Retry-After` curto em vez de descanso longo.
- Riscos: `/api/v1/key` e `/api/v1/credits` têm limite de rajada por IP sem cabeçalhos (polling agressivo leva 429); `free_model_daily_requests.remaining` não é teto efetivo para contas isentas ou BYOK; divergência 402/403 no teto da chave; nenhum risco de ToS conhecido para a consulta.

**O que o Thinker faz hoje** (conferido em 2026-12-09).

- Consulta `GET /api/v1/key` com a chave da conexão (`quota/poll/documented-adapters.ts:384-390`, ADR 0017): sob demanda, a cada 10 min em conexões em uso e após erro de cota; não chama `/api/v1/credits`.
- Reação passiva em `quota-reset.ts:526-555`: `402 openrouter_credits` esfria a conexão; `402 weight_exceeds_budget`/`openrouter_in_flight_budget` só pausa breve; `403` de teto/orçamento esfria até `metadata.resets_at`; `429` dos `:free` com reset distante esfria a família `free`.
- `credential-rejection-cooldown.ts`: `401` pula a credencial por 5 min (cobre `API key expired`).
- Custo por pedido: `usage.cost`/`cost_details.upstream_inference_cost` lidos em `stream-writer.ts` e preferidos a qualquer estimativa.

### Formato na rede

O Thinker usa `POST /api/v1/chat/completions`. As demais superfícies (`/responses`, `/messages`) seguem as seções canônicas de [api-openai](api-openai.md#formato-na-rede) e [api-anthropic](api-anthropic.md#formato-na-rede); diferenças comuns às três: tipos de erro em `error_type` (lugar varia por superfície, ver [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md#skin-specific-error-formats)) e `usage.cost`.

#### `POST /api/v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `provider{...}`, `models[]`, `reasoning{effort, max_tokens, enabled, exclude}`, `session_id`, `verbosity`, `plugins`, `transforms`; `model` no formato `fornecedor/modelo[:sufixo]`; `service_tier` (`default`, `flex`, `priority`, `ultrafast`) e `speed`. `cache_control` por bloco aceito para Anthropic/Qwen/Gemini. `usage.include` e `stream_options.include_usage` aceitos e ignorados. Cabeçalhos opcionais `HTTP-Referer`, `X-OpenRouter-Title`/`X-Title`, `X-OpenRouter-Categories`, `x-session-id`. | doc [provider-selection](https://openrouter.ai/docs/guides/routing/provider-selection.md), [usage-accounting](https://openrouter.ai/docs/guides/administration/usage-accounting.md), [app-attribution](https://openrouter.ai/docs/app-attribution.md), [service-tiers](https://openrouter.ai/docs/guides/features/service-tiers.md) (2026-12-09) | não verificado em produção |
| Resposta | `id` `gen-...`; campos extras `provider` (nome do provedor que serviu) e `service_tier` no topo (tier que serviu, ou `null`); `message.reasoning` (texto) e `message.reasoning_details[]`; recusa como `message.refusal` com `finish_reason:"content_filter"`. Um `200` pode trazer só `{error}` sem `choices` (falha depois dos cabeçalhos). | doc [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md), [reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), [service-tiers](https://openrouter.ai/docs/guides/features/service-tiers.md) (2026-12-09) | não verificado em produção |
| Uso | Sempre presente. Extras: `cost`, `is_byok`, `cost_details{upstream_inference_cost, upstream_inference_prompt_cost, upstream_inference_completion_cost, server_tool_cost}`, `prompt_tokens_details.cache_write_tokens`, `audio_tokens`. Contagem pelo tokenizador nativo. | doc [usage-accounting](https://openrouter.ai/docs/guides/administration/usage-accounting.md) (2026-12-07) | não verificado em produção |
| Stream | `data:`-only + `[DONE]`. Comentários `: OPENROUTER PROCESSING` entre eventos (keep-alive). O último chunk antes de `[DONE]` traz `usage` e uma `choice` com `delta` vazio repetindo `finish_reason`. Erro depois do `200`: chunk com `error{code, message, metadata.error_type}` no topo e `choices[0].finish_reason:"error"`, depois o stream fecha. | doc [streaming](https://openrouter.ai/docs/api_reference/streaming.md), [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md) (2026-12-07) | não verificado em produção |
| Ferramentas | Formato OpenAI (`tools`, `tool_choice`, `parallel_tool_calls` padrão `true`, resultados `role:"tool"` com `tool_call_id`). O id da chamada vem do provedor de origem (ex.: `call_...`, `toolu_...`), sem normalização documentada (não confirmado). Ferramentas de servidor `openrouter:*` (web search, datetime etc.) rodam no roteador e entram em `cost`. Ferramenta `custom` no formato oficial do Chat (`{type:"custom", custom:{...}}`) é recusada com 400 (sonda 2026-12-13): o Thinker a envia como função. | doc [tool-calling](https://openrouter.ai/docs/guides/features/tool-calling.md) (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning`/`reasoning_details` em `message` e em `choices[].delta`; `reasoning.encrypted` e assinaturas devem voltar inalterados e na mesma ordem nos turnos seguintes. | doc [reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) | não verificado em produção |
| Erro | `{error:{code, message, metadata?}}` (`metadata.error_type`, `provider_code`, `provider_name`, `raw`, `limit_source`, `resets_at`), opcionais `openrouter_metadata` e `user_id` no topo. Cabeçalhos: `x-openrouter-error-origin` (`client`...), `Retry-After`, `X-RateLimit-*` só em 429 da plataforma, `request-id`, `X-Generation-Id`. | doc [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md), [limits](https://openrouter.ai/docs/api_reference/limits.md) | sonda 2026-12-07 (POST sem credencial, corpo trivial `max_tokens:1`: `401 {"error":{"message":"No cookie auth credentials found","code":401}}`, `x-openrouter-error-origin: client`, `access-control-expose-headers` listando `X-Generation-Id`, `X-Provider-Name`, `request-id`, `Retry-After`) |

#### `POST /api/v1/rerank` (rerank, formato próprio no estilo Cohere)

Sem protocolo base canônico no Thinker; estrutura completa abaixo. Lido em `openapi.yaml` (`operationId: createRerank`) embutido na página [submit-a-rerank-request](https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md) em 2026-12-09. Lista dedicada: `GET /api/v1/rerank/models` (público, sem chave; mesmo formato de `/api/v1/models`, com `data`, `total_count`, `links`).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Obrigatórios: `model` (string), `query` (string), `documents[]` (mínimo 1; cada item é string **ou** objeto `{text?, image?}` com ao menos um dos dois; `image` é URL http(s) ou data URI, só para modelos multimodais, ex. `nvidia/nemotron-3.5-rerank-8b:free`). Opcionais: `top_n` (inteiro ≥ 1), `provider{...}` (mesmo `ProviderPreferences` do chat), `session_id` (≤ 256, também via `x-session-id`; o corpo vence), `user` (≤ 256), `trace{trace_id, trace_name, span_name, generation_name, parent_span_id, ...}`. **Não existe** `return_documents`, `max_chunks_per_doc` nem `rank_fields` no esquema (os documentos voltam sempre). Sem stream. | doc [submit-a-rerank-request](https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md) (2026-12-09) | não verificado em produção |
| Resposta | `{id, model, provider?, results[], usage?}`; obrigatórios só `model` e `results`. `id` no formato `gen-rerank-...`; `provider` é o nome de quem serviu (ex. `Cohere`). `results[]` ordenado por relevância decrescente, cada item `{index, relevance_score, document}` (os três obrigatórios): `index` é a posição no `documents` original, `relevance_score` é número (double), `document` é **sempre objeto** `{text?, image?}`, mesmo quando a entrada foi string. Com `top_n`, só os N primeiros. | doc [submit-a-rerank-request](https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md), [rag](https://openrouter.ai/docs/cookbook/evaluate-and-optimize/rag.md) (2026-12-09) | não verificado em produção |
| Uso | `usage` opcional: `{total_tokens?, search_units?, cost?}`. `search_units` (inteiro) só nos modelos cobrados ao estilo Cohere; `cost` em créditos (USD), como `usage.cost` do chat. Sem `prompt_tokens`/`completion_tokens`. | doc [submit-a-rerank-request](https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md) (2026-12-09) | não verificado em produção |
| Preço no catálogo | Dois esquemas no objeto `pricing` (strings USD), conforme o modelo: **por token** em `pricing.prompt` (`completion` `"0"`, sem `request`), ex. `cohere/rerank-5-fast` 0.00000002, `cohere/rerank-5-pro` e `mongodb/rerank-2.5` 0.00000005, `qwen/qwen3-reranker-8b` 0.0000002; ou **por pedido** em `pricing.request` (`prompt`/`completion` `"0"`), ex. `cohere/rerank-v3.5` 0.002, `cohere/rerank-4-fast` 0.0022, `cohere/rerank-4-pro` 0.00275, `amazon/rerank-v1` 0.001. Se `request` é cobrado uma vez por chamada ou por `search_unit` (Cohere conta 1 unidade a cada até 100 documentos) não está documentado (não confirmado); prefira `usage.cost`. `nvidia/nemotron-3.5-rerank-8b:free` é gratuito. | catálogo `/api/v1/models?output_modalities=all` e `/api/v1/rerank/models` (2026-12-09) | sonda 2026-12-09 (GET sem chave em `/api/v1/rerank/models`: `200`, 13 modelos, `architecture.modality:"text->rerank"`, `output_modalities:["rerank"]`, `endpoints:["/api/v1/rerank"]`, `supported_parameters:[]`) |
| Modelos | 13 em 2026-12-09: `cohere/rerank-v3.5`, `cohere/rerank-4-fast`, `cohere/rerank-4-pro`, `cohere/rerank-5-fast`, `cohere/rerank-5-pro`, `mongodb/rerank-2.5`, `mongodb/rerank-2.5-lite`, `mongodb/rerank-3`, `mongodb/rerank-3-lite`, `qwen/qwen3-reranker-0.6b`, `qwen/qwen3-reranker-8b`, `amazon/rerank-v1` (contexto 512), `nvidia/nemotron-3.5-rerank-8b:free` (entrada `text`+`image`). Identificáveis por `endpoints` contendo `/api/v1/rerank` ou `output_modalities` contendo `rerank`; não aparecem em `/api/v1/models` sem `output_modalities=all`. | catálogo (2026-12-09) | sonda 2026-12-09 (mesmo GET acima) |
| Stream | n/a: o esquema declara que rerank não suporta streaming. | doc [submit-a-rerank-request](https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md) (2026-12-09) | não verificado em produção |
| Ferramentas / Raciocínio | n/a | | |
| Erro | Mesmo envelope do chat: `{error:{code, message, metadata?}}`. Códigos listados: 400, 401, 402 (créditos), 403, 404, 413 (payload grande), 429, 500, 502 (erro do provedor), 503, 524 (timeout de borda), 529 (provedor sobrecarregado). | doc [submit-a-rerank-request](https://openrouter.ai/docs/api/api-reference/rerank/submit-a-rerank-request.md), [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging.md) (2026-12-09) | sonda 2026-12-09 (POST sem credencial, `{model:"cohere/rerank-v3.5", query:"x", documents:["x"]}`: `401 {"error":{"message":"No cookie auth credentials found","code":401}}`, `x-openrouter-error-origin: client`, `access-control-expose-headers` com `X-Generation-Id`, `X-Provider-Name`, `request-id`, `Retry-After`) |

#### `POST /api/v1/systemone` (System One, protocolo TypeSafe)

Sem diferenças conhecidas em relação ao protocolo TypeSafe System One (ver [api-typesafe](api-typesafe.md)): o OpenRouter documenta que o SDK TypeSafe funciona apenas trocando a base para `https://openrouter.ai/api` ([typesafe-sdk](https://openrouter.ai/docs/guides/community/typesafe-sdk.md), 2026-12-07). Ids `jev-*` viram `typesafe/jev-*`. Ao vivo: não verificado em produção.

## Como o Thinker implementa hoje

Estado conferido no código em 2026-12-09 (`main`, `ee8669e6`).

- **Inferência.** Base `https://openrouter.ai`, caminho fixo `/api/v1/chat/completions`, formato `openai`, `Authorization: Bearer`, `Content-Type`, `HTTP-Referer: https://github.com/patrickbrandao/thinker` e `X-Title: Thinker` (`packages/backend/src/routing/proxy/provider-endpoints.ts:697-708`). Não usa `/responses` nem `/messages`; não envia `X-OpenRouter-Title`, `X-OpenRouter-Categories`, `X-OpenRouter-App-Visibility`, `session_id`/`x-session-id` nem `prompt_cache_key` (o cache key hasheado só vai para endpoints com `acceptsPromptCacheKey`, `provider-client.ts:1029-1031`).
- **Decisões (System One).** `DECISION_PROVIDER_ENDPOINTS.openrouter`: `POST https://openrouter.ai/api/v1/systemone`, `wireFormat: typesafe_systemone`, timeout 5 s, com `HTTP-Referer: https://thinker.local` (diferente do da inferência) e `X-Title: Thinker` (`provider-endpoints.ts:958-969`).
- **Roteamento de provedores por rota.** Campos `provider.*` como parâmetros por rota (`routing-core/openrouter-provider-routing.ts`; o `provider` do cliente vence por inteiro). Erro embutido em 200 vira status real (`proxy-fallback.service.ts:834`, `stream-warmup.ts`). `provider`, `id` e `model` da resposta vão para `agent_messages` (`served-provider.ts`).
- **Passthrough.** `openrouter` está em `PASSTHROUGH_PROVIDERS` (`provider-client-converters.ts:117`): campos de dialeto OpenRouter não são removidos; `reasoning`/`reasoning_details` são preservados.
- **Usage.** Ainda pede `stream_options.include_usage` (`provider-endpoints.ts:707`, aplicado em `provider-client.ts:1081-1087`), sem efeito e inofensivo. `parseUsageObject` lê `cached_tokens`, `cache_write_tokens`, `usage.cost` e `cost_details.upstream_inference_cost` (`stream-writer.ts:157-275`); linhas `:` são ignoradas (`stream-writer.ts:300`).
- **Reasoning.** `reasoning-format.ts:55,110-127` trata `openrouter` como host que tolera `reasoning_content` e casos DeepSeek/Moonshot.
- **Listagem.** `GET https://openrouter.ai/api/v1/models?output_modalities=all` sem chave (`model-discovery/provider-model-fetcher.service.ts:1665-1667`). `parseOpenRouter` (`:754-800`) descarta `:batch`, modelos vencidos por `expiration_date` e saídas que não sejam texto/decisão; `:tee` e `:free` entram como modelos próprios, com o preço da entrada; guarda id, nome, contexto, modalidades, `prompt`/`completion` e preços de cache `input_cache_read`/`input_cache_write` (`openRouterCachePrices`, `:814`). Na casa com o models.dev, qualquer sufixo `:xxx` é removido para achar a entrada base (`database/models-dev-sync.service.ts:258,571-578`), o que cobre `:tee`. Não lê `supported_parameters`, `reasoning`, `top_provider.max_completion_tokens`, `input_cache_write_1h` nem `overrides`; `capabilityReasoning`/`capabilityCode` ficam `false` (`:796`). (O parser de catálogos "tipo OpenRouter" de outros provedores, `:837-877`, já lê `supported_parameters`.)
- **Catálogo e preços (ADR 0003).** `database/pricing-sync.service.ts:37` busca o catálogo; desligado por `THINKER_CATALOG_SYNC=false`.
- **Cotas e erros.** `quota-reset.ts:526-555` (`openrouterRule`): `402 openrouter_credits` esfria a conexão; `402 weight_exceeds_budget` e `openrouter_in_flight_budget` só pausa breve; `403 openrouter_key_limit`/`_guardrail_budget`/`_workspace_budget` esfria até `metadata.resets_at`; `429` dos `:free` com `X-RateLimit-Reset` distante esfria a família `free`, senão pausa curta. Consulta ativa `GET /api/v1/key` em `quota/poll/documented-adapters.ts:384-390` (ADR 0017).
- **Service tier.** Não envia `service_tier`; como `openrouter` é passthrough, o do cliente segue. O `service_tier` da resposta não é gravado; o custo vem de `usage.cost`, então não há erro de cobrança.
- **Setup.** Chave em `https://openrouter.ai/keys` (`packages/frontend/src/services/provider-api-key-urls.ts`); card "Auto-route to 300+ models" (`frontend/src/i18n/locales/en/providerSetup.ts`), ainda correto com 475 modelos de texto.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/cache-injection.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/stream-protocol.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/served-provider.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/credential-rejection-cooldown.ts`
- `packages/backend/src/routing/routing-core/openrouter-provider-routing.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/pricing-sync.service.ts`
- `packages/backend/src/model-prices/model-pricing-cache.service.ts`
- `packages/backend/src/common/utils/cost-calculator.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 429 dos `:free` com `X-RateLimit-Reset` a mais de 2 min esfria a família `free` até o reset; 403 `openrouter_key_limit`/`_guardrail_budget`/`_workspace_budget` esfria a conexão até `metadata.resets_at`; 402 `weight_exceeds_budget` e `openrouter_in_flight_budget` não esfriam (G8 e G9 resolvidas).
- Leitura passiva de cota (2026-12-07, `packages/backend/src/quota/quota-header-reader.ts`): lê `x-ratelimit-*` quando presentes (reset em epoch ms). O retrato fica por conexão (`provider_quota_snapshots`, gravação a cada 30 s no máximo) e aparece no painel **Quota** do detalhe da conexão. Nenhuma chamada extra ao provedor.
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /api/v1/key`: limite da chave, orçamento efetivo, franquia diária dos modelos gratuitos e gasto do mês. Não solta cooldown (retrato da chave, não da conta). Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `thinking` da Anthropic Messages não era traduzido para `reasoning` com destino `openrouter`. | providers | [#432](https://github.com/patrickbrandao/thinker/issues/432) | resolvida (normalização de reasoning na entrada e na saída) |
| G2 | oportunidade | `parseOpenRouter` ignora `supported_parameters`, `reasoning` e `top_provider.max_completion_tokens`; capacidades dependem do models.dev. O filtro por `expiration_date` já existe (`provider-model-fetcher.service.ts:764-768`). Sugestão: preencher capacidades a partir do catálogo. | backend-dev | — | aberta (parcial: vencidos já ocultos) |
| G3 | oportunidade | Preços `input_cache_write_1h` e `overrides` (contexto longo) não entram no cache de preços; leitura e escrita de cache 5 min já entram (`openRouterCachePrices`). Afeta só estimativa, pois `usage.cost` vence. | backend-dev | — | aberta (parcial) |
| G4 | oportunidade | Enviar `session_id`/`x-session-id` (o Thinker já tem `providerCacheKey`) para fixar o provedor e manter caches quentes. | providers | — | aberta |
| G5 | oportunidade | Atribuição: trocar `X-Title` por `X-OpenRouter-Title` (o antigo segue aceito), avaliar `X-OpenRouter-Categories` e `X-OpenRouter-App-Visibility: hidden` (só vale na criação do app); unificar o `HTTP-Referer` de inferência e de decisões (`provider-endpoints.ts:702` vs `:964`), que hoje criam dois apps distintos (e `https://thinker.local` cria um app público sem URL real). Categorias desconhecidas são descartadas sem erro, então testar com as da lista oficial (ex.: `cli-agent`). Decisão do mantenedor. | providers | — | aberta |
| G6 | oportunidade | `/api/v1/messages` e `/api/v1/responses` nativos em 375 modelos; usar para `anthropic/*` preservaria thinking, `cache_control` e blocos nativos. | providers | — | aberta |
| G7 | oportunidade | Ler `GET /api/v1/key` com a chave já guardada: teto, `limit_remaining`, `effective_budget.resets_at`, gasto por janela, `free_model_daily_requests` e `expires_at`, para exibir no painel e avisar antes de bloquear (polling de minutos e ao testar a chave). Saldo da conta só com chave de gestão opcional (`/api/v1/credits`). | providers, frontend-dev | — | resolvida em 8f032632 (#670: `openrouterAdapter` em `quota/poll/documented-adapters.ts:384`; saldo da conta segue fora, exige chave de gestão) |
| G8 | degradação | O `429` da cota diária de `:free` traz `X-RateLimit-Reset` (próximo 00:00 UTC) e em geral nenhum `Retry-After`; o Thinker descansa a rota só 15 s (`proxy-fallback.service.ts:1062-1105`) e tenta de novo até a virada do dia. Sugestão: ler `X-RateLimit-Reset` (ms ou s) e tratar `Remaining: 0` com reset distante como cota esgotada. | providers | [#604](https://github.com/patrickbrandao/thinker/issues/604) | resolvida em e6e5667a (#668, `quota-reset.ts:545-555`) |
| G9 | degradação | O `403` de teto da chave/orçamento (`metadata.limit_source`, `resets_at`) não gera descanso (`quota-reset.ts:117-134` não reconhece); cada pedido bate no OpenRouter antes do fallback até o reset (horas ou dias). Sugestão: reconhecer `limit_source` e usar `resets_at`; não derrubar a rota por 1 h em `402` com `reason: weight_exceeds_budget` (específico do pedido). | providers | [#605](https://github.com/patrickbrandao/thinker/issues/605) | resolvida em e6e5667a (#668, `quota-reset.ts:526-543`) |

## Histórico

- 2026-12-09: rodada parcial para a rota `/v1/rerank` (#768). Nova subseção `POST /api/v1/rerank` em "Formato na rede" (pedido, resposta, `usage`, preço por `pricing.prompt` ou `pricing.request`, 13 modelos, erros), com sondas sem credencial em `POST /api/v1/rerank` e `GET /api/v1/rerank/models`. Sem lacuna nova.
- 2026-12-09: revisão periódica (corte 2026-12-07). Catálogo: 475 de texto/762 no total, nova variante `:tee` (13), 25 `:free` (12 de texto), 102 `:batch`, novas aposentadorias até 2027-02-10, novos campos de modelo (`is_open_weight`, `hugging_face_id`, `per_request_limits`...). Documentado `service_tier` (pedido e resposta). Atribuição: categorias desconhecidas descartadas em silêncio. Anúncio de entrada na Stripe sem mudança de API. G7, G8 e G9 marcadas resolvidas (#668, #670); nenhuma lacuna nova; nenhuma issue aberta.
- 2026-12-07: revisão completa + rodada de cotas. Catálogo vivo (465 modelos, 11 `:free`, 90 `:batch`, aposentadorias da família GPT-5/o3 em 2026-12-11). Nova subseção "Cotas, créditos e saldo" (`/api/v1/key` com chave comum, `/api/v1/credits` só com chave de gestão, orçamento em voo, 402/403/429 e seus resets). `### Formato na rede` escrito (diferenças de Chat Completions e System One) com sondas sem credencial em `/api/v1/credits` e `/api/v1/chat/completions`. G2 e G3 parcialmente resolvidas no código; G5 ampliada (dois `HTTP-Referer`); G7 reescrita; novas G8 (#604) e G9 (#605). Sem agente próprio, sem mapa de fontes.
- 2026-11-18: revisão parcial pedida para o planejamento de chaves de harness. Nova subseção "Chaves de API (modelo de chave)". Sonda sem credencial em `GET /api/v1/key`. Registrada G7.
- 2026-11-04: primeira revisão completa. Contrato escrito a partir da doc e do catálogo vivo (455 modelos). Registradas G1 a G6; aberta a issue #432 para G1.
- 2026-11-03: esqueleto criado, sem pesquisa.
