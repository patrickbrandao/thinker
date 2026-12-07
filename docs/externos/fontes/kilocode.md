---
nome: kilocode
origem: https://github.com/Kilo-Org/kilocode
versao: v7.8.44
commit: e3dedc5ab692910962d10905a4d7a8b68727d98e
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/kilocode
---

# Mapa do código-fonte: Kilo Code (CLI, extensão VS Code, pacote `@kilocode/kilo-gateway`)

Dono: `api-kilo`. Dossiê: [api-kilo](../api/api-kilo.md). Monorepo derivado do OpenCode; o cliente do gateway fica em `packages/kilo-gateway`, o CLI/servidor em `packages/opencode` (alterações próprias marcadas `kilocode_change`), a extensão em `packages/kilo-vscode` e as docs públicas em `packages/kilo-docs/pages`.

## Como atualizar

```bash
rm -rf tmp/fontes/kilocode
git clone --depth 1 --branch <tag> https://github.com/Kilo-Org/kilocode tmp/fontes/kilocode
git -C tmp/fontes/kilocode rev-parse HEAD
```

Tags: `gh api repos/Kilo-Org/kilocode/releases --jq '.[].tag_name'` (ignorar `jetbrains/*`). Nunca rodar `bun install` nem código do repositório.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `packages/kilo-gateway/src` | cliente do gateway: constantes de URL, cabeçalhos, provider AI SDK, catálogo, perfil/saldo, tRPC do app, Kilo Pass |
| `packages/opencode/src/kilocode` | login UTS, roteamento de conta, erros Kilo, custo de sessão, uso de provedores |
| `packages/opencode/src/session` | retries (`retry.ts`) com mudanças Kilo |
| `packages/core/src/kilocode` | painel "provider usage" (Codex, MiniMax, planos via Kilo) |
| `packages/kilo-vscode` | extensão VS Code (host em `src`, UI em `webview-ui`) |
| `packages/kilo-docs/pages/gateway` | docs do gateway (API, auth, billing, streaming) |
| `packages/kilo-telemetry/src` | telemetria PostHog |

## Onde fica

| Assunto | Arquivo:linha |
|---|---|
| URLs base (API `https://api.kilo.ai`, gateway `https://ai-gateway.kilo.ai/api/v1`, env `KILO_API_URL`/`KILO_AI_GATEWAY_URL`) | `packages/kilo-gateway/src/api/constants.ts:10-37` |
| Cabeçalhos `X-KILOCODE-*`, User-Agent `opencode-kilo-provider/<versão>` | `packages/kilo-gateway/src/api/constants.ts:80-122`; `packages/kilo-gateway/src/headers.ts:45-80` |
| Login (UTS OAuth com DPoP, device authorization, refresh) e hosts por ambiente | `packages/opencode/src/kilocode/account/uts.ts:95-99` (hosts), `:280-320` (tokens), `:562-581` (POST ao issuer, DPoP, refresh) |
| Construção da requisição de inferência (Bearer, cabeçalhos, dialetos OpenRouter/Anthropic/OpenAI) | `packages/kilo-gateway/src/provider.ts:37-122` |
| Escolha do dialeto por modelo (`opencode.ai_sdk_provider`: `anthropic` -> `/messages`, `openai` -> `/responses`) | `packages/opencode/src/kilocode/provider/provider.ts:215-220`; `packages/opencode/src/kilocode/provider/uts-gateway.ts:123-130` |
| Limpeza do corpo `/responses` (`id`, `item_reference`) | `packages/kilo-gateway/src/responses.ts:31` |
| Catálogo de modelos (`GET {gateway}/models`, schema, filtro `tools`) | `packages/kilo-gateway/src/api/models.ts:55-61` (schema `opencode`), `:92`, `:241`, `:304` |
| Auto-router (`x-kilo-auto-decision`) | `packages/kilo-gateway/src/api/custom-router.ts:20` |
| Metadados de roteamento nos eventos `message_start`/`message_delta`/`response.completed` | `packages/kilo-gateway/src/gateway-metadata.ts:1-60` |
| Custo reportado (`usage.cost`, `usage.is_byok`, `cost_details.upstream_inference_cost`) | `packages/opencode/src/kilocode/session/index.ts:183-222` |
| **Saldo**: `GET {api}/api/profile/balance` -> `{balance}` (USD), cabeçalho opcional `x-kilocode-organizationid` | `packages/kilo-gateway/src/api/profile.ts:76-103` |
| **Perfil**: `GET {api}/api/profile` (401/403 = token inválido) | `packages/kilo-gateway/src/api/profile.ts:17-49` |
| **Kilo Pass**: `GET {api}/api/trpc/kiloPass.getState?batch=1&input={"0":null}` | `packages/kilo-gateway/src/api/kilo-pass.ts:17-45` |
| **Coding plans via Kilo**: tRPC `codingPlans.listSubscriptions`, `codingPlans.getUsage`, `byok.list` (GET `{api}/api/trpc/<proc>?input=`) | `packages/kilo-gateway/src/api/trpc.ts:8-66` (schemas), `:123-175` |
| Conversão de janelas de coding plan em cartões de uso | `packages/core/src/kilocode/provider-usage/cloud.ts:56-138` |
| Agregação perfil+saldo+pass no servidor local (`GET /kilo/profile`) | `packages/kilo-gateway/src/server/handlers.ts:60-70`; `packages/kilo-gateway/src/server/routes.ts:111-170` |
| **Exibição do saldo**: TUI `Balance: $x.xx`; extensão (cartão Balance com botão refresh manual) | `packages/kilo-gateway/src/tui/helpers.ts:39-40`; `packages/kilo-vscode/webview-ui/src/components/profile/ProfileView.tsx:492-522` |
| Cartões de uso de provedores na extensão | `packages/kilo-vscode/webview-ui/src/components/profile/ProviderUsageCards.tsx` |
| Formatação de janelas de cota (percent, USD, períodos) | `packages/kilo-gateway/src/provider-usage.ts:9-110` |
| Erros Kilo (`PAID_MODEL_AUTH_REQUIRED`, `PROMOTION_MODEL_LIMIT_REACHED`, `INVALID_TOKEN`) | `packages/opencode/src/kilocode/kilo-errors.ts:4-9`, `:86-101` |
| Retries (429/5xx, `retry-after`/`retry-after-ms`, `FreeUsageLimitError` não retentável) | `packages/opencode/src/session/retry.ts:34`, `:51-67`, `:86-110` |
| Mapeamento 402 -> `insufficient_balance` (auto-router customizado) | `packages/kilo-gateway/src/api/custom-router-api.ts:110` |
| Telemetria PostHog (política por organização) | `packages/kilo-telemetry/src/telemetry.ts:129-147` |
| Docs do gateway: erros, billing, rate limit, streaming | `packages/kilo-docs/pages/gateway/api-reference.md:316-360`; `usage-and-billing.md:33-122`; `streaming.md:165-185` |
