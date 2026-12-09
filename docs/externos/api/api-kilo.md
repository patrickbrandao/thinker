---
id: api-kilo
categoria: api
entidade: Kilo Gateway
agente: api-kilo
thinker_ids: [kilo]
revisado_em: 2026-12-09
versao_observada: kilocode v7.8.44 (e3dedc5) + catálogo ao vivo ai-gateway.kilo.ai 2026-12-09
---

# Kilo Gateway (acesso por API)

Especificação mantida pelo agente `api-kilo` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

O Kilo Gateway é um agregador compatível com OpenRouter que revende centenas de modelos (476 no catálogo público em 2026-12-09) com uma chave `Authorization: Bearer` (JWT da conta). Base canônica `https://ai-gateway.kilo.ai/api/v1`; a base legada `https://api.kilo.ai/api/gateway`, usada pelo Thinker, cai na mesma rota (sonda 2026-12-07). Além de Chat Completions, o cliente oficial fala `/messages` (Anthropic) com modelos Anthropic e `/responses` com modelos OpenAI, conforme `opencode.ai_sdk_provider` do catálogo. Cobrança pré-paga em créditos USD; o saldo é legível por `GET https://api.kilo.ai/api/profile/balance` (não documentado, usado pela extensão). O endpoint System One configurado no Thinker (`api.kilo.ai/api/v1/systemone`) responde 404 (G5).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Código do cliente (pacote `kilo-gateway`, CLI, extensão) | <https://github.com/Kilo-Org/kilocode/tree/v7.8.44> | v7.8.44 (2026-12-06), commit e3dedc5; sem commits em `kilo-gateway` nem nas docs do gateway até 2026-12-09 |
| Mapa do código-fonte | [fontes/kilocode.md](../fontes/kilocode.md) (cópia local em `tmp/fontes/kilocode`) | v7.8.44 |
| Docs do gateway (no repositório) | <https://github.com/Kilo-Org/kilocode/tree/v7.8.44/packages/kilo-docs/pages/gateway> | v7.8.44 |
| Docs publicadas | <https://kilo.ai/docs/gateway> | espelho das páginas acima (não aberta diretamente) |
| Catálogo ao vivo | <https://ai-gateway.kilo.ai/api/v1/models> | 2026-12-09 (476 modelos) |
| Releases | <https://github.com/Kilo-Org/kilocode/releases> | v7.8.44 (última em 2026-12-09) |
| Terceiro: ai-usagebar (lê o saldo Kilo) | <https://docs.rs/crate/ai-usagebar/0.21.0/source/src/kilo/types.rs> | 0.21.0 (pista) |

## Contrato

### Endpoints e protocolos

- Base canônica: `https://ai-gateway.kilo.ai/api/v1` (`api/constants.ts:19`, kilocode v7.8.44). `KILO_AI_GATEWAY_URL` sobrescreve; só com `KILO_API_URL` o cliente usa `${KILO_API_URL}/api/gateway/v1` (`constants.ts:28-34`). A base legada `https://api.kilo.ai/api/gateway` (sem `/v1`) responde nas mesmas rotas: `GET /models` idêntico e `POST /chat/completions` com `x-matched-path: /api/v1/[...path]` (sonda 2026-12-07).
- API de conta (não é o gateway): `https://api.kilo.ai` (`KILO_API_BASE`, `constants.ts:10-13`), usada para perfil, saldo e tRPC do app.
- Autenticação: `Authorization: Bearer <chave>`. A chave é um JWT da conta, copiada no fim da página de perfil em app.kilo.ai (conta pessoal) (docs `authentication.md`, `getting-started/setup-authentication.md`). Tokens de organização expiram em 15 min. O login do CLI usa outro fluxo (UTS OAuth em `https://uts.kiloapps.io` com DPoP, `opencode/src/kilocode/account/uts.ts:95`), não reaproveitável pelo Thinker.
- Anônimo: só modelos gratuitos; chave literal `anonymous` no cliente.
- Rotas: `POST /chat/completions` (OpenRouter-compatível), `POST /messages` (Anthropic, usado pelo cliente para modelos com `opencode.ai_sdk_provider: "anthropic"`), `POST /responses` (OpenAI SDK, modelos com `ai_sdk_provider: "openai"`), `GET /models`, `GET /providers`, `POST /systemone` (TypeSafe System One, modelo fixo `typesafe/jev-1.13`). `/fim/completions` saiu do cliente em v7.8.43 (autocomplete removido; Codestral sai em 2026-12-31).
- Escolha de dialeto do cliente: `opencode/src/kilocode/provider/provider.ts:215-220`. No catálogo de 2026-12-09: 27 modelos `anthropic`, 110 `openai`, 339 sem marcação (Chat Completions). Chat Completions continua aceitando todos.
- Limite de corpo: 20 MB (HTTP 413).
- Cabeçalhos opcionais (docs `authentication.md`, `api/constants.ts:95-122`):

