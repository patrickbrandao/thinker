---
id: sub-copilot
categoria: assinatura
entidade: GitHub Copilot
agente: sub-copilot
thinker_ids: [copilot]
revisado_em: 2026-12-09
versao_observada: vscode 1.150.0 (extensions/copilot 0.78.0, commit c1c08d4); @github/copilot 1.0.123; docs 2026-12-09
---

# GitHub Copilot (assinatura)

Especificação mantida pelo agente `sub-copilot` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Cobrança por **créditos de IA** (1 crédito = US$ 0,01) desde 2026-06-01, calculados por tokens às tarifas de cada modelo. Premium requests e multiplicadores só valem para planos anuais Pro/Pro+ legados (tabela abaixo). O Thinker já converte `billing.token_prices` do `/models` em USD por token.
- Cliente de referência: extensão Copilot Chat dentro de `microsoft/vscode` (`extensions/copilot` 0.78.0 no VS Code 1.150.0, de 2026-12-09; 1.149.1 segue com 0.77.0). O Thinker se identifica como `vscode/1.144.0` e `copilot-chat/0.72.0`; não há prova de que pares antigos sejam rejeitados (G12, [#725](https://github.com/patrickbrandao/thinker/issues/725)).
- Cota legível sem gastar inferência: `GET https://api.github.com/copilot_internal/user` com o token OAuth do GitHub (o mesmo que o Thinker guarda) devolve `quota_snapshots` e `quota_reset_date`. Toda resposta de chat também traz `x-quota-snapshot-*` e, quando há limite de uso, `x-usage-ratelimit-session`/`-weekly`. Cada resposta traz o custo exato em `copilot_usage.total_nano_aiu`. O Thinker já lê tudo isso desde 2026-12-07 (G6, G10, G11 resolvidas).
- Limites de sessão e semanal chegam como 429 com códigos `user_global_rate_limited` e `user_weekly_rate_limited` e `Retry-After` longo; o Thinker os trata como janela esgotada, honrando o `Retry-After` (G8 resolvida, [#663](https://github.com/patrickbrandao/thinker/issues/663)).
- Modelos: Opus 4.8, Opus 5 e GPT-5.6 Terra saíram em 2026-11-16; Fable 5, Haiku 4.5, Gemini 3.8 Flash, Gemini 4 Argon, Grok 4.6 e Kimi K3 saem em 2026-12-14. O `knownModels` do Thinker ainda tem quatro dos que saem em 2026-12-14 (G9, [#664](https://github.com/patrickbrandao/thinker/issues/664)).
- O Thinker envia pedidos de decisão a `api.githubcopilot.com/v1/systemone` e `/v1/decisions`; nenhuma fonte do Copilot menciona essas rotas (G13, [#726](https://github.com/patrickbrandao/thinker/issues/726)).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Mapa do código-fonte (`copilot`) | [`docs/externos/fontes/copilot.md`](../fontes/copilot.md) | vscode 1.149.0 / CLI 1.0.122 (não atualizado nesta rodada) |
| Copilot Chat (código atual, dentro do VS Code) | <https://github.com/microsoft/vscode/tree/1.150.0/extensions/copilot> | tag 1.150.0 (2026-12-09), commit `c1c08d4bc39a`, extensão 0.78.0 |
| Copilot CLI (pacote npm, código fechado) | <https://www.npmjs.com/package/@github/copilot>, <https://github.com/github/copilot-cli> | 1.0.123 (2026-12-08); pré-lançamento 1.0.124-3 (2026-12-09); notas sem mudança de backend |
| Copilot plans | <https://github.com/features/copilot/plans> | 2026-12-09 |
| Supported models | <https://docs.github.com/en/copilot/reference/ai-models/supported-models> | 2026-12-09 (página truncada; 100 mil caracteres iniciais) |
| Models and pricing | <https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing> | 2026-12-09 |
| Multiplicadores legados (planos anuais) | <https://docs.github.com/en/copilot/reference/copilot-billing/request-based-billing-legacy/model-multipliers-for-annual-plans> | 2026-12-09 |
| Premium requests (legado) | <https://docs.github.com/en/copilot/concepts/billing/copilot-requests> | 2026-12-07 |
| Usage limits / rate limits | <https://docs.github.com/en/copilot/concepts/usage-limits>, <https://docs.github.com/en/copilot/concepts/rate-limits> | 2026-12-07 (não trazem números nem códigos) |
| Copilot SDK: uso e cobrança | <https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing> | 2026-12-07 |
| Changelog de modelos | <https://github.blog/changelog/2026-11-16-github-copilot-models-deprecated-on-november-16-2026/>, <https://github.blog/changelog/2026-11-13-upcoming-deprecation-of-selected-github-copilot-models-in-december/> | 2026-12-01 |
| Changelog do GitHub (feed) | <https://github.blog/changelog/feed/> (redireciona para `blog.github.com`) | 2026-12-08 |
| Tokens de usuário com expiração | <https://blog.github.com/changelog/2026-12-04-require-expiring-user-tokens-for-new-github-apps-and-oauth-apps-ga-ga/> | 2026-12-04 |
| Anúncio de cobrança por uso | <https://github.blog/changelog/2026/04/27/github-copilot-is-moving-to-usage-based-billing/> | 2026-04-27 |
| VS Code Copilot Chat (arquivado) | <https://github.com/microsoft/vscode-copilot-chat> | v0.43.0, arquivado em 2026-05-20; não usar |

## Contrato

### Planos

Fonte: página de planos, 2026-12-09 (sem mudança desde 2026-12-07).

| Plano | Preço | Créditos base | "Flex" | Total/mês | Observações |
|---|---|---|---|---|---|
| Free | US$ 0 | uso limitado de chat e agente | n/a | n/a | 2.000 completions/mês; Haiku 4.5, GPT-5 mini e Fusion Standard; sem compra de crédito extra |
| Pro | US$ 10 | US$ 10 | US$ 5 | US$ 15 | completions ilimitadas; agentes de terceiros (Claude Code, Codex) |
| Pro+ | US$ 39 | US$ 39 | US$ 31 | US$ 70 | Opus; Fusion Standard/High/Max |
| Max | US$ 100 | US$ 100 | US$ 100 | US$ 200 | prioridade em modelos novos |
| Business / Enterprise | US$ 19 / 39 por usuário | US$ 19 / 39 | n/a | agrupável na organização | admins definem limites e se há uso adicional |

- 1 crédito = US$ 0,01; custo = soma de tokens de entrada, cache lido, cache escrito e saída × tarifa do modelo ([models and pricing](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing), 2026-12-07). Completions e Next Edit Suggestions não gastam crédito.
- O "flex" é variável e "pode mudar" (página de planos).
- Sem crédito: esperar o ciclo mensal, definir orçamento adicional (pago) ou trocar de modelo. Business/Enterprise sem uso adicional permitido: o Copilot pausa até o próximo ciclo.
- Promoção ativa: 30% de desconto em Copilot Fusion até 2026-12-31. Copilot Fusion é uma opção de modelo que escolhe e coordena modelos por tarefa (Standard, High, Max); disponível em github.com, Visual Studio e Mobile, não documentado para a API ([changelog 2026-11-17](https://github.blog/changelog/2026-11-17-github-copilot-fusion-updates-more-availability-benchmarks-and-models/)).

### Modelos (docs, 2026-12-09)

- OpenAI: GPT-5.3-Codex, GPT-5.4 nano, GPT-5.6 Luna, GPT-5.6 Sol, GPT-6 Astra/Luna/Sol, GPT-6.1 Sol/Terra, GPT-6.2 Astra/Sol (novos em 2026-11-17).
- Anthropic: Fable 5, 5.1, 5.2 (novo em 2026-11-09), Haiku 4.5, Haiku 5.5, Opus 4.8 (só anual), Opus 5.5, Sonnet 4.6, Sonnet 5, Sonnet 5.5.
- Google: Gemini 3.8 Flash, Gemini 4 Argon, Carbon (2026-11-10), Hydrogen (2026-11-13), Neon (2026-11-18).
- Microsoft: MAI-Code-1.1-Flash (sai em dezembro), MAI Code 2, MAI Code 2 Flash (2026-11-17). Moonshot: Kimi K3. xAI: Grok 4.5, 4.6, 4.7.
- Aposentados em 2026-11-16: Claude Opus 4.8 (segue para anuais), Claude Opus 5 (fica só como fallback de recusa), GPT-5.6 Terra. Opus 4.8 (fast) saiu em 2026-11-30.
- Aposentam em 2026-12-14: Claude Fable 5 (→ Fable 5.2), Claude Haiku 4.5 (→ Haiku 5.5; segue para anuais), Gemini 3.8 Flash (→ Gemini 4 Hydrogen), Gemini 4 Argon (→ Gemini 4 Carbon), Grok 4.6 (→ Grok 4.7), Kimi K3 (sem substituto anunciado).
- A página de 2026-12-09 lista os mesmos modelos de 2026-12-07 e não traz datas de aposentadoria; as datas acima vêm dos changelogs.
- gpt-4.1, gpt-4o, gpt-4o-mini, grok-code-fast-1 e gpt-5.2-codex não aparecem na página de modelos (não confirmado se ainda respondem). A resposta de `/models` da conta é a fonte autoritativa.

Tarifas de exemplo, em créditos por 1M tokens (entrada / cache lido / cache escrito / saída): Opus 5.5 400/20/500/2000; Sonnet 5.5 200/10/250/1000; Haiku 5.5 10/1/12,5/50 (acima de 100k de entrada: 50/5/62,5/250); GPT-6.1 Sol e GPT-6.2 Sol 200/10/250/1000 (acima de 272k: 400/20/500/1500); Gemini 4 Carbon 400/20/–/2000; Grok 4.7 200/50/–/600 (acima de 200k: 400/100/–/1200); MAI Code 2 50/2,5/–/250 promocional até 2027-05-17, depois 100/5/–/500.

### Multiplicadores de premium requests (legado)

Valem só para Pro/Pro+ em plano anual que ficou no modelo antigo após 2026-06-01: 300 (Pro) e 1.500 (Pro+) requisições/mês, excedente US$ 0,04, reset no dia 1 às 00:00:00 UTC. Usuários legados não recebem modelos novos. Auto tem 10% de desconto no multiplicador. Code review custa 13. ([multiplicadores](https://docs.github.com/en/copilot/reference/copilot-billing/request-based-billing-legacy/model-multipliers-for-annual-plans), [premium requests](https://docs.github.com/en/copilot/concepts/billing/copilot-requests), 2026-12-09, sem mudança)

| Modelo | Multiplicador |
|---|---|
| Claude Haiku 4.5 | 0,33 |
| Claude Sonnet 4.6 | 9 |
| Claude Opus 4.8 | 27 |
| GPT-5.3-Codex | 6 |
| MAI-Code-1.1-Flash | 0,25 |
| MAI Code 2 | 1 |
| MAI Code 2 Flash | 0,33 |

O `/models` ainda expõe `billing.multiplier` (o SDK o documenta em `models.list`), mas para contas por crédito o custo vem de `token_prices`.

### Autenticação

- Duas etapas (`src/platform/authentication/node/copilotTokenManager.ts:261`, extensão 0.78.0):
  1. token OAuth do GitHub de longa duração (no Thinker: device code, escopo `read:user`);
  2. `GET https://api.github.com/copilot_internal/v2/token` com `Authorization: token <oauth>` devolve o token do Copilot.
- Resposta da troca (`TokenEnvelope`, `copilotToken.ts:348-360`): `token`, `expires_at` (unix s), `refresh_in` (s), `sku`, `individual`, `endpoints.api`, `limited_user_quotas`, `limited_user_reset_date`, `organization_list`, `enterprise_list`. 403 traz `error_details.notification_id` e `can_signup_for_limited`.
- No login a extensão também chama `GET https://api.github.com/copilot_internal/user` (`copilotTokenManager.ts:341-354`, `X-GitHub-Api-Version: 2025-04-01`) e guarda `copilot_plan`, `quota_snapshots`, `quota_reset_date`, `token_based_billing`, `billable_owner` e, desde 0.78.0, `restricted_telemetry` (booleano) no token. Desde 0.78.0 uma resposta não-2xx dessa rota só gera aviso no log e o login segue sem os dados (`copilotTokenManager.ts:342-356`, tag 1.150.0).
- `client_id`: a extensão usa a sessão GitHub do VS Code (escopo `user:email`, `src/platform/authentication/common/authentication.ts:25`); o Copilot CLI 1.0.122 usa device code com `client_id` `Ov23ctDVkRmgkPke0Mmm` (string em `runtime.node`). O `Iv1.b507a08c87ecfe98` do Thinker não é o de nenhum dos dois (não confirmado se GitHub restringe por `client_id`).
- A partir de 2027-01-05, **novos** GitHub Apps e OAuth apps só emitem tokens de usuário que expiram em 8 h, com refresh token ([changelog 2026-12-04](https://blog.github.com/changelog/2026-12-04-require-expiring-user-tokens-for-new-github-apps-and-oauth-apps-ga-ga/)). Apps já registrados e tokens já emitidos não são afetados; o anúncio não fala de device flow. O `client_id` do Thinker é de um app existente, então nada muda por ora.

### Endpoints

Base `https://api.githubcopilot.com` (o cliente usa `endpoints.api` do token, específico do SKU).

| Uso | Caminho | Observação |
|---|---|---|
| Chat Completions | `POST /chat/completions` | maioria dos modelos |
| Responses | `POST /responses` e `ws:/responses` (WebSocket) | modelos Codex e GPT recentes |
| Messages (Anthropic) | `POST /v1/messages` | modelos que anunciam em `supported_endpoints` |
| Modelos | `GET /models` | `supported_endpoints`, `capabilities`, `billing` (`multiplier`, `token_prices` com `batch_size`, `default`, `long_context`, `promo`, `auto_discount`) |
| Usuário e cota | `GET https://api.github.com/copilot_internal/user` | ver "Cotas, créditos e saldo" |

### Identificação do cliente

Cabeçalhos do Copilot Chat 0.78.0 (VS Code 1.150.0; os arquivos abaixo não mudaram entre 1.149.0 e 1.150.0):

| Cabeçalho | Valor | Fonte |
|---|---|---|
| `Editor-Version` | `vscode/<versão do VS Code>` (atual `vscode/1.150.0`) | `src/platform/env/common/envService.ts:149-154` |
| `Editor-Plugin-Version` | `copilot-chat/<versão>` (atual `copilot-chat/0.78.0`) | idem |
| `Copilot-Integration-Id` | `vscode-chat` na build da Microsoft; `code-oss` no código aberto | `src/platform/endpoint/common/licenseAgreement.ts:12` |
| `User-Agent` | `GitHubCopilotChat/<versão>` | `src/platform/networking/node/nodeFetcher.ts:34` |
| `X-GitHub-Api-Version` | `2026-01-09` no caminho HTTP; `2025-05-01` no WebSocket | `src/platform/networking/common/networking.ts:527`; `src/extension/prompt/node/chatMLFetcher.ts:1198` |
| `OpenAI-Intent`, `X-Interaction-Type` | intenção do local (ex.: `conversation-panel`, `conversation-agent`) | `networking.ts:523-532` |
| `X-Request-Id`, `X-Interaction-Id`, `X-Agent-Task-Id` | UUIDs | idem |
| `X-Initiator` | `user` ou `agent` | `chatMLFetcher.ts:1527` |
| `Copilot-Vision-Request` | `true` com `image_url` em modelo com visão | `chatMLFetcher.ts:1529-1531` |

- Não há regra publicada de versão mínima para `Editor-Version`; rejeição de pares antigos não confirmada em fonte primária. O par aceito com certeza é o atual (`vscode/1.150.0` + `copilot-chat/0.78.0`); a extensão sobe de versão a cada release mensal do VS Code.
- O Copilot CLI se identifica com a integração `copilot-developer-cli` e usa `X-GitHub-Api-Version: 2026-09-21` no catálogo (strings em `runtime.node`); detalhes no dossiê `harness-copilot-cli`.

### Clientes permitidos e termos

- Clientes oficiais: VS Code, JetBrains, Visual Studio, Xcode, CLI, app, Mobile e agente de nuvem. Não há página oficial que autorize ou proíba gateways de terceiros (não confirmado).
- Relatos (não confirmado): suspensões citam "clientes não suportados" e "atividade automatizada excessiva". A página de rate limits pede que se ajuste uso "frequente ou automatizado".
- Risco prático: o tráfego do Thinker imita o VS Code; avisar o usuário e evitar paralelismo agressivo.

### Erros

| Situação | Status | Corpo / sinal | Fonte |
|---|---|---|---|
| Token expirado ou inválido | 401/403 | `message` | `chatMLFetcher.ts:1714-1724` |
| Sem autenticação (sonda) | 400 em `api.githubcopilot.com` | `text/plain` "bad request: missing required Authorization header" | sonda 2026-12-07 |
| Cota/crédito esgotado | 402 | `{error:{code,message}}` ou `{code,message}`; códigos `quota_exceeded`, `free_quota_exceeded`, `overage_limit_reached`, `billing_not_configured`, `additional_spend_limit_reached`; `Retry-After` opcional (data ou segundos) | `chatMLFetcher.ts:1726-1762`, `:2359-2366` |
| Rate limit | 429 | códigos `rate_limited`, `user_model_rate_limited`, `user_global_rate_limited` (sessão), `user_weekly_rate_limited` (semana), `integration_rate_limited`, `model_overloaded`, `agent_mode_limit_exceeded`, `upstream_provider_rate_limit`; cabeçalhos `retry-after` (segundos) e `x-ratelimit-exceeded` | `chatMLFetcher.ts:1801-1830`, `:2256`; `commonTypes.ts:250-300` |
| Extensão bloqueada | 429 | `code: extension_blocked`, `type: rate_limit_error` | `chatMLFetcher.ts:1806` |
| Filtro de conteúdo | 422 | texto | `chatMLFetcher.ts` (`ContentFilter`) |
| `previous_response_id` inválido | 400 | `code: previous_response_not_found` | `chatMLFetcher.ts:1704` |
| Modelo só Responses em `/chat/completions` | 400 | "Unsupported API for model" | comentário em `provider-endpoints.ts` |

Os códigos podem ter sufixo após `:` (ex.: `user_global_rate_limited:enterprise`); o cliente compara só o prefixo.

### Cotas, créditos e saldo

**Modelo de cobrança.** Plano mensal com créditos (base + flex), reset mensal; uso adicional pago só com orçamento configurado; sem fallback automático para modelo barato. Além dos créditos, há **limites de uso por sessão e por semana** (contados por tokens e multiplicador do modelo, segundo o anúncio de 2026-04; números não publicados) e rate limits de serviço. Planos anuais legados contam premium requests (acima). Free conta `chat` e `completions` em vez de `premium_interactions`.

**Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Documentado? |
|---|---|---|---|
| `GET https://api.github.com/copilot_internal/user` | token OAuth do GitHub (`Authorization: token <oauth>`), o mesmo que o Thinker guarda; `X-GitHub-Api-Version: 2025-04-01` | `copilot_plan`, `access_type_sku`, `token_based_billing`, `billable_owner`, `quota_reset_date` (ISO; o CLI também lê `quota_reset_date_utc`), `quota_snapshots.{chat,completions,premium_interactions}` com `quota_id`, `entitlement`, `remaining`, `unlimited`, `overage_count`, `overage_permitted`, `percent_remaining`, `has_quota`; o CLI lê ainda `overage_entitlement`, `quota_remaining`, `timestamp_utc`, `quota_reset_at` | não (interno); `chatQuotaService.ts:14-48`, `copilotTokenManager.ts:341-354`; CLI `runtime.node` (`ApiQuotaSnapshot`) |
| Copilot SDK `account.getQuota` (RPC local do CLI) | token do usuário | `quotaSnapshots[tipo]` com `isUnlimitedEntitlement`, `entitlementRequests` (-1 ilimitado), `usedRequests`, `remainingPercentage`, `overage`, `overageAllowedWithExhaustedQuota`, `usageAllowedWithExhaustedQuota`, `resetDate` | sim, experimental ([SDK](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing)); RPC do SDK, não HTTP; por baixo o CLI usa `copilot_internal/user` (inferido das strings) |
| `GET /models` | token do Copilot | tarifas e multiplicador por modelo (não é saldo) | não |

- A chamada a `copilot_internal/user` não consome crédito; a extensão a faz no login e em `refreshQuota()` (`chatQuotaServiceImpl.ts:132-154`), e de resto confia nos cabeçalhos de cada resposta. A API REST do GitHub limita por token (5.000/h autenticado; a sonda sem token mostrou `x-ratelimit-limit: 60`). Polling de minutos é seguro.
- Unidade de `entitlement`/`remaining` em contas por crédito (`token_based_billing: true`): não confirmada. As telas de teste do CLI mostram valores como 1200 (Pro) e 12000 (Max), que não batem com requisições do legado (300/1.500). `percent_remaining` é a leitura segura. Para Free, a extensão lê `chat`; para pagos, `premium_interactions` (`premium_models` no evento de stream).
- Endpoints de faturamento da organização (usage reports, AI usage REST API) precisam de token com escopo de admin de billing; fora do alcance da credencial do Thinker.

**Cabeçalhos de resposta da inferência.**

| Cabeçalho | Formato | Quando | Fonte |
|---|---|---|---|
| `x-quota-snapshot-premium_models`, `x-quota-snapshot-premium_interactions`, `x-quota-snapshot-chat` (Free) | query-string: `ent` (direito; -1 ilimitado), `ov` (uso adicional consumido), `ovPerm` (`true`/`false`), `rem` (% restante), `rst` (data de reset ISO) | toda resposta HTTP de chat, nos cabeçalhos (portanto antes do stream) | `chatQuotaServiceImpl.ts:86-102`, `:156-190` |
| `x-usage-ratelimit-session`, `x-usage-ratelimit-weekly` | mesmo formato query-string (`rem`, `rst`...) | quando a conta tem limite de sessão/semana | `chatQuotaServiceImpl.ts:97-100`; o CLI lê também `resetDateIso` |
| `retry-after` | segundos (429) ou data/segundos (402) | só em erro | `chatMLFetcher.ts:1728-1750`, `:1823` |
| `x-ratelimit-exceeded` | chave do limite estourado | só em 429 | `chatMLFetcher.ts:1826` |
| `copilot_quota_snapshots` (no corpo do evento `response.completed`) | mapa `tipo → {entitlement (string), percent_remaining, overage_permitted, overage_count, has_quota, reset_date}` | Responses via WebSocket | `chatMLFetcher.ts:1285-1290`, `chatQuotaService.ts:60-75` |
| `copilot_usage.total_nano_aiu` (no corpo) | custo da chamada em nano-AIU; créditos = valor / 1e9 | chunk final com `usage` no stream de Chat Completions (campo de topo, ao lado de `usage`) e em `usage` das demais superfícies | `openai.ts:85-103`, `stream.ts:355-369` |

**Erros de cota.** "Crédito/orçamento esgotado" = 402 com um dos códigos de cota acima; reset = `Retry-After` quando presente, senão `quota_reset_date` (ou `rst` do cabeçalho). "Limite de sessão/semana" = 429 com `user_global_rate_limited` ou `user_weekly_rate_limited` e `Retry-After` em segundos (o cliente mostra a data de reset somando o valor). Rate limit comum = 429 com os demais códigos e `Retry-After` curto.

**Terceiros (pistas).** CodexBar ([doc](https://www.mintlify.com/steipete/codexbar/providers/copilot)), `opencode-quota`, `opencode-copilot-usage`, `opencode-quotas`, `vscode-copilot-insights` e o crate `burnrate` leem `copilot_internal/user` com o token OAuth; confirmados pelo código oficial acima.

**Recomendação para o Thinker.** Implementada em 2026-12-07 (G6, G8, G10, G11): polling de `copilot_internal/user` com o token OAuth, leitura passiva de `x-quota-snapshot-*` e `x-usage-ratelimit-*`, custo exato por `copilot_usage.total_nano_aiu` e cooldown de janela para `user_weekly_rate_limited`/`user_global_rate_limited`. Pendente só a confirmação ao vivo do formato (captura).
- Riscos: endpoint interno sem contrato (pode mudar campos; 0.78.0 acrescentou `restricted_telemetry`); polling agressivo pode parecer automação (o Thinker usa mínimo de 5 min); `percent_remaining` em Business/Enterprise reflete a política da organização.

**O que o Thinker já faz.** Ver "Como o Thinker implementa hoje" (itens de cota e custo).

### Formato na rede

Superfícies: Chat Completions, Responses e Messages, só diferenças em relação aos protocolos base ([índice](../README.md#formato-na-rede)). Captura real ainda não existe.

#### POST /chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Cabeçalhos obrigatórios de cliente (tabela "Identificação do cliente"); `Authorization: Bearer <token do Copilot>`. Sem `Authorization`, 400 `text/plain` antes de validar o corpo | sdk microsoft/vscode@1.150.0 `extensions/copilot/src/platform/networking/common/networking.ts` | sonda 2026-12-07: `POST` sem credencial, corpo trivial → 400 `text/plain` "bad request: missing required Authorization header", cabeçalhos `x-copilot-service-request-id`, `x-github-request-id`, `x-github-backend: Kubernetes` |
| Resposta | campos extras opcionais `copilot_references`, `copilot_confirmation`, `copilot_errors` | sdk microsoft/vscode@1.150.0 `extensions/copilot/src/platform/networking/node/stream.ts:345-376` | não verificado em produção |
| Uso | `usage` padrão mais `copilot_usage.total_nano_aiu`; no stream, `copilot_usage` vem no topo do chunk com `usage` | idem `stream.ts:355-369`; `openai.ts:85-88` | não verificado em produção |
| Stream | `data:`-only SSE, `[DONE]` (sem diferenças conhecidas além do acima) | idem | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | idem | não verificado em produção |
| Raciocínio | no delta: `reasoning_text`, `reasoning_content`, `reasoning` ou `cot_summary` (texto); `reasoning_opaque` ou `cot_id` (opaco, devolver) | idem `stream.ts:431-440` | não verificado em produção |
| Erro | `{error:{code,message}}` ou `{code,message}`; ver tabela "Erros" | `chatMLFetcher.ts:1660-1830` | não verificado em produção |

#### POST /responses e ws:/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | mesmos cabeçalhos de cliente; no WebSocket `X-GitHub-Api-Version: 2025-05-01` | `chatMLFetcher.ts:1193-1205` | não verificado em produção |
| Uso | `usage.copilot_usage.total_nano_aiu` | `openai.ts:85-88` | não verificado em produção |
| Stream | evento `response.completed` pode trazer `copilot_quota_snapshots`; erro CAPI no meio do stream WebSocket como `{type:"error", error:{code,message}}` | `chatMLFetcher.ts:1285-1300`; `chatWebSocketManager.ts:808` | não verificado em produção |
| Demais itens | Sem diferenças conhecidas | — | não verificado em produção |

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

Pendente: o Thinker não usa esta superfície (G5); não pesquisada nesta rodada.

#### POST /v1/systemone e /v1/decisions

Nenhuma fonte primária: o cliente oficial (`microsoft/vscode@1.150.0` `extensions/copilot`) e as docs de modelos (2026-12-09) não citam essas rotas nem modelos do tipo decisão. O Thinker as usa por suposição (G13). Ao vivo: não verificado em produção.

## Como o Thinker implementa hoje

Revisto em 2026-12-09 (main `ee8669e6`).

- Autenticação: device code com `client_id` `Iv1.b507a08c87ecfe98` e escopo `read:user` (`packages/backend/src/routing/oauth/copilot/copilot-device-auth.service.ts:4`, `:23-27`); URLs em `packages/backend/src/routing/provider-urls/provider-url-constants.ts:30-34`. O token OAuth do GitHub é a credencial guardada (`packages/backend/src/routing/oauth/copilot/copilot.controller.ts`).
- Troca: `GET https://api.github.com/copilot_internal/v2/token` com `Authorization: token <oauth>`, cache até 2 min antes de `expires_at`; ignora `refresh_in`, `sku`, `endpoints` (`packages/backend/src/routing/proxy/copilot-token.service.ts:10`, `:37-90`). Usada no proxy (`packages/backend/src/routing/proxy/proxy-fallback.service.ts`).
- Identificação: `COPILOT_EDITOR_VERSION = 'vscode/1.144.0'`, `COPILOT_PLUGIN_VERSION = 'copilot-chat/0.72.0'`, `COPILOT_USER_AGENT = 'GitHubCopilotChat/0.72.0'` (`packages/backend/src/common/constants/subscription-clients.ts:107-110`).
- Endpoint `copilot` (`/chat/completions`): `Authorization`, `Content-Type`, `Editor-Version`, `Editor-Plugin-Version`, `Copilot-Integration-Id: vscode-chat`, `User-Agent`, `OpenAI-Intent: conversation-panel`, `X-GitHub-Api-Version: 2025-05-01` (`packages/backend/src/routing/proxy/provider-endpoints.ts:667-682`). Endpoint `copilot-responses` (`/responses`) envia só `Authorization`, `Content-Type`, `Editor-Version`, `Editor-Plugin-Version`, `Copilot-Integration-Id` (`provider-endpoints.ts:685-697`).
- Decisões: entrada `copilot` em `DECISION_PROVIDER_ENDPOINTS` manda para `https://api.githubcopilot.com/v1/systemone`, ou `/v1/decisions` com formato `openai_decisions` ou modelo `gpt-6-luna*`; cabeçalhos `Authorization: Bearer`, `Content-Type`, `User-Agent`, `Editor-Version`, `Editor-Plugin-Version`, sem `Copilot-Integration-Id` (`provider-endpoints.ts:1036-1055`, desde #590 de 2026-12-01). A descoberta marca modelo como decisão se `/models` anunciar `capabilities.type` `decision(s)` ou esses caminhos em `supported_endpoints` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1062-1076`). Sem fonte primária (G13).
- Cabeçalhos por pedido nos dois endpoints de chat: `Copilot-Vision-Request` com imagem e `X-Initiator` (`packages/backend/src/routing/proxy/provider-client.ts`).
- Seleção de endpoint por `supported_endpoints` (`/chat/completions` ou `/responses`, `ws:/responses`); `/v1/messages` não reconhecido (`provider-client.ts`).
- Descoberta: `GET https://api.githubcopilot.com/models` com `Editor-Version`, `Editor-Plugin-Version`, `Copilot-Integration-Id` (sem `User-Agent`) (`provider-model-fetcher.service.ts:1695-1705`); `token_prices` em USD por token com crédito = US$ 0,01, camada `long_context`, `supported_endpoints`; `capabilityReasoning`/`capabilityCode` com padrão `false` (`:157-160`).
- Custo: `copilot_usage.total_nano_aiu` (no topo do chunk ou dentro de `usage`) vira o custo gravado (`/1e9 × US$ 0,01`) (`packages/backend/src/routing/proxy/stream-writer.ts:279-285`, `packages/backend/src/routing/proxy/proxy-message-recorder.ts:44`, `:545`); sem ele, estimativa por `token_prices` do `/models` (`proxy-message-recorder.ts:421-445`).
- Cooldown: `copilotRule` trata `user_weekly_rate_limited`/`user_global_rate_limited` como janela esgotada da conexão e os códigos de cobrança (`quota_exceeded`, `overage_limit_reached`, `additional_spend_limit_reached`, `billing_not_configured`, `free_quota_exceeded`) como cota esgotada, honrando `Retry-After` sem o teto de 5 min (`packages/backend/src/routing/proxy/quota-reset.ts:346-361`, `:711`).
- Leitura passiva de cota: `x-quota-snapshot-*` e `x-usage-ratelimit-session`/`-weekly` de toda resposta (`packages/backend/src/quota/quota-header-reader.ts:364`), retrato por conexão no painel **Quota**.
- Consulta de cota ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET https://api.github.com/copilot_internal/user` com `Authorization: token <oauth>`, cabeçalhos de editor e `X-GitHub-Api-Version: 2025-04-01`, intervalo mínimo de 5 min, não autoritativo para soltar cooldown; usa `percent_remaining` (ou `remaining`/`entitlement`), `quota_reset_date_utc`/`quota_reset_date`, `copilot_plan`; ignora janelas ilimitadas (`packages/backend/src/quota/poll/client-adapters.ts:360-420`). `THINKER_QUOTA_POLLING=false` desliga.
- `knownModels` (fallback sem descoberta): 15 IDs, entre eles `claude-haiku-4.5`, `gemini-4-argon`, `gemini-3.8-flash`, `kimi-k3` (saem em 2026-12-14), `gpt-4.1`, `gpt-4o`, `gpt-4o-mini`, `grok-code-fast-1`, `gpt-5.2-codex` (fora da página de modelos); faltam GPT-6.2, Fable 5.2, Haiku 5.5, Gemini 4 Carbon/Hydrogen/Neon, MAI Code 2 (`packages/shared/src/subscription/configs.ts:348-374`).
- Outros: `max_completion_tokens` (`packages/backend/src/routing/proxy/provider-client-converters.ts`), raciocínio `reasoning_content`/`reasoning_text` (`packages/backend/src/routing/proxy/reasoning-format.ts`).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts` (chat, Responses e `DECISION_PROVIDER_ENDPOINTS`)
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/copilot-token.service.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`, `quota-reset.ts` (cooldown)
- `packages/backend/src/routing/proxy/proxy-message-recorder.ts`, `stream-writer.ts` (custo)
- `packages/backend/src/quota/quota-header-reader.ts`, `packages/backend/src/quota/poll/client-adapters.ts` (cota)
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/provider-urls/provider-url-constants.ts`
- `packages/backend/src/routing/oauth/copilot/`
- `packages/frontend/src/components/CopilotDeviceLogin.tsx`, `CopilotCliSetup.tsx`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Identificação do cliente desatualizada (`vscode/1.100.0`, `copilot/1.300.0`, sem `User-Agent`). | providers | [#332](https://github.com/patrickbrandao/thinker/issues/332) | resolvida (vscode/1.144.0, copilot-chat/0.72.0, User-Agent GitHubCopilotChat) |
| G2 | degradação | `knownModels` com modelos aposentados em 2026-09/10. | providers | [#333](https://github.com/patrickbrandao/thinker/issues/333) | resolvida (lista de modelos atualizada) |
| G3 | degradação | Faltavam `Copilot-Vision-Request`, `X-Initiator`, `OpenAI-Intent`, `X-GitHub-Api-Version`. | providers | [#334](https://github.com/patrickbrandao/thinker/issues/334) | resolvida (cabeçalhos enviados) |
| G4 | oportunidade | O token traz `endpoints.api` (host por SKU) e `refresh_in`; o Thinker usa host fixo e só `expires_at`. Arquivos: `copilot-token.service.ts`, `provider-endpoints.ts:667-697`. | backend-dev | — | aberta |
| G5 | oportunidade | `/v1/messages` em `supported_endpoints` permitiria raciocínio e cache nativos dos Claude; o resolvedor só reconhece Chat e Responses (`provider-client.ts:183-184`, `:772-855`). | providers | — | aberta |
| G6 | oportunidade | Cota restante via `GET https://api.github.com/copilot_internal/user` (`quota_snapshots`, `percent_remaining`, `quota_reset_date`, `copilot_plan`) com o token OAuth já guardado; nenhum medidor para Copilot. Mudança: serviço de polling (5-15 min) e medidor no painel da conexão, como o do OpenCode Go. | backend-dev, frontend-dev | — | resolvida em #670/#671 (`quota/poll/client-adapters.ts`) |
| G7 | oportunidade | `/models` entrega `capabilities` (visão, tools, `reasoning_effort`, limites), `billing.promo` e `auto_discount`; o parser fixa raciocínio e código como `false` (`provider-model-fetcher.service.ts:1093-1094`). | providers | — | aberta |
| G8 | degradação | 429 com `user_weekly_rate_limited` ou `user_global_rate_limited` (limite semanal/sessão) e `Retry-After` de horas ou dias é tratado como rate limit comum, com cooldown de no máximo 5 min; a rota volta a falhar a cada 5 min. Mudança: reconhecer esses códigos (prefixo antes de `:`, em `error.code` ou `code`) em `quota-reset.ts` como janela esgotada, honrando `Retry-After` até o teto de cota; incluir também `quota_exceeded`, `overage_limit_reached`, `additional_spend_limit_reached`, `billing_not_configured`, `free_quota_exceeded` para o caso de virem fora de 402. Arquivos: `quota-reset.ts:22-23`, `:117-134`; `proxy-fallback.service.ts:1062-1100`. | backend-dev | [#663](https://github.com/patrickbrandao/thinker/issues/663) | resolvida em #668 (`quota-reset.ts` `copilotRule`) |
| G9 | degradação | `knownModels` tem `claude-haiku-4.5`, `gemini-4-argon`, `gemini-3.8-flash`, `kimi-k3` (aposentam em 2026-12-14) e `gpt-4.1`, `gpt-4o`, `gpt-4o-mini`, `grok-code-fast-1`, `gpt-5.2-codex` (ausentes da página de modelos); faltam `gpt-6.2-sol`, `claude-fable-5.2`, `claude-haiku-5.5`, Gemini 4 Carbon/Hydrogen e MAI Code 2. Só afeta o fallback sem descoberta. Arquivo: `packages/shared/src/subscription/configs.ts:352-368`. | providers | [#664](https://github.com/patrickbrandao/thinker/issues/664) | aberta |
| G10 | oportunidade | Cada resposta traz o custo exato em `copilot_usage.total_nano_aiu` (créditos = /1e9; US$ = créditos × 0,01); o Thinker estima por `token_prices` e não lê o campo. Arquivos: `stream-writer.ts:160`, `:250`; `proxy-message-recorder.ts:515-544`. | backend-dev | — | resolvida em #669 |
| G11 | oportunidade | Leitura passiva de `x-quota-snapshot-premium_models`/`-premium_interactions`/`-chat` e `x-usage-ratelimit-session`/`-weekly` (query-string `ent`, `ov`, `ovPerm`, `rem`, `rst`) em toda resposta; daria % restante e reset sem chamada extra. | backend-dev | — | resolvida em #669 (`quota/quota-header-reader.ts`) |
| G12 | oportunidade | Identificação de novo defasada: oficial `vscode/1.150.0`, `copilot-chat/0.78.0` (2026-12-09), `X-GitHub-Api-Version: 2026-01-09` (HTTP); o Thinker envia 1.144.0/0.72.0 e `2025-05-01`. `copilot-responses` e a descoberta de `/models` não enviam `User-Agent`, `OpenAI-Intent` nem `X-GitHub-Api-Version`. Rejeição de pares antigos não confirmada. Arquivos: `subscription-clients.ts:107-110`, `provider-endpoints.ts:685-697`, `provider-model-fetcher.service.ts:1695-1705`. | providers | [#725](https://github.com/patrickbrandao/thinker/issues/725) | aberta |
| G13 | degradação | Rotas de decisões `/v1/systemone` e `/v1/decisions` em `api.githubcopilot.com` e a regra fixa `gpt-6-luna` → `/v1/decisions` não têm fonte primária (cliente oficial 0.78.0 e docs não as citam; GPT-6 Luna é modelo de chat). Cabeçalhos dessa entrada sem `Copilot-Integration-Id`. Mudança: usar só o que `/models` anunciar, tirar a regra por nome e alinhar cabeçalhos ao chat; confirmar com captura de `/models`. Arquivos: `provider-endpoints.ts:1036-1055`, `provider-model-fetcher.service.ts:1062-1076`. | providers | [#726](https://github.com/patrickbrandao/thinker/issues/726) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (Copilot Chat 0.72.0 em VS Code 1.144.0, CLI v1.0.105). Lacunas G1 a G7.
- 2026-12-07: revisão completa e rodada de cotas. Fontes: `microsoft/vscode` 1.149.0 (`extensions/copilot` 0.77.0, commit `fd90a6d`), bundle e runtime nativo do `@github/copilot` 1.0.122 extraídos do pacote `@github/copilot-linux-x64`, docs de planos, modelos, tarifas, multiplicadores legados e SDK, changelogs até 2026-12-04. Sondas sem credencial em `api.github.com/copilot_internal/user` e `api.githubcopilot.com/chat/completions`. Novos: seção "Cotas, créditos e saldo", `### Formato na rede` (doc+sonda), mapa de fontes `copilot`, modelos aposentados em novembro e dezembro, tabela de multiplicadores legados. G1 a G3 confirmadas resolvidas; novas G8 a G12.
- 2026-12-09: revisão de rotina. VS Code 1.150.0 (`extensions/copilot` 0.78.0, commit `c1c08d4`): rede, erros, cota e stream idênticos a 0.77.0; `copilot_internal/user` ganhou `restricted_telemetry` e falha tolerada. CLI 1.0.123 sem mudança de backend. Planos, modelos e multiplicadores sem mudança. Changelog: tokens expiráveis para novos apps a partir de 2027-01-05 (não afeta o Thinker). G6, G8, G10, G11 resolvidas (#668-#671); G12 com issue #725; nova G13 (#726).
