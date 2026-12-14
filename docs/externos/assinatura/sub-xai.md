---
id: sub-xai
categoria: assinatura
entidade: Grok subscription
agente: sub-xai
thinker_ids: [xai]
revisado_em: 2026-12-09
versao_observada: grok-build 1.0.45 (xai-org/grok-build, commit 2bdd1d6a); binário stable 1.0.106 (strings, diff contra 1.0.104); docs.grok.com 2026-12-09
---

# Grok subscription (assinatura)

Especificação mantida pelo agente `sub-xai` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- A assinatura Grok (SuperGrok, SuperGrok Heavy, X Premium+; há também uso gratuito limitado do Grok Build) é usada pelo CLI oficial **Grok Build** (`grok`). Login OAuth em `auth.x.ai`; inferência no **proxy do CLI** `https://cli-chat-proxy.grok.com/v1` (Responses), não em `api.x.ai`.
- O Thinker já segue o cliente oficial (endpoint `xai-subscription`, escopos, `referrer`, cabeçalhos), mas fixa a versão `1.0.45` enquanto o binário publicado está em **1.0.106** (G7).
- Cota: paid users têm um **pool semanal compartilhado** entre todos os produtos Grok (Chat, Imagine, Voice, Build), mais créditos pré-pagos opcionais. O proxy expõe `GET /v1/billing?format=credits` com a **mesma credencial** de inferência: percentual usado, início/fim do período, saldo pré-pago. O Thinker já consulta essa rota (G4 resolvida, #671).
- Erros de cota: 402 (pool/créditos esgotados), 403 com `run out of credits` (legado), 429 com `subscription:free-usage-exhausted` (cota gratuita). O Thinker trata os três como cota (G6 resolvida, #668).
- Termos: a página de extra usage fala em pool para "eligible first-party usage only"; termos completos inacessíveis (403). Risco de ação sobre a conta ao rotear pelo gateway: desconhecido.
- Confiança: alta para auth, endpoints, cabeçalhos e billing (código do cliente oficial e strings do 1.0.106); média para semântica de planos (FAQ oficial sem números); baixa para termos.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Grok Build (código do cliente) | <https://github.com/xai-org/grok-build> | 1.0.45, commit 2bdd1d6a (2026-09-29); espelho sem tags; nenhum sync novo até 2026-12-09 |
| Grok Build (binário publicado) | `https://x.ai/cli/stable`, `https://storage.googleapis.com/grok-build-public-artifacts/cli/` | 1.0.106 (2026-12-09, `grok-1.0.106-linux-x86_64`), só `strings` e diff contra 1.0.104, nunca executado |
| Mapa do código-fonte | [`docs/externos/fontes/grok-cli.md`](../fontes/grok-cli.md) | 2026-12-07 (não revisto nesta rodada) |
| Instalador | <https://x.ai/cli/install.sh> | 2026-12-09 (base `https://x.ai/cli`, fallback GCS, artefato `grok-<versão>-<plataforma>`) |
| Docs xAI (agora `docs.grok.com`; `docs.x.ai` redireciona 301) | <https://docs.grok.com/docs/models>, <https://docs.grok.com/docs/rate-limits> | modelos 2026-12-09; rate-limits 2026-12-07 |
| FAQ do consumidor (uso semanal, créditos) | <https://docs.grok.com/grok/faq> | 2026-12-07 |
| Extra usage / pré-pago | <https://docs.grok.com/x-subscription/extra-usage> | 2026-12-07 |
| Página do CLI | <https://x.ai/cli> | não lido (403) |
| Changelog do Grok Build | <https://x.ai/build/changelog> | não lido (403); usar `crates/codegen/xai-grok-shell/CHANGELOG.md` |
| Termos de uso xAI | <https://x.ai/legal/terms-of-service> | não lido (403) |
| Anúncios de integração | <https://x.ai/news/grok-opencode>, <https://x.ai/news/grok-kilocode> | 2026-11-03 (resumo) |
| CodexBar (terceiro, pista de cota) | <https://github.com/steipete/CodexBar/blob/main/docs/grok.md> | main 2026-12-07, `(não confirmado)` onde não bate com o cliente oficial |
| Implementações de terceiros (pistas) | pi-grok (stnly), Hermes docs, shunt `docs/m6-xai-provider.md` | 2026-11-03 |
| Grok plans (semente) | <https://x.ai/grok> | descartada: sem conteúdo útil |

## Contrato

### Planos

- Tiers vistos no cliente: `Free`, `SuperGrok`, `SuperGrok Heavy` (nome legível em `subscription_tier_display` de `/v1/settings`; `xai-grok-pager/src/app/dispatch/billing.rs:20`). X Premium+ também dá acesso (anúncio OpenCode). Contas sem assinatura têm uma cota gratuita do Grok Build que termina em 429 `subscription:free-usage-exhausted` (`xai-grok-shell/src/sampling/error.rs:26-33`).
- Usuários pagos: **um pool semanal** compartilhado entre todos os produtos Grok; o reset aparece em Settings > Usage; ao esgotar, recursos pagos pausam até o reset; opções: Extra Usage Credits (mínimo US$ 5, validade de 1 ano, só pela web), upgrade de plano ou Auto Top Up (FAQ, 2026-12-07). Valores do pool por plano: **não publicados**.
- Créditos extras só são consumidos após o pool; teto de gasto mensal opcional (por mês de calendário) limita o consumo de crédito mesmo com saldo (extra-usage, 2026-12-07).

### Autenticação

Fonte: `xai-grok-login` em grok-build 1.0.45; escopos e device code também presentes no binário 1.0.106.

- Emissor `https://auth.x.ai` (OIDC); `/oauth2/authorize`, `/oauth2/token`, `/oauth2/revoke`, `/oauth2/device/code`.
- Client público `b1a00492-073a-47ea-816f-4c329264a828`, sem secret (`config.rs:380`). O client e o emissor também podem vir de `/v1/settings` (`oauth2_issuer`, `oauth2_client_id`).
- Escopos: `openid profile email offline_access grok-cli:access api:access conversations:read conversations:write workspaces:read workspaces:write` (`config.rs:16`).
- Fluxos: navegador (PKCE S256, `state`, `nonce`, redirect loopback `/callback`, `referrer=grok-build`) e device code (RFC 8628).
- Refresh: `grant_type=refresh_token` (`oidc/protocol.rs:493`); rotação e duração curta do access token (cerca de 15 min) só por relato `(não confirmado)`.

### Endpoints

Base `https://cli-chat-proxy.grok.com/v1` (`xai-grok-config/src/endpoints.rs:7`, override `GROK_CLI_CHAT_PROXY_BASE_URL`).

| Endpoint | Uso | Fonte |
|---|---|---|
| `POST /responses` | inferência (fluxo principal) | `xai-grok-sampler/src/client.rs` |
| `POST /chat/completions` | também aceito pelo proxy | teste em `shell-base/src/util/mod.rs` |
| `GET /models` | catálogo do usuário, com `etag` | `remote/model_source/oai.rs:30-90` |
| `GET /user[?include=subscription]` | `userId`, `email`, `subscriptionTier`, `teamId` | `login/src/manager/enrichment.rs:68`, `agent/subscription_check.rs:77` |
| `GET /settings` | configurações remotas, `subscription_tier`, `subscription_tier_display`, `on_demand_enabled` | `cloud-config/src/settings_fetch.rs:48` |
| `GET /billing?format=credits` | créditos e período | `extensions/billing.rs:193` |
| `GET /auto-topup-rule` | regra de recarga automática | `extensions/billing.rs:275-330` |

API de desenvolvedor (`https://api.x.ai/v1`, chave `xai-...`) é o escopo de `api-xai`.

### Identificação do cliente

Base em todas as chamadas ao proxy (`agent/config.rs:4736`, `cloud-config/src/settings_fetch.rs:63-85`, `extensions/billing.rs:195-205`):

| Cabeçalho | Valor | Onde |
|---|---|---|
| `Authorization` | `Bearer <access_token>` | todas |
| `X-XAI-Token-Auth` | `xai-grok-cli` | todas |
| `x-authenticateresponse` | `authenticate-response` | inferência |
| `x-grok-client-version` | versão do CLI (fonte 1.0.45; publicado 1.0.106) | todas |
| `x-grok-client-mode` | `interactive` ou `headless` | todas |
| `x-grok-client-identifier` | `grok-shell` | inferência, settings |
| `x-userid` | `userId` da conta (de `/v1/user` ou do token) | models, settings, billing |
| `x-email` | e-mail da conta, quando conhecido | models, settings |
| `User-Agent` | `grok-shell/<versão>` + origem e plataforma (`client.rs:457`) | inferência |

Por pedido de inferência (`xai-grok-sampler/src/client.rs:54-90`): `x-grok-conv-id`, `x-grok-req-id`, `x-grok-model-override` (id do modelo), `x-grok-session-id`, `x-grok-agent-id`, opcionais `x-grok-turn-idx`, `x-grok-transient-retry`, `x-grok-deployment-id`, `x-grok-user-id`. Corpos >= 64 KiB podem ir comprimidos em zstd (`request_compression.rs:7`). Gate de versão mínima no servidor: não visto (os knobs `minimum_version` são de atualização local). O binário (1.0.104 e 1.0.106, sem diferença no conjunto) também contém `x-grok-client-surface`, `x-grok-conv-group-id`, `x-grok-experiments`, `x-grok-managed-gateway`, `x-grok-managed-config-nonce`, `x-grok-doom-loop-check`, `x-grok-exact-repetition-check`; em que pedidos vão e se são exigidos: `(não confirmado)`, ausentes do espelho 1.0.45.

### Clientes permitidos e termos

- xAI anuncia login por assinatura no OpenCode e no Kilo Code; o pool do X Subscription é descrito como "eligible first-party usage only" (extra-usage, 2026-12-07). Termos completos inacessíveis (403). Risco ao rotear pelo gateway: desconhecido; o Thinker já avisa na doc.

### Erros

Fonte: `xai-grok-shell/src/sampling/error.rs`, `xai-grok-pager/src/app/error_display.rs`, `xai-grok-pager/src/app/dispatch/billing.rs`.

- 401: credencial inválida/expirada; corpo `{"error":"Invalid or expired credentials (...)"}` e `www-authenticate: Bearer error="invalid_token"` (sonda 2026-12-07). O CLI faz refresh e repete.
- 402: limite de créditos/pool esgotado, sempre cota ("You hit your weekly limit." no pool unificado).
- 403: proibido; só é cota se o corpo contiver `run out of credits` (legado). Outros 403: segurança de conteúdo, ZDR, plano sem acesso (`requires a Grok subscription`).
- 404: modelo fora da lista do usuário. 413: pedido grande demais.
- 429: rate limit do plano; com `subscription:free-usage-exhausted` no corpo é a cota gratuita esgotada (sem horário de reset). Pode trazer `retry-after`.
- 503/529 e mensagens `overloaded`: capacidade, tratadas como transitórias.
- Corpo de erro do proxy: plano, `{"error": "<msg>"}` ou `{"code": "<código>", "error": "<msg>"}` (`sampling-types/src/error.rs:717`, `:1172`). Respostas HTML do Cloudflare (52x) também ocorrem.
- Modelos (docs.grok.com 2026-12-07): `grok-4.7`, `grok-4.6`, `grok-4.5` (500k), `grok-4.3` (1M), `grok-4.20-0309-*` (1M). `grok-build-0.1` não aparece mais na página de modelos da API. Na assinatura o proxy publica a lista do usuário em `/v1/models`; o binário 1.0.106 cita `grok-4.7`, `grok-4.7-high-fast`, `grok-4.6`, `grok-4.5` e não contém mais a string `grok-build-0.1` (aposentadoria na assinatura `(não confirmado)`).

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Assinatura mensal com pool **semanal** (ou mensal, conforme `currentPeriod.type`: `USAGE_PERIOD_TYPE_WEEKLY`/`..._MONTHLY`) compartilhado entre produtos; depois do pool, créditos pré-pagos (Extra Usage Credits) até um teto mensal opcional; contas legadas podem ter on-demand (PAYG) com `onDemandCap`. Tier gratuito com cota própria do Build. Valores por plano não publicados (FAQ 2026-12-07). Limites RPM/TPM de API por tier de gasto valem só para chave de API (`api-xai`).

**2. Endpoints de consulta** (todos no proxy, mesma credencial OAuth da inferência, sem escopo extra; não documentados publicamente, usados pelo cliente oficial):

| Endpoint | Campos (JSON, camelCase) | Fonte |
|---|---|---|
| `GET /v1/billing?format=credits` | `config.creditUsagePercent` (0 a 100, pool incluído), `config.currentPeriod{type,start,end}` (RFC 3339, UTC), `config.prepaidBalance.val`, `config.onDemandCap.val`, `config.onDemandUsed.val` (centavos de USD; `{}` = 0 por proto3), `config.isUnifiedBillingUser`, legados `monthlyLimit`, `used`, `billingPeriodStart/End`, `history[]{billingCycle{year,month}, includedUsed, onDemandUsed, totalUsed}` | `xai-grok-shell/src/extensions/billing.rs:12-125,180-270` (1.0.45); `creditUsagePercent`, `prepaidBalance`, `isUnifiedBillingUser` presentes no 1.0.106 |
| `GET /v1/settings` | `subscription_tier`, `subscription_tier_display` (`SuperGrok Heavy`), `on_demand_enabled` (snake_case) | `xai-grok-config/src/remote_settings.rs:280,820-846` |
| `GET /v1/user?include=subscription` | `subscriptionTier` (ausente sem assinatura ativa), `userId`, `teamId` | `agent/subscription_check.rs:77` |
| `GET /v1/auto-topup-rule` | `rule{enabled, minBeforeHittingSl, topupAmount, maxAmountPerMonth}` | `extensions/billing.rs:107-125,275-330` |

Cabeçalhos usados pelo CLI na consulta de billing: `Authorization`, `X-XAI-Token-Auth: xai-grok-cli`, `x-userid`, `x-grok-client-version`, `x-grok-client-mode`; timeout 15 s. Frequência no cliente: a cada prompt, no `/usage` e, com uso >= 99 %, a cada 30 s (`xai-grok-pager/src/app/dispatch/billing.rs:316`, `event_loop.rs:1656`). A consulta não é inferência; custo para a conta: nenhum indício. Sem credencial devolve 401 (sonda 2026-12-07).

Terceiros: CodexBar lê o mesmo `/v1/billing?format=credits` só com `Authorization`, `x-xai-token-auth` e `Accept` (sem `x-userid`), e como fallback usa gRPC-web em `grok.com` (`grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig`, `prod_mc_billing.ConsumerUiSvc/GetRemainingResets`), que pedem sessão de navegador `(não confirmado)`. CodexBar relata que no começo da semana `creditUsagePercent` pode faltar (proto3 omite zero) `(não confirmado)`.

**3. Cabeçalhos de resposta da inferência.** Nenhum `x-ratelimit-*` nem cabeçalho de cota no cliente oficial. O CLI lê: `retry-after` (segundos, em 429), `x-should-retry` (`true`/`false`: o proxy diz se vale repetir; regra 429 e 5xx), `x-grok-context-window`, `x-grok-max-completion-tokens`, `x-models-etag` (`xai-grok-sampler/src/client.rs:195-230`). O evento terminal do stream traz `response.usage.cost_in_usd_ticks` (1 USD = 1e10 ticks), custo por pedido mesmo na assinatura (`client.rs:126-157`).

**4. Erros de cota.** Pool/créditos esgotados: **402** (sempre cota) ou **403** com `run out of credits`; o reset é o `currentPeriod.end` do billing, não vem no erro. Cota gratuita: **429** com `subscription:free-usage-exhausted`, sem horário. Rate limit comum: 429 sem esse código, com `retry-after` às vezes. Corpo `{"code","error"}` ou `{"error"}`.

**5. Recomendação para o Thinker.**
- Monitorar por **polling** de `GET /v1/billing?format=credits` com o token OAuth já guardado e os cabeçalhos de `GROK_CLI_HEADERS` (+ `x-userid` se o proxy exigir): mostrar `creditUsagePercent`, `currentPeriod.end` como reset e `prepaidBalance`; plano por `/v1/settings` (`subscription_tier_display`). Cadência sugerida: sob demanda ao abrir o painel e no máximo a cada 5 min; 30 s só perto de 99 %.
- Ao receber 402 ou 403 `run out of credits`, esfriar a rota até `currentPeriod.end` (consulta única ao billing) em vez de 1 h fixa.
- Somar `cost_in_usd_ticks` localmente como estimativa de consumo entre consultas.
- Riscos: endpoints não documentados (podem mudar sem aviso; o espelho do código está 61 versões atrás do binário); consulta frequente identificada como `grok-shell` sem sessão do CLI; termos ("first-party usage only") não lidos. Sem custo de inferência.

**6. O que o Thinker já faz.**
- 402, 403 `run out of credits` e 429 `free-usage-exhausted` esfriam a conexão como cota (`xai_credits`, 1 h padrão) (`packages/backend/src/routing/proxy/quota-reset.ts:439-443`).
- Polling de `/v1/billing?format=credits` (adaptador `xai:subscription`, intervalo mínimo 5 min, sem `x-userid`): janela semanal ou mensal com `creditUsagePercent` e `currentPeriod.end`, saldo pré-pago, gasto on-demand; leitura autoritativa libera o cooldown cedo quando a cota volta (`packages/backend/src/quota/poll/client-adapters.ts:1111-1178`, `quota-poller.service.ts:284`).
- `usage.cost_in_usd_ticks` é lido pelo parser de uso (`packages/backend/src/routing/proxy/stream-writer.ts:264-266`).
- Não lê `/v1/settings` (nome do plano), nem `x-should-retry`; o cooldown não se estende até `currentPeriod.end`.

### Formato na rede

Superfície da assinatura: `POST https://cli-chat-proxy.grok.com/v1/responses`. Base: [OpenAI Responses](../api/api-openai.md#formato-na-rede). Diferenças do lado da API xAI (`x_search`, `cost_in_usd_ticks` em geral) são de [`api-xai`](../api/api-xai.md); aqui só o que o proxy do CLI acrescenta ou o cliente oficial exige.

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo Responses com `stream: true`, `include: ["reasoning.encrypted_content"]`; ferramentas hospedadas `{type:"web_search"}` e `{type:"x_search"}` como JSON cru em `tools`. Modelo também enviado no cabeçalho `x-grok-model-override`. Corpo >= 64 KiB pode ir com zstd | `sdk xai-org/grok-build@2bdd1d6a crates/codegen/xai-grok-sampler/src/client.rs:54-90,168,259`, `request_compression.rs:7` | não verificado em produção |
| Resposta | Igual à base | `sdk xai-org/grok-build@2bdd1d6a xai-grok-sampler/src/client.rs` | não verificado em produção |
| Uso | Evento terminal (`response.completed`/`response.incomplete`) traz `usage.cost_in_usd_ticks` (int, 1e10 por USD) e `usage.context_details{input_tokens, output_tokens}`; o CLI usa a soma desses como `total_tokens` | `sdk xai-org/grok-build@2bdd1d6a xai-grok-sampler/src/client.rs:126-166` | não verificado em produção |
| Stream | SSE da base; `response.tools` pode conter tipos sem equivalente OpenAI (`x_search`), que o CLI descarta ao desserializar | `sdk ... client.rs:92-120` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas além de `x_search` | `sdk ... client.rs:168` | não verificado em produção |
| Raciocínio | `reasoning.encrypted_content` pedido via `include` e devolvido nos turnos seguintes | `sdk ... client.rs:2488-2510` (testes) | não verificado em produção |
| Erro | Corpo plano `{"error":"<msg>"}` ou `{"code":"<código>","error":"<msg>"}`, não o envelope OpenAI. 401 traz `www-authenticate: Bearer error="invalid_token", error_description="Invalid or expired credentials (auth_kind=..., x_xai_token_auth=..., ...)"`. Cabeçalhos `retry-after`, `x-should-retry`, `x-grok-context-window`, `x-grok-max-completion-tokens`, `x-models-etag`. Erros 52x do Cloudflare em HTML | `sdk ... sampling-types/src/error.rs:717,1172`; `client.rs:195-230` | sonda 2026-12-07: POST sem credencial, `{"model":"grok-4.7","input":"x","max_output_tokens":1}` → 401, `content-type: application/json`, corpo `{"error":"Invalid or expired credentials (auth_kind=none, x_xai_token_auth=none, upstream=Unauthenticated, reason=no auth context)"}`, sem `x-ratelimit-*`, `server: cloudflare` |

## Como o Thinker implementa hoje

- OAuth no navegador via popup (`RedirectPkceOauthBaseService`): client `b1a00492-...` (sobrescrevível por `XAI_OAUTH_CLIENT_ID`), endpoints `https://auth.x.ai/oauth2/{authorize,token,revoke}` (`packages/backend/src/routing/provider-urls/provider-url-constants.ts:18-22`), escopos completos do CLI, `referrer=grok-build`, redirect `http://127.0.0.1:56121/callback`, nonce, `Accept: application/json` (`packages/backend/src/routing/oauth/xai/xai-oauth.service.ts:8-35`).
- Inferência da assinatura: `resolveSubscriptionEndpointKey('xai')` → `xai-subscription` (`packages/backend/src/routing/proxy/provider-hooks.ts:26`), base `https://cli-chat-proxy.grok.com`, caminho `/v1/responses`, formato `chatgpt`, stream Responses repassado, `max_output_tokens` e `prompt_cache_key` aceitos (`packages/backend/src/routing/proxy/provider-endpoints.ts:510-518`).
- Cabeçalhos: `GROK_CLI_HEADERS` = `X-XAI-Token-Auth: xai-grok-cli`, `x-authenticateresponse`, `x-grok-client-version: 1.0.45`, `x-grok-client-mode: headless`, `x-grok-client-identifier: grok-shell`, `User-Agent: grok-shell/1.0.45` (`packages/backend/src/common/constants/subscription-clients.ts:37-50`). Extra `x-grok-conv-id` = chave de sessão (`provider-hooks.ts:100`). Não envia `x-grok-model-override`, `x-grok-req-id`, `x-grok-session-id`, `x-userid`.
- Descoberta de modelos: `https://cli-chat-proxy.grok.com/v1/models` com os mesmos cabeçalhos (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts`); fallback `grok-4.7`, `grok-4.6`, `grok-4.5`, `grok-build-0.1` (256k), contexto padrão 500k (`packages/shared/src/subscription/configs.ts:336-347`).
- Cota: 402, 403 `run out of credits` e 429 `free-usage-exhausted` esfriam como cota esgotada (`packages/backend/src/routing/proxy/quota-reset.ts:439-443`, `:718`); 429 sem sinal de cota esfria pelo `retry-after` ou 15 s (`proxy-fallback.service.ts`). Billing consultado por polling (abaixo).
- UI: `packages/frontend/src/components/OAuthDetailView.tsx`.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/common/constants/xai-models.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/oauth-credentials.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/provider-urls/provider-url-constants.ts`
- `packages/backend/src/routing/oauth/xai/` (service, controller)
- `packages/backend/src/routing/oauth/core/redirect-pkce-oauth.base.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/frontend/src/components/OAuthDetailView.tsx`
- `packages/backend/src/quota/poll/client-adapters.ts`, `packages/backend/src/quota/poll/quota-poller.service.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts` (`cost_in_usd_ticks`)
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 403 "run out of credits" e 429 `free-usage-exhausted` esfriam a conexão por 1 h (G6 resolvida); o polling libera o cooldown cedo, mas não o estende até `currentPeriod.end` (G8).
- Leitura passiva de cota (2026-12-07, `packages/backend/src/quota/quota-header-reader.ts`): sem cabeçalho de cota. `usage.cost_in_usd_ticks` é lido pelo parser de uso, mas na assinatura o custo gravado segue a regra de assinatura. O retrato fica por conexão (`provider_quota_snapshots`, gravação a cada 30 s no máximo) e aparece no painel **Quota** do detalhe da conexão. Nenhuma chamada extra ao provedor.
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET https://cli-chat-proxy.grok.com/v1/billing?format=credits` com os cabeçalhos do Grok CLI (sem `x-userid`, que o login não guarda). Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | Token da assinatura ia para `api.x.ai`; o cliente oficial usa `cli-chat-proxy.grok.com` com cabeçalhos próprios | providers | [#354](https://github.com/patrickbrandao/thinker/issues/354) | resolvida (endpoint `xai-subscription`) |
| G2 | degradação | Faltavam escopos `conversations:*`, `workspaces:*` e `referrer=grok-build` | providers | [#355](https://github.com/patrickbrandao/thinker/issues/355) | resolvida |
| G3 | degradação | Descoberta de modelos em `api.x.ai`; fallback desatualizado | providers | [#356](https://github.com/patrickbrandao/thinker/issues/356) | resolvida |
| G4 | oportunidade | Medidor da assinatura: polling de `/v1/billing?format=credits` (`creditUsagePercent`, `currentPeriod.end`, `prepaidBalance`) e plano em `/v1/settings` (`subscription_tier_display`), mesma credencial OAuth | backend-dev, frontend-dev | — | resolvida em b58f9364 (#671); resta só o nome do plano via `/v1/settings`, menor |
| G5 | oportunidade | Device code (`/oauth2/device/code`) funcionaria em Docker/SSH sem callback local | providers | — | aberta |
| G6 | degradação | `subscription:free-usage-exhausted` (429) e `run out of credits` (403) não são cota em `quota-reset.ts`: cooldown de 15 s ou nenhum | providers | [#629](https://github.com/patrickbrandao/thinker/issues/629) | resolvida em e6e5667a (#668) |
| G7 | oportunidade | `GROK_CLI_VERSION` fixo em 1.0.45; binário publicado é 1.0.106. Nenhum gate de versão visto, mas o espelho fica distante | providers | — | aberta |
| G8 | oportunidade | Ao bater 402/403 de crédito, esfriar até `currentPeriod.end` do billing em vez de 1 h; respeitar `x-should-retry`. (Leitura de `cost_in_usd_ticks` e liberação antecipada do cooldown pelo polling já existem, #669/#671) | backend-dev | — | aberta (escopo reduzido) |
| G9 | oportunidade | Cabeçalhos por pedido do CLI não enviados (`x-grok-model-override`, `x-grok-req-id`, `x-grok-session-id`, `x-userid`); necessidade não confirmada | providers | — | aberta |
| G10 | oportunidade | Fallback de modelos inclui `grok-build-0.1` (256k), ausente da página de modelos e das strings do binário 1.0.106; só importa se `/v1/models` falhar. Trocar por `grok-4.7-high-fast` após confirmar na lista do usuário | providers | — | aberta (`não confirmado`) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa. Fonte principal: código do Grok Build 1.0.45. Descoberto o proxy `cli-chat-proxy.grok.com`; G1 a G5 abertas.
- 2026-12-07: revisão com foco em cotas. G1 a G3 marcadas resolvidas. Espelho do código sem mudanças (1.0.45); binário publicado em 1.0.104 inspecionado por strings. Documentados `/v1/billing?format=credits`, `/v1/settings`, `/v1/user`, `/v1/auto-topup-rule`, cabeçalhos de resposta e erros de cota. `docs.x.ai` agora redireciona para `docs.grok.com`. `Formato na rede` escrito (doc+sonda). Mapa `docs/externos/fontes/grok-cli.md` criado. Novas G6 ([#629](https://github.com/patrickbrandao/thinker/issues/629)) a G9.
- 2026-12-09: revisão periódica. Espelho do código sem sync; binário 1.0.106 comparado por strings com 1.0.104: sem mudança em endpoints, cabeçalhos ou erros de cota. docs.grok.com sem modelo novo. G4 e G6 resolvidas (#671, #668); G8 reduzida; nova G10 (fallback `grok-build-0.1`).
