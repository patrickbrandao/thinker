---
nome: codex
origem: https://github.com/openai/codex
versao: rust-v0.174.0
commit: 2d42293d1d32079068f1e4ed8aa70fdbf146ec01
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/codex
---

# Mapa do código-fonte: Codex CLI (`openai/codex`)

Cliente oficial da assinatura ChatGPT (dono: `sub-openai`). Código Rust aberto (Apache-2.0); o pacote npm `@openai/codex` só embala o binário. Linhas abaixo valem para a tag `rust-v0.174.0` (estável de 2026-12-04); caminhos relativos a `codex-rs/`.

## Como atualizar

```sh
rm -rf tmp/fontes/codex
git clone --depth 1 --branch rust-v<versão> https://github.com/openai/codex tmp/fontes/codex
git -C tmp/fontes/codex log -1 --format='%H %cs'
```

Última estável: `gh api repos/openai/codex/releases/latest --jq .tag_name` (as `-alpha.N` saem várias vezes por dia; ignore). Nunca compile nem execute.

## Estrutura

| Pasta (`codex-rs/`) | Conteúdo |
|---|---|
| `login/` | OAuth PKCE, device code, refresh, `auth.json`, user agent e originator |
| `codex-api/` | cliente da Responses API do backend: requisição, cabeçalhos, SSE, WebSocket, mapeamento de erros, cabeçalhos de cota |
| `backend-client/` | endpoints `wham/*` do backend ChatGPT: uso/limites, créditos de reset, contas, perfil, tarefas |
| `codex-backend-openapi-models/` | tipos gerados do OpenAPI do backend (payload de `/wham/usage`) |
| `core/` | montagem do turno (`client.rs`), cabeçalhos de sessão, retries |
| `models-manager/` | `models.json` embutido (catálogo de fallback) e busca de `/codex/models` |
| `model-provider-info/` | provedores, limites de retry |
| `protocol/` | tipos compartilhados (planos, `RateLimitSnapshot`, itens de input) |
| `tui/` | interface: `/status`, barra de uso, polling de limites |
| `app-server/` | servidor JSON-RPC usado pelo TUI e pelas extensões (lê limites para a UI) |
| `analytics/`, `otel/` | telemetria |

## Onde fica

| Assunto | Arquivo:linha |
|---|---|
| `client_id` e override | `login/src/auth/manager.rs:1897`, `:245` |
| Servidor de callback (porta 1455) e URL de authorize | `login/src/server.rs:79`, `:580` |
| Troca de código e refresh (`grant_type`) | `login/src/oauth/client.rs:84`, `:102` |
| Renovação preventiva (8 dias) | `login/src/auth/manager.rs:232`, `:3722` |
| Erros de refresh (`refresh_token_reused` etc.) | `login/src/auth/manager.rs:1870` |
| Originator e User-Agent | `login/src/auth/default_client.rs:42` (`codex_cli_rs`), `:152` (`get_codex_user_agent`) |
| Corpo da inferência (`ResponsesApiRequest`) | `codex-api/src/common.rs:408` |
| Path `/responses` (SSE) | `codex-api/src/endpoint/responses.rs:82`, `:148` |
| Cabeçalhos `session-id`, `thread-id`, `x-openai-subagent` | `codex-api/src/requests/headers.rs:30`, `:33`, `:43` |
| Constantes de cabeçalho (`x-codex-turn-state`, `x-codex-window-id`, `x-codex-parent-thread-id`, `x-codex-installation-id`, `x-codex-routing-hint`) | `core/src/client.rs:172-179` |
| Instruções base e ferramentas como itens de input ("responses lite") | `core/src/client.rs:1284-1309` |
| Listagem de modelos (`client_version`) | `codex-api/src/endpoint/models.rs:34-39`; catálogo `models-manager/models.json` |
| Leitura de cabeçalhos de cota (`x-codex-*`, famílias `x-<limite>-*`) | `codex-api/src/rate_limits.rs:28-102`, créditos `:219` |
| Evento WebSocket `codex.rate_limits` | `codex-api/src/rate_limits.rs:135`; consumo `codex-api/src/endpoint/responses_websocket.rs:1253` |
| Cabeçalhos lidos na resposta SSE | `codex-api/src/sse/responses.rs:35-60` |
| Endpoint de uso `GET /wham/usage` (e `/api/codex/usage`) | `backend-client/src/client/rate_limit_resets.rs:128-133`, chamada `:70-81` |
| Créditos de reset (`/wham/rate-limit-reset-credits`, `/consume`) | `backend-client/src/client/rate_limit_resets.rs:135-157` |
| Payload de uso (campos) | `codex-backend-openapi-models/src/models/rate_limit_status_payload.rs`, `rate_limit_window_snapshot.rs`, `credit_status_details.rs`, `additional_rate_limit_details.rs`, `spend_control_limit_details.rs`; extras `backend-client/src/types.rs:56-67` |
| Mapeamento do payload para snapshot | `backend-client/src/client.rs:825-987` |
| Cabeçalhos do backend-client (UA, `ChatGPT-Account-ID`, FedRAMP) | `backend-client/src/client.rs:382-405` |
| Outros usos (`thread_usage`, `thread-estimates`) | `backend-client/src/client/thread_usage.rs:119-122`, `chatgpt_turn_cost.rs:72-75` |
| Exibição: `/status` e barra de uso | `tui/src/status/card.rs:39-53`; `tui/src/chatwidget/rate_limits.rs:219-244` (intervalo de polling 60/30/15/5 s), `:261` |
| app-server lendo limites para a UI | `app-server/src/request_processors/account_processor.rs:1234-1236` |
| Erros 429 de cota (`usage_limit_reached`, `usage_not_included`, `insufficient_quota`) | `codex-api/src/api_bridge.rs:229-276`, cabeçalho `x-codex-active-limit` `:335`, corpo `:400-412` |
| Erros terminais em stream (`response.failed`, códigos) | `codex-api/src/error.rs:95-160`; `codex-api/src/sse/responses.rs:404`, `:469` |
| Retries | `model-provider-info/src/lib.rs:80-82`, `:213-215`, `:503` |
| Telemetria | `analytics/src/client.rs:95-98`; `otel/` |