| Cabeçalho | Uso |
|---|---|
| `X-KiloCode-OrganizationId` | contexto de organização (políticas e saldo da organização) |
| `X-KiloCode-TaskId` | id da tarefa; chave de prompt cache |
| `X-KiloCode-ParentTaskId`, `X-KiloCode-ProjectId`, `X-KiloCode-EditorName`, `X-KiloCode-MachineId`, `X-KiloCode-Feature`, `X-KiloCode-Tester` | atribuição e telemetria do cliente oficial |
| `x-kilocode-mode` | dica de modo (`plan`, `build`, `code`, ...) para `kilo-auto/frontier` |
| `User-Agent` | cliente oficial: `opencode-kilo-provider/<versão>` |

- Resposta do auto-router pode trazer `x-kilo-auto-decision` (`custom-router.ts:20`).

### Modelos

- `GET /models` é público (`{object:"list", data:[...]}` no formato OpenRouter): `id`, `name`, `created`, `description`, `context_length`, `top_provider`, `architecture.input_modalities/output_modalities`, `pricing`, `supported_parameters`, e extensões Kilo: `isFree`, `preferredIndex`, `mayTrainOnYourPrompts`, `autoRouting`, `opencode` (`ai_sdk_provider`, `variants`, `reasoning_options`, `family`, `prompt`), `inference_provider_ids`, `expiration_date`, `retires_on`, `alias_target`, `per_request_limits`, `enkrypt` (notas de segurança), `terminalBench` (catálogo ao vivo 2026-12-09, mesmo conjunto de campos de 2026-12-07).
- Ids `vendor/modelo`, sufixo `:free` na maioria dos gratuitos (14 com `isFree` em 2026-12-09; sem o sufixo: `kilo-auto/free`, `openrouter/free`, `reflection/beam-contributor`, `stealth/glyph-cluster`; use `isFree`, não o id) e `:tee` em variantes TEE. Enviar o id inteiro.
- Virtuais `kilo-auto/*`: `frontier`, `balanced`, `efficient` (preço `-1`, dinâmico), `free` (0), `small` (preço fixo; escolhe modelo pago ou `:free` conforme o saldo da conta, docs `models-and-providers.md`).
- Aliases móveis `~vendor/...-latest` (24 em 2026-12-09) agora trazem `alias_target` com o id concreto (ex.: `~moonshotai/kimi-pro-latest` -> `moonshotai/kimi-k3.1-pro`).
- Saídas anunciadas (`expiration_date` = `retires_on`, catálogo 2026-12-09): `openai/gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `gpt-5-pro`, `gpt-5-image`, `o3`, `o3-pro` em 2026-12-11; `inclusionai/ling-3.0-flash-vl` em 2026-12-15; `z-ai/glm-4.5`, `z-ai/glm-4.5v`, `microsoft/phi-4`, `mistralai/codestral-2508` em 2026-12-31; `openai/gpt-4o-2024-05-13` em 2027-01-13. `mistralai/mistral-medium-3-5` perdeu a data de saída que tinha em 2026-12-07.

### Capacidades

- Por modelo em `supported_parameters` (`tools`, `reasoning`, `include_reasoning`, ...). O cliente descarta modelos sem `tools` (`api/models.ts:304`).
- Visão: `image` em `architecture.input_modalities`.
- Ferramentas no formato OpenAI; o gateway faz "reparo" (dedup por id, remove resultados órfãos, insere resultado placeholder, normaliza ids para Anthropic/Mistral) (docs `api-reference.md`).
- Raciocínio: `reasoning` estilo OpenRouter; níveis por modelo em `opencode.reasoning_options` (ex.: Claude Sonnet 4.6: `none`, `low`, `medium`, `high`, `max`).
- Cache de prompt: preços `input_cache_read`/`input_cache_write` (maioria dos modelos com leitura de cache); `X-KiloCode-TaskId` como chave.

### Streaming e uso

- Gateway força `stream_options.include_usage`; usage no último chunk antes de `[DONE]` (docs `usage-and-billing.md`).
- O gateway reescreve `usage.cost` para o valor que o Kilo cobrou (USD), em todos os dialetos, e marca `usage.is_byok`; em BYOK o custo de inferência fica em `usage.cost_details.upstream_inference_cost` (`opencode/src/kilocode/session/index.ts:186-222`, v7.8.44; release v7.8.30, PR #16098).
- Em `/messages` e `/responses` o gateway acrescenta `provider_metadata.gateway.routing` (`canonicalSlug`, `modelAttempts`) em `message_start`/`message_delta`/`response.completed` (`gateway-metadata.ts`).

### Preços

- USD por token (strings) em `pricing.prompt`, `completion`, `input_cache_read`, `input_cache_write`, `web_search`, `image`, `internal_reasoning`, `request`. `-1` = dinâmico.
- Sem margem sobre o upstream. Taxa de compra de créditos: `usage-and-billing.md` diz que o Kilo **não está cobrando** taxa de processamento; `getting-started/adding-credits.md` ainda fala em 5% (contradição na própria doc v7.8.44).
- BYOK: custo 0 no Kilo; sem fallback para as chaves do Kilo.

### Limites e erros

| HTTP | Significado | Classe |
|---|---|---|
| 400 | parâmetro ou modelo inválido; contexto excedido (mensagem descritiva) | não retentar |
| 401 | chave ausente ou inválida; códigos `PAID_MODEL_AUTH_REQUIRED` (sem chave em modelo pago) e `INVALID_TOKEN` | chave ruim |
| 402 | saldo insuficiente (`metadata.buyCreditsUrl`) ou limite diário por membro de organização | saldo |
| 403 | modelo fora da allow list da organização | não retentar |
| 413 | corpo acima de 20 MB | reduzir |
| 429 | limite de taxa (modelos grátis: 200 req/h por IP) | retentar com espera |
| 500, 502, 503 | erro interno, do upstream, ou 402 do upstream mascarado como 503 | retentar |

- Corpo: `{"error":{"message", "code"}}`; `code` é numérico nos exemplos da doc e string nos erros Kilo (`PAID_MODEL_AUTH_REQUIRED`), com `error_type` irmão (sonda 2026-12-07). Outro formato aceito pelo cliente: `{code}` na raiz (`kilo-errors.ts:93-95`). `PROMOTION_MODEL_LIMIT_REACHED` (anônimo esgotou promoção) e `FreeUsageLimitError` no corpo são tratados como não retentáveis pelo cliente (`session/retry.ts:91-109`).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago em créditos USD (precisão de microdólar). O gateway verifica o saldo antes de encaminhar e debita após a resposta (docs `usage-and-billing.md`). Fontes de crédito: compra avulsa, auto top-up, Kilo Pass (assinatura que concede créditos base + bônus por período), créditos promocionais. Créditos pagos expiram em 1 ano; consumo começa pelos que expiram primeiro. Organizações têm saldo próprio e limite diário opcional por membro (reinicia à meia-noite UTC). Modelos pagos não têm rate limit do gateway; modelos grátis: 200 req/h por IP. Não há janelas de 5 h/semana para a chave de API.

**Endpoints de consulta** (todos com a mesma chave Bearer; nenhum custa inferência):

| Endpoint | Resposta | Fonte |
|---|---|---|
| `GET https://api.kilo.ai/api/profile/balance` (+ opcional `x-kilocode-organizationid: <org>` para saldo da organização) | `{balance: number}` em USD decimal; não-2xx = indisponível | não documentado; `kilo-gateway/src/api/profile.ts:76-103` (v7.8.44); usado pela extensão e TUI; ai-usagebar 0.21.0 confirma a forma |
| `GET https://api.kilo.ai/api/profile` | `{user:{email,name}, organizations[], selectedOrganizationId, hasPersonalAccount}`; 401/403 = token inválido | não documentado; `profile.ts:17-49` |
| `GET https://api.kilo.ai/api/trpc/kiloPass.getState?batch=1&input={"0":null}` | envelope tRPC `[{result:{data:{json:{subscription:{status, currentPeriodBaseCreditsUsd, currentPeriodUsageUsd, currentPeriodBonusCreditsUsd, nextBillingAt\|nextRenewalAt}}}}}]` | não documentado; `kilo-pass.ts:17-45` |
| `GET https://api.kilo.ai/api/trpc/codingPlans.listSubscriptions` e `codingPlans.getUsage?input={"subscriptionId":...}` | janelas `{id, remainingPercent, resetsAt (ISO), startsAt?, period:{unit hour\|day\|week\|month, value}}` de planos de terceiros comprados via Kilo | não documentado; `api/trpc.ts:8-66,163-175` |

