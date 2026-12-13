---
id: harness-codex
categoria: harness
entidade: Codex CLI
agente: harness-codex
thinker_ids: [codex]
revisado_em: 2026-12-13
versao_observada: codex rust-v0.177.4 (commit 50c90d2)
---

# Codex CLI (harness)

Especificação mantida pelo agente `harness-codex` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Codex CLI é o projeto `openai/codex` (Rust, `codex-rs/`). Última estável: `rust-v0.177.4` (2026-12-12, commit `50c90d2`). Desde o corte (0.175.0) saíram 0.176.0, 0.176.1, 0.177.0, 0.177.1, 0.177.3 e 0.177.4; nenhuma mudou o contrato com um gateway (as notas tratam de TUI, plugins, MCP e do modelo padrão GPT-6.3 Astra).
- Para um gateway, o Codex fala **somente a API Responses** (`POST {base_url}/responses`, SSE). Não manda `instructions` no topo: o prompt base vai como primeiro item de `input`, com papel `developer`.
- **Catálogo:** com `base_url` HTTPS sem query (ou `model_catalog_url` de mesma origem), o Codex chama `GET {base_url}/models?client_version=<x.y.z>` e exige o formato nativo `{"models":[ModelInfo]}`. Cada modelo precisa de `base_instructions` (ou `model_messages.instructions_template`), senão o catálogo inteiro é rejeitado. O formato OpenAI (`{object,data}`) falha em silêncio e o seletor mostra o catálogo embutido da OpenAI (G7).
- **Gasto e limites:** `usage_url` lê o gasto mensal em formato próprio; limites vêm de cabeçalhos `x-<id>-primary-*` na resposta de `/responses`. O evento SSE `codex.rate_limits` só é lido no transporte WebSocket (correção em relação à revisão anterior).
- **Compactação:** `POST /responses/compact` não existe mais no cliente. A compactação remota "v2" é um `POST /responses` comum com o item `compaction_trigger`; em provedor customizado ela vem desligada e o Codex compacta localmente.
- **Login no gateway:** `gateway_oauth` faz OAuth de cliente público (código de autorização com PKCE S256 em loopback, ou device code) contra URLs escritas no `config.toml`; sem descoberta nem registro dinâmico.
- Sessão e retentativas seguem iguais: `session-id`, `thread-id`, `x-client-request-id`, `prompt_cache_key`; 5xx e transporte retentados 4 vezes, **429 nunca**.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Codex repository (código em `codex-rs/`) | <https://github.com/openai/codex> | tag `rust-v0.177.4`, commit `50c90d2` (2026-12-12) |
| Releases | <https://github.com/openai/codex/releases> | `rust-v0.177.4` (2026-12-12); notas de 0.176.0 a 0.177.4 lidas |
| `docs/config.md` do repositório | <https://github.com/openai/codex/blob/main/docs/config.md> | só ponteiro para os docs do site (sem mudança) |
| Referência de configuração (o endereço `developers.openai.com/codex/config-*` agora redireciona para cá) | <https://learn.chatgpt.com/docs/config-file/config-reference>, <https://learn.chatgpt.com/docs/config-file/config-advanced> | 2026-12-13 |
| Guia "Connect to a gateway" (lado do usuário) | <https://learn.chatgpt.com/docs/enterprise/connect-to-a-gateway> | 2026-12-13 |
| Guia "Roll out a gateway" (lado do operador do gateway) | <https://learn.chatgpt.com/docs/enterprise/roll-out-a-gateway> | 2026-12-13 |
| Fonte de provedores | `codex-rs/model-provider-info/src/{lib,capabilities,gateway_oauth,oauth_session}.rs` | 0.177.4 |
| Fonte de catálogo | `codex-rs/model-provider/src/{models_endpoint,models_identity}.rs`, `models-manager/src/{manager,cache,model_info}.rs`, `codex-api/src/endpoint/models.rs`, `protocol/src/openai_models.rs` | 0.177.4 |
| Fonte de gasto e limites | `codex-rs/codex-api/src/endpoint/usage.rs`, `model-provider/src/usage_endpoint.rs`, `codex-api/src/rate_limits.rs`, `codex-api/src/api_bridge.rs` | 0.177.4 |
| Fonte de compactação | `codex-rs/core/src/{compact,compact_remote_v2,compact_remote_v2_attempt}.rs`, `core/src/tasks/compact.rs`, `model-provider/src/capabilities.rs` | 0.177.4 |
| Fonte de OAuth do gateway | `codex-rs/login/src/oauth_session*.rs`, `login/src/oauth/{authorization,client,device,pkce}.rs`, `model-provider/src/{gateway_auth,gateway_export,combined_auth}.rs` | 0.177.4 |
| Fonte de cabeçalhos/sessão/corpo | `codex-rs/codex-api/src/requests/headers.rs`, `endpoint/responses.rs`, `common.rs`, `core/src/client.rs`, `core/src/responses_metadata.rs`, `login/src/auth/default_client.rs` | 0.177.4 |
| Parser SSE | `codex-rs/codex-api/src/sse/responses.rs` | 0.177.4 |

## Contrato

Tudo abaixo vem do fonte da tag `rust-v0.177.4` (caminhos relativos a `codex-rs/`), salvo quando a linha cita "doc". Afirmações marcadas "doc" vêm dos guias oficiais lidos em 2026-12-13.

### Configuração do gateway

- Arquivo `~/.codex/config.toml` (CLI, app desktop e extensão). Provedor em `[model_providers.<id>]`, escolhido por `model_provider = "<id>"`; `model = "<slug>"` escolhe o modelo. A config de projeto (`.codex/config.toml`) ignora `model_provider`, `model_providers` e `openai_base_url` (doc config-advanced).
- Campos do provedor (`ModelProviderInfo`, `model-provider-info/src/lib.rs:151-245`): `name`, `base_url`, `model_catalog_url`, `usage_url`, `env_key`, `env_key_instructions`, `experimental_bearer_token`, `auth` (comando), `gateway_oauth`, `aws`, `project_id`/`location`/`credential_file` (GCP), `wire_api`, `capabilities`, `query_params`, `http_headers`, `env_http_headers`, `request_max_retries` (4), `stream_max_retries` (5), `stream_idle_timeout_ms` (300000), `websocket_connect_timeout_ms` (15000), `requires_openai_auth` (false), `supports_websockets` (false), `supports_standalone_web_search` (false). Campo desconhecido é erro.
- `capabilities` (`model-provider-info/src/capabilities.rs:13-32`): `cyber_access_programs?`, `external_web_access?`, `remote_compaction?` (`"unsupported"` | `"v2"`).
- `wire_api`: só `"responses"`; `"chat"` falha com "`wire_api = "chat"` is no longer supported" (`lib.rs:114,144`).
- `base_url` recebe `/responses`, `/models` anexados; `query_params` entram em todas as chamadas.
- URLs que recebem credencial (`base_url` para descoberta, `model_catalog_url`, `usage_url` e as do OAuth) passam por `validate_endpoint_url`: **HTTPS, ou HTTP só em loopback** (`localhost`, `127.0.0.0/8`, `::1`), sem userinfo nem fragmento (`http-client/src/lib.rs:107-128`).
- Feature `gateway_setup_wizard` (padrão `false`): oferece criar o provedor no login do terminal; o formulário só grava `name`, `base_url` e `env_key` (`app-server-protocol/src/protocol/v2/model_provider.rs:119-152`). `gateway_oauth`, `usage_url` e `capabilities` são escritos à mão.
- Overrides úteis no topo do arquivo: `model_context_window`, `model_auto_compact_token_limit`, `model_reasoning_effort`, `model_reasoning_summary`, `model_verbosity`, `model_catalog_json`, `compact_prompt`.

