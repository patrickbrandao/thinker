---
id: sub-cline-pass
categoria: assinatura
entidade: ClinePass
agente: sub-cline-pass
thinker_ids: [cline-pass]
revisado_em: 2026-12-09
versao_observada: cline v4.1.28 (cli-v3.0.76, sdk v0.2.2; main em 6e5075d sem mudanças relevantes), feed recommended-models 2026-12-09
---

# ClinePass (assinatura)

Especificação mantida pelo agente `sub-cline-pass` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- ClinePass é uma assinatura de US$ 9,99/mês da Cline para modelos abertos de código (GLM, Kimi, DeepSeek, MiniMax, Qwen, Muse Spark, MiMo). A doc passou a descrever o benefício como "2-5x os limites de taxa da API" em vez de "2-5x o uso". É um provedor separado do "Cline (usage-billing)".
- Uso por terceiros é explícito ("Using ClinePass outside of Cline"): chave de API de app.cline.bot, `POST https://api.cline.bot/api/v1/chat/completions`, `model: "cline-pass/<slug>"`. A doc agora pede o cabeçalho `X-Response-Format: openai` para respostas não-streaming no formato OpenAI.
- O cliente oficial (CLI 3.0.75) tirou 6 modelos do ClinePass; em 2026-12-09 o feed vivo tirou também `muse-spark-1.3-contributor` e lista 8. A página de docs ainda lista 15.
- Não existe endpoint nem cabeçalho de uso das janelas do ClinePass (5 h, semanal, mensal); só o painel web. Existe endpoint documentado de saldo de créditos (`GET /api/v1/users/{id}/balance`), útil só para o Cline usage-billing.
- Lacunas abertas: contexto fixo (G3), classificação de erros (G4), balde free (G5), cabeçalhos de identificação (G6), lista de reserva com modelos removidos (G8), erro no meio do stream (G9), monitoramento de saldo (G10). G7 (limite do ClinePass como cota esgotada) foi resolvida em v0.48.5.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Cline repository (SDK, CLI, extensão e docs em `docs/`) | <https://github.com/cline/cline> | v4.1.28 (commit cbc7d14, 2026-11-26); `main` em 6e5075d (2026-12-08), sem mudança em `docs/`, catálogo ou provedor `cline-pass` |
| Mapa de fontes do cliente | [docs/externos/fontes/cline.md](../fontes/cline.md) (`tmp/fontes/cline`) | v4.1.28 |
| Cline docs (ClinePass, API, Enterprise API) | <https://docs.cline.bot/> (fonte em `docs/` do repositório) | tag v4.1.28 |
| Changelog da CLI | <https://github.com/cline/cline/blob/v4.1.28/apps/cli/CHANGELOG.md> | 3.0.76 |
| Feed de modelos recomendados (público, sem chave) | <https://api.cline.bot/api/v1/ai/cline/recommended-models> | 2026-12-09 |
| Catálogo de modelos da Cline (público; não contém `cline-pass/*`) | <https://api.cline.bot/api/v1/ai/cline/models> | 2026-12-07 |
| Catálogo models.dev, provedor `cline-pass` | <https://models.dev/api.json> | 2026-12-09 |

## Contrato

### Planos

- Plano único de consumidor: US$ 9,99/mês, em <https://app.cline.bot/dashboard/subscription?personal=true> (docs `getting-started/clinepass.mdx`, v4.1.28). A promoção de US$ 4,99 no primeiro mês acabou (CHANGELOG da CLI).
- Contas de organização não podem usar ClinePass; o backend responde com texto contendo "organization accounts cannot use individual model inference subscriptions" (`sdk/packages/llms/src/providers/errors.ts:7-8`, v4.1.28).
- O preço fixo cobre os modelos `cline-pass/*`. O feed também traz o balde `free` (ids `cline-free/...`, `nvidia/...-free`), que o cliente oficial mostra junto no provedor ClinePass e que é cobrado como usage-billing a US$ 0, fora da cota do ClinePass (`apps/cli/src/tui/components/model-selector/cline-model-entries.ts:59-63`).