A extensão só atualiza o saldo ao abrir o perfil ou no botão refresh (`ProfileView.tsx:492-522`); não há polling periódico no cliente. Uma frequência de minutos é razoável. Que a chave copiada do perfil (e não só o token do login) seja aceita em `/api/profile/balance` é provável, pois ambas são JWT da conta (não confirmado).

**Cabeçalhos de cota na inferência.** Nenhum cabeçalho de saldo ou `x-ratelimit-*` documentado nem visto no 401 da sonda. O cliente respeita `retry-after`/`retry-after-ms` genéricos (`session/retry.ts:51-67`); se o gateway os envia num 429 é não confirmado. O custo por requisição vem em `usage.cost` (permite saldo estimado localmente).

**Erros de cota.** Saldo zerado: 402 `{"error":{"message":"Insufficient balance...","code":402,"metadata":{"buyCreditsUrl":"https://app.kilo.ai/credits"}}}`, sem horário de reset (só volta com recarga). Limite diário da organização: "balance error" (provavelmente 402, não confirmado), reinicia à meia-noite UTC. Rate limit grátis: 429 `Rate limit exceeded for free models...`, sem reset no corpo. 402 do upstream chega como 503.

**Terceiros.** ai-usagebar (crate Rust) lê `GET /api/profile/balance` e exibe só USD restante, sem % (não há total comprado na resposta).