### Autenticação no gateway

Ordem de resolução do cabeçalho principal (`model-provider/src/auth.rs:353-376,448-460`):

| Modo | Config | O que vai na rede | Fonte |
|---|---|---|---|
| Chave por variável | `env_key = "VAR"` | `Authorization: Bearer <valor de VAR>`; variável vazia ou ausente é erro antes da chamada | `model-provider-info/src/lib.rs:545-561` |
| Token fixo | `experimental_bearer_token = "..."` | `Authorization: Bearer <token>` (desencorajado) | `lib.rs:182-185` |
| Comando | `[model_providers.<id>.auth]` com `command`, `args = []`, `timeout_ms = 5000`, `refresh_interval_ms = 300000` (0 = só após 401), `cwd` | o stdout do comando (sem espaços nas pontas) vira `Authorization: Bearer`; reexecutado a cada intervalo e após 401. Não combina com `env_key`, `experimental_bearer_token` nem `requires_openai_auth` | `protocol/src/config_types.rs:577-604`, `lib.rs:432-458` |
| Login OpenAI | `requires_openai_auth = true` | credencial ChatGPT ou chave OpenAI do `codex login` (mais `ChatGPT-Account-ID` quando houver). **Não é login no gateway** | `lib.rs:227-233` |
| Nenhum | nada | sem `Authorization` | `auth.rs:353-376` |
| OAuth do gateway | `[model_providers.<id>.gateway_oauth]` | token do gateway no cabeçalho de `delivery`, somado ao modo principal | `model-provider/src/combined_auth.rs:20-45` |

`gateway_oauth` tem duas formas exclusivas (`model-provider-info/src/gateway_oauth.rs:32-67`):

- **OAuth:** `authorization_url`, `token_url`, `client_id` (obrigatórios), `device_authorization_url?`, `resource?`, `scopes = []`, `redirect_port?` (não pode ser 0), `credentials_store = "keyring"` (padrão) | `"file"`, `delivery`.
- **Comando:** `credential_export = { command, args = [], timeout_ms = 30000 }` mais `delivery`. O comando imprime um token (ASCII sem espaços); fica em memória e é reexecutado uma vez após 401 (`model-provider/src/gateway_export.rs:38-67`).
- `delivery` (`gateway_oauth.rs:88-109`): `{ kind = "header", name, scheme = "Bearer" }` (padrão `Authorization` + `Bearer`) ou `{ kind = "cookie", name }` (vira `Cookie: <name>=<token>`).
- Restrições (`gateway_oauth.rs:178-265`): exige `base_url` válido; proibido com AWS. Com entrega `Authorization: Bearer` não combina com `env_key`, `experimental_bearer_token`, `auth` nem `requires_openai_auth`, e `model_catalog_url`/`usage_url` precisam ter a **mesma origem** (esquema, host e porta) do `base_url`. Em outro cabeçalho, os nomes `authorization`, `proxy-authorization`, `cookie`, `host`, `chatgpt-account-id`, os de framing e os prefixos `x-codex-`, `x-openai-`, `sec-websocket-` são reservados.

Fluxo OAuth (cliente público, sem `client_secret`; não há descoberta `.well-known` nem registro dinâmico):

| Passo | Chamada | Detalhes | Fonte |
|---|---|---|---|
| Autorização | navegador em `GET {authorization_url}?response_type=code&client_id=…&redirect_uri=…&code_challenge=…&code_challenge_method=S256&state=…[&scope=a b][&resource=…]` | `redirect_uri = http://127.0.0.1:<porta>/callback` (porta efêmera, ou `redirect_port`); `state` e verificador aleatórios (base64url); a `authorization_url` não pode já conter esses parâmetros | `login/src/oauth/authorization.rs:22-49`, `login/src/oauth_session.rs:445-465,547-581` |
| Callback | `GET /callback?code=…&state=…` (ou `error`) no loopback | `state` diferente = 400 e continua esperando; espera de até 10 min | `login/src/oauth_session_callback.rs:16-95` |
| Token | `POST {token_url}`, `application/x-www-form-urlencoded`: `grant_type=authorization_code`, `client_id`, `code`, `redirect_uri`, `code_verifier`, `resource?` | timeout de 20 s, sem seguir redirecionamento | `login/src/oauth/client.rs:79-131`, `oauth_session.rs:64,482-490` |
| Resposta do token | `{access_token, token_type?, refresh_token?, expires_in?}` | `access_token` vazio, `token_type` diferente de `bearer` ou `expires_in: 0` são rejeitados; sem `expires_in` o token não expira localmente | `login/src/oauth_session_token.rs:28-96` |
| Refresh | `POST {token_url}`: `grant_type=refresh_token`, `client_id`, `refresh_token`, `resource?` | 30 s antes de expirar, ou após 401; o `refresh_token` antigo é mantido se a resposta não trouxer outro. `400` com `invalid_grant`, `unauthorized_client` ou `unsupported_grant_type` exige novo login ("Gateway sign-in required…") | `oauth_session.rs:63,324-405` |
| Device code (RFC 8628) | `POST {device_authorization_url}` (`client_id`, `scope`, `resource?`), depois polling em `{token_url}` com `grant_type=urn:ietf:params:oauth:grant-type:device_code` | resposta padrão (`device_code`, `user_code`, `verification_uri`, `interval`, `expires_in`); `verification_uri` precisa ser HTTPS ou loopback; `unsupported_grant_type`/`unauthorized_client` faz cair para o navegador | `login/src/oauth/device.rs:125-220` |

- Guarda no cliente (`login/src/oauth_session_storage.rs:75-97,177`): por padrão cifrado com segredo do keyring do sistema, sob o nome `PROVIDER_OAUTH_<sha256>`; com `credentials_store = "file"`, texto puro em `$CODEX_HOME/secrets/gateway_oauth.json` (mapa `credential_id` → `{access_token, authorization_id, refresh_token?, expires_at?}`). O `credential_id` é o SHA-256 de `codex_home`, `authorization_url`, `token_url`, `client_id`, `resource` e `scopes` (`oauth_session.rs:409-428`): mudar qualquer um pede novo login.
- O login é disparado ao iniciar o `codex` com o provedor selecionado (tela de onboarding) ou pelos RPCs `account/gatewayOAuth/*` do app-server; a busca de catálogo e de gasto nunca abre navegador (`models_endpoint.rs:127-132`, `usage_endpoint.rs:38-41`). Visto no Codex 0.177.4 real contra o Thinker (captura 2026-12-13): a tela de login aparece no primeiro envio, por código de dispositivo; `codex login` ignora o `gateway_oauth` e vai à OpenAI; com `model_catalog_url`, o seletor `/model` lista `auto` e os modelos do Thinker.