### Modelos

Feed `clinePass` em 2026-12-09 (8 modelos, prefixo `cline-pass/`): `deepseek-v4-pro`, `deepseek-v4.1-flash-1017`, `glm-5.3`, `glm-5.3-flash`, `kimi-k3`, `kimi-k3.1-pro`, `qwen3.8-max`, `minimax-m3.1-flash` (sonda 2026-12-09). `muse-spark-1.3-contributor` saiu do feed entre 2026-12-07 e 2026-12-09, sem commit correspondente no repositório; a lista embutida do SDK (`catalog.generated.ts`, v4.1.28 e `main` 6e5075d) ainda tem os 9 anteriores. Se o backend ainda aceita o id não está confirmado.

- A CLI 3.0.75 removeu do ClinePass `deepseek-v4.1-flash`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `minimax-m3`, `qwen3.7-plus` e `qwen3.7-max` (`apps/cli/CHANGELOG.md`, seção 3.0.75). A página `clinepass.mdx` da mesma tag ainda lista os 15. Se o backend ainda aceita esses 6 ids não está confirmado.
- Aposentados antes: `glm-5.1`, `glm-5.2`, `kimi-k2.6`, `kimi-k2.7-code`, `deepseek-v4-flash`, `mimo-v2.5`, `mimo-v2.5-pro`. Padrão do cliente oficial: `kimi-k3.1-pro`.
- Formato do feed: objeto com `recommended`, `free`, `clinePass`, `clineCloud`; entrada `{id, name, description, tags}` (sonda 2026-12-07; `name` igual ao `id`). O cliente oficial também aceita o feed embrulhado em `data` (`sdk/packages/core/src/cloud/models.ts:74-80`).
- Contexto e saída (models.dev, 2026-12-09): 1.000.000 a 1.048.576 de contexto em todos os 8 do feed; saída de 131.072 (GLM, Qwen) a 1.048.576 (`kimi-k3`); `deepseek-v4.1-flash-1017` 393.216, `kimi-k3.1-pro` 943.718, `minimax-m3.1-flash` 524.288. models.dev ainda lista ids aposentados (`glm-5.2`, `kimi-k2.6`, `deepseek-v4-flash` etc.). O feed não traz contexto.

### Autenticação

- Terceiros: `Authorization: Bearer <chave>`, chave criada em app.cline.bot, Settings > API Keys (docs `api/authentication.mdx`). É a mesma `CLINE_API_KEY` do Cline usage-billing; o acesso ao ClinePass vem da assinatura da conta pessoal. Formato da chave não documentado (o Thinker espera prefixo `sk_`, não confirmado).
- Clientes oficiais usam token de conta WorkOS com prefixo `workos:` (`sdk/packages/core/src/auth/provider-auth-registry.ts:17`): authorize/token/refresh em `/api/v1/auth/*`, device code WorkOS, portas 48801-48811, renovação com 5 min de folga (`sdk/packages/core/src/auth/cline.ts:27-44`). O Thinker não precisa disso.
- As rotas de conta (`/api/v1/users/*`, `/api/v1/organizations/*`) aceitam "a mesma chave de API ou token de conta" (docs `enterprise-solutions/api-reference.mdx`, v4.1.28); a CLI usa a chave de API salva quando não há OAuth (`apps/cli/src/tui/cline-account.ts:85-96`).

### Endpoints

| Uso | Método e URL | Observação |
|---|---|---|
| Chat Completions | `POST https://api.cline.bot/api/v1/chat/completions` | OpenAI-compatível, `stream` padrão `true` |
| Modelos recomendados | `GET https://api.cline.bot/api/v1/ai/cline/recommended-models` | público |
| Catálogo de modelos | `GET https://api.cline.bot/api/v1/ai/cline/models` | público, `{data:[...]}` estilo OpenRouter, sem `cline-pass/*` |
| Perfil, saldo, uso, plano | ver "Cotas, créditos e saldo" | chave de API ou token de conta |
| Busca web (cliente oficial) | `POST https://api.cline.bot/api/v1/search/websearch` | só no SDK da Cline |

