---
id: sub-commandcode
categoria: assinatura
entidade: Command Code
agente: sub-commandcode
thinker_ids: [commandcode]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (CLI command-code 1.96.1)
---

# Command Code (assinatura)

Especificação mantida pelo agente `sub-commandcode` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Command Code é um agente de código (CLI `cmd`, app desktop, extensão VS Code) com planos de assinatura medidos em créditos (US$). A mesma chave de API autentica o CLI e a **Provider API**, que expõe os modelos por Chat Completions, Responses e Anthropic Messages.
- Não há OAuth nem identificação de cliente na Provider API: basta `Authorization: Bearer <chave>`.
- O CLI oficial lê saldo, janelas de 5 h/semanal e limites de gasto por **endpoints internos não documentados** (`/v1/whoami`, `/v1/billing/credits`, `/v1/billing/subscriptions`, `/v1/usage/summary`) com a **mesma chave** que o Thinker guarda; o Thinker já os consulta (v0.50.1) e já esfria a rota no erro de janela `RATE_LIMITED` até `rateLimit.reset` (v0.48.5).
- Revisão 2026-12-09 (CLI 1.96.0 "Go plan updates" e 1.96.1): nada muda na Provider API. O Go ganhou anúncios no CLI e alguns modelos fechados; catálogo foi a 116 modelos; cotas diárias dos modelos `:free` passaram a variar por modelo e dois gratuitos acabam em 13 e 15/12.
- Confiança: alta no contrato da Provider API (doc + `GET /models` ao vivo); média nos endpoints de uso (código do CLI 1.96.1, sem captura); média nos termos.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Command Code studio | <https://commandcode.ai/studio> | não lido (exige login) |
| Docs: Provider API | <https://commandcode.ai/docs/provider> | 2026-12-09 |
| Docs: preços e limites | <https://commandcode.ai/docs/resources/pricing-limits> | 2026-12-09 |
| Docs: limites de uso | <https://commandcode.ai/docs/resources/usage-limits> | 2026-12-07 |
| Docs: plano Go | <https://commandcode.ai/docs/plans/go> | 2026-12-09 |
| Docs: MOAT | <https://commandcode.ai/docs/moat> | não lido (citado pela página de preços) |
| Docs: erros (índice, `rate_limit`, `usage_exceeded`) | <https://commandcode.ai/docs/troubleshooting/errors> | 2026-12-07 |
| Docs: modelos | <https://commandcode.ai/docs/reference/cli/models> | 2026-11-03 |
| Termos de serviço | <https://commandcode.ai/terms> | 2026-11-03 |
| Changelog (npm `CHANGELOG.md`) | <https://commandcode.ai/changelog> | 1.96.1 (2026-12-08) |
| Catálogo público de modelos | <https://api.commandcode.ai/provider/v1/models> | 2026-12-09 (116 modelos) |
| Pacote npm do CLI (bundle fechado) | <https://www.npmjs.com/package/command-code> | 1.96.1 (2026-12-08); [mapa de fontes](../fontes/command-code.md) (âncoras de 1.95.0, ainda válidas) |
| Repositório | <https://github.com/CommandCodeAI/command-code> | sem código (o CLI aponta `github.com/commandcode/command-code` para issues) |

## Contrato

### Planos

Fonte: pricing-limits e plans/go (2026-12-09), usage-limits (2026-12-07). Valores em US$ de crédito.