### Seleção de modelo e catálogo

- O slug vem de `model` (config, `-m`, `/model`). Sem `model`, vale o primeiro modelo visível do catálogo por `priority`.
- **Quando o Codex busca o catálogo no gateway** (`model-provider/src/models_endpoint.rs:89-109`): provedor não-OpenAI e (a) `base_url` com esquema `https` e sem query, ou (b) `model_catalog_url` válido de mesma origem do `base_url`. `http://localhost:2099/v1` **não** dispara a busca implícita (a condição exige `https`), mas dispara com `model_catalog_url = "http://localhost:2099/v1/models"`. `http://` em LAN nunca dispara. A feature `api_key_model_discovery` (estável, ligada por padrão) desliga a busca se posta em `false` (`features/src/lib.rs:1777-1782`, `models-manager/src/manager.rs:1055-1060`).
- **Pedido:** `GET {base_url}/models?client_version=<major.minor.patch>` (sufixo de pré-release removido; com `model_catalog_url` a URL é usada como está, mais `query_params` e `client_version`) (`codex-api/src/endpoint/models.rs:33-67`, `models-manager/src/lib.rs:26-33`). Cabeçalhos: os padrão do cliente (`originator`, `User-Agent`), `http_headers`/`env_http_headers` do provedor e a credencial. **Não** vão `session-id`, `thread-id`, `x-codex-*` nem `If-None-Match`. Timeout total de 5 s (inclui as retentativas de `request_max_retries`), corpo limitado a 1 MiB na busca implícita, redirecionamento recusado (`models_endpoint.rs:51,133-142,186-192,279-293`).
- **Resposta exigida:** JSON com `models: [ModelInfo]` no topo (`ModelsResponse`, `protocol/src/openai_models.rs:1038-1045`). Chaves extras no topo ou dentro de cada modelo são ignoradas (não há `deny_unknown_fields`), então um corpo híbrido `{"object":"list","data":[…],"models":[…]}` decodifica. Slugs vazios ou repetidos rejeitam o catálogo ("model catalog must contain unique, non-empty model slugs", `models_endpoint.rs:311-320`).
- **Instruções obrigatórias:** cada modelo precisa de `base_instructions` (string, chave legada ao lado dos campos de `ModelInfo`) ou de `model_messages.instructions_template`; sem nenhuma das duas a decodificação inteira falha com "model `<slug>` is missing both `base_instructions` and `model_messages.instructions_template`" (`openai_models.rs:1101-1140`). String vazia decodifica, mas o Codex então não envia prompt base (`core/src/client.rs:1315`). O prompt padrão do Codex é `models-manager/prompt.md` (Apache-2.0); o guia do operador manda preservar as instruções de origem.

Campos de `ModelInfo` (`protocol/src/openai_models.rs:425-540`):

| Campo | Tipo e valores | Obrigatório | Default / efeito |
|---|---|---|---|
| `slug` | string única | sim | id enviado em `model` |
| `display_name` | string | sim | nome no seletor |
| `supported_reasoning_levels` | `[{effort, description}]`; `effort`: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `ultra`, `persistent` ou texto livre; os dois campos são obrigatórios | sim | pode ser `[]` |
| `shell_type` | `unified_exec` (aceita `default`, `local`, `shell_command`) ou `disabled` | sim | ferramenta de shell |
| `visibility` | `list`, `hide`, `none` | sim | só `list` aparece no seletor |
| `supported_in_api` | bool | sim | `false` some do seletor fora do login ChatGPT (`openai_models.rs:1213-1218`) |
| `priority` | inteiro | sim | ordem crescente; o primeiro visível é o padrão |
| `support_verbosity` | bool | sim | permite `text.verbosity` |
| `truncation_policy` | `{mode: "bytes" \| "tokens", limit: int}` | sim | corte de saída de ferramenta (embutido usa `tokens`/10000) |
| `experimental_supported_tools` | `[string]` | sim | `[]` para gateway |
| `base_instructions` | string | sim (ou `model_messages.instructions_template`) | prompt base |
| `description` | string \| null | não | |
| `default_reasoning_level` | effort \| null | não | sem ele, `none` |
| `default_verbosity` | `low` \| `medium` \| `high` \| null | não | |
| `apply_patch_tool_type` | `freeform` \| null | não | `freeform` = ferramenta `custom` `apply_patch` |
| `context_window` | int | não | sem ele usa `max_context_window`; sem os dois não há janela conhecida |
| `max_context_window` | int | não | teto para `model_context_window` da config |
| `auto_compact_token_limit` | int | não | limitado a 90% da janela; sem ele, 90% |
| `effective_context_window_percent` | int | não | 95 |
| `input_modalities` | `[text \| image \| audio]` | não | `["text","image"]` |
| `supports_reasoning_summary_parameter` | bool | não | `true` |
| `default_reasoning_summary` | `auto` \| `concise` \| `detailed` \| `none` | não | `auto` |
| `web_search_tool_type` | `text` \| `text_and_image` | não | `text` |
| `service_tiers` | `[{id, name, description}]` | não | `[]` |
| `additional_speed_tiers` | `[string]` | não | `[]` (obsoleto) |
| `default_service_tier` | string | não | |
| `upgrade` | `{model, migration_markdown, retirement_at?}` \| null | não | aviso de migração |
| `availability_nux` | `{message}` \| null | não | |
| `model_messages` | objeto (`instructions_template` e textos de UI) | não | |
| `use_responses_lite` | bool | não | `false`. `true` move as ferramentas para um item `additional_tools`, manda `x-openai-internal-codex-responses-lite` e força `parallel_tool_calls:false`: não ligar num gateway |
| `supports_search_tool`, `supports_image_detail_original`, `supports_experimental_context`, `supports_reasoning_effort_updates`, `include_skills_usage_instructions`, `include_plugin_usage_instructions`, `deferred_message_user_tools`, `node_repl_auto_review_required`, `node_repl_disabled` | bool | não | `false` |
| `include_apps_usage_instructions` | bool | não | `true` |
| `comp_hash`, `auto_review_model_override`, `model_specialty` | string | não | |
| `tool_mode` | `direct` \| `code_mode` \| `code_mode_only` | não | valor desconhecido vira ausente |
| `multi_agent_version` | `disabled` \| `v1` \| `v2` \| `v3` | não | idem |
| `multi_agent_reasoning_effort`, `multi_agent_tools_in_code_mode`, `code_mode_all_tools_schema`, `compress_skill_paths`, `guardian`, `available_access_programs` | vários | não | recursos da OpenAI |