- Raciocínio em `delta.reasoning` e, em alguns provedores, `delta.reasoning_details` (docs `api/chat-completions.mdx`).
- O SDK marca o provedor com `responseEnvelope: "success-data"` (`builtins.ts:703`).

### Identificação do cliente

O SDK envia para `cline` e `cline-pass`: `User-Agent: Cline/<versão>`, `HTTP-Referer: https://cline.bot`, `X-Title: Cline`, `X-Task-ID` (só quando há sessão), `X-CLIENT-TYPE`, `X-CLIENT-VERSION`, `X-PLATFORM`, `X-PLATFORM-VERSION`, `X-CORE-VERSION`, `X-IS-MULTIROOT` (`sdk/packages/llms/src/providers/request-headers.ts:46-100`, `cline-client-headers.ts:17-25`, v4.1.28). A doc da API lista como opcionais só `HTTP-Referer`, `X-Title` e `X-Response-Format`. A sonda sem chave recebeu 401 com a frase "make sure you're using the latest version of Cline and re-authenticate", genérica para falta de credencial; não há indício de bloqueio por versão para chaves de API (não confirmado em tráfego real).

### Clientes permitidos e termos

- A doc convida uso por scripts, apps e proxies (cita SDKs OpenAI e LiteLLM). Os termos de serviço em si não foram lidos (não confirmado).
- Risco de conta: contas de organização são recusadas; uso intenso esgota as janelas.

### Erros

Corpo documentado: `{ "error": { "code", "message", "metadata" } }` (docs `api/errors.mdx`); a sonda de 401 mostrou outro formato, `{"error":"<string>"}`. Códigos documentados: 400, 401, 402 (créditos insuficientes), 403, 404, 429, 500, 502, 503. As condições do ClinePass são reconhecidas pelo cliente oficial só pelo texto do corpo em qualquer status >= 400 (`builtins.ts:709-738`):

| Condição | Trecho do corpo (minúsculas) | Ação do cliente |
|---|---|---|
| Sem assinatura | "the user is not subscribed to required model plan" | erro "não assinante" com link de assinatura |
| Conta de organização | "organization accounts cannot use individual model inference subscriptions" | pede troca para conta pessoal |
| Janela do plano esgotada | "you have reached your ... clinepass limit ... please try again later." | sugere trocar para o provedor Cline usage-billing; sem horário de reset |
| Limite diário de modelo free | "free limit reached on model ... try again in <tempo>" | mostra o tempo restante |
| Modelo inexistente | "model not found" | erro de modelo |

Os status HTTP exatos dessas respostas não estão nas fontes (não confirmado).

### Cotas, créditos e saldo

**Modelo de cobrança.** ClinePass: plano fixo mensal com três limites medidos em custo de referência por token: janela móvel de 5 h, semana de calendário e mês de calendário (docs `clinepass.mdx`, v4.1.28). Os valores das janelas (em US$ ou tokens) não são publicados; a doc só diz "2-5x" o preço de API. Preço de referência por 1M tokens está na doc (ex.: GLM-5.3 US$ 1,40/4,40, cache 0,26; Kimi K3.1 Pro 2,00/10,00; DeepSeek V4 Pro 1,32/3,96 no pico e 0,66/1,98 fora; MiniMax M3.1 Flash 0,15/0,60). Cline usage-billing (mesma chave): créditos pré-pagos em USD, 402 quando acabam; organizações podem ter limite de gasto diário/periódico por membro.

**Endpoints de consulta** (todos `Authorization: Bearer <chave de API ou workos:token>`, base `https://api.cline.bot`, resposta em envelope `{success, data, error}` que o cliente desembrulha — `sdk/packages/core/src/account/cline-account-service.ts:336-344`):