| Plano | Preço/mês | Créditos/mês | Janela 5 h | Janela semanal | Provider API |
|---|---|---|---|---|---|
| Go | 1 | pool de 10; por modelo (6 a 10, "boosted" maiores) para novos assinantes desde 2026-09-28 e para os antigos na renovação | 2 (tabela) ou 3 (FAQ e página do Go) | 5 ou 6 | só com créditos comprados/gratuitos; a franquia do plano nunca paga API |
| GOAT | 10 | até 100 | até 20 | até 50 | sim |
| Pro | 20 | até 110 | até 22 | até 55 | sim |
| Max 10x | 100 | 150 (premium 100 com limite próprio) | 45 | 90 | sim |
| Max 20x | 200 | 300 (premium 200) | 90 | 180 | sim |
| MOAT | 10 (associação) | pay as you go, até 70 % de desconto | sem janelas | sem janelas | sim; base própria `https://api.commandcode.ai/inference/v1` |
| Team Pro | 40 por assento | 40 | 12 | 24 | sim |
| Enterprise | 5.000+ | pool customizado | sem limite | sem limite | (não confirmado) |
| Sem plano | n/a | créditos pré-pagos | sem janelas | sem janelas | sim |

- O CLI 1.96.1 traz uma tabela própria de créditos por `planId` (`individual-go` 10, `individual-go-v1` 10, `individual-goat` 70, `individual-pro` 30, `individual-pro-v1` 80, `individual-provider` 15, `individual-max` 150, `individual-ultra` 300, `teams-pro` 40) usada só como fallback de exibição; diverge da página de preços e não deve ser tratada como contrato (âncora `Wr={"individual-go":10` no [mapa](../fontes/command-code.md)).
- GOAT, Pro e Go têm franquias por modelo ("boosted" valem o pool inteiro). Modelos premium (Claude Opus, Fable, Fugu Ultra) exigem Pro, Max ou créditos. No CLI 1.96.1, `individual-go`, `individual-go-v1` e `individual-goat` só têm a categoria `opensource`; os demais planos têm `premium` + `opensource` (âncora `allowedCategories`). A página do Go (2026-12-09) lista 71 modelos, incluindo alguns fechados (GPT-5.6 Luna, Grok 4.5, Qwen Max/Plus, Muse Spark Contributor).
- Go mostra uma linha patrocinada no CLI (`POST /v1/ads`, novo no 1.96.0, desligado com ZDR e BYOK). Não afeta a Provider API.
- Modelos gratuitos (`:free`): cota diária por modelo e por conta, reinício 00:00 UTC: 1.000 (Glyph Cluster, Flint 1.1, Beam 1.0 Contributor, Muse Ember 1.1), 400 (Crux Alpha), 2.000 (SubQ Savant 1.4), sem limite (Tinsel Alpha). A maioria exige US$ 1 de crédito na conta; só SubQ Savant 1.4 e Muse Ember 1.1 rodam com ZDR. Gratuidade de SubQ Savant 1.4 acaba em 13/12 00:00 UTC e de Muse Ember 1.1 em 15/12; prévias podem sumir sem aviso. Não gastam franquia por modelo no GOAT/Pro. Fonte: pricing-limits 2026-12-09.

### Autenticação

- Chave criada em `commandcode.ai/settings/keys`. A mesma chave serve ao CLI, à Provider API e aos endpoints internos do CLI.
- `Authorization: Bearer <chave>` em todas as rotas; em `/messages` também `x-api-key`.
- Sem OAuth, refresh ou rotação na Provider API. O login do CLI é por navegador com servidor local `/callback` e grava a chave em `~/.commandcode/auth.json` (CLI 1.95.0, `loginAction`).
- Formato: o CLI trata chaves que começam com `user_` como chaves de usuário e as demais como de organização (`buildBillingUrlForAuthenticatedEntity`). O tamanho não é documentado.

### Endpoints

Base URL: `https://api.commandcode.ai/provider/v1` (MOAT documenta também `https://api.commandcode.ai/inference/v1`; o `GET /inference/v1/models` responde o mesmo catálogo, sonda 2026-12-07).

| Método e rota | Uso |
|---|---|
| `POST /chat/completions` | Chat Completions |
| `POST /responses` | Responses |
| `POST /messages` | Anthropic Messages (todos os Claude e alguns abertos) |
| `GET /models` | catálogo ao vivo, **sem chave** |
| `POST /systemone` | modelos de decisão `typesafe/jev` (sem stream) |
| `GET /notices` | avisos do produto para o CLI (`{data:[]}`, `etag`, sem chave) |

