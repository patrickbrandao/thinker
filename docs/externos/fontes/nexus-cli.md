---
nome: nexus-cli
origem: https://github.com/fw-ai-external/nexus-cli
versao: v0.12.7
commit: 34da9c28f91e0911cc0b710ccbe8297b1de95f8f
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/nexus-cli
---

# Mapa de fontes: Nexus CLI (Fireworks AI)

Mantido por `api-fireworks`. CLI oficial da Fireworks (Apache-2.0, Node >= 22, pacote `@nexus/cli`) que conecta harnesses (Claude Code, Codex, OpenCode, Pi, Hermes, Cursor, VS Code, Copilot...) aos modelos Fireworks e mostra uso do plano Nexus na status line do Claude Code. Não é um agente de inferência próprio; é a melhor fonte de endpoints não documentados da API de gestão (`api.fireworks.ai/v1/...`). JavaScript legível (`.mjs`), referências `arquivo:linha` na tag acima, relativas a `packages/setup-cli/`.

## Como atualizar

```bash
gh api repos/fw-ai-external/nexus-cli/releases --jq '.[0:5][] | "\(.tag_name) \(.published_at)"'
rm -rf tmp/fontes/nexus-cli
git clone --depth 1 --branch <tag vX.Y.Z> https://github.com/fw-ai-external/nexus-cli tmp/fontes/nexus-cli
git -C tmp/fontes/nexus-cli log -1 --format='%H %cs'
```

Nunca instale dependências nem rode código dessa pasta (o `package.json` tem `postinstall`).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `bin/` | entradas: `nexus.mjs`, status line e hooks do Claude (`claude-statusline.mjs`, `claude-credit-refresh.mjs`, `claude-rate-hook.mjs`), `codex-rate-hook.mjs` |
| `lib/fireworks/` | catálogo serverless, ids de modelo/router, preços SKU, plano Nexus, uso do plano e estado da conta, residência US |
| `lib/auth/` | login pelo app web (PKCE, código colado), SSO |
| `lib/keys/` | verificação da chave, emissão de chave, armazenamento (keychain/arquivo) |
| `lib/harnesses/<h>/` | configuração de cada harness (URLs base, env, modelos), relatórios de uso locais |
| `lib/telemetry/` | cabeçalhos de atribuição enviados pelos harnesses |
| `lib/pricing/` | cache de preços de lista (models.dev) |

## Onde fica

| Assunto | Local |
|---|---|
| URLs base: gestão `https://api.fireworks.ai`, inferência `https://api.fireworks.ai/inference` (`/v1` para OpenAI) | `lib/fireworks/models.mjs:32`; `lib/fireworks/model-id.mjs:22-24` |
| Região US (`https://us.api.fireworks.ai`) e reescrita de URL | `lib/fireworks/residency-regions.mjs:4-6`; `lib/fireworks/residency.mjs:260`; política da conta `GET /v1/accounts/{a}/policySettings` em `:124` |
| Login: `GET {app.fireworks.ai}/nexus/cli/authorize` (PKCE S256, loopback ou código colado) e `POST {web}/api/v2/nexus/cli/token` → `api_key`, `parent` | `lib/auth/web-authorize.mjs:26-60`, `:71`, `:110`, `:367` (troca), `:410` (refresh), `:847` |
| Emissão de chave por gRPC-web (`https://gateway.fireworks.ai/web/gateway.Gateway`) | `lib/keys/mint-api-key.mjs:21`, `:85-185` |
| Identidade da chave: `GET /verifyApiKey` → cabeçalhos `x-fireworks-account-id`, `x-fireworks-developer-email` (não documentado) | `lib/keys/verify-api-key.mjs:17-62` |
| Usuário da chave: `GET /v1/accounts/{a}/users?filter=email="..."` | `lib/fireworks/user-settings.mjs:92-184` |
| Catálogo serverless: `GET /v1/serverless/models` (não documentado; linhas por modo, `usage_identifier`, `aliases`, `kind: router`) | `lib/fireworks/models.mjs:160-175` (fetch com retry), `:472-520` (parse), `:975-990` (paginação) |
| Preços SKU (`LLM input tokens (uncached)`, `(cached)`, `LLM output tokens`; Money `units`+`nanos`) | `lib/fireworks/models.mjs:210-255` |
| Routers (`accounts/fireworks/routers/...`, `-us`, `-latest`, `auto`) | `lib/fireworks/models.mjs:377-395`, `:565`, `:645-664` |
| Teste de servibilidade de modelo (`POST /inference/v1/messages`) | `lib/fireworks/model-servability.mjs:24-70` |
| **Plano Nexus**: `GET /v1/accounts/{a}/nexusPlans` → `nexusPlans[]{tier, state}` (não documentado) | `lib/fireworks/account-plan.mjs:90-129` |
| **Uso do plano**: `GET /v1/accounts/{a}/users/{u}/nexusPlanUsage` → `monthly.usedPercent`, `rollingWindow.usedPercent`, `overageStatus` (não documentado) | `lib/fireworks/credit-standing.mjs:922-1010`; parse `:360-371` |
| **Estado da conta**: `GET /v1/accounts/{a}` → `suspendState`, `organization` (carteira própria ou da org) | `lib/fireworks/credit-standing.mjs:943`, parse `:381-394`; regra de "créditos em uso/esgotados" `:175-215` |
| Frequência: 60 s com plano, 5 min sem, timeout 5 s (3 s no CLI), lock de 60 s | `lib/fireworks/credit-standing.mjs:44-56` |
| Exibição: status line do Claude Code, `nexus status --json`, `nexus claude usage` | `lib/harnesses/claude/statusline.mjs:559-625`; `lib/cli/commands/status.mjs:143`; `lib/harnesses/claude/index.mjs:1213`; texto `lib/fireworks/credit-standing.mjs:221-245` |
| Chamadas servidas por sessão: `GET /inference/v1/nexus/sessions/{id}/calls` (não documentado) | `lib/harnesses/codex/usage/served-models.mjs:24-40`, `:143` |
| 429 e `Retry-After` (segundos ou data HTTP, com teto) | `lib/harnesses/codex/usage/served-models.mjs:42-66`, `:143-144`; "recusa definitiva" = 4xx exceto 408/429 em `lib/fireworks/gateway-fetch.mjs:14-21` |
| Erros do login (`account_suspended` 403, `key_limit_reached` 403, `slow_down` 429) | `lib/auth/web-authorize.mjs:56`, `:192`, `:315-320` |
| Telemetria/atribuição: `X-Title` (nome do harness), `HTTP-Referer: nexus/v<versão>`, nomes gerenciados `x-firerouter-harness`, `fireworks-use-case` | `lib/telemetry/request-headers.mjs:7-55` |
| Config do Claude Code (`ANTHROPIC_BASE_URL`, tool search) | `lib/harnesses/claude/core.mjs:83`, `:160`, `:274-316` |
