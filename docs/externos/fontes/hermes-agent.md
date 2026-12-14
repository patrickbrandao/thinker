---
nome: hermes-agent
origem: https://github.com/NousResearch/hermes-agent
versao: v0.23.6
commit: a6d60eda2aa6d0bf59189a79647ca8e35600a141
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/hermes-agent
---

# Mapa do código-fonte: Hermes Agent

Mantido pelo agente `sub-nous` ([dossiê](../assinatura/sub-nous.md)), com foco no lado de provedor/Portal Nous (auth, créditos, assinatura). O lado harness (o que o Hermes manda para um gateway) é do `harness-hermes`, que pode ler este mapa. Python, licença MIT. Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/NousResearch/hermes-agent/releases --jq '.[] | select(.tag_name|startswith("v")) | .tag_name' | head -1
rm -rf tmp/fontes/hermes-agent
git clone --depth 1 --branch <tag> https://github.com/NousResearch/hermes-agent tmp/fontes/hermes-agent
git -C tmp/fontes/hermes-agent rev-parse HEAD
```

Ignore as tags `canary.*`. A tag `v*` é anotada (o `git clone` avisa "is not a commit"; vale o commit que o `rev-parse` mostra). Depois, revalide as linhas abaixo com `grep -n` nas âncoras entre crases.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `hermes_cli/` | login e conta: `auth_nous.py`, `auth_device_flow.py`, `auth_constants.py`, `nous_account.py` (`/api/oauth/account`), `nous_billing.py` (`/api/billing/*`), `anon_auth.py` (camada welcome), `models.py` (recomendados) |
| `agent/` | loop do agente: `credits_tracker.py` e `usage_gauges.py` (cabeçalhos `x-nous-credits-*`), `error_classifier.py`, `nous_rate_guard.py`, `rate_limit_tracker.py`, `account_usage_nous.py` (`/usage`), `portal_tags.py`, `chat_completion_helpers.py` |
| `plugins/model-providers/nous/` | perfil do provedor: base URL, corpo extra (`tags`, `session_id`, `reasoning`, `provider`) |
| `providers/` | registro e classe base dos perfis de provedor |
| `gateway/`, `tui_gateway/` | gateway local que serve CLI/TUI/Desktop; avisos de expiração do login |
| `tests/agent/`, `tests/hermes_cli/` | fixtures úteis de corpos de erro (`test_credits_usage_window.py`, `test_credit_404_fallback.py`) |

## Onde fica

| Assunto | Arquivo:linha (v0.23.6) |
|---|---|
| Constantes: Portal, host pago e welcome, `client_id`, escopos, skew de refresh | `hermes_cli/auth_constants.py:53-70` (`DEFAULT_NOUS_PORTAL_URL`, `DEFAULT_NOUS_WELCOME_URL`, `ACCESS_TOKEN_REFRESH_SKEW_SECONDS`) |
| Device code: pedido e polling | `hermes_cli/auth_device_flow.py:275` (`/api/oauth/device/code`), `:426` (`/api/oauth/token`) |
| Login completo | `hermes_cli/auth_nous.py:1549` (`_nous_device_code_login`), `:1621` (`subscription_required`) |
| Refresh (cabeçalho `x-nous-refresh-token`, rotação, reuso) | `hermes_cli/auth_nous.py:779-785` (`_refresh_access_token`), `:827` (`refresh_token_reused`) |
| Validação de `inference_base_url` vindo da rede | `hermes_cli/auth_nous.py:190` (`_validate_nous_inference_url_from_network`) |
| Credenciais em tempo de execução | `hermes_cli/auth_nous.py:1232` (`resolve_nous_runtime_credentials`) |
| Perfil do provedor (base URL, `NOUS_API_KEY`, cache 1h) | `plugins/model-providers/nous/__init__.py:71-81` |
| Corpo extra da inferência (`tags`, `session_id`, `provider`, `reasoning`) | `plugins/model-providers/nous/__init__.py:23-66` (`build_extra_body`, `build_api_kwargs_extras`); `agent/portal_tags.py:73` (`hermes_client_tag`), `:85` (`nous_portal_tags`) |
| Listagem de modelos (filtra ids "hermes") | `hermes_cli/auth_nous.py:913-936` (`/models`) |
| Modelos recomendados por plano | `hermes_cli/models.py:413` (`/api/nous/recommended-models`), `:444` |
| Multiplicador de uso por modelo (contas de janela) | `hermes_cli/model_picker_usage.py:247` (`usage_multiplier`) |
| **Conta e saldo (`/api/oauth/account`)** | `hermes_cli/nous_account.py:609-615` (`_fetch_nous_account_info`), `:656-686` (`_info_from_account_payload`), dataclasses `:33-75` (`NousPortalSubscriptionInfo`, `NousPaidServiceAccessInfo`, `NousUsageWindowInfo`), claims do JWT `:618-653` |
| **Cobrança (`/api/billing/*`)** | `hermes_cli/nous_billing.py:344` (`get_billing_state`), `:382` (`get_subscription_state`), `:352-437` (top-up, keep going, charge, upgrade) |
| **Cabeçalhos `x-nous-credits-*`** | `agent/credits_tracker.py:536-560` (`_HEADER_FIELDS`), `:563` (`x-nous-credits-window-gauges`), `:602-648` (`parse_credits_headers`) |
| **Medidores da janela** | `agent/usage_gauges.py:49` (`parse_gauges`), `:99` (`binding_gauge`), `:112` (`_WORDS`: ids `day`/`week`/`month`/`top_tier`) |
| Captura dos cabeçalhos (stream, não stream, 402/403) | `agent/chat_completion_helpers.py:2877-2880` (`_chat_stream_created`), `agent/chat_completion_headers.py`, `agent/turn_api_error.py:98-104` |
| **Exibição ao usuário (`/usage`, `/billing`)** | `agent/account_usage_nous.py:259` (`nous_credits_lines`), `:321` (`nous_usage_lines`); avisos em `agent/credits_tracker.py:440` (`evaluate_credits_notices`) |
| Regras de bloqueio da janela | `agent/plan_limits.py` |
| **Erros 402/404/429 e cota** | `agent/error_classifier.py:163` (`usage_window_and_credits_exhausted`), `:166-177` (`_BILLING_ERROR_CODES`, `insufficient_credits_for_paid_model`), `:980` (`_nous_welcome_tier`), `:1412` (`_status_429`), `:1464` (`_classify_402`) |
| Cooldown de rate limit da Nous | `agent/nous_rate_guard.py:49-57` (`x-ratelimit-reset-requests-1h`, `retry-after`), `:60` (`record_nous_rate_limit`), `:126` (`is_genuine_nous_rate_limit`) |
| Cabeçalhos `x-ratelimit-*` | `agent/rate_limit_tracker.py:89` (`parse_rate_limit_headers`) |
| Troca de modelo pelo gateway | `hermes_cli/anon_auth.py:795` (`x-nous-model-switch`), `:800` (`WELCOME_TIER_GATE_REASONS`) |
| Retries | `agent/retry_utils.py:30` (`parse_retry_after_seconds`), `:122` (`jittered_backoff`) |
| Telemetria | nenhum SDK de telemetria no código do agente; a identificação vai no corpo (`tags`) |
