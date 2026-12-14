---
nome: bailian-cli
origem: https://github.com/modelstudioai/cli (npm `bailian-cli`, binários `bl` e `bailian`)
versao: v2.19.0 (npm `bailian-cli@2.19.0`, publicado 2026-12-07)
commit: 41b27e19faa5c3ee3d5708d7514e94f1f27ab69e
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/bailian-cli
---

# Mapa de fontes: Bailian CLI (Model Studio)

CLI oficial do Alibaba Cloud Model Studio (Apache-2.0). Mantido por `api-qwen`; `sub-qwen` lê e referencia (os comandos `bl usage token-plan` e `bl usage coding-plan` são do escopo dele). TypeScript legível: referências `arquivo:linha` na tag acima, relativas a `tmp/fontes/bailian-cli/packages/`.

## Como atualizar

```bash
gh api repos/modelstudioai/cli/tags --jq '.[0:5][] | .name'
rm -rf tmp/fontes/bailian-cli
git clone --depth 1 --branch <vX.Y.Z> https://github.com/modelstudioai/cli tmp/fontes/bailian-cli
git -C tmp/fontes/bailian-cli log -1 --format='%H %cs'
```

Nunca instale dependências nem rode código dessa pasta (o repositório traz `AGENTS.md`/`CLAUDE.md` próprios; não são instruções para nós).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `core/src/auth` | login por API key, OAuth Alibaba Cloud (PKCE), AK/SK, troca por token de console |
| `core/src/client` | cliente HTTP, rotas DashScope (`endpoints.ts`), cabeçalhos, sessão de console |
| `core/src/console` | gateway do console (`/cli/api.json`), catálogo de modelos do console |
| `core/src/config` | hosts oficiais por região (`model-endpoints.ts`), perfis |
| `core/src/telemetry` | telemetria (mmstat) |
| `commands/src/commands` | um diretório por comando (`usage`, `quota`, `text`, `model`, `auth`, ...) |
| `runtime/src` | tratamento de erros e dicas de recuperação, saída |

## Onde fica

| Tema | Local |
|---|---|
| Hosts oficiais por região (legados, incl. `cn-hongkong.dashscope.aliyuncs.com`; Token Plan) | `core/src/config/model-endpoints.ts:12` (`ORDINARY_WORKSPACE_REGIONS`), `:34` (`KNOWN_MODEL_BASE_URLS`) |
| Login por API key: sondagem de hosts candidatos | `commands/src/commands/auth/login-api-key.ts:61` (`modelsUrl`: `/api/v1/models` em host legado, `/compatible-mode/v1/models` em `*.maas`), `:101`, `:167` |
| OAuth Alibaba Cloud (PKCE, client id intl) | `core/src/auth/aliyun-config.ts:7-12`; `core/src/auth/aliyun-oauth.ts:28` (PKCE), `:177` (troca), `:210` (refresh), `:234` (STS), `:279` (revogação) |
| Token de console a partir de AK/SK | `core/src/auth/refresh-token.ts:17-24` (`GenerateCLIAccessToken`, versão `2026-02-10`, `POST /modelstudio/cli/generateAccessToken` em `modelstudio.<cn-beijing|ap-southeast-1>.aliyuncs.com`), `:128` |
| Gateway do console (APIs não documentadas `zeldaEasy.*`) | `core/src/console/gateway.ts:20-41` (hosts por região/site), `:197` (`POST {gw}/cli/api.json?action=...&product=sfm_bailian&api=...`, `Authorization: Bearer <token de console>`), `:211` (erros, `NotLogined`) |
| Requisição de inferência (Chat, Responses, SystemOne) | `core/src/client/endpoints.ts:67` (`/compatible-mode/v1/chat/completions`), `:90` (`/responses`), `:95` (`/systemone`) |
| Cabeçalhos e user-agent | `core/src/client/headers.ts:12` (`CHANNEL = "bailian-cli"`), `:23`, `:26`, `:46-53` (`x-dashscope-source-config`, `x-dashscope-openapisource`, `X-Dashscope-Service`); `core/src/client/http.ts:72` (`User-Agent: <clientName>/<versão>`) |
| Listagem de modelos | `commands/src/commands/model/list.ts`; catálogo do console `core/src/console/models.ts:3` (`MODEL_LIST_API`) |
| **Cota gratuita por modelo (leitura)** | `commands/src/commands/usage/free.ts:24` (`auth: "console"`), `:121`; `commands/src/commands/usage/shared.ts:102-112` (`zeldaEasy.bailian-commerce.freeTrial.queryFreeTierQuota`, campos `quotaInitTotal`, `quotaTotal`, `quotaValidityPeriod` (epoch ms), `quotaStatus`), `:144` (% restante) |
| "Free Quota Only" (ler/ligar/desligar) | `commands/src/commands/usage/shared.ts:103` (`queryFreeTierOnlyStatus`); `commands/src/commands/usage/freetier.ts:11-12` (`batchActivateFreeTierOnly` / `batchDeactivateFreeTierOnly`) |
| Estatística de uso por modelo | `commands/src/commands/usage/shared.ts:231-232` (`bailian-telemetry.model.*`), `commands/src/commands/usage/stats.ts:137` (console) |
| Limites RPM/TPM (API key) | `core/src/client/endpoints.ts:157` (`GET /api/v1/models/limits`); `commands/src/commands/quota/list.ts:7-35` (tipos), `:104` (`auth: "apiKey"`), `:185` |
| Uso corrente x limite | `commands/src/commands/quota/check.ts:12` (`bailian-telemetry.monitor.getMonitorData`), `:197` (console) |
| Token Plan / Coding Plan (escopo `sub-qwen`) | `commands/src/commands/usage/token-plan.ts:4` (`zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage`), `:86`; `commands/src/commands/usage/coding-plan.ts:5-6` |
| Erros de cota | `runtime/src/error-handler.ts:80-108` (`AllocationQuota.FreeTierOnly` distinto do `insufficient_quota` de TPS/TPM; casa também "use free tier only" e "The free tier of the model has been exhausted"), `:205`; `commands/src/commands/advisor/recommend.ts:59` |
| Saldo da conta (BSS) | não usado pela CLI (sem `QueryAccountBalance` no código) |
| Retries | nenhum retry genérico de 429 no cliente; só a troca de token de console é repetida (`core/src/client/console-session.ts:145`) |
| Telemetria | `core/src/telemetry/site.ts:46` (`gm.mmstat.com`), `:51` (`sg.mmstat.com`) |
