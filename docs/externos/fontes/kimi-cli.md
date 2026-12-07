---
nome: kimi-cli
origem: https://github.com/MoonshotAI/kimi-code
versao: "@moonshot-ai/kimi-code@2.9.1"
commit: 7216a4ce554d24dc36c6584ff3a763d11369764c
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/kimi-cli
---

# Mapa do código-fonte: Kimi Code CLI (ex-`kimi-cli`)

Mantido pelo agente `sub-moonshot` ([dossiê](../assinatura/sub-moonshot.md)). O nome do mapa continua `kimi-cli`, mas o repositório Python `MoonshotAI/kimi-cli` está **arquivado** desde 2026-09-22 (última tag `1.52.0`); o cliente oficial atual é o **Kimi Code CLI** (`MoonshotAI/kimi-code`, TypeScript, monorepo pnpm, também com app desktop e extensão VS Code). As fontes em `tmp/fontes/kimi-cli` são do `kimi-code`. Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/MoonshotAI/kimi-code/releases --jq '.[] | select(.prerelease==false) | .tag_name' | grep '^@moonshot-ai/kimi-code@' | head -1
rm -rf tmp/fontes/kimi-cli
git clone --depth 1 --branch '<tag>' https://github.com/MoonshotAI/kimi-code tmp/fontes/kimi-cli
git -C tmp/fontes/kimi-cli rev-parse HEAD
```

As tags `kimi-code-desktop@*` são do app desktop; use a tag `@moonshot-ai/kimi-code@*` (CLI). Depois revalide as linhas com `grep -n`. Para o cliente antigo (referência histórica do `/usage` com formato de contagem): `gh api 'repos/MoonshotAI/kimi-cli/contents/src/kimi_cli/ui/shell/usage.py?ref=1.52.0'`.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `packages/oauth/src/` | OAuth device flow, regiões, identidade (UA e `X-Msh-*`), endpoints "managed" do plano: `/models`, `/usages`, `/me`, `/workspaces` |
| `packages/core/src/llm/` | protocolos (OpenAI, Anthropic, Responses), provedor `kimi`, classificação de erros, política de retry |
| `packages/agent-core-v2/src/` | loop do agente, identidade, catálogo de provedores e classificação de erros de API |
| `packages/node-sdk/src/` | SDK que monta o host e os cabeçalhos padrão |
| `packages/telemetry/src/` | cliente de telemetria |
| `apps/kimi-code/src/` | CLI/TUI: comandos de barra (`/usage`, `/login`), painéis de uso |
| `apps/desktop`, `apps/vscode` | app desktop e extensão VS Code (UA próprio `kimi-code-vscode`) |

## Onde fica

| Assunto | Arquivo:linha |
|---|---|
| OAuth: host padrão e `client_id` | `packages/oauth/src/constants.ts:3`, `:16` |
| OAuth: device authorization / poll / refresh / troca de workspace | `packages/oauth/src/oauth.ts:100` (`/api/oauth/device_authorization`), `:146` e `:151` (`/api/oauth/token`, device_code), `:251` (refresh_token), `:291` |
| Refresh preventivo (50% da vida, mínimo 300 s) | `packages/oauth/src/oauth-manager.ts:30-38`, `:462` |
| Regiões (`.com`/`.ai`: oauthHost, baseUrl, telemetria) | `packages/oauth/src/region.ts:29-45` |
| Base URLs do plano e URL de `/usages` | `packages/oauth/src/managed-usage.ts:8-23` |
| User-Agent (`<produto>/<versão>`) e cabeçalhos `X-Msh-*` | `packages/oauth/src/identity.ts:56-100`; produto/plataforma do CLI em `apps/kimi-code/src/constant/app.ts:9-10` (`kimi-code-cli`, `kimi_code_cli`) |
| Cabeçalhos extras por env (`KIMI_CODE_CUSTOM_HEADERS`) | `packages/oauth/src/identity.ts:102-118` |
| Cabeçalhos padrão aplicados ao host/inferência | `packages/node-sdk/src/sdk-rpc-client-v2.ts:541`; `packages/agent-core-v2/src/app/kosongConfig/hostRequestHeadersAdapter.ts:7-25` |
| Requisição de inferência: provedor kimi (OpenAI / Anthropic com `betaApi` / Responses) | `packages/core/src/llm/builtin/provider/kimi/index.ts:25-44`; protocolos em `.../kimi/protocol.ts:140-205` |
| Thinking no Anthropic (enabled/adaptive, `output_config.effort`, beta `context-management-2025-06-27`) | `packages/core/src/llm/builtin/provider/kimi/protocol.ts:178-192`; `packages/core/src/llm/builtin/protocol/anthropic/lower.ts:330-380` |
| Listagem de modelos (`GET {base}/models`, `limit.context`, `protocol`, `reasoning`) | `packages/oauth/src/managed-kimi-code.ts:400-475`, `:506-542` |
| **Cota: busca de `/usages` e parse** (`usages.limit_5h` etc., `boosterWallet`) | `packages/oauth/src/managed-usage.ts:61-231` |
| Cota: chamada com token OAuth (só provedor `managed:kimi-code`) | `packages/oauth/src/toolkit.ts:458-473`, `:619-660`, `:686-689` |
| Cota: fetch genérico (timeout 8 s, `Authorization: Bearer`) | `packages/oauth/src/managed-fetch.ts:17-65` |
| Cota: comando `/usage` e exibição | `apps/kimi-code/src/tui/commands/registry.ts:360`, `apps/kimi-code/src/tui/commands/info.ts:300-336`, `apps/kimi-code/src/utils/usage/usage-format.ts:55-77`, `apps/kimi-code/src/tui/components/messages/usage-panel.ts:180-246` |
| Erro de cota esgotada (`exceeded_current_quota_error` em 429) | `packages/core/src/llm/builtin/provider/kimi/errors.ts:4-56`; Anthropic `packages/core/src/llm/builtin/protocol/anthropic/decode.ts:260-273`; OpenAI `.../openai/decode.ts:440-460` |
| Classificação geral 429/401/403/529 | `packages/core/src/llm/protocol/rules/status.ts:150-230`; `packages/agent-core-v2/src/provider-catalog/errors.ts:484-520` |
| `Retry-After` e request id (`x-trace-id`) | `packages/core/src/llm/protocol/kit/http.ts:30`; `.../kimi/protocol.ts:134-142` |
| Retries (Retry-After ou backoff exponencial) | `packages/core/src/llm/policy/policy.ts:225-240` |
| 401/402/403 em `/models` = erro de auth/plano | `packages/oauth/src/managed-kimi-code.ts:524` |
| Telemetria | `packages/telemetry/src/client.ts:99`; endpoint em `packages/oauth/src/region.ts:35`, `:43` |