- `GET /models`: `{object:"list", data:[{id, object, created, owned_by:"command-code", name, context_length, supported_endpoints}]}`, sem preço. Em 2026-12-09 (sonda): 116 modelos; 83 com chat+responses, 16 só chat, 12 só `/messages` (todos `claude-*`), 4 com as três rotas (`deepseek/deepseek-v4-flash`, `deepseek/deepseek-v4.1-flash`, `moonshotai/Kimi-K3`, `amazon/ergo-1.0`) e 1 com chat+messages (`z-ai/glm-5.3-flash`).
- Claude só em `/messages`; enviar a outra rota dá 400. Nos abertos com `/messages`, 503 `overloaded_error` quando nenhuma lane serve.
- Stream com `stream: true`; uso sempre no fim do stream (chunk final, `response.completed`, `message_delta`).
- Entrada: texto e imagem; áudio, arquivo e documento rejeitados. Corpo máximo 32 MiB (413).
- Responses: `function` e `custom` rodam no cliente; embutidas (`web_search`) seguem ao upstream; `type:"mcp"` remoto é rejeitado.
- ZDR: `x-cmd-zdr: 1` (422 `cmd_zdr_no_providers` sem upstream ZDR; só `function`, `custom`, `local_shell`; ignorado em `/messages`).

### Identificação do cliente

Nenhuma exigida na Provider API. O CLI, na sua rota própria (`/v1/generate`), envia `User-Agent: cli`, `x-command-code-version`, `x-cli-environment`, `x-session-id`, `x-project-slug`, `x-taste-learning`; o Thinker não precisa espelhá-los.

### Clientes permitidos e termos

- A doc da Provider API convida clientes de terceiros ("sem lock-in"); os termos (lidos em 2026-11-03) não citam gateways.
- Proibidos: revenda, sublicenciamento, uso em benefício de terceiros, múltiplas contas.
- Risco: uso pessoal de chave própria é coerente com a doc; expor o gateway a terceiros com a mesma chave cairia na proibição de revenda (interpretação).

### Erros

Fonte: doc da Provider API (2026-12-09, sem mudança) e CLI 1.96.1 (`formatRunError`, `parseSpendCapError`).

| HTTP | Código | Significado | Ação |
|---|---|---|---|
| 400 | `unsupported_model`, `invalid_request_error` | modelo desconhecido, rota errada, corpo inválido | não repetir |
| 400 | mensagem com "Insufficient credits" | saldo zerado (CLI; pode trazer "Renewal payment processing") | parada de cobrança |
| 401 | doc: `authentication_error`; sonda: `UNAUTHORIZED` | chave ausente ou inválida | reautenticar |
| 403 | `upgrade_required` | Go sem créditos | comprar créditos ou trocar de plano |
| 403 | `model_region_unavailable`, `content_policy_refused`, `upstream_refused` | recusa, sem cobrança | não repetir |
| 413 | `request_too_large` | corpo acima de 32 MiB | reduzir |
| 422 | `cmd_zdr_no_providers` | ZDR sem upstream | desligar ZDR ou outro modelo |
| 429 | `rate_limit_error` | limite do upstream | backoff |
| 429 | `RATE_LIMITED` com `error.rateLimit` | janela do plano esgotada (ver "Cotas") | esperar `reset` |
| 4xx | `USAGE_EXCEEDED` | limite de gasto da organização | esperar o reset do limite |
| 502 | `model_temporarily_unavailable`, `upstream_unavailable` | lado deles, sem cobrança | repetir ou fallback |
| 503 | `overloaded_error` | `/messages` em abertos sem lane | repetir |
| 5xx | `server_error`, `api_error` | falha upstream | backoff |