- **Sucesso:** o catálogo do gateway **substitui** o embutido (sem mistura, `models-manager/src/manager.rs:1103-1119`). Um slug fora do catálogo ainda é aceito: casa por prefixo mais longo e, se não casar, recebe metadados sintéticos (`manager.rs:747-760,1361-1374`).
- **Cache e ETag:** o resultado é gravado em `$CODEX_HOME/models_cache.json` com TTL de 300 s, a versão do cliente, uma identidade (hash do provedor e da credencial) e o cabeçalho `ETag` da resposta (`manager.rs:46-47`, `cache.rs:88-110`, `endpoint/models.rs:117-121`). Se uma resposta de `/responses` trouxer `X-Models-Etag`: igual ao ETag guardado renova o TTL (quando o cache já passou da metade), diferente força nova busca (`sse/responses.rs:48-52`, `core/src/session/turn.rs:3915-3920`, `manager.rs:820-856`, `cache.rs:200-221`). Sem `X-Models-Etag`, o catálogo é rebuscado quando o cache vence e alguém pede a lista (início de sessão, `/model`).
- **Falha** (`manager.rs:944-1015`):
  - 401/403: o catálogo do gateway é descartado (memória e cache) e o seletor volta ao embutido; a inferência continua.
  - Qualquer outro erro, inclusive corpo no formato OpenAI (`{"object":"list","data":[…]}`, que falha com "failed to decode models response: …" por faltar `models`): na busca implícita só um log de nível debug ("gateway model catalog unavailable"); fica valendo o último catálogo bom ou, na primeira vez, o **embutido da OpenAI**. Com `model_catalog_url` explícito o erro é registrado ("failed to refresh available models") e não há catálogo embutido de reserva.
- **Metadados sintéticos** (slug sem entrada; `models-manager/src/model_info.rs:101-159`): janela 272.000, sem `apply_patch` freeform, sem níveis de raciocínio, sem verbosidade, `truncation_policy` 10.000 bytes, prompt base padrão, e o aviso "Model metadata for `<slug>` not found. Defaulting to fallback metadata…".
- **Overrides da config ganham do catálogo** (`model_info.rs:20-45`): `model_context_window` substitui o `context_window` de qualquer modelo (limitado a `max_context_window`), assim como `model_auto_compact_token_limit`.
- `model_catalog_json = "/caminho/absoluto.json"`: mesmo formato `{"models":[…]}` lido de arquivo; tem precedência sobre a URL e desliga a busca (`model-provider/src/provider.rs:742-753`, `core/src/config/mod.rs:2425-2451`; doc).

### Gasto e limites

- `usage_url` (`model-provider-info/src/lib.rs:172-175,368-379`): URL completa do gasto do usuário atual ("tipicamente `/v1/usage/me`"). Só em provedor customizado com autenticação própria; recusado com `requires_openai_auth`, AWS ou GCP. Não consta da referência de configuração do site (só do fonte).
- Pedido (`model-provider/src/usage_endpoint.rs:20-93`): `GET {usage_url}` mais os `query_params` do provedor, com a credencial do provedor, `originator` e `User-Agent`; timeout de 5 s, corpo até 64 KiB, redirecionamento recusado. É disparado por `/status` (RPC `account/rateLimits/read`, `app-server/src/request_processors/account_processor.rs:1228-1249`).
- Resposta exigida (`codex-api/src/endpoint/usage.rs:25-121`): ver bloco `GET {usage_url}` em "Formato na rede". Qualquer desvio: "Invalid monthly usage response from the gateway".
- Exibição: limite mensal com `used`, `limit` (`unlimited` quando `effective_usage_limit` é `null`), percentual restante e a data de `period_end` (`app-server/.../account_processor/usage.rs:8-46`).
- **Limites por cabeçalho** (`codex-api/src/rate_limits.rs`), lidos dos cabeçalhos da resposta HTTP de `/responses` antes do stream (`sse/responses.rs:47,80-82`):

| Cabeçalho | Formato | Observação |
|---|---|---|
| `x-codex-primary-used-percent` | decimal (`f64` finito), ex. `12.5` | pode passar de 100; sem ele a janela não existe |
| `x-codex-primary-window-minutes` | inteiro | duração da janela |
| `x-codex-primary-reset-at` | inteiro, Unix em **segundos** | não há variante `reset-after-seconds` |
| `x-codex-secondary-used-percent`, `-window-minutes`, `-reset-at` | idem | segunda janela |
| `x-codex-limit-name` | texto | rótulo da família |
| `x-<id>-primary-*`, `x-<id>-secondary-*`, `x-<id>-limit-name` | idem | qualquer `x-<id>-primary-used-percent` cria a família `<id>` (minúsculas, `-` vira `_`) (`rate_limits.rs:263-272`) |
| `x-codex-credits-has-credits`, `x-codex-credits-unlimited` | `true`/`false`/`1`/`0` | os dois são obrigatórios para haver créditos; só com prefixo `x-codex-` |
| `x-codex-credits-balance` | texto | saldo |
| `x-codex-active-limit` | id da família | lido só no 429 `usage_limit_reached` |
| `x-codex-rate-limit-reached-type` | `rate_limit_reached`, `workspace_owner_credits_depleted`, `workspace_member_credits_depleted`, `workspace_owner_usage_limit_reached`, `workspace_member_usage_limit_reached` | idem |
| `x-codex-promo-message` | texto | idem |

