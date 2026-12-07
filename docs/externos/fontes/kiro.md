---
nome: kiro
origem: https://github.com/aws/amazon-q-developer-cli (fonte aberta, antecessor) e https://prod.download.cli.kiro.dev/stable/ (Kiro CLI, binário fechado)
versao: amazon-q-developer-cli v1.19.7; Kiro CLI 3.8.2 (BUILD_HASH 5a664058830e91cd31d229bd8f83131514060fd7, 2026-12-03)
commit: cf39ab6297ee7654fcbeed253445d35fe5c92b07 (v1.19.7)
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/kiro
---

# Mapa de fontes: Kiro

Dono: `sub-kiro`. Dossiê: [sub-kiro](../assinatura/sub-kiro.md).

O Kiro CLI atual (3.x) é **código fechado**, distribuído como binário Rust. O único código-fonte público é o do antecessor `amazon-q-developer-cli` (congelado em v1.19.7, 2025-11-17), que usa os mesmos clientes Smithy do CodeWhisperer. Por isso o mapa tem duas partes: o código aberto (com `arquivo:linha`) e o binário do Kiro CLI (com strings âncora, já que não há linhas). As strings do binário revelam nomes de arquivos-fonte (`crates/chat-cli-v2/src/...`) que ajudam a localizar a lógica, mas não o código.

Nunca execute o binário nem instale nada.

## Como atualizar

```sh
# Fonte aberta (antecessor, congelado)
git clone --depth 1 --branch v1.19.7 https://github.com/aws/amazon-q-developer-cli tmp/fontes/kiro/amazon-q-developer-cli

# Kiro CLI (binário): versão atual em stable/latest/manifest.json
curl -fsSL https://prod.download.cli.kiro.dev/stable/latest/manifest.json   # campo "version"
V=3.8.2; mkdir -p tmp/fontes/kiro/kiro-cli-$V && cd tmp/fontes/kiro/kiro-cli-$V \
  && curl -fsSLO https://prod.download.cli.kiro.dev/stable/$V/kirocli-x86_64-linux.tar.gz \
  && tar xzf kirocli-x86_64-linux.tar.gz && rm kirocli-x86_64-linux.tar.gz
strings -n 6 kirocli/bin/kiro-cli > ../kiro-cli-$V.strings.txt
```

Atenção: o caminho `stable/latest/<versão>/...` responde 403; use `stable/<versão>/...`. O pacote Linux x86_64 tem ~142 MB (208 MB extraído).

## Estrutura

| Caminho em `tmp/fontes/kiro/` | Conteúdo |
|---|---|
| `amazon-q-developer-cli/crates/chat-cli/` | CLI antigo: auth, api_client, chat, telemetria |
| `amazon-q-developer-cli/crates/amzn-codewhisperer-client/` | Cliente Smithy gerado do plano de controle (ListAvailableModels, GetUsageLimits, GetProfile...) |
| `amazon-q-developer-cli/crates/amzn-codewhisperer-streaming-client/` | Cliente Smithy gerado do streaming (GenerateAssistantResponse, eventos, erros) |
| `kiro-cli-3.8.2/kirocli/bin/kiro-cli` | Binário do Kiro CLI 3.8.2 (fechado) |
| `kiro-cli-3.8.2.strings.txt` | `strings -n 6` do binário, para grep |

As strings do binário ficam concatenadas sem separador; para contexto use um script Python que imprima N caracteres ao redor do casamento (o `grep -o` com `.{0,200}` estoura o limite do ugrep).

## Onde fica

### Código aberto (v1.19.7, `amazon-q-developer-cli/crates/`)