| Endpoint | Retorno | Fonte |
|---|---|---|
| `GET /api/v1/users/me` | `{id, email, displayName, organizations[{organizationId, memberId, active, roles}]}` | doc Enterprise API; `cline-account-service.ts:94`, `types.ts:9-19` |
| `GET /api/v1/users/{id}/balance` | `{balance, userId}`; `balance` em micro-USD (a CLI divide por 1.000.000) | doc Enterprise API; `cline-account-service.ts:116-121`; `apps/cli/src/utils/output.ts:230-235` |
| `GET /api/v1/users/{id}/usages` | `{items[{aiModelName, promptTokens, completionTokens, totalTokens, costUsd, creditsUsed, createdAt, generationId, operation?}]}`; `creditsUsed` em micro-USD | doc Enterprise API; `cline-account-service.ts:123-131`, `types.ts:38-58` |
| `GET /api/v1/users/me/plan` | `{plan{id, name, displayName, interval, features}, currentPeriodStart, currentPeriodEnd, cancelAt?, subscriptionId}` | não documentado; `cline-account-service.ts:160-162`, `types.ts:102-112` |
| `GET /api/v1/plans?type=individual` | lista de planos com `pricePerSeatCents`, `features.included` | doc Enterprise API; `cline-account-service.ts:148-158` |
| `GET /api/v1/organizations/{orgId}/balance` | `{balance, organizationId}` | doc Enterprise API; `cline-account-service.ts:176-186` |

- Nenhum desses endpoints devolve o consumo das janelas do ClinePass. `users/me/plan` diz se há assinatura e o período de cobrança; não há `resets_at` das janelas. O cliente oficial não lê cota do ClinePass em lugar algum: a CLI mostra só créditos e tokens/custo da sessão (`apps/cli/src/tui/components/status-bar.tsx:60-73`); a doc manda o usuário ao painel web.
- Se `usages` registra chamadas do ClinePass (com `costUsd` de referência) não está confirmado; se registrar, somar `costUsd` das últimas 5 h daria uma estimativa da janela móvel, mas sem o teto publicado.
- Custo da consulta: rotas de conta, sem inferência; a CLI consulta ao abrir a conta/boas-vindas. Frequência sugerida: no máximo a cada poucos minutos.

**Cabeçalhos de resposta.** Nenhum cabeçalho de cota ou rate limit documentado ou lido pelo cliente oficial. A sonda de 401 trouxe só `x-request-id` (citado em `api/errors.mdx`) e `via: 1.1 google`. O SDK respeita `retry-after` genérico nos retries (`ai-sdk.ts:1009-1015`), sem indicar que a Cline o envie.

**Erros de cota/saldo.**
- Janela do ClinePass esgotada: texto "you have reached your ... clinepass limit ... please try again later."; sem horário de reset no corpo; status não confirmado.
- Limite diário de modelo free: "free limit reached on model ... try again in <tempo>" (o tempo vem em texto livre).
- Saldo zerado (usage-billing): HTTP 402, `{error:{code:"insufficient_credits", message:"Not enough credits available", current_balance, total_spent, total_promotions, buy_credits_url}}` (fixture `apps/vscode/src/test/cloud/local-cloud-environment.ts:115-125`, tradutor `apps/vscode/src/sdk/message-translator.ts:2834-2850`).
- Limite de gasto de organização/usuário: HTTP 429, `{error:{code:"SPEND_LIMIT_EXCEEDED", limit_scope, budget_period, limit_usd, spent_usd, resets_at (ISO 8601), message}}` (fixture `apps/vscode/src/test/e2e/fixtures/server/index.ts:459-475`, tradutor `message-translator.ts:2853-2868`). Formato visto em fixture, não em tráfego.
- Rate limit comum: 429 (doc) e, no meio do stream, chunk com `finish_reason:"error"` e `error.code:"rate_limit"`.

**Terceiros.** Não achei ferramenta de terceiros (CodexBar, ccusage, plugins de status bar) que leia cota do ClinePass; a ausência de endpoint no cliente oficial é consistente com isso.