Outras mensagens que o CLI reconhece: `PREMIUM_CREDITS_EXHAUSTED:` (premium do plano esgotado) e `MODEL_NOT_IN_PLAN:`.

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Assinatura com créditos mensais em US$ (consumidos ao preço de API, sem markup) mais duas janelas rolantes medidas em valor de crédito: 5 h e 7 dias, que abrem na primeira requisição e reiniciam uma duração depois (sem horário fixo). Trocar de plano zera as janelas. GOAT/Pro/Go têm franquias por modelo; Max separa premium e standard. Créditos extras (pré-pagos, `/extra`) não expiram, não entram nas janelas e são gastos primeiro quando uma janela estoura. Organizações podem impor limites de gasto org-wide ou por modelo, com intervalo próprio. Modelos `:free` têm 1.000 req/dia (reset 00:00 UTC). Sem RPM/TPM publicados. Fonte: pricing-limits e usage-limits, 2026-12-07.

**2. Endpoints de consulta.** Nenhum documentado (a doc remete a `/usage` no CLI e a `commandcode.ai/usage`). O CLI 1.95.0 usa estes, **não documentados**, em `https://api.commandcode.ai`, com `Authorization: Bearer <a mesma chave>` (âncoras em [fontes/command-code.md](../fontes/command-code.md)):

| Ordem | Chamada | Campos lidos pelo CLI |
|---|---|---|
| 1 | `GET /v1/whoami?limits=1` | `user{name,userName}`, `org{id,login}`, `orgLimits[]{scope:"model"\|org, model, modelLabel, spent, limit, exceeded, resetInterval, resetAt}` |
| 2 | `GET /v1/billing/credits?orgId=<id>` | `credits{planId, monthlyCredits, purchasedCredits, freeCredits, windowLimits{limited, fiveHour{used,cap,resetAt}, weekly{used,cap,resetAt}}, sandboxMinutes, sandboxAccess}` (US$; `resetAt` é comparado com `Date.now()`, logo epoch em ms, inferido) |
| 2 | `GET /v1/billing/subscriptions?orgId=<id>` | `data{planId, status ("active","trialing","past_due"...), currentPeriodStart, currentPeriodEnd}` |
| 3 | `GET /v1/usage/summary?orgId=<id>&since=<currentPeriodStart>` | `totalCost` (US$ gastos no período) |

`orgId` é omitido quando nulo (chave de usuário). O CLI calcula restante = `monthlyCredits + purchasedCredits + freeCredits` e % usado sobre `max(créditos do plano, monthlyCredits) + extras`. Chamadas só de leitura, não consomem inferência; o CLI as faz ao abrir `/usage` e na checagem de aviso de crédito (50/75/90 %), não em polling contínuo. Sonda sem credencial (2026-12-07): as quatro rotas existem e respondem 401 `{success:false,error:{code:"UNAUTHORIZED",status:401,message,docs}}`.

**3. Cabeçalhos da inferência.** Nenhum cabeçalho de cota documentado nem lido pelo CLI (`x-ratelimit-*` ausente do bundle). O CLI só lê `retry-after` em 429/503 (catálogo) e 429/430 (telemetria). As respostas trazem `x-trace-id` (sonda). (não confirmado) se a Provider API manda `retry-after` em 429.

**4. Erros de cota/saldo** (CLI 1.95.0, `parseWindowLimitError`, `extractResetAtMs`, `formatRunError`; formato na Provider API pendente de captura):
- Janela esgotada: HTTP 429 e/ou `code:"RATE_LIMITED"`, `error.rateLimit{window:"fiveHour"|"weekly"|"daily", reset:<epoch s>, model?}`; mensagem "...usage limit for your plan..." com "resets at <ISO-8601>Z". `daily` + `model` = limite diário de um modelo. Reset: `rateLimit.reset*1000`, ou o ISO da mensagem.
- Saldo zerado: mensagem "Insufficient credits" (o CLI testa HTTP 400); 403 `upgrade_required` no Go sem créditos.
- Premium do plano esgotado: `PREMIUM_CREDITS_EXHAUSTED:` (o CLI troca para um modelo standard).
- Limite de gasto da org: `code:"USAGE_EXCEEDED"`, mensagem cita valor e "resets in N days".
- Rate limit comum: 429 `rate_limit_error` (upstream), sem `rateLimit`.

