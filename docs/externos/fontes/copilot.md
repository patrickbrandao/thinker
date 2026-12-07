---
nome: copilot
origem: https://github.com/microsoft/vscode/tree/main/extensions/copilot (extensão Copilot Chat) e npm @github/copilot (Copilot CLI)
versao: vscode 1.149.0 (extensions/copilot 0.77.0); @github/copilot 1.0.122
commit: fd90a6deb021003d28f232fd2199a70348aa3d28 (vscode 1.149.0); 6b45437956f (buildMetadata do @github/copilot 1.0.122)
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/copilot
---

# Mapa do código-fonte: GitHub Copilot (extensão do VS Code e Copilot CLI)

Clientes oficiais da assinatura GitHub Copilot (dono: `sub-copilot`; o comportamento do CLI como harness é do `harness-copilot-cli`).

- **Extensão Copilot Chat**: código aberto (MIT) dentro de `microsoft/vscode`, em `extensions/copilot`. O repositório antigo `microsoft/vscode-copilot-chat` está arquivado desde 2026-05-20 (último release v0.43.0). É a referência principal: cabeçalhos, endpoints, cota e erros saem daqui.
- **Copilot CLI**: código fechado. O pacote `@github/copilot` só traz um loader; o binário vem do pacote de plataforma (`@github/copilot-linux-x64` etc.), um executável Node SEA. Dentro do blob SEA há o asset `copilot.tgz` com o bundle JS (minificado) e, em `prebuilds/<plataforma>/runtime.node`, um módulo nativo em Rust que faz a rede, o login e a leitura de cota. Para o CLI, use strings âncora.

## Como atualizar

Extensão (checkout esparso, só `extensions/copilot`):

```sh
rm -rf tmp/fontes/copilot/vscode
git clone --depth 1 --branch <versão do VS Code> --filter=blob:none --sparse \
  https://github.com/microsoft/vscode.git tmp/fontes/copilot/vscode
git -C tmp/fontes/copilot/vscode sparse-checkout set extensions/copilot
git -C tmp/fontes/copilot/vscode log -1 --format='%H %cs'
grep '"version"' tmp/fontes/copilot/vscode/extensions/copilot/package.json | head -1
```

Última versão: `gh api repos/microsoft/vscode/releases --jq '.[0].tag_name'` (sai uma por semana).

CLI (nunca execute o binário; só leia os bytes):

```sh
cd tmp/fontes/copilot && rm -rf cli && mkdir cli && cd cli
npm pack @github/copilot-linux-x64@<versão> && mkdir bin && tar xzf github-copilot-linux-x64-<versão>.tgz -C bin
```

Extração do bundle, com um script Python próprio fora da pasta baixada (`python3 -I`): no ELF `bin/package/copilot`, ache a nota `NODE_SEA_BLOB`; o descritor começa 16 bytes depois do nome. Formato do blob: magic `0x0143da20` (u32), flags (u32), nome do código (`u64` tamanho + `sea-loader.js`), código (`u64` tamanho + texto), e depois a tabela de assets (`u64` contagem, `u64` tamanho do nome + `copilot.tgz`, `u64` tamanho + gzip). Grave o gzip e extraia em `tmp/fontes/copilot/cli/bundle` (`tar xzf ... ; mv package bundle`). Apague `bin/` depois (≈245 MB). Strings do módulo nativo: `strings -n 6 bundle/prebuilds/linux-x64/runtime.node > runtime.strings`.

Versão: `npm view @github/copilot version`.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `vscode/extensions/copilot/src/platform/authentication/` | troca do token (`copilot_internal/v2/token`), `copilot_internal/user`, tipos `TokenEnvelope` e `CopilotUserInfo` |
| `vscode/extensions/copilot/src/platform/chat/common/` | serviço de cota (`chatQuotaService*.ts`), tipos de erro (`commonTypes.ts`) |
| `vscode/extensions/copilot/src/platform/networking/` | montagem de cabeçalhos, SSE de chat, WebSocket da Responses, tipo `APIUsage` (`copilot_usage`) |
| `vscode/extensions/copilot/src/platform/endpoint/` | `/models`, `supported_endpoints`, `billing`, Messages API, cabeçalhos extras por modelo |
| `vscode/extensions/copilot/src/extension/prompt/node/chatMLFetcher.ts` | envio do chat, mapeamento de status (401/402/429...) e códigos CAPI, leitura dos cabeçalhos de cota |
| `cli/bundle/cli-main.js` | UI e lógica JS do CLI (minificado): exibição de cota (`quotaSnapshots`), `/usage` |
| `cli/bundle/prebuilds/<plataforma>/runtime.node` | runtime nativo (Rust): login, CAPI, cota, cabeçalhos |
| `cli/bundle/copilot-sdk/` | tipos `.d.ts` do Copilot SDK (RPC `account.getQuota`, eventos de sessão) |

## Onde fica

Caminhos da extensão relativos a `vscode/extensions/copilot/`.