**Recomendação para o Thinker.**
- Janelas do ClinePass: não dá para monitorar por endpoint. A inferência a partir de erro já existe (G7 resolvida: "clinepass limit" esfria a conexão por 1 h); opcionalmente, contagem local do custo de referência por janela de 5 h/semana/mês para mostrar uma tendência, sem teto.
- Assinatura ativa e período: `GET /api/v1/users/me/plan` com a chave já guardada (não documentado; verificar se a chave de API é aceita). Útil para avisar "chave sem ClinePass" antes da primeira falha.
- Saldo de créditos: `GET /users/me` + `GET /users/{id}/balance` com a mesma chave (documentado). Só importa se o Thinker passar a servir o Cline usage-billing ou o balde free.
- Riscos: rotas de conta não são parte da API pública de inferência e podem mudar; a chave de API pode não ter acesso a `users/me/plan`; tudo isso é tráfego ao provedor configurado (permitido pela regra de no-phone-home) mas deve ser opcional.

### Formato na rede

Legenda em [`.claude/external-research.md`](../../../.claude/external-research.md#wire-format). Abreviações: **doc** = `docs/api/*.mdx` em cline/cline@v4.1.28 (lido 2026-12-07); **sdk** = `sdk cline/cline@v4.1.28`.

#### `POST /api/v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` é o slug completo `cline-pass/<slug>`. Doc lista só `model`, `messages`, `stream` (padrão `true`, ao contrário da base), `tools`, `temperature`; o SDK manda `max_completion_tokens` para modelos de raciocínio. Cabeçalho opcional `X-Response-Format: openai` | doc `api/chat-completions.mdx`; sdk `builtins.ts` | não verificado em produção |
| Resposta | Sem `X-Response-Format: openai`, não-streaming vem embrulhada: `{success:true, data:{id:"gen-...", model, choices, usage}}`. Com o cabeçalho, formato OpenAI no topo. Ids com prefixo `gen-` | doc `api/chat-completions.mdx` | não verificado em produção |
| Uso | Igual à base mais `usage.cost` (USD de mercado, também no ClinePass) e `prompt_tokens_details.cached_tokens` | doc `api/chat-completions.mdx` | não verificado em produção |
| Stream | Sem diferenças conhecidas no transporte (SSE `data:`, `[DONE]`); stream nunca é embrulhado. Erro depois do 200: chunk `choices[{finish_reason:"error", error:{code, message}}]`, códigos `context_length_exceeded`, `content_filter`, `rate_limit`, `server_error` | doc `api/chat-completions.mdx`, `api/errors.mdx` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas; exemplos com id `call_...` | doc `api/chat-completions.mdx` | não verificado em produção |
| Raciocínio | `delta.reasoning` (texto); alguns provedores mandam `delta.reasoning_details` cifrado, que deve ser reenviado | doc `api/chat-completions.mdx` | não verificado em produção |
| Erro | Doc: `{error:{code, message, metadata}}`. Observado sem credencial: HTTP 401, `content-type: application/json`, corpo `{"error":"Unauthorized: Please make sure you're using the latest version of Cline and re-authenticate your Cline account."}` (string, não objeto), cabeçalho `x-request-id` (32 caracteres), sem `retry-after` nem `x-ratelimit-*`. Erros do ClinePass só por texto (ver Erros) | doc `api/errors.mdx`; sdk `errors.ts` | sonda 2026-12-07 (POST sem `Authorization`, `model: cline-pass/glm-5.3`, `max_tokens: 1`, `stream: false`) |

## Como o Thinker implementa hoje

- Cadastro: provedor `cline-pass`, nome "ClinePass", alias `cline`, chave com prefixo `sk_` e mínimo 20 caracteres (`packages/shared/src/providers.ts:155-165`); assinatura por token colado, rótulo "ClinePass subscription" (`packages/shared/src/subscription/configs.ts:387-391`).
- Inferência: base `https://api.cline.bot`, caminho `/api/v1/chat/completions`, formato OpenAI, uso em stream via `stream_options` (`packages/backend/src/routing/proxy/provider-endpoints.ts:402-408`); cabeçalhos só `Authorization: Bearer` e `Content-Type` (`provider-endpoints.ts:128-131`). Não envia `X-Response-Format`, User-Agent nem `X-*` da Cline.
- Id do modelo preservado com o prefixo `cline-pass/` (`packages/backend/src/routing/proxy/model-prefix.ts:26-41`).
- Envelope `{success, data}`: desembrulhado em respostas não-streaming por `unwrapSuccessEnvelope` (`packages/backend/src/routing/proxy/proxy-response-handler.ts:850` e `:909-916`). Equivale a mandar `X-Response-Format: openai`.
- Descoberta: `fetchClinePassModels` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:2436-2462`) lê o feed sem chave (`:104`, `:2464-2495`), fica só com `clinePass` de prefixo `cline-pass/`, e cai na lista embutida se o feed falhar. Contexto 200000 de `subscriptionCapabilities`, preços nulos, raciocínio e código verdadeiros, qualidade 3. URL do feed sobrescrevível (`packages/shared/src/provider-urls.ts:265-268`, `packages/backend/src/routing/provider-urls/provider-url-defaults.ts:124`).
- Lista embutida (`configs.ts:392-408`): 15 modelos da página de docs, incluindo os 6 que o cliente oficial removeu e `muse-spark-1.3-contributor`, fora do feed desde 2026-12-09; `knownModelsMatch: 'exact'`; contexto máximo 200000, sem cache, sem batch (`configs.ts:409-414`).
- Capacidades: models.dev só para capacidades, nunca preço (`packages/backend/src/database/models-dev-sync.service.ts:66`).
- Custo: plano fixo com custo 0; `usage.cost` reportado é ignorado para `cline-pass` (`packages/backend/src/routing/proxy/proxy-message-recorder.ts:539-545` e `:1447-1450`; `packages/backend/src/common/utils/cost-calculator.ts:187-197`).
- Cota: regra por provedor `clinePassRule` (`packages/backend/src/routing/proxy/quota-reset.ts:409-418`, registrada em `:716`, desde e6e5667a / v0.48.5): texto "clinepass limit" esfria a conexão pelo padrão (1 h); `SPEND_LIMIT_EXCEEDED` esfria até `resets_at`; `insufficient_credits` por 1 h. "free limit reached on model" não é reconhecido (irrelevante enquanto o balde free não é servido, G5). Não lê cabeçalho de cota da Cline (não há) nem consulta saldo/plano. Não detecta `finish_reason: "error"` no stream.
- Frontend: cartão com assinatura por chave de API, link `https://app.cline.bot` e link de chave `https://app.cline.bot/settings/api-keys` (`packages/frontend/src/services/providers.ts:263-280`, `packages/frontend/src/services/provider-api-key-urls.ts:7` e `:46`).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`, `packages/shared/src/providers.ts`, `packages/shared/src/provider-urls.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`, `model-prefix.ts`, `proxy-response-handler.ts`, `proxy-message-recorder.ts`, `quota-reset.ts`, `proxy-fallback.service.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/common/utils/cost-calculator.ts`
- `packages/frontend/src/services/providers.ts`, `packages/frontend/src/services/provider-api-key-urls.ts`, `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/backend/src/routing/proxy/quota-reset.ts` (`clinePassRule`)

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Lista embutida com modelos aposentados e sem os novos. | providers | [#330](https://github.com/patrickbrandao/thinker/issues/330) | resolvida (lista de modelos atualizada) |
| G2 | degradação | `usage.cost` de mercado gravado como custo real. | backend-dev | [#331](https://github.com/patrickbrandao/thinker/issues/331) | resolvida (custo reportado ignorado em plano fixo) |
| G3 | oportunidade | Contexto fixo em 200000 (`configs.ts:409-414`), enquanto models.dev declara 1.000.000 a 1.048.576 para todos os 8 modelos atuais. Mudança: usar contexto e saída do models.dev (`cline-pass`) na descoberta. | providers | — | aberta |
| G4 | oportunidade | Sem assinatura, conta de organização e modelo inexistente são reconhecidos por texto no cliente oficial; o Thinker os trata como erro genérico. Mudança: classificar esses textos para mensagem útil e para não tentar de novo a chave sem assinatura. (O limite do plano saiu para G7.) | backend-dev | — | aberta |
| G5 | oportunidade | Balde `free` do feed ignorado (só `cline-pass/`). Mudança: opcionalmente listar esses modelos. | providers | — | aberta |
| G6 | oportunidade | Não envia `X-Title`, `HTTP-Referer`, `X-Task-ID` (ajudam o rastreio do lado da Cline). Não exigidos. | backend-dev | — | aberta |
| G7 | degradação | O texto "you have reached your ... clinepass limit ... please try again later." (janela de 5 h/semana/mês esgotada) não casa `QUOTA_EXHAUSTED_RE` (`quota-reset.ts:23-24`); a rota esfria no máximo 5 min (se 429) ou nada (outro 4xx) e é tentada de novo por horas. Mudança: reconhecer "clinepass limit" (e "free limit reached on model", com `try again in` como reset) como cota esgotada. | backend-dev | [#609](https://github.com/patrickbrandao/thinker/issues/609) | resolvida em e6e5667a (v0.48.5; "free limit reached" fica para G5) |
| G8 | oportunidade | A lista de reserva (`configs.ts:392-408`) mantém `deepseek-v4.1-flash`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `minimax-m3`, `qwen3.7-plus`, `qwen3.7-max`, removidos do cliente oficial na CLI 3.0.75 e ausentes do feed, e `muse-spark-1.3-contributor`, fora do feed desde 2026-12-09, mas ainda listados na doc. Só pesa quando o feed falha. Mudança: alinhar a lista ao feed quando a doc confirmar. | providers | — | aberta |
| G9 | oportunidade | Erros depois do HTTP 200 (`finish_reason: "error"`, inclusive `rate_limit`) não são detectados; a tentativa é registrada como sucesso e não há fallback nem cooldown. Pede captura. | backend-dev | — | aberta |
| G10 | oportunidade | Nenhuma visibilidade de assinatura/saldo. `GET /api/v1/users/me/plan` (não documentado) e `GET /api/v1/users/{id}/balance` (documentado) aceitam a chave já guardada segundo a doc; o Thinker poderia mostrar "assinatura ativa até <currentPeriodEnd>" e saldo de créditos. Janelas do ClinePass não são consultáveis. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: primeira revisão completa. Fontes: cline/cline na tag v4.1.26 (docs e SDK), feed `recommended-models` e models.dev lidos em 2026-11-03. Abertas G1 (#330) e G2 (#331); registradas G3 a G6 como oportunidades sem issue.
- 2026-12-07: revisão para v4.1.28 (cli-v3.0.76) com foco em cotas e saldo. Novos: cabeçalho `X-Response-Format: openai` na doc; descrição do plano mudou para "2-5x os limites de taxa"; CLI 3.0.75 removeu 6 modelos do ClinePass (feed com 9); endpoints de conta (`users/me`, `balance`, `usages`, `users/me/plan`) mapeados; seção "Cotas, créditos e saldo" e "Formato na rede" escritas (sonda de 401 mostrou corpo `{"error":"<string>"}`). G1 e G2 confirmadas resolvidas; G4 restrita; abertas G7 (#609) e G8 a G10. Mapa de fontes criado em `docs/externos/fontes/cline.md`.
- 2026-12-09: revisão periódica. Nenhuma release nova (v4.1.28 continua a última; `main` até 6e5075d sem mudança em docs, catálogo ou provedor `cline-pass`). Feed vivo tirou `muse-spark-1.3-contributor` (8 modelos); G8 ampliada. G7 (#609) marcada resolvida em e6e5667a (v0.48.5). Nenhuma issue nova.