**Recomendação para o Thinker.** (1) Polling de `GET https://api.kilo.ai/api/profile/balance` com a chave já guardada, a cada 5-15 min e após cada 402, exibindo saldo USD; sem % porque não há total. (2) Entre polls, saldo estimado = último saldo menos `usage.cost` somado das respostas. (3) Saldo <= 0 ou 402: desviar rotas pagas do Kilo até a próxima leitura positiva (melhor que cooldown fixo de 1 h). (4) Kilo Pass via tRPC só se o mantenedor tiver o plano; mais frágil. Riscos: endpoints não documentados e sujeitos a mudança; consulta não gasta crédito (a doc diz que ver o saldo nunca dispara top-up); aceitação da chave de API em `/api/profile/balance` precisa de confirmação ao vivo.

**O que o Thinker faz hoje.** Consulta `GET {origem da inferência}/api/profile/balance` com Bearer, intervalo mínimo de 5 min, e marca `available: saldo > 0` (`packages/backend/src/quota/poll/client-adapters.ts:1182-1204`); após erro de cota o poller relê e libera os cooldowns quando o saldo volta (`packages/backend/src/quota/poll/quota-poller.service.ts:118`, `:196`, `:301`). Não há regra própria do Kilo em `parseQuotaSignal`: um 402 cai no genérico `payment_required` com escopo `model`, pois `kilo` não está em `BALANCE_ACCOUNT_SCOPE` (`packages/backend/src/routing/proxy/quota-reset.ts:737`, `:832-836`), então cada modelo pago é tentado e falha uma vez (G8). Lê `usage.cost`/`cost_details.upstream_inference_cost` como custo reportado (`packages/backend/src/routing/proxy/stream-writer.ts:249-258`).

