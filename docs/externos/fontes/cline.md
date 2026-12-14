---
nome: cline
origem: https://github.com/cline/cline
versao: v4.1.28 (extensão VS Code; mesmo commit traz cli-v3.0.76 e sdk v0.2.2)
commit: cbc7d1419a74464c622117a740fdfe87a5e0a7b2
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/cline
---

# Mapa de fontes: Cline

Mantido por `sub-cline-pass`. `harness-cline` e outros agentes só leem. As fontes são TypeScript legível (não minificado), então as referências são `arquivo:linha` na tag acima.

## Como atualizar

```bash
gh api repos/cline/cline/releases --jq '.[0:8][] | "\(.tag_name) \(.published_at)"'
rm -rf tmp/fontes/cline
git clone --depth 1 --branch <tag vX.Y.Z> https://github.com/cline/cline tmp/fontes/cline
git -C tmp/fontes/cline log -1 --format='%H %cs'
```

Nunca instale dependências nem rode código dessa pasta.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `sdk/packages/llms` | provedores, cabeçalhos, erros, catálogo gerado (`catalog.generated.ts`) |
| `sdk/packages/core` | auth (WorkOS/Cline), conta (saldo, plano, uso), catálogo da nuvem, telemetria |
| `sdk/packages/shared` | ambientes (`api.cline.bot`, `app.cline.bot`), tipos compartilhados |
| `apps/cli` | CLI `cline` (TUI), mensagens de erro do ClinePass, exibição de créditos |
| `apps/vscode` | extensão VS Code e webview (conta, créditos, tradução de erros) |
| `docs` | fonte de docs.cline.bot (`api/`, `getting-started/clinepass.mdx`, `enterprise-solutions/api-reference.mdx`) |

## Onde fica

| Assunto | Local |
|---|---|
| Ambiente e URLs base (`https://api.cline.bot`) | `sdk/packages/shared/src/runtime/cline-environment.ts:20` |
| Login (authorize, token, refresh, device code WorkOS, portas 48801+) | `sdk/packages/core/src/auth/cline.ts:27-44`; folga de renovação `:44` e `:802` |
| Prefixo `workos:` do token de conta | `sdk/packages/core/src/auth/provider-auth-registry.ts:17`; `apps/vscode/src/sdk/account-service.ts:71` |
| Especificação dos provedores `cline` e `cline-pass` (base `/api/v1`, `responseEnvelope`, `usageCostDisplay: "subscription"`) | `sdk/packages/llms/src/providers/builtins.ts:680-776` |
| Cabeçalhos de inferência (`User-Agent: Cline/<v>`, `HTTP-Referer`, `X-Title`, `X-Task-ID`) | `sdk/packages/llms/src/providers/request-headers.ts:46-100` |
| Cabeçalhos `X-CLIENT-*`, `X-PLATFORM*` | `sdk/packages/llms/src/providers/cline-client-headers.ts:17-25` |
| Listagem de modelos (feed `recommended-models`, catálogo `ai/cline/models`) | `sdk/packages/core/src/services/llms/cline-recommended-models.ts:271`; `sdk/packages/core/src/cloud/models.ts:37-90` |
| Lista embutida de modelos ClinePass | `grep -n '"cline-pass/' sdk/packages/llms/src/catalog/catalog.generated.ts` |
| Saldo, uso, pagamentos, plano (endpoints de conta) | `sdk/packages/core/src/account/cline-account-service.ts:94-207`; tipos em `sdk/packages/core/src/account/types.ts:33-112` |
| Envelope `{success,data,error}` das rotas de conta | `sdk/packages/core/src/account/cline-account-service.ts:18-30` e `:336-344` |
| Token aceito pelas rotas de conta (OAuth ou chave de API salva) | `apps/cli/src/tui/cline-account.ts:85-128` |
| Exibição de créditos (unidade: micro-USD, divide por 1.000.000) | CLI `apps/cli/src/utils/output.ts:230-235` e `apps/cli/src/tui/cline-account.ts:41`; VS Code `apps/vscode/src/core/controller/account/getUserCredits.ts:31` + `apps/vscode/webview-ui/src/utils/format.ts:39` |
| Erros do ClinePass (sem assinatura, conta de organização, limite do plano, limite free, modelo inexistente) | `sdk/packages/llms/src/providers/errors.ts:3-164`; disparo em `builtins.ts:709-738` |
| Mensagens ao usuário sobre esses erros | `apps/cli/src/utils/cline-pass-errors.ts:32-216` |
| 402 `insufficient_credits` e 429 `SPEND_LIMIT_EXCEEDED` (formato) | `apps/vscode/src/sdk/message-translator.ts:2790-2870`; fixture `apps/vscode/src/test/e2e/fixtures/server/index.ts:459-485` |
| Retries (status reintentáveis, `retry-after`) | `sdk/packages/llms/src/providers/error-classification.ts:311-321` e `:425`; `sdk/packages/llms/src/providers/ai-sdk.ts:1009-1015` e `:2322` |
| Custo exibido zero no ClinePass | `sdk/packages/llms/src/providers/billing.ts:11`; `apps/cli/src/tui/components/status-bar.tsx:60-73` |
| Telemetria e feature flags | `sdk/packages/core/src/services/telemetry/TelemetryService.ts`; `sdk/packages/core/src/services/feature-flags/posthog.ts` |
| Changelog (mudanças de modelos do ClinePass) | `apps/cli/CHANGELOG.md` (`grep -n ClinePass`) |

Leitura de cota das janelas do ClinePass (5 h, semanal, mensal): não existe no cliente; a CLI e a extensão só mostram o saldo de créditos e mandam o usuário ao painel web.