**5. Terceiros.** Nenhum leitor de cota de terceiros encontrado (busca 2026-12-07: CodexBar, ccusage, plugins de OpenCode não cobrem Command Code).

**6. Recomendação para o Thinker.**
- Reativo (prioridade, G6): reconhecer `RATE_LIMITED`/`rateLimit` e usar `reset` como fim do cooldown; tratar "Insufficient credits" e `upgrade_required` como saldo zerado.
- Polling (G4): com a chave já guardada, chamar `/v1/billing/credits` (+ `/v1/billing/subscriptions` para o período) para mostrar saldo, % das janelas 5 h/semanal e `resetAt`; `/v1/whoami?limits=1` só se houver org. Frequência sugerida: sob demanda no painel e no máximo a cada 5 a 10 min, nunca por requisição. Riscos: endpoints internos sem contrato (podem mudar a qualquer versão do CLI), host `api.commandcode.ai` é tráfego de provedor configurado (sem conflito com a regra de no phone-home), sem custo conhecido.
- Passivo por cabeçalho: nada a ler.

**7. O que o Thinker faz hoje.**
- Cooldown de cota: regra própria `commandCodeRule` (`packages/backend/src/routing/proxy/quota-reset.ts:420-437`, registrada em `:717`): `RATE_LIMITED` com `error.rateLimit` esfria a conexão (ou o modelo, se `rateLimit.model`) até `rateLimit.reset` ou o ISO da mensagem; "Insufficient credits", `PREMIUM_CREDITS_EXHAUSTED`, `USAGE_EXCEEDED` e `upgrade_required` esfriam a família paga.
- Consulta de saldo: `commandCodeAdapter` (`packages/backend/src/quota/poll/client-adapters.ts:1024-1080`): `GET /v1/whoami?limits=1` e `/v1/billing/credits[?orgId]`, janelas `5h`/`7d` em US$, limites de org; intervalo mínimo 5 min. `/v1/usage/summary` não é lido.

### Formato na rede

Sem captura. A doc diz que os corpos seguem os esquemas nativos; diferenças conhecidas abaixo.

#### POST /provider/v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | conteúdo só `text` e `image_url`; áudio/arquivo rejeitados; corpo ≤ 32 MiB; `x-cmd-zdr: 1` opcional | doc <https://commandcode.ai/docs/provider> (2026-12-07) | não verificado em produção |
| Uso | chunk final de `usage` em todo stream, sem precisar de `stream_options` | doc provider (2026-12-07) | não verificado em produção |
| Raciocínio | não documentado por modelo (DeepSeek/GLM/Kimi podem trazer `reasoning_content`) | (não confirmado) | não verificado em produção |
| Erro | doc: envelope OpenAI `{error:{message,type,code,param}}`; sem credencial: `{success:false,error:{code:"UNAUTHORIZED",status:401,message,docs}}` com `x-trace-id` | doc provider (2026-12-07) | sonda 2026-12-07: POST sem credencial, `model` DeepSeek, `max_tokens:1` → 401 envelope da plataforma (não OpenAI) |
| Erro de janela | `error.code:"RATE_LIMITED"`, `error.rateLimit{window,reset,model?}` (formato do CLI) | CLI command-code@1.95.0 `parseWindowLimitError` | não verificado em produção |