### Formato na rede

Só Chat Completions é usado pelo Thinker; `/messages` e `/responses` existem no cliente oficial e seguem as seções canônicas com as diferenças abaixo (não detalhadas além disso).

#### `POST /chat/completions` (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos OpenRouter aceitos além do base: `reasoning` (`{enabled, effort}`), `verbosity`, `provider` (allow list), cabeçalhos `X-KiloCode-*`; `model` com barra (`vendor/modelo`, `kilo-auto/*`, `~...-latest`) | doc `api-reference.md` (kilocode v7.8.44); sdk `Kilo-Org/kilocode@v7.8.44 packages/kilo-gateway/src/provider.ts` | não verificado em produção |
| Resposta | `model` pode ser o modelo resolvido (auto-router), não o pedido; resposta do auto-router com cabeçalho `x-kilo-auto-decision` | sdk `@v7.8.44 kilo-gateway/src/api/custom-router.ts:20` | não verificado em produção |
| Uso | Extras: `usage.cost` (USD cobrado pelo Kilo), `usage.is_byok`, `usage.cost_details.upstream_inference_cost`; cache em formato OpenRouter (`prompt_tokens_details.cached_tokens`, não confirmado) | sdk `@v7.8.44 opencode/src/kilocode/session/index.ts:186-222` | não verificado em produção |
| Stream | SSE `data:` + `[DONE]`; usage sempre no último chunk (gateway força `include_usage`); erro após 200 como chunk `{"error":{message,code},"choices":[{"delta":{"content":""},"finish_reason":"error"}]}` | doc `streaming.md` (v7.8.44) | não verificado em produção |
| Ferramentas | Formato base; o gateway deduplica chamadas pelo id, remove resultados órfãos, insere resultado placeholder para chamadas sem resposta e normaliza ids por provedor | doc `api-reference.md` "Tool call repair" | não verificado em produção |
| Raciocínio | Estilo OpenRouter (`reasoning`/`reasoning_details` na resposta, não confirmado) | doc `models-and-providers.md`; catálogo `opencode.reasoning_options` | não verificado em produção |
| Erro | `{"error":{"code":"PAID_MODEL_AUTH_REQUIRED","message":"You need to sign in to use this model."},"error_type":"paid_model_auth_required"}` em 401 sem chave; cabeçalho `www-authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/api/v1/chat/completions"`; sem `x-ratelimit-*`. Doc usa `code` numérico (402, 429) | doc `api-reference.md`, `usage-and-billing.md` | sonda 2026-12-07: POST sem credencial em `ai-gateway.kilo.ai/api/v1/chat/completions` e `api.kilo.ai/api/gateway/chat/completions`, ambos 401 com o corpo acima |

#### `POST /messages` e `POST /responses` (diferenças em relação a [Anthropic Messages](api-anthropic.md#formato-na-rede) e [OpenAI Responses](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Uso | `usage.cost`/`is_byok` também nesses dialetos; `provider_metadata.gateway.routing` em `message_start`, `message_delta`, `response.completed` | sdk `@v7.8.44 kilo-gateway/src/gateway-metadata.ts`; `session/index.ts:186` | não verificado em produção |
| Pedido | `/responses`: o cliente remove `id` e `item_reference` dos itens de entrada | sdk `@v7.8.44 kilo-gateway/src/responses.ts:31` | não verificado em produção |
| Erro | 401 sem chave devolve o corpo Kilo (não o formato Anthropic/OpenAI) | — | sonda 2026-12-07: POST sem credencial em `/messages` e `/responses`, 401 `PAID_MODEL_AUTH_REQUIRED` |

