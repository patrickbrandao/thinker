---
nome: command-code
origem: https://www.npmjs.com/package/command-code
versao: 1.95.0
commit: n/a (pacote npm fechado, `license: UNLICENSED`; tarball sha1 b19e67e41fddd8ade516b6d1f9525cda4413c36a)
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/command-code
---

# Mapa do código-fonte: Command Code CLI

Mantido pelo agente `sub-commandcode` ([dossiê](../assinatura/sub-commandcode.md)). CLI oficial `cmd`/`cmdc`/`command-code`, publicado só como bundle minificado no npm (sem repositório público com código). Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker/tmp/fontes/command-code
npm view command-code version
rm -rf package command-code-*.tgz
npm pack command-code@<versão> --silent && tar xzf command-code-<versão>.tgz
```

O bundle `dist/cli.mjs` tem ~3,8 MB em 15 linhas: use as âncoras abaixo com `grep -o '.\{200\}<âncora>.\{600\}' package/dist/cli.mjs`. Os nomes de função sobrevivem à minificação via `__name(...)`; prefira `function <nome>(` como âncora.

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `package/dist/index.mjs` | shim do binário (`cmd`, `cmdc`, `command-code`, `commandcode`) |
| `package/dist/cli.mjs` | todo o CLI (UI Ink, cliente HTTP, auth, uso, erros, telemetria OTLP) |
| `package/dist/bundled/` | skills embutidas (`command-code-knowledge/live-models.ts` lista modelos) |
| `package/vsix/commandcode-vscode.vsix` | extensão VS Code empacotada |
| `package/CHANGELOG.md` | changelog completo por versão |

## Onde fica

| Assunto | Âncora em `dist/cli.mjs` (1.95.0) |
|---|---|
| Base da API por ambiente (`prod` = `https://api.commandcode.ai`, env `COMMANDCODE_API_URL`) | `qn={prod:"https://api.commandcode.ai"`, `function getApiBaseUrl(` |
| Tabela de rotas internas (`/v1/generate`, `/v1/whoami`, `/v1/billing/*`, `/v1/usage/summary`...) | `ur={GENERATE:"/v1/generate"` |
| Login por navegador (servidor local `/callback`, chave gravada em `~/.commandcode/auth.json`) | `"/callback"!==a.pathname`, `function loginAction(`, `createAuthFileCredentialStore` |
| Validação da chave (GET `/v1/whoami` com Bearer; 401 = chave inválida) | `function validateCommandApiKey(` |
| Prefixo de chave de usuário (`user_`) vs. org | `n?.startsWith("user_")` em `buildBillingUrlForAuthenticatedEntity` |
| Cabeçalhos da inferência própria (`User-Agent: cli`, `x-command-code-version`, `x-cli-environment`, `x-session-id`, `x-project-slug`, `x-taste-learning`, `x-cmd-zdr`) | `Hb={OAUTH_TOKEN:"x-oauth-token"`, `function buildCommandAuthHeaders(`, `function buildCommandApiHeaders(` |
| Cliente HTTP e conversão de erro | `function createCommandApiClient(`, `function transportErrorToApiError(` |
| Catálogo público de modelos e avisos | `provider/v1/models`, `function refreshNotices(` (`GET /provider/v1/notices` com `if-none-match`) |
| Acesso a modelo por plano (premium, mínimo de plano) | `function evaluateModelAccess(`, `function getMinimumPlanForModel(`, `Ns={"individual-go":"Go"` |
| **Leitura de uso/saldo** (`/usage`) | `function fetchUsageData(` (whoami → credits + subscriptions → summary), `function fetchUsageCredits(`, `function fetchUsageSubscription(`, `function fetchUsageSummary(`, `function fetchUsageWhoami(` (`?limits=1`) |
| Créditos mensais por `planId` (fallback local) | `Wr={"individual-go":10` |
| **Exibição ao usuário** (barra %, janelas 5 h/semanal, limites de org) | `function projectUsageView(`, `function WindowLimitMeter(`, `function OrgLimitMeter(`, `function formatOrgSpendLimitDetail(` |
| Aviso de crédito baixo (50/75/90 %) | `function shouldNudgeExtraUsage(`, `function hasCreditWarningPlan(` |
| **Erro de janela (429 / `RATE_LIMITED`, `error.rateLimit{window,reset,model}`)** | `function parseWindowLimitError(`, `function resolveWindowLabel(`, `function extractResetAtMs(` |
| Classificação de erros de crédito (`Insufficient credits`, `PREMIUM_CREDITS_EXHAUSTED:`, `MODEL_NOT_IN_PLAN:`, `USAGE_EXCEEDED`, `RENEWAL_PENDING`) | `function formatRunError(`, `function parseSpendCapError(`, `Jb={INSUFFICIENT_CREDITS:`, `function isInsufficientCreditsRequestError(` |
| Retries (429/430 com `retry-after`, backoff exponencial) | `function parseRetryAfterMs(`, `429!==r.status&&430!==r.status` |
| Telemetria (OTLP `/v1/telemetry/traces`, `x-cmd-telemetry-identity`) | `function createClientTracesExporter(`, `"/v1/telemetry/traces"` |