| Assunto | Arquivo:linha ou âncora |
|---|---|
| Troca do token do Copilot (`RequestType.CopilotToken`) | `src/platform/authentication/node/copilotTokenManager.ts:261` |
| Tipo da resposta da troca (`refresh_in`, `endpoints`, `sku`) | `src/platform/authentication/common/copilotToken.ts:348-360` |
| `GET copilot_internal/user` no login (`X-GitHub-Api-Version: 2025-04-01`) | `src/platform/authentication/node/copilotTokenManager.ts:341-354` |
| URL `${dotcomAPIURL}/copilot_internal/user` | `src/platform/endpoint/node/test/domainService.spec.ts:133-137` (pacote `@vscode/copilot-api` 0.5.2) |
| Tipo `CopilotUserInfo` (`copilot_plan`, `token_based_billing`, `billable_owner`) | `src/platform/authentication/common/copilotToken.ts:534-550` |
| Tipo `CopilotUserQuotaInfo` (`quota_snapshots.{chat,completions,premium_interactions}`) | `src/platform/chat/common/chatQuotaService.ts:14-48` |
| Tipo `QuotaSnapshot` do evento de stream (`entitlement` string, `reset_date`) | `src/platform/chat/common/chatQuotaService.ts:60-75` |
| Leitura dos cabeçalhos `x-quota-snapshot-*` e `x-usage-ratelimit-session/weekly` | `src/platform/chat/common/chatQuotaServiceImpl.ts:86-102`, parser `:156-190` |
| Atualização de cota por polling (`refreshQuota`) | `src/platform/chat/common/chatQuotaServiceImpl.ts:132-154` |
| `copilot_quota_snapshots` em `response.completed` (WebSocket) | `src/extension/prompt/node/chatMLFetcher.ts:1285-1290`; tipo `src/platform/networking/node/chatWebSocketManager.ts:166-174` |
| Chamada de `processQuotaHeaders` (HTTP) | `src/extension/prompt/node/chatMLFetcher.ts:1496`, `:1663` |
| Custo por requisição `copilot_usage.total_nano_aiu` | tipo `src/platform/networking/common/openai.ts:85-103`; SSE `src/platform/networking/node/stream.ts:355-369` |
| Cabeçalhos base (`X-Request-Id`, `OpenAI-Intent`, `X-GitHub-Api-Version: 2026-01-09`, `X-Interaction-Type`) | `src/platform/networking/common/networking.ts:523-532` |
| Cabeçalhos do chat (`X-Initiator`, `Copilot-Vision-Request`) | `src/extension/prompt/node/chatMLFetcher.ts:1525-1531`; WebSocket `:1193-1205` |
| `Editor-Version` / `Editor-Plugin-Version` | `src/platform/env/common/envService.ts:149-154` |
| `User-Agent: GitHubCopilotChat/<versão>` | `src/platform/networking/node/nodeFetcher.ts:34` |
| `Copilot-Integration-Id` (`code-oss` no código aberto) | `src/platform/endpoint/common/licenseAgreement.ts:12`; aplicado em `src/platform/networking/vscode-node/fetcherServiceImpl.ts:155` |
| Listagem de modelos (`RequestType.Models`) | `src/platform/endpoint/node/modelMetadataFetcher.ts:273` |
| `supported_endpoints` e `billing` do `/models` | `src/platform/endpoint/common/endpointProvider.ts:148` (e tipos vizinhos) |
| Erros HTTP: 401/403 (token), 402 (cota), 429 (rate limit, `x-ratelimit-exceeded`) | `src/extension/prompt/node/chatMLFetcher.ts:1714-1762`, `:1801-1830` |
| Códigos de cota (`quota_exceeded`, `free_quota_exceeded`, `overage_limit_reached`, `billing_not_configured`, `additional_spend_limit_reached`) | `src/extension/prompt/node/chatMLFetcher.ts:2359-2366` |
| Códigos de rate limit (`rate_limited`, `user_model_rate_limited`, `user_global_rate_limited`, `integration_rate_limited`, `model_overloaded`, `agent_mode_limit_exceeded`) | `src/extension/prompt/node/chatMLFetcher.ts:2256`, `:2330` |
| Mensagens ao usuário (sessão, `user_weekly_rate_limited`) | `src/platform/chat/common/commonTypes.ts:250-300`, `:398-410` |
| Telemetria de rede | `src/platform/networking/common/networking.ts:553` |

CLI (`cli/bundle/`), âncoras para `grep -o`/`strings`:

| Assunto | Onde / âncora |
|---|---|
| Login: device code e `client_id` | `runtime.node`: `/login/device/code`, `Ov23ctDVkRmgkPke0Mmm` |
| `copilot_internal/user` e campos de cota | `runtime.node`: `/copilot_internal/user`, `struct ApiQuotaSnapshot with 10 elements`, `quota_reset_date_utc`, `overage_entitlement` |
| Cabeçalhos de cota e rate limit lidos | `runtime.node`: `x-quota-snapshot-`, `x-usage-ratelimit-`, `resetDateIso`, `copilot_quota_snapshots` |
| Custo por chamada | `runtime.node`: `total_nano_aiu`, `copilot_usage` |
| `X-GitHub-Api-Version` do catálogo | `runtime.node`: `X-GitHub-Api-Version2026-09-21` |
| Integração do CLI | `runtime.node`: `copilot-developer-cli` |
| Exibição de cota na UI (`quotaSnapshots`, `entitlementRequests`, `usedRequests`, `remainingPercentage`, `resetDateEpochMs`) | `cli-main.js`: `premium_interactions:{isUnlimitedEntitlement` |
| API pública de cota do SDK (`account.getQuota`, `session.quota.get`) | `copilot-sdk/generated/rpc.d.ts` |
