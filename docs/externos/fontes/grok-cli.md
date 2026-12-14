---
nome: grok-cli
origem: https://github.com/xai-org/grok-build (fonte); https://storage.googleapis.com/grok-build-public-artifacts/cli/ (binário publicado)
versao: 1.0.45 (fonte); 1.0.104 (binário stable em 2026-12-07, só strings)
commit: 2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8 (SOURCE_REV interno 559751fd)
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/grok-cli
---

# Mapa de fontes: Grok Build CLI (`grok`)

Mantido pelo agente `sub-xai`. Dossiê: [sub-xai](../assinatura/sub-xai.md).

O repositório `xai-org/grok-build` é um espelho ("Synced from monorepo") sem tags nem releases; o último sync é de 2026-09-29 (1.0.45). O binário distribuído pelo instalador já está em **1.0.104** (canal `stable`), sem fonte pública correspondente. Para versões novas só dá para comparar strings do binário (`tmp/fontes/grok-cli-bin/strings-<versão>.txt`).

## Como atualizar

```bash
# fonte (espelho, sem tags)
rm -rf tmp/fontes/grok-cli && git clone --depth 1 https://github.com/xai-org/grok-build tmp/fontes/grok-cli
git -C tmp/fontes/grok-cli log -1 --format='%H %cd'
grep -n '^version' tmp/fontes/grok-cli/crates/codegen/xai-grok-shell/Cargo.toml

# versão publicada e strings do binário (nunca executar o binário)
V=$(curl -sS https://x.ai/cli/stable); echo $V
mkdir -p tmp/fontes/grok-cli-bin && cd tmp/fontes/grok-cli-bin
curl -sSfo grok-$V https://storage.googleapis.com/grok-build-public-artifacts/cli/grok-$V-linux-x86_64
strings -n 6 grok-$V > strings-$V.txt && rm grok-$V
```

## Estrutura (crates relevantes em `crates/codegen/`)

| Crate | Papel |
|---|---|
| `xai-grok-login` | OAuth/OIDC em `auth.x.ai`, device code, refresh, `/v1/user` |
| `xai-grok-config` | endpoints padrão, `RemoteSettings` (`/v1/settings`) |
| `xai-grok-cloud-config` | busca de `/v1/settings` com cabeçalhos do proxy |
| `xai-grok-sampler` | cliente de inferência (Responses/Chat/Messages), cabeçalhos `x-grok-*`, retries, leitura de cabeçalhos de resposta |
| `xai-grok-sampling-types` | tipos de erro, parser de corpo de erro, custo em ticks |
| `xai-grok-shell` | agente ACP; extensões `x.ai/billing`, checagem de assinatura, lista de modelos, mapeamento de erros |
| `xai-grok-pager` | TUI: barra de créditos, `/usage`, upsell de limite, exibição de erros |
| `xai-grok-telemetry`, `xai-grok-otel` | telemetria e OTEL |

## Onde fica

| Assunto | Local (fonte 1.0.45) | Âncora no binário 1.0.104 |
|---|---|---|
| Client id OAuth e escopos | `xai-grok-login/src/config.rs:16` (`default_oauth2_scopes`), `:380` (client id) | `conversations:read`, `workspaces:write` |
| Troca de código / refresh | `xai-grok-login/src/oidc/protocol.rs:391` (`authorization_code`), `:493` (`refresh_token`) | `refresh_token_rejected` |
| Device code | `xai-grok-login/src/device_code.rs:117`, `:210` | `/oauth2/device/code` |
| `/v1/user` (enriquecimento, `user_id`) | `xai-grok-login/src/manager/enrichment.rs:68` | `user?include=subscription` |
| Checagem de plano (paywall) | `xai-grok-shell/src/agent/subscription_check.rs:77` (`/user?include=subscription`) | idem |
| Base do proxy | `xai-grok-config/src/endpoints.rs:7`; override `GROK_CLI_CHAT_PROXY_BASE_URL` (`xai-grok-pager/src/app/effects/mod.rs:4976`) | `cli-chat-proxy.grok.com` |
| Cabeçalhos do proxy por URL | `xai-grok-shell/src/agent/config.rs:4736` (`inject_url_derived_headers`) | `xai-grok-cli`, `x-authenticateresponse` |
| Cabeçalhos por pedido de inferência | `xai-grok-sampler/src/client.rs:54-90` (`GrokRequestHeaders`) | `x-grok-model-override` |
| User-Agent | `xai-grok-sampler/src/client.rs:51`, `:457` (`user_agent_string_for`) | `grok-shell/` |
| Cabeçalhos lidos da resposta | `xai-grok-sampler/src/client.rs:195-230` (`x-should-retry`, `x-grok-context-window`, `x-grok-max-completion-tokens`, `x-models-etag`) | `x-should-retry` |
| Custo e uso no evento final | `xai-grok-sampler/src/client.rs:126-166` (`cost_in_usd_ticks`, `context_details`) | `cost_in_usd_ticks` |
| Compressão zstd do corpo | `xai-grok-sampler/src/request_compression.rs:7` (>= 64 KiB) | `zstd` |
| Lista de modelos | `xai-grok-shell/src/remote/model_source/oai.rs:30-90` | `x-models-etag` |
| Configurações remotas | `xai-grok-cloud-config/src/settings_fetch.rs:48-85`; campos em `xai-grok-config/src/remote_settings.rs:280` | `subscription_tier_display` |
| **Cota/créditos: leitura** | `xai-grok-shell/src/extensions/billing.rs:180-270` (`GET /billing?format=credits`), `:275-330` (`/auto-topup-rule`); tipos `:12-125` | `billing?format=credits`, `creditUsagePercent`, `prepaidBalance`, `isUnifiedBillingUser` |
| **Cota/créditos: exibição** | `xai-grok-pager/src/views/credit_bar.rs:12-45` (rótulo semanal/mensal), `xai-grok-pager/src/app/dispatch/billing.rs:305-320` (poll a cada 30 s se uso >= 99 %), `event_loop.rs:1656` | `Weekly limit` |
| Erro 402/403 de crédito | `xai-grok-pager/src/app/dispatch/billing.rs:60-72` (`is_credit_limit_error`) | `run out of credits` |
| Erro 429 / free tier | `xai-grok-shell/src/sampling/error.rs:13-60`, `:97-150` | `subscription:free-usage-exhausted` |
| Exibição de erros HTTP | `xai-grok-pager/src/app/error_display.rs:228-290` | `Payment Required (` |
| Corpo de erro (`{code,error}`) | `xai-grok-sampling-types/src/error.rs:717`, teste `:1172` | |
| Retries | `xai-grok-sampler/src/retry.rs:9` (15 tentativas), `xai-grok-sampling-types/src/error.rs` (`is_retryable_api_status`: 429 e 5xx exceto 525/526), `retry-after` em `xai-grok-sampler/src/events.rs:188` | |
| Telemetria | `xai-grok-telemetry/src/client.rs`, `xai-grok-otel/src/config.rs:75` | |
