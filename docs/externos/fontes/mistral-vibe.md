---
nome: mistral-vibe
origem: https://github.com/mistralai/mistral-vibe
versao: v3.2.1
commit: 0634fdb8368ad71b1f52597c2ad82339f5163d87
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/mistral-vibe
---

# Mapa do código-fonte: Mistral Vibe

Mantido pelo agente `sub-mistral` ([dossiê](../assinatura/sub-mistral.md)). Cliente oficial do plano Vibe (CLI, `vibe-acp` para editores, app server). Python (núcleo, app server, harness local) mais um TUI em Rust (`vibe/cli-rust`). Licença Apache-2.0. Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/mistralai/mistral-vibe/releases --jq '.[] | select(.prerelease==false) | .tag_name' | head -1
rm -rf tmp/fontes/mistral-vibe
git clone --depth 1 --branch <tag> https://github.com/mistralai/mistral-vibe tmp/fontes/mistral-vibe
git -C tmp/fontes/mistral-vibe rev-parse HEAD
```

Depois, revalide as linhas abaixo com `grep -n` (as âncoras entre crases são pesquisáveis). O `CHANGELOG.md` na raiz é detalhado e é o jeito mais rápido de ver o que mudou entre tags.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `vibe/core/config/` | `_defaults.py` (hosts padrão), `vibe_schema.py` (provedores e modelos embutidos), `_migration.py` (renomeações de modelo) |
| `vibe/core/platform_auth/` | credencial da plataforma Mistral (chave de API ou OIDC) e cliente HTTP com Bearer |
| `vibe/setup/auth/` | login no navegador (troca por `api_key`), `whoami`, OIDC de organização |
| `vibe/app_server/` | servidor de sessões: conta e plano (`_account.py`), orçamento (`_billing.py`), mapeamento de erros de turno (`_session_projection.py`) |
| `vibe/acp/` | adaptador ACP para editores: `/usage`, mapeamento de erros para códigos JSON-RPC |
| `vibe/cli-rust/src/` | TUI: medidor de uso no rodapé, mensagens de rate limit e de crédito |
| `harness/runtimes/python/python/mistralai_vibe_local_harness/vibe/` | runtime que monta e envia as chamadas de modelo: adaptador Mistral (SDK `mistralai`), retries, classificação de falhas |
| `vibe/core/telemetry/` | metadados de requisição e eventos para `/v1/datalake/events` |
| `tests/` | fixtures úteis (ex.: `tests/app_server/test_billing.py` traz a forma de `/v1/billing/budget`) |

## Onde fica

| Assunto | Arquivo:linha | Notas |
|---|---|---|
| Hosts padrão | `vibe/core/config/_defaults.py:9-19` | `MISTRAL_API_KEY`, `https://console.mistral.ai`, `https://api.mistral.ai/v1` |
| Provedores e modelos embutidos | `vibe/core/config/vibe_schema.py:219-264` | `mistral-large-4-0` (padrão desde 3.1.3) e `mistral-vibe-cli-latest` (alias `mistral-medium-3.5`) |
| Modelo utilitário | `vibe/core/llm/utility_completion.py:30` | `mistral-vibe-cli-fast` |
| Modelo do `web_search` | `vibe/core/tools/builtins/web_search.py:29` | `mistral-vibe-cli-with-tools` |
| Login no navegador | `vibe/setup/auth/http_browser_sign_in_gateway.py:88`, `:195-203` | `POST {console}/api/vibe/sign-in`, depois `/vibe/sign-in/{process_id}/exchange` devolve `api_key` |
| Origem da chave (env, `.env`, keyring) | `vibe/core/platform_auth/_api_key.py:20`, `:124-132`, `:176` | injeta `Authorization: Bearer <key>` |
| Conta e plano (`whoami`) | `vibe/setup/auth/whoami.py:44-99` | `GET {console}/api/vibe/whoami`; `plan_type`, `plan_name`, `has_paid_vibe_entitlement` |
| Leitura de conta (whoami + billing em paralelo) | `vibe/app_server/_account.py:296-330`, `:375-429`, `:466-476` | billing só para chave Vibe (`plan_type=chat`) e modelo Mistral ativo |
| **Orçamento e plano (cota)** | `vibe/app_server/_billing.py:27-30`, `:41-47`, `:99-116` | `GET {api_base}/billing/subscription` e `/billing/budget`; timeout 3 s; 403/404 viram "sem dado" |
| Forma exibida do orçamento | `vibe/app_server/models.py:124-130` | `usage_percentage`, `reset_at`, `payg_enabled` |
| Fixture de `/v1/billing/budget` | `tests/app_server/test_billing.py:40-60` | `vibe_budget` e `api_budget` com `currency`, `initial_budget`, `reset_at` |
| Medidor do rodapé (TUI) | `vibe/cli-rust/src/usage_gauge.rs:14-17`, `:50-67` | relê no máximo 1x/min após turnos; força releitura após `rate_limit` |
| Barra e "PAYG" | `vibe/cli-rust/src/ui/footer_gauge.rs:93-110` | |
| `/usage` em editores (ACP) | `vibe/acp/commands/controller.py:356`, `:420-440` | "N% used, resets on ..." |
| Construção da chamada de modelo | `harness/runtimes/python/python/mistralai_vibe_local_harness/vibe/adapters/mistral.py:198-217` | `reasoning_effort`, `metadata`, `http_headers`, `parallel_tool_calls=True` |
| Leitura do stream | `.../vibe/adapters/mistral.py:357-438` | usage no último chunk; `finish_reason="error"` = stream abortado |
| Erro dentro do stream | `.../vibe/adapters/mistral.py:441-464` | `data: {"error": {...,"raw_status_code"}}` |
| Raciocínio (`thinking` chunks) e replay | `.../vibe/adapters/mistral.py:530-585`, `:601-636` | |
| Campos de uso | `.../vibe/completion_profile/formats.py:118-123` | `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens` |
| User-Agent | `vibe/utils/http.py:481-501` | `mistral-client-python/Mistral-Vibe/<versão>` no backend Mistral |
| `x-affinity` | `.../vibe/_runtime_config.py:624-634`; `vibe/app_server/_unified_harness_backend_adapter.py:16317` | id da sessão raiz |
| Metadados da requisição | `vibe/core/telemetry/build_metadata.py:65` | |
| **Classificação de falhas (402/429)** | `.../vibe/adapters/_provider_failure.py:215`, `:290-298`, `:334-389` | lê `error.message`, `code`, `type` do corpo |
| 402 vira `model_billing_denied` | `.../vibe/_completion.py:1011-1041`, `:1064-1078` | `reason` = `type` do corpo |
| Status para código de turno | `vibe/app_server/_session_projection.py:176`, `:182-186` | 402 = `USAGE_LIMIT`, 429 = `RATE_LIMIT` |
| Mensagens ao usuário | `vibe/cli-rust/src/event_handler.rs:932-934`, `:1105-1135`; `vibe/acp/exceptions.py:121-150`, `:236-280` | "out of Vibe allowance. It resets on ..." |
| Retries | `.../vibe/adapters/_retry.py:63`, `:211-230` | respeita `Retry-After` sem teto |
| Catálogo de modelos | `.../vibe/completion_profile/catalogue.py:90`, `:126-160` | `GET {server}/v1/models/{model}` |
| Telemetria | `vibe/core/telemetry/send.py:52-53`, `:466` | `https://api.mistral.ai/v1/datalake/events` |
