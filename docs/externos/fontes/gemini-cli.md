---
nome: gemini-cli
origem: https://github.com/google-gemini/gemini-cli
versao: v0.72.1
commit: dd310c7b1f60504c2e0776a1775379747937b52d
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/gemini-cli
---

# Mapa do código-fonte: Gemini CLI

Mantido pelo agente `sub-gemini` ([dossiê](../assinatura/sub-gemini.md)). Cliente oficial do "Sign in with Google" (Gemini Code Assist), TypeScript, licença Apache-2.0. Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/google-gemini/gemini-cli/releases --jq '.[] | select(.prerelease==false) | .tag_name' | head -1
rm -rf tmp/fontes/gemini-cli
git clone --depth 1 --branch <tag> https://github.com/google-gemini/gemini-cli tmp/fontes/gemini-cli
git -C tmp/fontes/gemini-cli rev-parse HEAD
```

Depois, revalide as linhas abaixo com `grep -n` (as âncoras entre crases são pesquisáveis).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `packages/core/src/code_assist/` | cliente da API `cloudcode-pa.googleapis.com/v1internal`: OAuth, onboarding, envelope, cota, telemetria do Code Assist |
| `packages/core/src/config/` | `config.ts` (estado da sessão, cota por modelo), `models.ts` (ids e mapeamentos de modelo) |
| `packages/core/src/core/` | `contentGenerator.ts` (escolha do backend, User-Agent), `geminiChat.ts` (loop de chat), `loggingContentGenerator.ts` |
| `packages/core/src/utils/` | `googleQuotaErrors.ts` (classificação de 429/503), `retry.ts`, `httpErrors.ts` |
| `packages/core/src/billing/` | créditos Google One AI (overage) |
| `packages/core/src/fallback/` | troca de modelo quando a cota/capacidade acaba |
| `packages/core/src/telemetry/` | Clearcut e OpenTelemetry |
| `packages/cli/src/ui/` | UI Ink: `/stats`, `/model`, exibição de cota |
| `docs/resources/` | `quota-and-pricing.md`, `tos-privacy.md`, `faq.md` |

## Onde fica

| Assunto | Arquivo:linha (v0.72.1) |
|---|---|
| Client OAuth id/secret e escopos | `packages/core/src/code_assist/oauth2.ts:76` (`OAUTH_CLIENT_ID`), `:85` (`OAUTH_CLIENT_SECRET`), `:88` (`OAUTH_SCOPE`) |
| Login loopback (`/oauth2callback`, sem PKCE) | `oauth2.ts:535` (`authWithWeb`), `:543` (redirect) |
| Login por código manual (PKCE S256, `codeassist.google.com/authcode`) | `oauth2.ts:441` (`authWithUserCode`), `:443-451` |
| Refresh e persistência do token | `oauth2.ts:143` (`client.on('tokens'`), `:431` (`getOauthClient`) |
| Onboarding e detecção de tier | `code_assist/setup.ts:124` (`setupUser`, cache 30 s), `:153-312` (`_doSetupUser`), `:321` (`getOnboardTier`, fallback `legacy-tier`), `:335` (`validateLoadCodeAssistResponse`, `VALIDATION_REQUIRED`) |
| Tipos `loadCodeAssist`, tiers, `IneligibleTierReasonCode`, buckets de cota | `code_assist/types.ts:67-88`, `:93-105` (`GeminiUserTier`), `:130-142`, `:150-154` (`UserTierId`), `:250-265` (`RetrieveUserQuota*`, `BucketInfo`) |
| Fallback VPC-SC e projeto `cloudshell-gca` | `code_assist/server.ts:267-294` |
| Base URL, versão, `CODE_ASSIST_ENDPOINT` | `code_assist/server.ts:73-74`, `:537-551` |
| Requisição de inferência (envelope) | `code_assist/converter.ts:33-51` (tipos), `:129-143` (`toGenerateContentRequest`), `server.ts:93-196` (stream), `:198-239` (não stream) |
| Parser SSE do stream | `code_assist/server.ts:470-535` |
| Uso (usageMetadata) | `code_assist/converter.ts:315` (`fromGenerateContentResponseUsage`) |
| User-Agent e cabeçalhos | `packages/core/src/core/contentGenerator.ts:245-281` |
| Modelos e mapeamento para o backend | `packages/core/src/config/models.ts:59-108` (ids), `:144-164` (`getBackendModelMappings`) |
| Experimentos (`listExperiments`) | `code_assist/server.ts:353-365`, `code_assist/experiments/experiments.ts:25` |
| **Leitura de cota** (`retrieveUserQuota`) | `code_assist/server.ts:367-374`; `config/config.ts:2330-2407` (`refreshUserQuota`: normaliza `modelId`, calcula limite = `remainingAmount / remainingFraction`), `:2409-2417` (`refreshUserQuotaIfStale`, 30 s), `:1634-1636` (chamada no início da sessão) |
| Atualização após cada resposta | `core/loggingContentGenerator.ts:432-434` e `:585-587` |
| **Exibição de cota ao usuário** | `cli/src/ui/components/ModelQuotaDisplay.tsx:108-180` (agrupa por tier pro/flash/flash-lite, pega a menor `remainingFraction`, mostra % usado e "Resets:"); `cli/src/ui/commands/statsCommand.ts:73`, `modelCommand.ts:116` |
| Cota agregada (modo auto) | `config/config.ts:2075-2160` (`getPooledQuota`, `getQuotaResetTime`) |
| Créditos Google One AI | `billing/billing.ts:27` (`G1_CREDIT_TYPE`), `:33-46` (modelos elegíveis), `:115` (`getG1CreditBalance`); `server.ts:163-179` (`consumedCredits`/`remainingCredits`), `:296-313` (`loadCodeAssist` `mode: 'HEALTH_CHECK'`) |
| **Erros 429/503/cota** | `utils/googleQuotaErrors.ts:229` (`classifyGoogleError`), `:248` (404 → `ModelNotFoundError`), `:262-286` (`limit: 0` e spending cap), `:333-356` (`QuotaFailure` PerDay/PerMinute), `:366-426` (`MODEL_CAPACITY_*`, `INSUFFICIENT_G1_CREDITS_BALANCE`, `RATE_LIMIT_EXCEEDED`, `QUOTA_EXHAUSTED`), `:120` (`MAX_RETRYABLE_DELAY_SECONDS = 300`), `:125-128` (domínios cloudcode) |
| Exemplos de corpo de erro | `utils/googleQuotaErrors.test.ts:85-108` (capacidade 503), `:491-517` (`QUOTA_EXHAUSTED` com `quotaResetTimeStamp`) |
| Retries | `code_assist/server.ts:431-440` (3 tentativas em 429/499/5xx, não stream); `utils/retry.ts:284` (`retryWithBackoff`); `core/geminiChat.ts:1329` |
| Fallback de modelo | `fallback/handler.ts:26` (`handleFallback`), chamado em `core/geminiChat.ts:1312` |
| Telemetria | `code_assist/server.ts:376-413` (`recordCodeAssistMetrics`), `telemetry/clearcut-logger/clearcut-logger.ts:244` (`play.googleapis.com/log`) |