- Uma janela só é aceita se `used-percent` existir e houver algum dado não nulo (percentual diferente de 0, minutos diferentes de 0 ou `reset-at`) (`rate_limits.rs:195-217`). Limites de provedor customizado aparecem em `/status` desde 0.175.0 (notas da versão, #65091).
- **Evento SSE `codex.rate_limits`:** existe, com a forma `{type:"codex.rate_limits", plan_type?, rate_limits?:{primary?:{used_percent, window_minutes?, reset_at?}, secondary?}, credits?:{has_credits, unlimited, balance?}, metered_limit_name?, limit_name?}` (`rate_limits.rs:104-169`), mas só é tratado no transporte **WebSocket** (`endpoint/responses_websocket.rs:1246-1250`). No SSE por HTTP ele cai em "unhandled responses event" e é ignorado (`sse/responses.rs:585-590`).

### Compactação

- `POST /responses/compact` **não existe** na tag: a implementação antiga foi removida (PR openai/codex#44273, merge em 2026-09-09) e não há nenhuma ocorrência do caminho no fonte.
- A escolha é pela capacidade `remote_compaction` do provedor (`model-provider/src/capabilities.rs:45-66`): padrão `v2` para OpenAI e hosts Azure, **`unsupported` para qualquer outro**; `[model_providers.<id>.capabilities] remote_compaction = "v2"` liga num provedor customizado. Não há mais feature flag (`remote_compaction_v2` é chave removida e ignorada, `features/src/lib.rs:857,2722-2726`).
- **`unsupported` (padrão do Thinker):** compactação local, um turno normal `POST /responses` cujo `input` é o histórico mais uma mensagem de usuário com o prompt de resumo (`compact_prompt` ou o embutido); a resposta em texto vira o resumo (`core/src/tasks/compact.rs:78-93`, `core/src/compact.rs:134-141`).
- **Como reconhecer um pedido de compactação** (local ou v2): o JSON do cabeçalho `x-codex-turn-metadata` (repetido em `client_metadata["x-codex-turn-metadata"]`) traz `"request_kind":"compaction"` e `"compaction":{trigger: manual|auto, reason: user_requested|context_limit|model_downshift|comp_hash_changed, implementation: responses|responses_compaction_v2, phase: standalone_turn|pre_turn|mid_turn|post_turn, strategy: memento|prefix_compaction}` (`core/src/responses_metadata.rs:120-132,175-183,489-534`, `analytics/src/facts.rs:455-494`, `core/src/compact.rs:354`). `x-openai-subagent: compact` **não** vai numa sessão comum: esse cabeçalho depende da origem da sessão, não do tipo do pedido (`responses_metadata.rs:543-548`).
- **`v2`:** `POST /responses` comum (stream, mesmos cabeçalhos, mesmo modelo) com `{"type":"compaction_trigger"}` como último item de `input` (`core/src/compact_remote_v2_attempt.rs:276-278`). A resposta precisa conter exatamente um item `compaction` e terminar em `response.completed`; ver "Formato na rede".
- **Sem fallback de v2 para local.** Se a v2 falha, o turno falha com "Error running remote compact task"; só na OpenAI há uma nova tentativa com o modelo atual (`core/src/compact_model_fallback.rs:10-36`).
- Disparo: `/compact` manual, ou automático quando o uso passa de `auto_compact_token_limit` (90% da janela se ausente).

### Cabeçalhos e sessão

| Cabeçalho / campo | Valor | Quando | Fonte |
|---|---|---|---|
| `originator` | `codex_cli_rs` (padrão), `codex_exec` (`codex exec`), ou o nome do cliente app-server (extensão, desktop) | **toda** chamada HTTP, inclusive `/models` e `usage_url` | `login/src/auth/default_client.rs:42,493-507` |
| `User-Agent` | `<originator>/<versão> (<SO> <versão do SO>; <arq>) <terminal>` | toda chamada | `default_client.rs:152-178` |
| `session-id` | id da sessão (UUID) | `/responses` | `codex-api/src/requests/headers.rs:30` |
| `thread-id` | id da thread | `/responses` | `headers.rs:33` |
| `x-client-request-id` | = thread id | `/responses` | `codex-api/src/endpoint/responses.rs:106` |
| `x-openai-subagent` | `review`, `compact`, `memory_consolidation`, `collab_spawn` ou rótulo | só quando a **sessão** é de subagente (não marca a compactação de uma sessão comum) | `headers.rs:39-53`, `core/src/responses_metadata.rs:543-548` |
| `x-codex-parent-thread-id` | thread-mãe | subagente | `core/src/responses_metadata.rs:475-480` |
| `x-codex-window-id`, `x-codex-turn-metadata` | id da janela; JSON ASCII do turno | sempre / quando há | `core/src/responses_metadata.rs:456-470` |
| `x-codex-exclude` | `tools` ou `tools,usage.attribution` | `/responses` | `client.rs:3065-3075` |
| `x-codex-exclude-stream-fields` | `delta.sequence_number,reasoning.added.encrypted_content` | `/responses`, salvo override em `http_headers` | `client.rs:3092-3103` |
| `x-codex-beta-features`, `x-codex-turn-state` | features beta; token pegajoso só se o servidor devolver | condicional | `client.rs:3076-3088` |
| `x-codex-installation-id` | id da instalação | **só para hosts da OpenAI** | `client.rs:3037-3056` |
| `prompt_cache_key` (corpo) | session id | corpo | `client.rs:1413` |
| `client_metadata` (corpo) | mapa com `x-codex-installation-id`, `session_id`, `thread_id`, `x-codex-window-id`, `turn_id`, subagente, thread-mãe | sempre | `responses_metadata.rs:418-455` |

- Para reconhecer o Codex em `GET /models`: query `client_version` (só o Codex manda) e `originator`/`User-Agent`. Cabeçalhos de sessão não vão nessa chamada.
- Até ~0.130 os cabeçalhos eram `session_id`/`thread_id` (sublinhado); o Thinker lê os dois.

### Outros endpoints

- `POST {base_url}/responses`: inferência e compactação (local ou v2).
- `GET {base_url}/models?client_version=…`: só com `base_url` HTTPS ou `model_catalog_url`.
- `GET {usage_url}`: só se configurado.
- OAuth do gateway (`authorization_url`, `token_url`, `device_authorization_url`): só se `gateway_oauth` estiver configurado.
- Telemetria vai para a OpenAI, não para o gateway (desde 0.177.0 o OTel pode ser exportado por um gateway gerenciado, #66513, fora do escopo de `model_providers`).

### Recursos usados

- Corpo Responses (`codex-api/src/common.rs:408-437`; campos de roteamento primeiro de propósito): `model`, `stream: true`, `service_tier?`, `input`, `tools?`, `tool_choice: "auto"`, `parallel_tool_calls`, `reasoning`, `store: false`, `stream_options?` (só OpenAI), `include` (`reasoning.encrypted_content`; `output.encrypted_content` só OpenAI), `prompt_cache_key?`, `prompt_cache_options?` (`{ttl}`), `text?`, `client_metadata`, `access_programs?`/`request_country?` (omitidos fora da OpenAI). Sem `instructions` e sem `previous_response_id` por HTTP.
- Ferramentas: `function`, `namespace`, `tool_search`, `web_search`, `custom` (freeform `apply_patch` quando o modelo declara `apply_patch_tool_type`). Itens de entrada: `message`, `function_call`/`function_call_output`, `custom_tool_call`/`custom_tool_call_output`, `reasoning` (com `encrypted_content`), `input_image`, `compaction`, `compaction_trigger` (só v2).

### Erros e retentativas

- HTTP: `request_max_retries` 4, backoff exponencial a partir de 200 ms; retenta 5xx e transporte; **não retenta 429** (`model-provider-info/src/lib.rs:519-525`).
- 429 (`codex-api/src/api_bridge.rs:235-292`): corpo `{"error":{"type":"usage_limit_reached", "plan_type"?, "resets_at"?: <unix s>, "limit_window_minutes"?}}` vira erro de limite com horário de volta; `type` ou `code` `insufficient_quota` (ou `credit_balance_exhausted`, `organization_usage_limit_exceeded`) vira "quota exceeded"; qualquer outro 429 vira erro final de limite de retentativas.
- 503 com `error.code` `server_is_overloaded` ou `slow_down` tem mensagem própria (`api_bridge.rs:150-170`).
- No SSE (`response.failed`/`error`): `context_length_exceeded`, `rate_limit_exceeded`/`slow_down`, `server_is_overloaded`, `invalid_prompt`, `usage_limit_reached`, `budget_reached`.
- Erros do Thinker devem sair como `{"error":{"code","message"}}` com status HTTP, ou `response.failed` no stream.

### Snippet de setup do Thinker

Funciona em 0.177.4: `model = "auto"`, `model_provider = "thinker"`, `model_context_window`, `[model_providers.thinker]` com `name`, `base_url`, `env_key = "THINKER_AGENT_KEY"`, `wire_api = "responses"`. Dois pontos desatualizados: o comentário do snippet e `docs/usuario/conectar-harnesses.md:60` dizem que "o Codex não lê `/v1/models`", o que não vale para `base_url` HTTPS (G7); e, se o Thinker passar a servir o catálogo nativo, `model_context_window` deve sair do snippet, porque sobrepõe a janela de todos os modelos.

### Formato na rede

Base: [OpenAI Responses](../api/api-openai.md#formato-na-rede). Abaixo só o que o Codex manda além da base e o que ele exige na resposta. Não há captura para este harness; todas as linhas vêm do fonte.

#### POST /responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `stream:true`, `store:false`, `tool_choice:"auto"`, `include:["reasoning.encrypted_content"]`; sem `instructions` no topo: o prompt base é o primeiro item de `input`, `{type:"message", role:"developer", id:"msg_…", content:[{type:"input_text", text}]}`; `client_metadata` sempre presente (mapa string→string); `prompt_cache_key` = session id; `prompt_cache_options:{ttl}` opcional; `model`, `stream`, `service_tier` antes de `input`. Cabeçalhos extras: tabela "Cabeçalhos e sessão". | sdk openai/codex@rust-v0.177.4 `codex-rs/codex-api/src/common.rs:408-437`, `core/src/client.rs:1266-1420` | não verificado em produção |
| Resposta | Só stream; não há caminho sem stream. Cabeçalhos lidos antes do stream: famílias `x-<id>-primary-*`/`-secondary-*`, `x-codex-credits-*`, `X-Models-Etag`, `openai-model`, `x-reasoning-included`, `x-codex-turn-state`. | sdk `codex-api/src/sse/responses.rs:41-95` | não verificado em produção |
| Uso | De `response.usage` em `response.completed`/`response.incomplete`: `input_tokens`, `output_tokens`, `total_tokens` obrigatórios; `input_tokens_details.cached_tokens` e `output_tokens_details.reasoning_tokens` opcionais. Uso ausente ou inválido: a estimativa de contexto passa a ser local. | sdk `sse/responses.rs:108-130` | não verificado em produção |
| Stream | SSE `data:` com `type`. Tratados: `response.created`, `response.output_item.added`, `response.output_item.done`, `response.output_text.delta`, `response.custom_tool_call_input.delta`, `response.reasoning_summary_text.delta/done`, `response.reasoning_summary_part.added`, `response.reasoning_text.delta`, `response.completed`, `response.incomplete`, `response.failed`, `error`. Ignorados sem erro: `response.function_call_arguments.delta/done`, `response.content_part.*`, `response.in_progress`, `response.output_text.done`, `codex.rate_limits` e qualquer tipo desconhecido. Fim obrigatório: `response.completed` ou `response.incomplete`; fechar antes = "stream closed before response.completed" e reconexão. Sem atividade por `stream_idle_timeout_ms` (300 s) = "idle timeout waiting for SSE". `x-codex-exclude*` pede que o servidor omita campos; o Thinker pode ignorar. | sdk `sse/responses.rs:406-590`, `core/src/client.rs:3065-3103` | não verificado em produção |
| Ferramentas | Chamadas montadas **só** a partir de `response.output_item.done` (`function_call`, `custom_tool_call`, `tool_search_call`, `web_search_call`…); deltas de argumentos não são usados. Paralelas: vários `output_item.done` no turno, com `parallel_tool_calls:true`. Resultados voltam como `function_call_output`/`custom_tool_call_output` com `call_id`. Definições enviadas: `function`, `namespace`, `custom`, `tool_search`, `web_search`. | sdk `sse/responses.rs:415-422`, `core/src/client.rs:1293-1313,1407` | não verificado em produção |
| Raciocínio | Itens `reasoning` com `encrypted_content` voltam inalterados no `input` dos turnos seguintes. Para provedor não-OpenAI o Codex mantém o `encrypted_content` só em `reasoning`, `compaction` e `context_compaction`, e o apaga dos demais itens (junto de `encrypted_function_args` em `function_call`). Resumo via `reasoning_summary_text`. | sdk `core/src/client.rs:1331-1349` | não verificado em produção |
| Compactação v2 (só com `capabilities.remote_compaction = "v2"`) | Pedido: mesmo corpo, com `{"type":"compaction_trigger"}` (objeto sem outros campos) como último item de `input`. Resposta: exatamente um `response.output_item.done` com `item:{type:"compaction", encrypted_content:"<texto opaco>", id?}` (aceita `type:"compaction_summary"`), depois `response.completed`. Zero ou mais de um = erro fatal "remote compaction v2 expected exactly one compaction output item, got N from M output items"; fim sem `response.completed` = "remote compaction v2 stream closed before response.completed". O item `compaction` substitui o histórico e volta no `input` seguinte. | sdk `core/src/compact_remote_v2_attempt.rs:276-278`, `core/src/compact_remote_v2.rs:436-580`, `protocol/src/models.rs:1403-1419` | não verificado em produção |
| Erro | HTTP: corpo `{"error":{code,message,type?}}`; 5xx retentado 4x, 429 não. 429 `usage_limit_reached` lê `resets_at` e `x-codex-active-limit`. No stream: `response.failed` com `response.error.code` ou evento `error`. | sdk `codex-api/src/api_bridge.rs:140-292,400-411`, `model-provider-info/src/lib.rs:519-525` | não verificado em produção |

#### GET /models (formato nativo do Codex, não segue base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET {base_url}/models?client_version=<x.y.z>` com a credencial do provedor, `originator`, `User-Agent` e `http_headers`; sem corpo, sem cabeçalhos de sessão, sem `If-None-Match`. Só com `base_url` HTTPS sem query ou `model_catalog_url` de mesma origem. Timeout de 5 s, corpo até 1 MiB, sem seguir redirecionamento. | sdk openai/codex@rust-v0.177.4 `codex-rs/model-provider/src/models_endpoint.rs:51,89-109,194-327`, `codex-api/src/endpoint/models.rs:33-67`; doc <https://learn.chatgpt.com/docs/enterprise/roll-out-a-gateway> (2026-12-13) | não verificado em produção |
| Resposta | `{"models":[{slug, display_name, base_instructions, supported_reasoning_levels:[{effort, description}], shell_type, visibility, supported_in_api, priority, support_verbosity, truncation_policy:{mode, limit}, experimental_supported_tools:[], description?, default_reasoning_level?, default_verbosity?, apply_patch_tool_type?, context_window?, max_context_window?, auto_compact_token_limit?, input_modalities?, …}]}`; tabela completa em "Seleção de modelo e catálogo". Chaves extras são ignoradas (corpo híbrido com `object`/`data` é aceito). Cabeçalho `ETag` opcional, guardado para comparar com `X-Models-Etag` das respostas de `/responses`. | sdk `protocol/src/openai_models.rs:425-540,1038-1140`, `codex-api/src/endpoint/models.rs:70-124`, `models-manager/src/manager.rs:820-856` | não verificado em produção |
| Erro | 401/403: catálogo do gateway descartado, volta ao embutido. Outro status, timeout ou corpo que não decodifica (inclusive `{"object":"list","data":[…]}`): mantém o catálogo anterior (o embutido, na primeira vez) e segue; log só em debug na busca implícita. | sdk `models-manager/src/manager.rs:944-1015` | não verificado em produção |

#### GET {usage_url} (formato próprio)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET {usage_url}` mais `query_params`, com a credencial do provedor, `originator` e `User-Agent`; timeout de 5 s; sem seguir redirecionamento. | sdk openai/codex@rust-v0.177.4 `codex-rs/model-provider/src/usage_endpoint.rs:20-93` | não verificado em produção |
| Resposta | `{"reached": bool, "usage_periods":[{"period":"month", "period_start": <unix s>, "period_end": <unix s>, "current_usage_amount":{"amount":"12.34","unit":"usd"}, "effective_usage_limit":{"amount":"50.00","unit":"usd"} \| null}]}`. Exatamente um período; `period_end > period_start`; a chave `effective_usage_limit` precisa existir (`null` = sem teto); `amount` é string `^\d+\.\d{2,9}$`; `period` só `month`; `unit` só `usd`; chaves extras ignoradas; corpo até 64 KiB. | sdk `codex-api/src/endpoint/usage.rs:12-121` | não verificado em produção |
| Erro | Status diferente de 2xx: "Gateway usage request failed (HTTP n)". Corpo fora do formato: "Invalid monthly usage response from the gateway". | sdk `usage_endpoint.rs:80-92` | não verificado em produção |

#### OAuth do gateway (RFC 6749 com PKCE e RFC 8628, não segue base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Autorização | `GET {authorization_url}?response_type=code&client_id&redirect_uri=http://127.0.0.1:<porta>/callback&code_challenge&code_challenge_method=S256&state[&scope][&resource]` | sdk openai/codex@rust-v0.177.4 `codex-rs/login/src/oauth/authorization.rs:22-43`, `login/src/oauth_session_callback.rs:25-35` | não verificado em produção |
| Token | `POST {token_url}` form: `grant_type=authorization_code`, `client_id`, `code`, `redirect_uri`, `code_verifier`, `resource?`. Resposta `{access_token, token_type?: "bearer", refresh_token?, expires_in?}`. | sdk `login/src/oauth/client.rs:80-131`, `login/src/oauth_session_token.rs:28-96` | não verificado em produção |
| Refresh | `POST {token_url}` form: `grant_type=refresh_token`, `client_id`, `refresh_token`, `resource?`. `400` com `invalid_grant`, `unauthorized_client` ou `unsupported_grant_type` = novo login. | sdk `login/src/oauth/client.rs:98-112`, `login/src/oauth_session.rs:324-405` | não verificado em produção |
| Device code | `POST {device_authorization_url}` form (`client_id`, `scope`, `resource?`) → `{device_code, user_code, verification_uri, interval?, expires_in}`; polling em `{token_url}` com `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`, `client_id`; erros `authorization_pending`, `slow_down`, `access_denied`, `expired_token`. | sdk `login/src/oauth/device.rs:125-220` (crate `oauth2`) | não verificado em produção |
| Uso do token | `Authorization: Bearer <access_token>` (padrão) ou o cabeçalho/cookie de `delivery`, em `/responses`, `/models` e `usage_url`. | sdk `model-provider-info/src/gateway_oauth.rs:88-131`, `model-provider/src/combined_auth.rs:20-45` | não verificado em produção |

## Como o Thinker implementa hoje

- Superfície: Responses; plataforma `codex` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:38`), categoria `coding` (`agent-type.ts:140`).
- Rotas: `GET /v1/models` (`packages/backend/src/routing/proxy/proxy.controller.ts:352-378`) devolve `{object:'list', data:[...]}` no formato OpenAI (variantes só para TypeSafe e Anthropic); lê as queries `capabilities`, `cost` e `route_metadata`, **não** `client_version`, e não reconhece o Codex. `GET /v1/models/:id` em `:482`. `POST /v1/responses` em `:835`. `GET /v1/key` (`:339`) descreve a chave. Não existem rota de gasto no formato do Codex (`usage/me`), `ETag` em `/v1/models`, nem `X-Models-Etag` nas respostas.
- **Sessão:** `packages/backend/src/routing/proxy/harness-session.ts:16-19,42,72-73` lê `session-id`, `session_id`, `conversation_id` e, com `originator`, `x-client-request-id`; mãe por `x-codex-parent-thread-id`. `live-wire.ts:54` rotula a sessão como "Codex CLI" por `originator`, `session-id` ou `x-codex-parent-thread-id`.
- **Adaptador Responses para Chat:** `responses-tools.ts` converte ferramentas `custom`; `responses-adapter.ts:129,148` traduz `custom_tool_call` e sua saída; mensagens `developer` viram `system` (`:173`), o que cobre o prompt base do Codex. Itens tipados sem equivalente (`reasoning`, `compaction`, `compaction_trigger`…) são descartados (`:165-170`).
- Classificação do chamador (`caller-classifier.ts`): não reconhece `codex_cli_rs/<versão>` nem `originator` (G5).
- Cliente Codex emulado na saída (escopo `sub-openai`): `packages/backend/src/common/constants/subscription-clients.ts:21` fixa `CODEX_CLI_VERSION = '0.172.0'`; a última estável é 0.177.4.
- Setup: `packages/shared/src/setup-snippets.ts:166-180` (`model = "auto"`, `model_context_window = 128000` via `SNIPPET_CONTEXT_WINDOW` em `:20`, `env_key = "THINKER_AGENT_KEY"`, `wire_api = "responses"`); o comentário (`:170-172`) diz que o Codex não lê `/v1/models`. `docs/usuario/conectar-harnesses.md:38-60` documenta o mesmo. `CodexSetup.tsx` mostra o snippet; `packages/cli/src/agent-runtime.ts` detecta o Codex por `CODEX_SANDBOX`/`CODEX_HOME`.
- Limites: `x-codex-*` só é lido no sentido Thinker → ChatGPT (`packages/backend/src/quota/quota-header-reader.ts`, `routing/proxy/quota-reset.ts:275-278`); o Thinker não emite cabeçalhos de limite para o harness. O 429 de rotas em espera sai com `retry-after` (`proxy-fallback.service.ts:1225`), sem `error.type = "usage_limit_reached"`.
- Autenticação do harness: só chave `thk_` em `Authorization: Bearer`; não há servidor OAuth para harnesses.
- Compactação: nenhum tratamento próprio; a compactação local do Codex é um turno comum e funciona.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/live-session/live-wire.ts`
- `packages/backend/src/live-session/live-session-hub.service.ts`
- `packages/backend/src/proxy-servers/egress-affinity.interceptor.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/responses-adapter.ts`
- `packages/backend/src/routing/proxy/responses-tools.ts`
- `packages/backend/src/routing/proxy/codex-session-affinity.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/shared/src/setup-snippets.ts`
- `docs/usuario/conectar-harnesses.md`
- `packages/frontend/src/components/CodexSetup.tsx`
- `packages/cli/src/agent-runtime.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sessão do Codex (`session-id`, `thread-id`, `prompt_cache_key`, subagentes) não era lida. | backend-dev | [#320](https://github.com/patrickbrandao/thinker/issues/320), [#318](https://github.com/patrickbrandao/thinker/issues/318) | resolvida em 3ae6d5a4 (`harness-session.ts`) |
| G2 | degradação | Ferramentas `custom` (`apply_patch` freeform) e itens `custom_tool_call` descartados no adaptador Responses→Chat. | backend-dev | [#376](https://github.com/patrickbrandao/thinker/issues/376) | resolvida em dd5cc450 |
| G3 | degradação | Snippet sem `model_context_window` para `auto`/virtuais. | frontend-dev | [#377](https://github.com/patrickbrandao/thinker/issues/377) | resolvida (snippet com `model_context_window = 128000`) |
| G4 | oportunidade | Servir catálogo nativo e apontar `model_catalog_url` para ele. | backend-dev | — | descartada (absorvida por G7) |
| G5 | oportunidade | `caller-classifier.ts` não reconhece `User-Agent: <originator>/<versão> (...)` nem `originator` (`codex_cli_rs`, `codex_exec`); o chamador Codex aparece sem versão. `x-openai-subagent` daria o tipo do subagente (`review`, `collab_spawn`) e `request_kind` em `x-codex-turn-metadata` distingue `turn` de `compaction`. | backend-dev | — | aberta |
| G6 | oportunidade | O Codex não retenta 429 e retenta 5xx 4 vezes; ao esgotar rotas, preferir 503 `server_is_overloaded` para falhas transitórias. O 429 de limite do próprio Thinker deveria usar `error.type = "usage_limit_reached"` com `resets_at` (ver G9). | backend-dev | — | aberta |
| G7 | degradação | Codex ≥0.174.0 com `base_url` HTTPS chama `GET {base_url}/models?client_version=…` e exige `{"models":[ModelInfo]}`; o Thinker devolve `{object,data}` (`proxy.controller.ts:352-378`), a decodificação falha em silêncio, o seletor mostra o catálogo embutido da OpenAI (modelos que o Thinker pode não rotear), `auto` e os virtuais ficam com metadados sintéticos (272K, sem `apply_patch` freeform). Sugestão: com `client_version` na query, responder no formato nativo (pode ser híbrido, junto de `object`/`data`), com os dez campos obrigatórios mais `base_instructions` por modelo (exige embutir o prompt base do Codex, Apache-2.0: decisão de produto), `context_window` real (menor janela das rotas de `auto`), `supported_reasoning_levels`, `apply_patch_tool_type:"freeform"` onde a rota aceita ferramenta `custom`, `input_modalities`, `supported_in_api:true`, `use_responses_lite` ausente; mandar `ETag` e, nas respostas de `/responses`, `X-Models-Etag` para invalidar o cache de 300 s; tirar `model_context_window` do snippet e corrigir `conectar-harnesses.md:60` e o comentário de `setup-snippets.ts:170`. | backend-dev | [#743](https://github.com/patrickbrandao/thinker/issues/743) | resolvida (2026-12-13, v0.58.0 a v0.60.0) |
| G8 | oportunidade | `usage_url`: o Codex mostra em `/status` o gasto mensal lido do gateway no formato `{reached, usage_periods:[{period:"month", …}]}`. O Thinker poderia servir `GET /v1/usage/me` com o gasto do mês da chave/harness e o limite configurado, e incluir `usage_url` no snippet (só HTTPS ou loopback). | backend-dev | [#744](https://github.com/patrickbrandao/thinker/issues/744) | resolvida (2026-12-13, v0.58.0 a v0.60.0) |
| G9 | oportunidade | O Codex lê limites dos cabeçalhos `x-<id>-primary-used-percent`/`-window-minutes`/`-reset-at` (e `-secondary-*`, `-limit-name`) de toda resposta de `/responses` e os mostra em `/status`. O Thinker poderia emitir uma família `x-thinker-*` com o consumo do limite da chave e, ao estourar, 429 `usage_limit_reached` com `resets_at` e `x-codex-active-limit`. O evento SSE `codex.rate_limits` não serve por HTTP. | backend-dev | [#808](https://github.com/patrickbrandao/thinker/issues/808) | aberta |
| G10 | oportunidade | `gateway_oauth` (código de autorização com PKCE S256 em loopback, refresh e device code) permite logar no gateway sem `export` de chave. O Thinker não tem servidor de autorização para harnesses; precisaria de authorize, token e, de preferência, device authorization na mesma origem do `/v1`. | backend-dev | [#809](https://github.com/patrickbrandao/thinker/issues/809) | resolvida (`routing/client-login/`, sem refresh token) |
| G11 | oportunidade | Compactação remota v2: `POST /responses` com item `compaction_trigger`, resposta com um item `compaction` opaco. O Thinker repassa onde o provedor aceita e, nas demais rotas, devolve um resumo como item `compaction` (ADR 0021). O snippet ainda não declara `capabilities.remote_compaction = "v2"`. | backend-dev | [#810](https://github.com/patrickbrandao/thinker/issues/810) | resolvida |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `rust-v0.166.0`. G1 comentada em #320/#318; G2 (#376) e G3 (#377) abertas; G4-G6 como oportunidade.
- 2026-12-09: revisão contra `rust-v0.175.0` (e238de1), notas de 0.167.0 a 0.175.0. G1, G2 e G3 marcadas resolvidas. Novidades: descoberta de catálogo no gateway HTTPS (0.174.0), `usage_url`, limites de provedor customizado em `/status`, `gateway_oauth` com device code, cabeçalhos `x-codex-exclude*`, `client_metadata` sempre presente, `prompt_cache_options`, `-c` obsoleto. G4 absorvida por G7 (#743); G8 (#744), G9 e G10 novas. `Formato na rede` escrito a partir do fonte (nível doc).
- 2026-12-13: revisão contra `rust-v0.177.4` (50c90d2), notas de 0.176.0 a 0.177.4 (sem mudança de contrato para gateways). Contrato aprofundado em catálogo nativo (todos os campos de `ModelInfo`, `base_instructions` obrigatório, corpo híbrido aceito, cache de 300 s e `X-Models-Etag`), gasto e limites, compactação e OAuth do gateway. Correções: `codex.rate_limits` só é lido no WebSocket, não no SSE; não existe cabeçalho `reset-after-seconds`; `POST /responses/compact` foi removido (PR #44273) e a compactação remota é o item `compaction_trigger`; o prompt base vai como mensagem `developer` no `input`, sem `instructions`; a falha de catálogo implícito é registrada só em debug. Docs do site migraram para `learn.chatgpt.com` e ganharam os guias "Connect to a gateway" e "Roll out a gateway". G9 (#808), G10 (#809) e G11 (#810, nova) com issue; #743 e #744 comentadas.