#### POST /provider/v1/responses (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Ferramentas | `function`/`custom` no cliente; embutidas repassadas; `type:"mcp"` rejeitado; com ZDR só `function`, `custom`, `local_shell` | doc provider (2026-12-07) | não verificado em produção |
| Uso | em `response.completed` | doc provider (2026-12-07) | não verificado em produção |
| Erro | como em chat completions | doc provider (2026-12-07) | não verificado em produção |

#### POST /provider/v1/messages (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `x-api-key` ou Bearer; modelos Claude e 5 abertos (ver `supported_endpoints`); `x-cmd-zdr` aceito e ignorado | doc provider (2026-12-07) | não verificado em produção |
| Uso | em `message_delta` | doc provider (2026-12-07) | não verificado em produção |
| Erro | doc: `{type:"error",error:{type,message}}`; 503 `overloaded_error` para abertos; sem credencial: envelope da plataforma `UNAUTHORIZED` | doc provider (2026-12-07) | sonda 2026-12-07: POST sem credencial, `claude-haiku-4-5-20251001`, `max_tokens:1` → 401 envelope da plataforma |

#### POST /provider/v1/systemone (formato próprio)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, state, questions[]}`, até 100 perguntas, tipos `noul`/`choice`/`score` | doc provider (2026-12-07) | não verificado em produção |
| Resposta | `{model, answers[], usage{input_tokens, output_tokens}}`, sem stream | doc provider (2026-12-07) | não verificado em produção |

## Como o Thinker implementa hoje