#### `POST /systemone` (TypeSafe System One)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Rota | `https://ai-gateway.kilo.ai/api/v1/systemone`; `https://api.kilo.ai/api/v1/systemone` não existe | doc `api-reference.md` "TypeSafe System One" | sonda 2026-12-07: ai-gateway 401 `{"error":"Unauthorized","success":false}` (`x-matched-path: /api/v1/systemone`); api.kilo.ai 404 HTML; sonda 2026-12-09: api.kilo.ai segue 404 |

## Como o Thinker implementa hoje

- Base `https://api.kilo.ai/api/gateway` (legada, equivalente), duplicada em `packages/backend/src/routing/proxy/provider-endpoints.ts:240` e `packages/backend/src/model-discovery/provider-model-fetcher.service.ts:92`.
- Proxy: formato `openai`, caminho fixo `/chat/completions`, `openaiHeaders` (só Bearer), usage em stream via `openaiStreamUsage` (`provider-endpoints.ts:443-449`). Nenhum `X-KiloCode-*` enviado ou repassado; nunca usa `/messages` nem `/responses`.
- Decisions/System One: `baseUrl: 'https://api.kilo.ai'` + `/api/v1/systemone` (`provider-endpoints.ts:1022-1028`), wire `typesafe_systemone`; capacidade declarada em `packages/shared/src/decision-capabilities.ts:275` e perfil local em `packages/backend/src/routing/decisions/local-decision-profiles.ts:290`. A URL responde 404 (G5).
- Id preservado com barras (`packages/backend/src/routing/proxy/model-prefix.ts:35`); reparo de identidade de modelo para `kilo` (`packages/backend/src/routing/proxy/completion-repair.ts:379`).
- Descoberta: `GET {base}/models` com Bearer (`provider-model-fetcher.service.ts:1543-1547`); `parseKilo` (`:839-890`) oculta modelos com `expiration_date` vencida, filtra saída não textual (aceita `decisions`), lê `context_length`, preços `prompt`/`completion` (`-1` vira `null`), cache read/write (`openRouterCachePrices`, `:812-826`), `reasoning` e `tools`. Ignora `alias_target`, `isFree`, `opencode.ai_sdk_provider`.
- Custo: `usage.cost` ou `cost_details.upstream_inference_cost` viram `reported_cost_usd` (`packages/backend/src/routing/proxy/stream-writer.ts:249-258`); `kilo-auto/*` precificado pelo `model` da resposta quando não há custo (`packages/backend/src/routing/proxy/proxy-message-recorder.ts:553`).
- Cota: 402 -> `payment_required` escopo `model` (`packages/backend/src/routing/proxy/quota-reset.ts:832-836`), registrado em `proxy-fallback.service.ts:1125-1148`, que avisa o poller; 429 -> `retry-after` ou padrão. Saldo lido por `kiloAdapter` (`packages/backend/src/quota/poll/client-adapters.ts:1182`).
- Cadastro: `packages/shared/src/providers.ts:247-257` (aliases `kilocode`, `kilo-code`; sem prefixo; mínimo 10). URLs editáveis: `packages/shared/src/provider-urls.ts:282` (`apiKeyBasic`: inference e models). Link de chave: `packages/frontend/src/services/provider-api-key-urls.ts:15`.
- Overlay models.dev `kilo: 'kilo'` (`packages/backend/src/database/models-dev-sync.service.ts:64`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/proxy-message-recorder.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/completion-repair.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/quota/poll/quota-poller.service.ts`
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /api/profile/balance`: saldo da conta. Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `parseKilo` ignorava `input_cache_read`/`input_cache_write`. | `providers` | [#408](https://github.com/patrickbrandao/thinker/issues/408) | resolvida (cache read/write lidos do catálogo) |
| G2 | degradação | `kilo-auto/*` (preço `-1`), aliases `~...-latest` e `expiration_date` não tratados. Agora o catálogo traz `alias_target` (id concreto do alias), que daria preço e capacidades ao alias. | `providers` | [#411](https://github.com/patrickbrandao/thinker/issues/411) | parcial (vencidos ocultos; `kilo-auto/*` pelo `model` da resposta e `usage.cost`; falta `alias_target` e confirmar usage com chave real) |
| G3 | oportunidade | Migrar para `https://ai-gateway.kilo.ai/api/v1` e unificar as constantes duplicadas; a legada segue equivalente (sonda 2026-12-07). | `providers` | sem issue (baixo valor) | aberta |
| G4 | oportunidade | Repassar `X-KiloCode-TaskId` (prompt cache) e `x-kilocode-mode` (roteamento de `kilo-auto/frontier`). | `backend-dev` | sem issue | aberta |
| G5 | quebra | System One do Kilo em `https://api.kilo.ai/api/v1/systemone` responde 404 (sondas 2026-12-07 e 2026-12-09); a rota documentada é `https://ai-gateway.kilo.ai/api/v1/systemone`. Arquivo: `provider-endpoints.ts:1022-1028`. Mudança: trocar a base para `https://ai-gateway.kilo.ai`. | `providers` | [#633](https://github.com/patrickbrandao/thinker/issues/633) | aberta |
| G6 | oportunidade | Monitorar saldo: polling de `GET https://api.kilo.ai/api/profile/balance` (USD) com a chave guardada, e liberação das rotas quando o saldo volta. | `backend-dev` + `frontend-dev` | sem issue (plano de cotas) | resolvida em #670 (`kiloAdapter`, poller pós-erro); saldo estimado por `usage.cost` entre leituras não feito (baixo valor) |
| G8 | degradação | 402 `Insufficient balance` do Kilo é saldo da conta (todos os pagos; gratuitos seguem), mas o Thinker o classifica como `payment_required` escopo `model` (`quota-reset.ts:737`, `:832-836`): cada modelo pago é tentado e falha antes de esfriar. `quotaFamilyOf` (`quota-reset.ts:58-66`) também não reconhece gratuitos sem `:free` (`kilo-auto/free`, `openrouter/free`). Mudança: regra `kilo` com `out('kilo_balance','family',undefined,'paid')`, como `opencodeRule`. | `backend-dev` | [#693](https://github.com/patrickbrandao/thinker/issues/693) | aberta |
| G7 | oportunidade | Usar `/messages` para modelos com `opencode.ai_sdk_provider: "anthropic"` e `/responses` para `"openai"`, como o cliente oficial (fidelidade de cache/raciocínio); hoje tudo vai por Chat Completions, que continua aceito. | `providers` | sem issue | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (kilocode v7.8.25 e catálogo ao vivo). Registradas G1 a G4.
- 2026-12-07: revisão com kilocode v7.8.44 e catálogo (465 modelos). Base legada confirmada por sonda; dialetos `/messages` e `/responses` por modelo; `usage.cost`/`is_byok`; novos campos `alias_target`, `retires_on`; FIM removido; contradição da taxa de 5%. Nova seção de cotas e saldo (`/api/profile/balance`, Kilo Pass, coding plans via tRPC). `### Formato na rede` escrito (doc+sonda). Novas G5 (quebra, #633), G6 e G7. Mapa de fontes criado em `docs/externos/fontes/kilocode.md`.
- 2026-12-09: revisão periódica. Sem release nem commits no gateway/docs desde v7.8.44. Catálogo 476 modelos; novas saídas (`ling-3.0-flash-vl`, `codestral-2508`, `gpt-4o-2024-05-13`); gratuitos sem sufixo `:free`. G6 resolvida (#670, `kiloAdapter`). Nova G8 (degradação, #693): escopo do 402. G5 segue 404 (sonda).
