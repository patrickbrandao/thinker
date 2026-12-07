---
nome: ollama
origem: https://github.com/ollama/ollama
versao: v0.40.21
commit: e0e730131950d51c7a75b4381237212d9d1652e1
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/ollama
---

# Mapa do código-fonte: Ollama (lado cloud)

Mantido pelo agente `sub-ollama-cloud` ([dossiê](../assinatura/sub-ollama-cloud.md)). Repositório do servidor, CLI e app do Ollama (Go + app React), licença MIT. Este mapa foca no que toca `ollama.com`: autenticação, proxy para modelos cloud, saldo/uso e mensagens de limite. O lado local (runtime, modelos baixados) é do agente `local-ollama`. Só leitura: nunca executar nem instalar dependências.

O repositório também contém a documentação publicada em docs.ollama.com (`docs/`, Mintlify) e a especificação `docs/openapi.yaml`, que é a fonte mais forte para campos de `/api/balance` e `/api/usage`.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/ollama/ollama/releases --jq '.[] | select(.prerelease==false) | .tag_name' | head -1
rm -rf tmp/fontes/ollama
git clone --depth 1 --branch <tag> https://github.com/ollama/ollama tmp/fontes/ollama
git -C tmp/fontes/ollama rev-parse HEAD
```

Depois, revalide as linhas abaixo com `grep -n` (as âncoras entre crases são pesquisáveis).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `api/` | cliente Go (`client.go`: assinatura de pedidos, `Whoami`), tipos (`types.go`: `UserResponse`, `StatusError`, `AuthorizationError`) |
| `auth/` | par de chaves ed25519 local (`~/.ollama/id_ed25519`) e assinatura de desafios |
| `server/` | rotas HTTP (`routes.go`), proxy para ollama.com (`cloud_proxy.go`), recomendações de modelo (`model_recommendations.go`) |
| `middleware/` | conversores OpenAI (`openai.go`) e Anthropic para o formato nativo, inclusive erros e SSE |
| `openai/`, `anthropic/` | tipos e conversão das superfícies compatíveis |
| `internal/cloud/` | política `OLLAMA_NO_CLOUD` (desliga recursos cloud) |
| `cmd/launch/` | `ollama launch` (integração com harnesses), estado da conta e plano |
| `app/ui/` | app desktop: proxy de `/api/me`, mapeamento de erros cloud para o usuário |
| `docs/api/`, `docs/cloud/`, `docs/openapi.yaml` | fonte do site docs.ollama.com |

## Onde fica

| Tema | Arquivo:linha | Âncora |
|---|---|---|
| Login: URL de conexão da chave pública | `server/routes.go:57`, `:297` | `signinURLStr`, `func signinURL` |
| Login: comando `ollama signin` / `signout` | `cmd/cmd.go:1065`, `server/routes.go:2452` | `SigninHandler`, `SignoutHandler` |
| Auth de pedidos a ollama.com (assinatura ed25519 com `?ts=`) | `api/client.go:88`, `:119`; `auth/auth.go:53` | `getAuthorizationToken`, `func Sign` |
| Auth do proxy cloud (servidor local assina, remove `Authorization` do chamador) | `server/cloud_proxy.go:408`, `:424` | `signCloudProxyRequest`, `buildCloudSignatureChallenge` |
| Cabeçalho de versão enviado ao cloud | `server/cloud_proxy.go:33`, `:211` | `X-Ollama-Client-Version` |
| User-Agent do cliente Go | `api/client.go:139`, `:205` | `ollama/%s (%s %s) Go/%s` |
| Identidade e plano (`POST /api/me` → `UserResponse.plan`) | `api/client.go:545`; `api/types.go:1187`; `server/routes.go:2764` | `func (c *Client) Whoami`, `WhoamiHandler` |
| Plano mínimo por modelo (`required_plan`) | `server/model_recommendations.go:23`; `api/types.go:1031`; `cmd/launch/account.go:309` | `model-recommendations`, `PlanSatisfies` |
| Inferência via proxy (rotas cloud) | `server/routes.go:2468`, `:2476`, `:2481`, `:2489`; `server/cloud_proxy.go:180` | `cloudPassthroughMiddleware`, `proxyCloudRequestWithPath` |
| Listagem de modelos | `server/routes.go:2444`, `:2479` | `/api/tags`, `/v1/models` |
| **Saldo e uso (proxy de `/api/balance` e `/api/usage`)** | `server/routes.go:2449`, `:2450`, `:2722` | `BalanceHandler`, `UsageHandler` |
| **Contrato de saldo/uso** | `docs/openapi.yaml:2172`, `:2246`; esquemas `BalanceResponse`, `IncludedBalance`, `LegacyIncludedBalance`, `UsageResponse` | `docs/api/balance.mdx`, `docs/api/cloud-usage.mdx` |
| Exibição ao usuário: plano e aviso de créditos | `cmd/launch/account.go:214`, `:298`; `app/ui/app/src/components/Settings.tsx:477` | `availabilityBadge`, `confirmModelPayment` |
| Erros 402 (créditos) mostrados ao usuário | `app/ui/ui.go:633` | `this model is not included in your free usage` |
| Fixtures de mensagens de limite (402/429) | `app/ui/ui_test.go:490`-`:520` | `usage credit balance is empty`, `reached your session usage limit` |
| Erro OpenAI-compat (corpo e tipos) | `openai/openai.go:258`; `middleware/openai.go:64`, `:79` | `NewError`, `writeError`, `writeMidStreamError` |
| 429 em Responses (`rate_limit_exceeded`) | `middleware/openai.go:1195` | `rate_limit_exceeded` |
| Erro Anthropic-compat (429 → `rate_limit_error`) | `anthropic/anthropic.go:39` | `func NewError` |
| Id de chamada de ferramenta | `server/routes.go:2910` | `func toolCallId` (`call_` + 8 caracteres) |
| Retries | só em download/upload de blobs (`server/download.go:32`); inferência cloud não tem retry no cliente | `maxRetries` |
| Telemetria | nenhum envio de telemetria de uso no caminho cloud encontrado; o app consulta `/api/me` e recomendações | n/d |