| Assunto | Arquivo:linha |
|---|---|
| Login OIDC (register, device authorization, token) | `chat-cli/src/auth/builder_id.rs:172` (registro), `:241` (device authorization), `:319` (load + refresh) |
| Escopos, start URL | `chat-cli/src/auth/consts.rs:11` (`SCOPES`), `:22` (`START_URL`) |
| Endpoint de inferência por região | `chat-cli/src/api_client/endpoints.rs:17-25` (`q.us-east-1`, `q.eu-central-1`), `:27-58` (escolha pelo ARN do perfil) |
| Montagem da requisição de chat | `chat-cli/src/api_client/mod.rs:384` (`send_message`), `:416-418` (`generate_assistant_response`, `profile_arn`) |
| User-Agent e app name | `chat-cli/src/aws_common/mod.rs:12` (`AmazonQ-For-CLI`), `chat-cli/src/aws_common/user_agent_override_interceptor.rs`, `chat-cli/src/request.rs:64` |
| Header de opt-out | `chat-cli/src/api_client/mod.rs:76` (`x-amzn-codewhisperer-optout`) |
| Listagem de modelos | `chat-cli/src/api_client/mod.rs:277` (`list_available_models`), `:312` (cache); forma: `amzn-codewhisperer-client/src/types/_model.rs` (`rate_multiplier`, `rate_unit`, `token_limits`, `supports_prompt_cache`) |
| Cota/uso: operação | `amzn-codewhisperer-client/src/operation/get_usage_limits.rs:194-252` (POST `/` + query, `x-amz-target: AmazonCodeWhispererService.GetUsageLimits`); entrada `.../get_usage_limits/_get_usage_limits_input.rs:5-14`; saída `.../_get_usage_limits_output.rs:5-21` |
| Cota/uso: tipos | `amzn-codewhisperer-client/src/types/_usage_breakdown.rs`, `_usage_limit_list.rs`, `_free_trial_info.rs`, `_subscription_info.rs`, `_overage_configuration.rs`, `_resource_type.rs` (`AGENTIC_REQUEST`, `CREDIT`, `SPEC`, `VIBE`) |
| Cota/uso: exibição | não há no v1.19.7 (o CLI antigo não chama GetUsageLimits) |
| Status de assinatura no fim de cota | `chat-cli/src/cli/chat/mod.rs:1094` (mensagem "Monthly request limit reached", reset no dia 1), `:3887` (`create_subscription_token`) |
| Classificação de erros (cota, sobrecarga, contexto) | `chat-cli/src/api_client/mod.rs:530-563`, testes `:730-780` |
| Retries | `chat-cli/src/api_client/retry_classifier.rs:11-14` (marcadores), `:33-70` (não repete em `MONTHLY_REQUEST_COUNT`, repete 500 de sobrecarga) |
| Motivos de erro | `amzn-codewhisperer-streaming-client/src/types/_throttling_exception_reason.rs`, `_service_quota_exceeded_exception_reason.rs`, `_access_denied_exception_reason.rs`, `_validation_exception_reason.rs` |
| Eventos do stream | `amzn-codewhisperer-streaming-client/src/types/_chat_response_stream.rs:8-38`; uso em `_metering_event.rs` (`usage`, `unit`) e `_token_usage.rs` |
| Telemetria | `chat-cli/src/telemetry/` |

### Binário Kiro CLI 3.8.2 (strings âncora em `kiro-cli-3.8.2.strings.txt`)

| Assunto | Âncora (`grep -n`) | O que mostra |
|---|---|---|
| Hosts por serviço | `runtime.us-east-1.kiro.dev`, `management.us-east-1.kiro.dev`, `https://q.us-east-1.amazonaws.com` (fonte: `crates/chat-cli-v2/src/api_client/endpoints.rs`) | Três famílias de host: KRS (runtime), CPS/plano de controle (management) e o legado CodeWhisperer (q.*) |
| Configurações de endpoint | `api.codewhisperer.service`, `api.krs.service`, `api.cps.service`, `api.kiroauth.service`, `auth.portalUrl` | Overrides por serviço |
| Login social / portal | `prod.us-east-1.auth.desktop.kiro.dev`, `KIRO_AUTH_PORTAL_URL` | Serviço de auth próprio da Kiro |
| API key | `KIRO_API_KEY is set but your stored login takes precedence` | Login guardado vence a env var |
| User-Agent | `KiroCLI/3.8.2 KAS/`, `md/appVersion-3.8.2 app/AmazonQ-For-CLI` (`crates/chat-cli-v2/src/aws_common/user_agent_override_interceptor.rs`) | Partes do UA |
| Headers próprios | `x-amzn-kiro-agent-mode`, `x-amzn-kiro-profile-arn`, `x-amzn-kiro-attempt`, `x-amzn-kiro-fallback` | Headers enviados |
| Operações | `AmazonCodeWhispererService.GetUsageLimits`, `AmazonCodeWhispererStreamingService.GenerateAssistantResponse`, `AmazonCodeWhispererService.ListAvailableProfiles`, `AmazonCodeWhispererService.GetProfile` | Targets awsJson1_0 |
| Cota/uso: exibição `/usage` | `crates/chat-cli-v2/src/agent/acp/commands/usage.rs`, `Estimated Usage | resets on`, `Overages credits:`, `credits used, expires in`, `Manage your plan or purchase add-on credits at https://app.kiro.dev/account/usage`, `billingCycleReset` | Campos que o CLI lê e mostra |
| Cota/uso: campos | `overage_charges`, `overage_rate`, `next_date_reset`, `overage_cap_with_precision`, `free_trial_info`, `bonuses`, `overage_credits`, `add_on_total_limit`, `add_on_total_usage` | Forma Rust da resposta de GetUsageLimits |
| Modelos | `rate_multiplier`, `rate_unit`, `token_limits`, `supports_prompt_caching`, `Returning cached model list` | Listagem com multiplicador de crédito |
| Erros de cota | `MONTHLY_REQUEST_COUNT` (`crates/chat-cli-v2/src/api_client/retry_classifier.rs:37/56`), `The monthly usage limit has been reached`, `Too many requests have been sent recently` | Classificação e mensagens |
| Retry | `retry-after` (`crates/chat-cli-v2/src/agent/rts/mod.rs:765`), `x-amz-retry-after` | Lê retry-after |
| Telemetria | `client-telemetry.us-east-1.amazonaws.com`, `telemetry.us-east-1.kiro.dev`, `KIRO_DISABLE_TELEMETRY` | Destinos de telemetria |
