---
id: sub-opencode
categoria: assinatura
entidade: OpenCode Console
agente: sub-opencode
thinker_ids: [opencode]
revisado_em: 2026-12-09
versao_observada: opencode v2.5.0 (commit e6b216f); docs do Console no repo em v2.5.0
---

# OpenCode Console (assinatura)

Especificação mantida pelo agente `sub-opencode` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- "OpenCode Console" não é um plano: é a **conta e o login do Console** (`opencode.ai/console`). O login (OAuth 2.0 device code, `client_id` `opencode-cli`) entrega um token escopado à organização (workspace) que autentica como Bearer tanto o pay-as-you-go (`opencode`) quanto o Go (`opencode-go`, dossiê `sub-opencode-go`). No Thinker, `opencode` com login cobra do **saldo pré-pago** do workspace, a preço de lista.
- Login, refresh, `invalid_grant`, margem de 5 min, `/api/user` + `/api/orgs` e `User-Agent` do Thinker conferem com o cliente v2.5.0 (o fluxo do Console não mudou entre v2.4.5 e v2.5.0). G1, G2, G4 e G7 estão resolvidas.
- Divergência aberta: desde a v2.4.3 o cliente relê `/api/v2/config` a cada 5 a 6 min; o monitor do Thinker continua a cada 60 s, com o UA da 2.4.3 (G5, [#635](https://github.com/patrickbrandao/thinker/issues/635)).
- O `QuotaPollerService` do Thinker (ADR 0017) cobre o Go, mas não lê os orçamentos do Console (G6, [#719](https://github.com/patrickbrandao/thinker/issues/719)).
- Cotas: o cliente oficial mostra **orçamentos** (`GET /api/policies/current-budgets`) e o medidor Go, mas **não lê o saldo**. Saldo, recarga automática e limite de crédito só aparecem por rotas não documentadas usadas por plugin de terceiros (`/api/billing/*`, não confirmado). Saldo zerado = 402; orçamento estourado = 429 `BudgetLimitError` com `metadata.resetsAt`.
- O backend do Console/Zen **saiu do repositório público** em out/2026 (serviço privado "new inference"); o código de servidor legível é legado (`83f2b6f67a^`). Fonte de servidor agora são só as docs do Console (`services/site/src/docs/content/console/`) e o que o cliente espera.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| OpenCode repository (cliente) | <https://github.com/anomalyco/opencode> tag `v2.5.0` (2026-12-09), commit `e6b216f`; diff v2.4.5...v2.5.0 sem mudança em `packages/core/src/plugin/provider/{opencode,console-access}.ts` nem em `usage-limits.ts`; mapa em [fontes/opencode.md](../fontes/opencode.md) |
| Docs do Console no repo (billing, budgets, go, api/index, api/inference, api/usage-export) | `services/site/src/docs/content/console/` em `v2.5.0`; publicadas em <https://opencode.ai/docs/console/> | `v2.5.0` (commits `40c38297c` e `1c80cba3b`, 2026-12-08/09: ciclos de cobrança do Go e modelos; nada novo sobre login, orçamento ou saldo) |
| Docs do Zen | <https://opencode.ai/docs/zen/> | lida em 2026-12-07 (sem data na página) |
| Backend legado do Console/Zen (último público) | `packages/console/app/src/routes/zen/util/handler.ts` em `83f2b6f67a^` | 2026-10-11; não é o servidor atual |
| Plugin de terceiros `slkiser/opencode-quota` (pista para rotas de billing) | <https://github.com/slkiser/opencode-quota> | `v6.3.0`, `src/lib/opencode-zen.ts` (não confirmado) |
| Skill opencode2-console-access (MCP thinker-routing) | <https://skills.langwizard.net/skills/opencode2-console-access> | página renderizada no cliente, sem conteúdo legível por fetch (2026-12-09); fluxo conferido no código v2.5.0 |
| ADR 0009 (interno) | [0009-opencode-catalogo-proprio-e-modelos-gratuitos.md](../../adr/0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) | 2026-11-02 |

Observação: a API do GitHub marca como "latest" a `v1.19.5` (linha antiga, 2026-10-28); a série atual é `v2.x`.

## Contrato

### Planos

- Não há plano "Console". O Console é gratuito, sem custo por assento; paga-se o uso, com **créditos pré-pagos do workspace** (US$ 10, 50, 100 ou outro valor; taxa de 4,6% + US$ 0,31 por compra). Uso via provedor próprio (BYOK) é cobrado pelo provedor. Fonte: `console/billing.mdx` @v2.4.5.
- **Faturamento por fatura** (contrato de crédito): o uso consome um limite de crédito; fatura no dia 1 (UTC), vencimento em 14 dias. Fonte: mesma.
- **Orçamentos** (policies): mensais em USD, por workspace, por membro (individual ou compartilhado), por tag ou por conta de serviço; podem cobrir todo gasto ou só modelos escolhidos (um teto para o conjunto ou um por modelo). Resetam no dia 1 às 00:00 UTC. Modelos gratuitos e uso Go dentro do plano não contam; Extra Usage do Go conta. Fonte: `console/budgets.mdx` @v2.4.5.
- Go, Go Plus, Go Teams: ver `sub-opencode-go`.
- Modelos gratuitos por tempo limitado (13 na página do Zen em 2026-12-07); só respondem ao OpenCode (outros clientes recebem 403 segundo `console/api/inference.mdx:20-23`; ver `api-opencode`).

### Autenticação

Código do OpenCode v2.5.0 (`packages/core/src/plugin/provider/opencode.ts`, `console-access.ts`; último commit nesses arquivos `8aade5677`, 2026-11-30), sem mudanças de fluxo desde a v2.2.5:

- Servidor padrão `https://opencode.ai/console`; o host antigo `console.opencode.ai` é reescrito para ele (`console-access.ts:7-15`).
- `POST {server}/auth/device/code`, JSON `{"client_id":"opencode-cli","supports_org_scope":true}` -> `device_code`, `user_code`, `verification_uri_complete` (pode ser relativo; só http/https), `expires_in`, `interval` (`opencode.ts:120-145`).
- `POST {server}/auth/device/token`, `{"grant_type":"urn:ietf:params:oauth:grant-type:device_code","device_code","client_id"}`. Pendência no corpo: `authorization_pending` repete, `slow_down` soma 5 s. Sucesso: `access_token`, `refresh_token`, `expires_in`, `org_id` opcional. Depois `GET /api/user` e `GET /api/orgs` (Bearer); sem `org_id`, escolhe a primeira organização por nome (`opencode.ts:795-857`).
- Refresh: mesmo endpoint, `{"grant_type":"refresh_token","refresh_token","client_id"}`; o refresh token **rotaciona**; `org_id` novo substitui o guardado. Disparado com 5 min ou menos de validade (`credential.ts:33-34`). HTTP 400 `{"error":"invalid_grant"}` = sessão encerrada (`SignedOutError`, "Reconnect OpenCode Console to continue"); qualquer outro erro é falha comum (`opencode.ts:146-180`). Tempo de vida do access token: não publicado.
- Alternativas: chave de API do Console `oc_sk_...` (pessoal ou de conta de serviço; vale para um workspace, sem cabeçalho de workspace; permissões por recurso, entre elas **Usage › Read**, **Budgets › Read** e **Billing › Read**) ou `OPENCODE_API_KEY`. Sem credencial o cliente usa a chave `public` (só gratuitos). Fonte: `console/api/index.mdx` @v2.4.5; `opencode.ts:481-495`.
- Armazenamento no cliente: tabela SQLite `credential` (`credential/sql.ts:5`), `value` JSON com `access`, `refresh`, `expires`, `metadata` (`server`, `accountID`, `email`, `orgID`, `orgName`).

### Endpoints

- Inferência: `https://opencode.ai/inference/...` por protocolo (`/inference/go/...` para o Go); detalhes de modelos e protocolos em `api-opencode`. Token OAuth ou `oc_sk_` como `Authorization: Bearer`.
- API do Console com o token do login (Bearer + `x-org-id: <orgID>`, `console-access.ts:18-24`): `GET /api/v2/config` (404 = sem config; resposta pode trazer `x-opencode-instructions-skills`), `GET /api/policies/current-budgets` (403 para conta de serviço), `POST /api/websearch`, `GET /api/user`, `GET /api/orgs`.
- Medidor Go: `GET https://opencode.ai/zen/go/v1/usage` com `x-opencode-org-id` (`usage-limits.ts:152-184`; ver `sub-opencode-go`).
- API documentada só para chaves `oc_sk_`: `GET /console/api/v2/usage/export?range=7d|30d|90d[&user_id=]` (CSV). Limite da API do Console: 300 req/min por conta, compartilhado entre endpoints (`console/api/usage-export.mdx`). Se aceita o token OAuth: não confirmado.

### Identificação do cliente

- Toda chamada ao Console leva `User-Agent: opencode/<canal>/<versão>/<app>`; o Console usa o UA para saber qual OpenCode o membro roda e se ele avalia as políticas enviadas (`opencode.ts:197-199`, `app.ts:22-24`). A leitura de limites (`usage-limits.ts`) usa o cliente HTTP genérico, sem esse mapeamento (não confirmado se outro layer injeta o UA).
- Inferência: `User-Agent`, `x-opencode-client`, `x-opencode-session`, `x-opencode-session-id`, `x-session-affinity`, `x-opencode-project` e afins (`session/model-request.ts:320-336`).
- **Cadência da config remota:** `/api/v2/config` é relido a cada 5 min + 0 a 1 min de jitter, só enquanto conectado (`opencode.ts:38-39`, `:566-583`); até a v2.4.0 era 1 min fixo. Após 401/403 de inferência o cliente relê a config no máximo uma vez a cada 30 s para explicar o motivo (`:538-559`).
- Versão atual do cliente: `2.5.0` (2026-12-09; `2.4.6` em 2026-12-08). O Thinker espelha `2.4.3`. Entre 2.4.3 e 2.5.0 não mudou nenhum cabeçalho do Console nem o formato do UA.

### Clientes permitidos e termos

- Modelos pagos e Go servem a outros clientes; gratuitos só ao OpenCode (403 para os demais). Não há texto sobre gateways. Risco de ação na conta por tráfego de vários agentes: não confirmado.
- Organizações com SSO obrigatório: inferência recusada com 401/403 genérico; o cliente relê `/api/v2/config` para descobrir `SsoRequired` (403, com `connectionId`) ou `Unauthorized` (401) e troca a mensagem. Política de organização (config, orçamentos) é avaliada pelo cliente.

### Erros

| Situação | Status | Corpo / sinal | Fonte |
|---|---|---|---|
| Refresh com sessão encerrada | 400 | `{"error":"invalid_grant"}` | `opencode.ts:153-156` |
| Sessão revogada (config) | 401 | `{"_tag":"Unauthorized"}` | `opencode.ts:597-600` |
| SSO expirado (config) | 403 | `{"_tag":"SsoRequired",orgId,connectionId}`; retomada em `{server}/auth/sso/<connectionId>/start?redirectTo=<base>/` | `opencode.ts:601-608`, `:651-660` |
| Saldo zerado ou limite de crédito/fatura vencida | 402 | `{"type":"error","error":{"type":"CreditLimitExceeded","message":"Credit limit exceeded."}}`; doc mostra `Upstream request failed: Insufficient account funds` / `Account invoice is overdue`; tráfego real com login Go: `{"error":{"type":"invalid_request_error","message":"Your balance is empty. Switch to an OpenCode Go model"}}` | `console/billing.mdx`; `ai/test/provider-error.test.ts:405-407`; observado pelo mantenedor (commit `325e47e0`) |
| Orçamento atingido | 429 | `{"type":"error","error":{"type":"BudgetLimitError",...},"metadata":{"coverage":"all"\|"models","resetsAt":"<ISO>"}}`; clientes Google recebem `RESOURCE_EXHAUSTED` com `ErrorInfo.reason:"BudgetLimitError"`, `domain:"opencode.ai"` e o mesmo `metadata`; doc mostra `Upstream request failed: Policy budget exceeded` | `console/budgets.mdx`; `core/test/session-error.test.ts:139-182` |
| Cota gratuita | 429 | `FreeUsageLimitError` + `retry-after` (segundos) | `session-error.test.ts:79-91`; sonda em `api-opencode` |
| Cota Go | 429 | `GoUsageLimitError` + `metadata.limitName` + `retry-after` | `sub-opencode-go` |
| Rate limit comum | 429 | sem tipo de cota; `retry-after`; o cliente repete | `session-error.test.ts:93-99` |
| Corpo acima de 64 MiB | 413 | código `context_length_exceeded` (não é estouro de contexto); o cliente v2.5.0 trata como `payload-too-large` e corta mídia antes de compactar | comentário em `ai/src/provider-error.ts` @v2.5.0 (dono: `api-opencode`) |
| Legado (até out/2026) | 401 | saldo zerado (`CreditsError`) e limite mensal (`MonthlyLimitError`, `UserLimitError`) vinham como 401 | `handler.ts@83f2b6f67a^:491-505` |

O cliente (v2.5.0, inalterado nessa parte) trata 402 e os códigos `insufficient_quota`, `usage_not_included`, `billing_error`, `gousagelimiterror`, `budgetlimiterror`, `freeusagelimiterror`, `creditlimitexceeded` como cota, não como throttle: não repete (`ai/src/provider-error.ts:80-89`, `:240-260`).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago em USD por workspace (créditos; nunca fica negativo), com recarga automática opcional (gatilho e valor definidos pelo dono) ou pós-pago por fatura com limite de crédito. Sobre isso, orçamentos mensais (USD, reset dia 1 00:00 UTC). Sem janelas de 5 h/semana fora do Go. Limites de taxa da inferência paga: não publicados. API do Console: 300 req/min por conta.

**Endpoints de consulta** (nenhum custa inferência):

| Endpoint | Credencial | Resposta | Documentado? |
|---|---|---|---|
| `GET {console}/api/policies/current-budgets` | token do login (Bearer) + `x-org-id`; 403 para conta de serviço | array de `{ruleID, limitDollars, spentDollars, scope:"each"\|"combined", per:"set"\|"model", coverage:"all"\|"models", models[{providerID,modelID,name,spentDollars?}], vendors[{id,name}], inputPriceAtLeast?, picked, shared, resetsAt:ISO}` em USD | não; usado pelo cliente oficial `usage-limits.ts:75-146` @v2.4.5 |
| `GET https://opencode.ai/zen/go/v1/usage` | token + `x-opencode-org-id` | `{usage:{rolling,weekly,monthly:{status,percent,resetsAt}}}`; 403 sem Go | não; `usage-limits.ts:148-188` (dono: `sub-opencode-go`) |
| `GET {console}/api/billing/status` | token + `x-org-id` | `{balanceMicroCents:"<string>"}` (1 USD = 100.000.000) | não; só plugin de terceiros (não confirmado) |
| `GET {console}/api/billing/account` | idem | `{creditLimitMicroCents: string\|null}` | não (não confirmado) |
| `GET {console}/api/billing/auto-recharge` | idem | `{enabled, rechargeAmountDollars, thresholdDollars}` | não (não confirmado) |
| `GET {console}/api/usage/cost-by-day` | idem | array `{date, totalCostMicroCents}` | não (não confirmado) |
| `GET {console}/api/v2/usage/export?range=7d\|30d\|90d` | chave `oc_sk_` com **Usage › Read** (dono/admin ou conta de serviço); membros recebem 403 | CSV diário por pessoa/modelo, `cost_micro_cents`, `cost_usd`; atraso de ~1 min | sim (`console/api/usage-export.mdx`) |

O cliente oficial lê orçamentos e Go juntos com timeout de 15 s, **sem timer**: só no login, na troca de credencial e após uma recusa por orçamento (`client/src/solid/data.ts:1211-1217`, `:1505-1512`, `:1665-1671`). Saldo, segundo a doc, só aparece no painel (cartão Billing para dono/admin); o terceiro `opencode-quota` relata que donos/admins leem o saldo pelas rotas `/api/billing/*` e trata redirect, 401 e `text/html` como sessão expirada (não confirmado).

**Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou saldo documentado. `retry-after` (segundos) vem nos 429 de cota gratuita, Go e rate limit; `x-opencode-log-id` em toda resposta (ver `api-opencode`). O custo vem **no corpo**: `usage.cost` (USD debitado; 0 para gratuitos e Go dentro do plano) e `usage.opencode.{billing_source:"free"|"balance"|"go"|"go-plus"|"byok", list_cost, tokens, allowance?}`; em stream, no evento com o uso final (`console/api/inference.mdx:146-178`).

**Erros de cota.** Ver tabela em "Erros": 402 = sem saldo/crédito (sem reset; volta quando houver recarga), 429 `BudgetLimitError` = orçamento (reset em `metadata.resetsAt`, também dia 1 00:00 UTC), 429 `FreeUsageLimitError`/`GoUsageLimitError` = janela (reset por `retry-after`). Rate limit comum: 429 sem esses tipos.

**Terceiros.** `slkiser/opencode-quota` v6.3.0 (`src/lib/opencode-zen.ts`): saldo, limite de crédito, recarga, orçamento de membro e custo do mês, com a credencial de login do OpenCode (Bearer + `x-org-id`). Rotas não confirmadas no cliente oficial nem na doc.

**Recomendação para o Thinker.**
- Orçamentos: polling de `GET /api/policies/current-budgets` com o token do login já guardado, só sob demanda (abrir a conexão no painel) e após um 429 `BudgetLimitError`, como o cliente. Mostrar `spentDollars/limitDollars` e `resetsAt`. Endpoint não documentado mas usado pelo cliente oficial: risco baixo.
- Saldo: não há fonte oficial para o token de login. As rotas `/api/billing/*` são opcionais e frágeis (não documentadas, só dono/admin); se usadas, só sob demanda e com fallback silencioso. Alternativa oficial: chave `oc_sk_` com Usage › Read para o export CSV (gasto, não saldo).
- Passivo: acumular `usage.cost` por conexão no mês (o Thinker já lê `usage.cost`) e usar 402 como "saldo zerado" (já feito). Cooldown do `BudgetLimitError` deveria ir até `metadata.resetsAt` (G7).

**O que o Thinker já faz.** `opencodeRule` (`packages/backend/src/routing/proxy/quota-reset.ts:645-668`, registrada para `opencode` e `opencode-go` em `:730-731`): `BudgetLimitError` esfria até `metadata.resetsAt` (família `paid` com `coverage:"all"`, senão o modelo); `GoUsageLimitError` esfria a conexão até `resetsAt`; `FreeUsageLimitError` esfria o modelo; 402, `CreditLimitExceeded`, "balance is empty" ou "insufficient account funds" esfriam a família `paid`. Consulta ativa (`QuotaPollerService`, ADR 0017): só o adaptador `opencode-go` (`GET /inference/go/v1/usage`, `packages/backend/src/quota/poll/documented-adapters.ts:51-66`); a conexão `opencode` não tem adaptador, então orçamentos e saldo não aparecem no painel Quota (G6). Custo por requisição vem de `usage.cost` (`packages/backend/src/routing/proxy/stream-writer.ts:261`).

### Formato na rede

A inferência com o token do login é a mesma de `api-opencode` (mesmas rotas, protocolos e corpos); só muda a credencial. As superfícies do Console não seguem protocolo base e vão completas.

#### `POST /inference/openai/v1/chat/completions` e demais rotas de inferência (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#post-v1chatcompletions-openai-chat-completions) e aos outros protocolos base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Igual a `api-opencode` ([Formato na rede](../api/api-opencode.md#formato-na-rede)); `Authorization: Bearer <access_token do login>` no lugar da chave | sdk `anomalyco/opencode@v2.4.5` `console-access.ts:18-24`, `session/model-request.ts:320-336` | não verificado em produção |
| Resposta | Sem diferenças conhecidas além das de `api-opencode` | idem | não verificado em produção |
| Uso | `usage.cost` (USD debitado) e `usage.opencode.{billing_source, list_cost, tokens{input,output,reasoning,cache_read,cache_write_5m,cache_write_1h}, allowance?, estimated?}`; em `usageMetadata` no Gemini; em stream no chunk/evento do uso final (`message_delta`, `response.completed`) | doc `console/api/inference.mdx` @v2.4.5 (2026-12-07) | não verificado em produção |
| Stream | Sem diferenças conhecidas | idem | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | idem | não verificado em produção |
| Raciocínio | Ver `api-opencode` | idem | não verificado em produção |
| Erro | Envelope `{"type":"error","error":{"type","message"},"metadata"?}`; 413 com `context_length_exceeded` para corpo acima de 64 MiB (ver `api-opencode`); 402 `CreditLimitExceeded` (ou `invalid_request_error` "Your balance is empty..."); 429 `BudgetLimitError` com `metadata.{coverage,resetsAt}`; Google: `RESOURCE_EXHAUSTED` + `ErrorInfo{reason,domain:"opencode.ai",metadata}`. 401/403 genérico com SSO pendente | sdk `@v2.4.5` `core/test/session-error.test.ts:70-182`, `ai/src/provider-error.ts:80-89`; doc `console/billing.mdx`, `console/budgets.mdx` | 402 "Your balance is empty" visto pelo mantenedor (commit `325e47e0`, sem captura commitada); demais não verificados |

#### `POST {console}/auth/device/code` e `POST {console}/auth/device/token` (OAuth device grant, próprio)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | JSON; code: `{client_id:"opencode-cli", supports_org_scope:true}`; token: `{grant_type:"urn:ietf:params:oauth:grant-type:device_code", device_code, client_id}` ou `{grant_type:"refresh_token", refresh_token, client_id}`; `User-Agent: opencode/...` | sdk `@v2.4.5` `opencode.ts:120-180`, `:795-857` | não verificado em produção |
| Resposta | code: `{device_code, user_code, verification_uri_complete, expires_in, interval}`; token: `{access_token, refresh_token, expires_in, org_id?: string\|null}` ou `{error}` | idem | não verificado em produção |
| Erro | pendente no corpo (`authorization_pending`, `slow_down`); refresh morto: 400 `{"error":"invalid_grant"}` | idem | não verificado em produção |

#### `GET {console}/api/policies/current-budgets` (API do Console, própria)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `Authorization: Bearer`, `x-org-id`, `accept: application/json` | sdk `@v2.4.5` `usage-limits.ts:106-110`, `console-access.ts:18-52` | não verificado em produção |
| Resposta | array de orçamentos `{ruleID, limitDollars, spentDollars, scope, per, coverage, models[], vendors[], inputPriceAtLeast?, picked, shared, resetsAt}` | `usage-limits.ts:75-96` | não verificado em produção |
| Erro | 403 = conta de serviço (sem orçamentos; o cliente trata como lista vazia); outros não-2xx = indisponível | `usage-limits.ts:111-113` | não verificado em produção |

## Como o Thinker implementa hoje

Revisado em 2026-12-09.

- **Provedor.** `opencode` ("OpenCode Console", `device_code`, contexto 1.000.000, cache de prompt) em `packages/shared/src/subscription/configs.ts:298-310`. Aceita chave colada (valor que não é blob OAuth vai como está).
- **Login.** `POST /auth/device/code` e polling com `authorization_pending`/`slow_down` (+5 s), janela de 10 min, depois `GET /api/user` e `GET /api/orgs` para escolher a organização como o cliente (`packages/backend/src/routing/oauth/opencode/opencode-oauth.service.ts:44-51`, `:230-410`). Guarda só o `orgId` em `u`; e-mail e nome da organização não são guardados. Fluxos pendentes em memória.
- **Cabeçalhos do Console.** `accept` + `user-agent: opencode/latest/2.4.3/cli` em toda chamada (`opencode-oauth.service.ts:52`, `:145`, `:155`; `packages/backend/src/common/constants/subscription-clients.ts:25-27`).
- **Armazenamento.** Blob `{t, r, e, u}` cifrado na linha do provedor; rótulo por login.
- **Refresh.** Margem de 5 min, timeout 30 s, sob coordenador e trava por linha (`opencode-oauth.service.ts:47-48`, `:463-494`). 400 `invalid_grant` lança `OpencodeSignedOutError` e marca o refresh token como morto, que nunca é reenviado (`:164-170`, `:395-415`); depois que o access token expira o proxy responde M102 ("Reconnect OAuth"). Outros erros: usa o token atual se ainda válido.
- **Monitor de fundo.** Um laço por login (workspace + org) refresca o token se preciso e lê `GET /api/v2/config` (com `x-org-id`) a cada 60 s; reescaneia o banco a cada 60 s; `invalid_grant` para o laço (`packages/backend/src/routing/oauth/opencode/opencode-console-monitor.service.ts:34`, `:108`, `:182-217`; `CONSOLE_CONFIG_INTERVAL_MS = 60_000` em `opencode-oauth.service.ts:50`, uso em `:519-529`). O corpo da config é descartado (ADR 0009). SSO (`SsoRequired`) não é tratado.
- **Inferência.** Bases `https://opencode.ai/inference` e `/inference/go` (`packages/backend/src/routing/proxy/provider-endpoints.ts:238-239`, `:734-760`, `:970-1005`), UA e `x-opencode-client: cli` em toda requisição, `x-opencode-session[-id]` e `x-opencode-project` (`packages/backend/src/routing/proxy/provider-hooks.ts:49-90`). Token OAuth como Bearer.
- **Cota.** Ver "Cotas, créditos e saldo" acima (`quota-reset.ts:645-668`). Consulta ativa só para `opencode-go` (`quota/poll/documented-adapters.ts:51-66`; o `orgId` do blob vai em `account.orgId`, `quota/poll/quota-poller.service.ts:360`).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/provider-urls/provider-url-constants.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/oauth-credentials.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/oauth/opencode/` (`opencode-oauth.service.ts`, `opencode-oauth.controller.ts`, `opencode-console-monitor.service.ts`)
- `packages/backend/src/routing/oauth/core/oauth-refresh-coordinator.ts`
- `packages/backend/src/model-discovery/opencode-catalog.service.ts`
- `packages/backend/src/quota/poll/quota-poller.service.ts`, `packages/backend/src/quota/poll/documented-adapters.ts` (consulta de cota, ADR 0017)
- `docs/adr/0017-consulta-de-cota-no-provedor.md`


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Refresh sem distinção de `invalid_grant`. | backend-dev | #349 | resolvida (#454: `OpencodeSignedOutError`, refresh token morto nunca reenviado, M102) |
| G2 | oportunidade | Chamadas ao Console sem `User-Agent`. | backend-dev | — | resolvida (#454: `CONSOLE_HEADERS` com `OPENCODE_USER_AGENT`) |
| G3 | oportunidade | SSO obrigatório: 401/403 de organização com SSO vira erro genérico; o cliente consulta `/api/v2/config` (`SsoRequired`/`Unauthorized`) para explicar. O Thinker já lê a config a cada minuto mas descarta o status. E-mail e nome da organização não são guardados (o login já chama `/api/user` e `/api/orgs`). | backend-dev | — | aberta (parcial: `/api/user`/`/api/orgs` feitos em #454) |
| G4 | oportunidade | Margem de refresh de 60 s contra 5 min. | backend-dev | — | resolvida (#454: `REFRESH_MARGIN_MS = 5 min`) |
| G5 | degradação | Cadência da config: o cliente v2.4.3+ lê `/api/v2/config` a cada 5 min + 0-1 min de jitter; o monitor do Thinker lê a cada 60 s com UA de 2.4.3 (`opencode-oauth.service.ts:53-54`, `opencode-console-monitor.service.ts:182-234`). Perfil de tráfego diverge do cliente declarado; consome o limite de 300 req/min do Console. Sugestão: 5 min + jitter por login. | backend-dev | [#635](https://github.com/patrickbrandao/thinker/issues/635) | aberta |
| G6 | oportunidade | Orçamentos não monitorados: o cliente lê `GET /api/policies/current-budgets` (Bearer + `x-org-id`) para mostrar gasto, limite e reset. O `QuotaPollerService` (ADR 0017, que já admite rotas não documentadas lidas do cliente oficial) só tem adaptador para `opencode-go` (`quota/poll/documented-adapters.ts:51-66`). Sugestão: adaptador `opencode` com credencial OAuth, `x-org-id` e `CONSOLE_HEADERS`; uma janela por regra (`spent/limit`, `resetsAt`); 403 = indisponível. Saldo (`/api/billing/*`) fica fora: só plugin de terceiros. | backend-dev, frontend-dev | [#719](https://github.com/patrickbrandao/thinker/issues/719) | aberta |
| G7 | oportunidade | Cooldown de `BudgetLimitError` ignora `metadata.resetsAt` (ou `ErrorInfo.metadata.resetsAt` no envelope Google): sem `Retry-After`, a rota volta a cada 1 h até o dia 1 e cada volta é uma recusa. | backend-dev | — | resolvida em v0.48.5 (`e6e5667a`, #668: `opencodeRule` esfria até `metadata.resetsAt`) |
| G8 | oportunidade | Versão espelhada `2.4.3` contra `2.5.0` atual. Sem mudança de cabeçalhos ou fluxo entre as duas no que o Thinker usa; atualizar junto com G5. | providers | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra OpenCode v2.2.5 (`9bbb8ce`) e docs do Zen. Login e refresh conferem. G1 aberta; G2 a G4 como oportunidade.
- 2026-12-07: revisão completa contra v2.4.5 (`891bb1b`) e docs do Console no repo; foco em cotas e saldo. G1, G2 e G4 resolvidas (#454); G3 parcial. Novas: G5 (cadência da config, [#635](https://github.com/patrickbrandao/thinker/issues/635)), G6 e G7 (orçamentos e reset), G8 (versão). Registrado que o backend do Console/Zen saiu do repo público em out/2026. Nova subseção "Cotas, créditos e saldo" e `### Formato na rede` (diferenças da inferência + superfícies do Console). Mapa de fontes em [fontes/opencode.md](../fontes/opencode.md).
- 2026-12-09: revisão contra v2.5.0 (`e6b216f`; v2.4.6 no meio). Login, refresh, Console e leitura de orçamentos sem mudança no cliente. G7 resolvida (v0.48.5, #668). G6 atualizada para o `QuotaPollerService` (ADR 0017) e aberta como [#719](https://github.com/patrickbrandao/thinker/issues/719). G8 passa a 2.5.0. Registrado o 413 de 64 MiB com `context_length_exceeded` (dono `api-opencode`).
