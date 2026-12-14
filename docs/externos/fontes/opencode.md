---
nome: opencode
origem: https://github.com/anomalyco/opencode
versao: v2.4.5
commit: 891bb1ba27226896e237752663fa4d9e5067ed1d
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/opencode
---

# Mapa de fontes: OpenCode (cliente oficial)

Dono: `sub-opencode`. Leitores: `sub-opencode-go`, `api-opencode`, `harness-opencode`. Só leitura: nunca executar nada daqui nem instalar dependências.

## Como atualizar

```bash
rm -rf tmp/fontes/opencode
git clone --depth 1 --branch <tag> https://github.com/anomalyco/opencode tmp/fontes/opencode
git -C tmp/fontes/opencode rev-parse HEAD   # grave em `commit`
```

Tags: `gh api repos/anomalyco/opencode/releases --jq '.[0:5][].tag_name'`. Atenção: a API marca como "latest" a linha antiga `v1.x`; a série atual é `v2.x`.

## O que não está no repositório

- **Backend do Console e do Zen** (saldo, billing, orçamentos, `/inference/*`): saiu do monorepo em out/2026. #54563 (`83f2b6f67a`, 2026-10-11) transformou as rotas Zen em proxy fino para um serviço privado ("new inference"); #54585 (`b9ca4d21b4`, 2026-10-12) removeu o banco; #57434 e #62388 (2026-11-06) removeram o resto de `packages/console`. O último código público com a lógica de saldo e limites é `packages/console/app/src/routes/zen/util/handler.ts` em `83f2b6f67a^` (legado; o servidor atual pode divergir).
- `services/legacy`: só o compartilhamento de sessões aposentado e a troca de token da GitHub Action V1.

## Estrutura (só o que interessa ao Thinker)

| Pasta | Conteúdo |
|---|---|
| `packages/core/src/plugin/provider/` | Plugins de provedor; `opencode.ts` é o login do Console, catálogo, config remota e SSO |
| `packages/core/src/` | `console-access.ts` (cabeçalhos do Console), `usage-limits.ts` (orçamentos e medidor Go), `credential*.ts`, `integration.ts`, `model-retry.ts`, `websearch.ts` |
| `packages/core/src/session/` | `model-request.ts` (cabeçalhos de inferência), `to-session-error.ts` (erros de cota tipados) |
| `packages/ai/src/` | `provider-error.ts` (classificação de erros), `route/executor.ts` (`retry-after`, `x-ratelimit-*`) |
| `packages/schema/src/usage-limits.ts` | Esquema `UsageLimits` (orçamento, medidor Go) |
| `packages/tui/src/`, `packages/app/src/` | Exibição de limites (`/usage`, barra lateral, bandeja Go) |
| `services/site/src/docs/content/console/` | Docs oficiais do Console (billing, budgets, go, api/*) que geram opencode.ai/docs |

## Onde fica

| Tema | Arquivo:linha |
|---|---|
| Login device code (`/auth/device/code`, `client_id` `opencode-cli`, `supports_org_scope`) | `packages/core/src/plugin/provider/opencode.ts:120-145` |
| Polling do token (`authorization_pending`, `slow_down` +5 s) e `/api/user` + `/api/orgs` | `packages/core/src/plugin/provider/opencode.ts:795-857` |
| Refresh rotativo e `invalid_grant` -> `SignedOutError` | `packages/core/src/plugin/provider/opencode.ts:146-180`, `:97-102` |
| Margem de refresh (5 min) | `packages/core/src/credential.ts:33-34` |
| Armazenamento (tabela SQLite `credential`) | `packages/core/src/credential/sql.ts:5` |
| User-Agent nas chamadas ao Console | `packages/core/src/plugin/provider/opencode.ts:197-199`; formato em `packages/core/src/app.ts:22-24` |
| Cabeçalhos do Console (`Bearer`, `x-org-id`), servidor padrão e reescrita do host antigo | `packages/core/src/console-access.ts:7-24` |
| Config remota `/api/v2/config` (404, 401 `Unauthorized`, 403 `SsoRequired`) | `packages/core/src/plugin/provider/opencode.ts:590-622` |
| Cadência da config (5 min + 0-1 min de jitter, desde v2.4.3) | `packages/core/src/plugin/provider/opencode.ts:38-39`, `:566-583` |
| Reverificação após 401/403 de inferência (máx. 1 por 30 s) | `packages/core/src/plugin/provider/opencode.ts:538-559` |
| Chave `public` sem credencial; `OPENCODE_API_KEY` | `packages/core/src/plugin/provider/opencode.ts:481-495` |
| Requisição de inferência (UA, `x-opencode-*`, `x-session-affinity`) | `packages/core/src/session/model-request.ts:320-336` |
| **Cota: orçamentos** `GET {console}/api/policies/current-budgets` | `packages/core/src/usage-limits.ts:75-146` |
| **Cota: medidor Go** `GET {origin}/zen/go/v1/usage` (`x-opencode-org-id`) | `packages/core/src/usage-limits.ts:98-103`, `:148-188` |
| Montagem do `UsageLimits.Info` (workspace, `usageURL`, timeout 15 s) | `packages/core/src/usage-limits.ts:35-63`; esquema `packages/schema/src/usage-limits.ts:12-76` |
| Rota local que expõe os limites ao app/TUI | `packages/server/src/handlers/usage.ts`; `packages/protocol/src/groups/usage.ts:10-12` (`GET /api/experimental/usage/limits`) |
| Quando o cliente relê os limites (sem timer: login, troca de credencial, recusa de orçamento) | `packages/client/src/solid/data.ts:1211-1217`, `:1505-1512`, `:1665-1671` |
| Exibição: `/usage`, barra lateral, bandeja Go | `packages/tui/src/component/usage.tsx:70-125`; `packages/tui/src/feature-plugins/sidebar/limit.tsx`; `packages/app/src/session/composer/go-limit-tray.tsx` |
| Erros de cota do Zen (`QUOTA_CODES`, 402 = cota) | `packages/ai/src/provider-error.ts:80-89`, `:240-260` |
| Mensagens por tipo (`FreeUsageLimitError`, `BudgetLimitError` com `coverage`, `GoUsageLimitError` com `limitName`) | `packages/core/src/session/to-session-error.ts:37-60`, `:117-133` |
| Exemplos de corpos de erro (402 `CreditLimitExceeded`, 429 com `retry-after`) | `packages/core/test/session-error.test.ts:70-182`; `packages/ai/test/provider-error.test.ts:375-415` |
| `retry-after`/`retry-after-ms` e `x-ratelimit-*`/`anthropic-ratelimit-*` | `packages/ai/src/route/executor.ts:57-110` |
| Retries (RateLimit e ProviderInternal) | `packages/core/src/model-retry.ts:11-20`, `:105-121` |
| Websearch do Console: 402/432 = cota | `packages/core/src/websearch.ts:236-237` |
| Telemetria | não há envio de telemetria no `core`; o Console identifica a versão pelo `User-Agent` |
