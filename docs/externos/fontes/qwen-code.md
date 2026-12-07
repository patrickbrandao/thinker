---
nome: qwen-code
origem: https://github.com/QwenLM/qwen-code
versao: v0.29.6
commit: ada0d5da8ef283a62dc403b99ef5d7cbebd47ad5
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/qwen-code
---

# Mapa do código-fonte: Qwen Code

Mantido pelo agente `sub-qwen` ([dossiê](../assinatura/sub-qwen.md)). Cliente oficial da Qwen (CLI, extensão VS Code, desktop), TypeScript, licença Apache-2.0. Cobre o Token Plan (Model Studio e QwenCloud), o Coding Plan, a chave pay-as-you-go e a "Qwen Account with Subscription" (OAuth em `auth.qwen.ai`). Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/QwenLM/qwen-code/releases --jq '.[] | select(.prerelease==false) | .tag_name' | grep '^v[0-9]' | head -1
rm -rf tmp/fontes/qwen-code
git clone --depth 1 --branch <tag> https://github.com/QwenLM/qwen-code tmp/fontes/qwen-code
git -C tmp/fontes/qwen-code rev-parse HEAD
```

As tags `sdk-typescript-v*` e `desktop-v*` são de outros artefatos; use a `v<semver>` do CLI. Depois revalide as linhas abaixo com `grep -n` (as âncoras entre crases são pesquisáveis).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `packages/core/src/providers/presets/` | um arquivo por produto: `alibaba-token-plan.ts`, `qwencloud-token-plan.ts`, `alibaba-coding-plan.ts`, `*-standard.ts` (URLs, modelos, janela de contexto, raciocínio, validação de chave) |
| `packages/core/src/providers/` | `model-discovery.ts` (`GET <base>/models`), `install.ts`, `types.ts` |
| `packages/core/src/core/openaiContentGenerator/` | Chat Completions: `provider/default.ts` (User-Agent), `provider/dashscope.ts` (cabeçalhos `X-DashScope-*`, `cache_control`), `provider/dashscope-detection.ts`, `converter.ts` (usage, `reasoning_content`) |
| `packages/core/src/core/openaiResponsesContentGenerator/` | Responses API (`/v1/responses`) |
| `packages/core/src/core/dashscope-source-config.ts` | cabeçalho de atribuição `X-DashScope-Source-Config` |
| `packages/core/src/qwen/` | "Qwen Account with Subscription": OAuth device code, sessão, catálogo `/models` e `/models/scenes`, erros |
| `packages/core/src/utils/` | `retry.ts`, `retryErrorClassification.ts`, `rateLimit.ts`, `quotaErrorDetection.ts`, `subscription-quota.ts` |
| `packages/core/src/telemetry/` | OpenTelemetry e `qwen-logger` (RUM Aliyun) |
| `packages/vscode-ide-companion/src/services/` | `subscriptionPlanDefinitions.ts` (planos na extensão) |
| `docs/users/configuration/auth.md` | doc de autenticação por produto |

## Onde fica

| Assunto | Local (v0.29.6) |
|---|---|
| URLs do Token Plan Model Studio (Pequim, Singapura) e modelos com contexto e raciocínio | `packages/core/src/providers/presets/alibaba-token-plan.ts:15-19`, lista `TOKEN_PLAN_MODELS` a partir da `:21` |
| URLs do Token Plan QwenCloud / 千问AI, filtro `kimi-k3`, validação `sk-sp-` | `packages/core/src/providers/presets/qwencloud-token-plan.ts:17-21`, `:35-37`, `:73` |
| OAuth da "Qwen Account with Subscription": device code, `client_id` `qwen-code-cli`, escopo `model:invoke profile:read` | `packages/core/src/qwen/oauth-config.ts:7-25`; `packages/core/src/qwen/subscription-oauth-client.ts:177` (`requestDeviceAuthorization`) |
| Refresh e revogação de token (subscription) | `subscription-oauth-client.ts:265` (`refreshToken`), `:276` (`revokeToken`), `:288` (`getUserInfo`, devolve `member_type`); `packages/core/src/qwen/subscription-session.ts:339` (`refresh`), `:375` (`getAccessToken`, renova 30 s antes) |
| Requisição de inferência Chat: User-Agent | `packages/core/src/core/openaiContentGenerator/provider/default.ts:106-111` (`QwenCode/<versão> (<plataforma>; <arch>)`) |
| Cabeçalhos DashScope (`X-DashScope-CacheControl`, `-UserAgent`, `-AuthType`) e hosts que os recebem (`*.maas.aliyuncs.com`) | `provider/dashscope.ts:222-241`; `provider/dashscope-detection.ts:45`, `:77` |
| Marcador `cache_control` (TTL `1h` só em `qwen4*`) | `provider/dashscope.ts:787` (`resolveCacheControl`) |
| Atribuição `X-DashScope-Source-Config` (só QwenCloud/千问AI, não aliyuncs) | `packages/core/src/core/dashscope-source-config.ts:37` (`buildDashScopeSourceConfig`) |
| Requisição Responses: URL `<base sem /v1>/v1/responses` | `packages/core/src/core/openaiResponsesContentGenerator/responses-pipeline.ts:728` |
| Inferência da subscription (`api.qwen.ai/compatible-mode/v1/chat/completions`, imagem em `/api/v1/services/aigc/multimodal-generation/generation`) | `packages/core/src/qwen/subscription-request.ts`, `subscription-content-generator.ts` |
| Listagem de modelos (Token Plan) | `packages/core/src/providers/model-discovery.ts:120` (`modelsUrl`) |
| Listagem de modelos (subscription: `/models`, `/models/scenes`) | `packages/core/src/qwen/subscription-session.ts:421`, `:477`, `:540` |
| Leitura de cota (subscription): 402 `insufficient_quota` com `quota.member_type` e `quota.reset_at` | `packages/core/src/utils/subscription-quota.ts:37` (`subscriptionQuotaDisplay`), `:69` (texto "weekly credits") |
| Leitura de cota (Token Plan): nenhuma; só o texto do 429 | `packages/core/src/utils/quotaErrorDetection.ts:169` (`isQuotaExhaustedError`: `quota` + `exhausted` + `reset at`) |
| Tratamento de 429/cota: fast-fail de cota com reset, `Throttling.AllocationQuota` como fail-fast | `packages/core/src/utils/retry.ts:391`, `:414`; `packages/core/src/utils/retryErrorClassification.ts:519`, `:548` |
| Retries e `Retry-After` | `packages/core/src/utils/retry.ts:260` (`retryWithBackoff`); `packages/core/src/utils/rateLimit.ts:61`, `:163`; `packages/core/src/utils/retryPolicy.ts` |
| Erros HTTP da subscription (`x-request-id`, `x-gateway-request-id`) | `packages/core/src/qwen/subscription-errors.ts:35`, `:46` |
| Uso de ferramentas Harness (`usage.x_tools`) | `packages/core/src/tools/web-search-dashscope.ts:100` |
| Telemetria | `packages/core/src/telemetry/qwen-logger/qwen-logger.ts:82` (host RUM `gb4w8c3ygj-default-sea.rum.aliyuncs.com`); OTLP padrão `localhost:4317` em `telemetry/index.ts:13` |