- Registro: id `commandcode`, aliases `command-code`, `command code`, `cmd`, prefixo `user_`, mínimo 50 caracteres (`packages/shared/src/providers.ts:270-281`); a validação de prefixo fica em `packages/frontend/src/services/provider-utils.ts:19-23`.
- Assinatura: modo `token`, contexto máximo 1.000.000, sem cache de prompt (`packages/shared/src/subscription/configs.ts:375-385`).
- Base `https://api.commandcode.ai/provider` (`packages/backend/src/routing/proxy/provider-endpoints.ts:229`); `commandcode` = chat completions com Bearer (`:388-394`); `commandcode-anthropic` = `/v1/messages` com `x-api-key` (`:416-422`); decisões em `/provider/v1/systemone` (`:1008-1014`).
- Seleção: modelo `claude-*` vai para `/messages`, o resto para chat completions (`packages/backend/src/routing/proxy/provider-client.ts:785-792`); não lê `supported_endpoints`. Prefixo `commandcode/` removido em `packages/backend/src/routing/proxy/model-prefix.ts:23-24`.
- Descoberta: `GET https://api.commandcode.ai/provider/v1/models` com Bearer (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:87`, parser `:399-405`, registro `:1504-1507`); capacidades em `model-capabilities.ts:17`.
- URLs por função: `packages/shared/src/provider-urls.ts:255-259`, `packages/backend/src/routing/provider-urls/provider-url-defaults.ts:80,198`.
- Preços de decisão `typesafe/jev`: `packages/backend/src/model-prices/provider-price-seeds.ts:151-155`; perfis em `packages/shared/src/decision-capabilities.ts:249` e `packages/backend/src/routing/decisions/local-decision-profiles.ts:269`.
- Cota e saldo: ver "Cotas, créditos e saldo", item 7.
- UI: link de chave `https://commandcode.ai/studio` (`packages/frontend/src/services/provider-api-key-urls.ts:47`); aviso "any plan except Go" (`packages/frontend/src/i18n/locales/en/providerSetup.ts:374`, `pt-BR/providerSetup.ts:382`, `packages/frontend/src/services/providers.ts:337-354`); doc `docs/providers/subscription-based-providers.md:17,56-58`.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-utils.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/i18n/locales/{en,pt-BR}/providerSetup.ts`
- `packages/backend/src/quota/poll/client-adapters.ts` ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md); sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga)


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Aviso "Pro ou superior" excluía GOAT, Provider e Team. | `frontend-dev` | [#328](https://github.com/patrickbrandao/thinker/issues/328) | resolvida (texto: qualquer plano com API, menos o Go) |
| G2 | oportunidade | `x-cmd-zdr: 1` (retenção zero) não é enviado nem exposto como opção por provedor. | `providers` | — | aberta |
| G3 | oportunidade | Roteamento por prefixo `claude-` ignora `supported_endpoints`. Em 2026-12-07 cinco modelos abertos também aceitam `/messages` e 80 aceitam `/responses`; hoje funciona, mas um modelo novo só-`/messages` ou só-`/responses` quebraria. Ler `supported_endpoints` no `provider-client.ts:785-792`. | `providers` | — | aberta |
| G4 | oportunidade | Saldo e janelas não aparecem no Thinker. O CLI 1.95.0 lê `GET /v1/billing/credits` (`monthlyCredits`, `purchasedCredits`, `freeCredits`, `windowLimits.fiveHour/weekly{used,cap,resetAt}`), `/v1/billing/subscriptions` e `/v1/usage/summary` com a mesma chave (não documentados). Implementar consulta sob demanda no painel do provedor, tolerante a falha. | `backend-dev` | — | resolvida em v0.50.1 (b58f9364, `commandCodeAdapter`) |
| G5 | oportunidade | Validação exige prefixo `user_` e 50 caracteres; o CLI distingue chaves `user_` de chaves de organização, que provavelmente têm outro prefixo e seriam recusadas. Tornar o prefixo um aviso ou aceitar outros. | `providers` | — | aberta (precisa de conferência ao vivo) |
| G6 | degradação | Janela esgotada (429 `RATE_LIMITED`, `error.rateLimit{window,reset}`, "usage limit for your plan... resets at ISO") não vira cooldown de cota: "5-hour" não casa `QUOTA_EXHAUSTED_RE` (`quota-reset.ts:23-24`) e o `reset` é ignorado; "Insufficient credits" e 403 `upgrade_required` não esfriam a rota. Adicionar sinal Command Code em `parseQuotaSignal`. Formato na Provider API precisa de captura. | `backend-dev` | [#649](https://github.com/patrickbrandao/thinker/issues/649) | resolvida em v0.48.5 (e6e5667a, `commandCodeRule`) |
| G7 | oportunidade | O aviso "any plan except Go" ficou impreciso: o Go usa a Provider API pagando com créditos comprados/gratuitos (a franquia do plano não paga API). Ajustar o texto (`providerSetup.ts` en:374, pt-BR:382; doc `subscription-based-providers.md:57`, que ainda diz que o Go responde 403 `upgrade_required`, o que só vale sem créditos). | `frontend-dev` | — | aberta |

## Histórico

- 2026-11-03: primeira revisão completa (docs oficiais, `GET /models` público, termos, changelog; CLI 1.88.2). G1 com #328; G2 a G5 como oportunidade.
- 2026-12-07: revisão com foco em cotas. Leitura do bundle npm `command-code@1.95.0` (mapa em `docs/externos/fontes/command-code.md`): endpoints internos de saldo/janelas e formato do erro de janela. Planos MOAT e Go-com-créditos, base `/inference/v1`, 112 modelos (abertos em `/messages`), 503 `overloaded_error`. Sondas sem credencial: 401 da Provider API usa envelope da plataforma. "Formato na rede" preenchido (doc+sonda). G6 (degradação, #649) e G7 novas; G1 confirmada resolvida.
- 2026-12-09: revisão periódica (CLI 1.96.0 e 1.96.1, docs provider/pricing/Go, `GET /models` com 116 modelos). Provider API sem mudança. Go: anúncios no CLI (`/v1/ads`), modelos fechados incluídos, `individual-go-v1`; cotas diárias dos `:free` por modelo e fim de dois gratuitos (13 e 15/12). G4 (v0.50.1) e G6 (v0.48.5, #649 fechada) marcadas resolvidas. Nenhuma lacuna nova.
