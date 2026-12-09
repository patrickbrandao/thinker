---
id: harness-codex
categoria: harness
entidade: Codex CLI
agente: harness-codex
thinker_ids: [codex]
revisado_em: 2026-12-09
versao_observada: codex rust-v0.175.0 (commit e238de1)
---

# Codex CLI (harness)

Especificação mantida pelo agente `harness-codex` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Codex CLI é o projeto `openai/codex` (Rust, `codex-rs/`). Última estável: `rust-v0.175.0` (2026-12-09). Desde o corte (0.166.0) saíram 0.167.0 a 0.175.0, em ritmo semanal.
- Para um gateway, o Codex fala **somente a API Responses** (`POST {base_url}/responses`, SSE). `wire_api = "chat"` continua removido.
- **Mudança relevante (0.174.0):** com `base_url` **HTTPS** sem query, o Codex agora busca o catálogo do próprio gateway em `GET {base_url}/models?client_version=<v>` com a chave do provedor, e espera o formato **nativo do Codex** (`{"models":[ModelInfo]}`), não o `{"data":[...]}` da OpenAI. O Thinker responde no formato OpenAI: a decodificação falha, o Codex registra erro e segue com o catálogo embutido e os metadados de fallback (G7). Com `http://` não-loopback (Thinker em LAN) nada muda: não há descoberta.
- **Novo (0.175.0):** campo `usage_url` no provedor, que lê o gasto mensal do usuário (`GET`, formato próprio) e o mostra em `/status`; leitura de limites por cabeçalhos `x-<id>-primary-*` de qualquer provedor; login no gateway por OAuth/device code (`gateway_oauth`). São oportunidades (G8-G10).
- Sessão: `session-id`, `thread-id`, `x-client-request-id`, `prompt_cache_key` e, em subagentes, `x-openai-subagent` e `x-codex-parent-thread-id` seguem iguais. O Thinker já os lê (G1 resolvida).
- Novos cabeçalhos em toda requisição Responses: `x-codex-exclude` (`tools` ou `tools,usage.attribution`) e `x-codex-exclude-stream-fields` (`delta.sequence_number,reasoning.added.encrypted_content`): pedem ao servidor que omita campos; o Codex tolera recebê-los.
- Retentativas inalteradas: 4 para 5xx e transporte, **429 não é retentado** no HTTP; stream cortado tem até 5 reconexões.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Codex repository (código em `codex-rs/`) | <https://github.com/openai/codex> | tag `rust-v0.175.0`, commit e238de1 (2026-12-08) |
| Releases | <https://github.com/openai/codex/releases> | `rust-v0.175.0` (2026-12-09); notas de 0.167.0 a 0.175.0 lidas |
| `docs/config.md` do repositório | <https://github.com/openai/codex/blob/main/docs/config.md> | só ponteiro para os docs do site (sem mudança) |
| Config avançada (model_providers) | <https://developers.openai.com/codex/config-advanced> | 2026-11-03 (não relida; o fonte da tag foi a referência) |
| Fonte de provedores | `codex-rs/model-provider-info/src/lib.rs`, `gateway_oauth.rs` | 0.175.0 |
| Fonte de catálogo | `codex-rs/model-provider/src/models_endpoint.rs`, `models-manager/src/manager.rs`, `codex-api/src/endpoint/models.rs`, `protocol/src/openai_models.rs` | 0.175.0 |
| Fonte de gasto e limites | `codex-api/src/endpoint/usage.rs`, `model-provider/src/usage_endpoint.rs`, `codex-api/src/rate_limits.rs` | 0.175.0 |
| Fonte de cabeçalhos/sessão/corpo | `codex-api/src/requests/headers.rs`, `endpoint/responses.rs`, `common.rs`, `core/src/client.rs`, `core/src/responses_metadata.rs` | 0.175.0 |
| Parser SSE | `codex-api/src/sse/responses.rs` | 0.175.0 |

## Contrato

Tudo abaixo vem do fonte da tag `rust-v0.175.0` salvo indicação.

### Configuração do gateway

- Arquivo `~/.codex/config.toml` (CLI, app desktop e extensão). Provedor em `[model_providers.<id>]`, escolhido por `model_provider = "<id>"`; `model = "<slug>"` escolhe o modelo. A config de projeto (`.codex/config.toml`) ignora `model_provider`, `model_providers` e `openai_base_url` (docs config-advanced, 2026-11-03).
- Campos do provedor (`ModelProviderInfo`, `deny_unknown_fields`, `model-provider-info/src/lib.rs:151-245`): `name`, `base_url`, `model_catalog_url`, `usage_url` (novo), `env_key`, `env_key_instructions`, `experimental_bearer_token`, `auth` (comando), `gateway_oauth` (novo), `aws`, `project_id`/`location`/`credential_file` (GCP), `wire_api`, `capabilities`, `query_params`, `http_headers`, `env_http_headers`, `request_max_retries` (4), `stream_max_retries` (5), `stream_idle_timeout_ms` (300000), `websocket_connect_timeout_ms`, `requires_openai_auth`, `supports_websockets` (false), `supports_standalone_web_search`. Campo desconhecido é erro.
- `wire_api`: só `"responses"`; `"chat"` falha com "`wire_api = "chat"` is no longer supported".
- `base_url` recebe `responses` anexado. O fluxo documentado para a chave é `env_key` + `export` (vira `Authorization: Bearer`).
- `gateway_oauth` (0.169-0.175): ou `{authorization_url, token_url, client_id, device_authorization_url?, resource?, scopes, redirect_port?, credentials_store, delivery}` (OAuth com PKCE e, opcionalmente, device code), ou `{credential_export = {command,...}, delivery}`. `delivery` permite mandar o token do gateway em outro cabeçalho que não `Authorization`; cabeçalhos `x-codex-*`, `x-openai-*` e de framing são reservados (`gateway_oauth.rs:17-28`). O login guiado de "custom gateway" no terminal ficou padrão em 0.174.0 (release notes).
- URLs de credencial (`usage_url`, `model_catalog_url`, `base_url` para descoberta) passam por `validate_endpoint_url`: **HTTPS, ou HTTP só em loopback** (`http-client/src/lib.rs:106-125`).
- `-c`/`--config` ficaram obsoletos em 0.175.0 e só aceitam chaves legadas (release notes); a config do gateway deve ficar no arquivo.
- Overrides úteis: `model_context_window`, `model_auto_compact_token_limit`, `model_reasoning_effort`, `model_reasoning_summary`, `model_verbosity`, `model_catalog_json`.

### Seleção de modelo e catálogo

- O slug vem de `model` (config, `-m`, `/model`).
- **Descoberta no gateway (0.174.0+):** `supports_gateway_catalog` é verdadeiro para provedor não-OpenAI cujo `base_url` é HTTPS (ou loopback HTTP) sem query, ou cujo `model_catalog_url` tem a mesma origem do `base_url` (`model-provider/src/models_endpoint.rs:89-105`). Nesse caso o Codex chama `GET {base_url}/models?client_version=<versão>` com as credenciais do provedor, limite de 1 MiB no corpo (`models_endpoint.rs:194-320`).
  - Nota: a condição sem `model_catalog_url` exige `scheme == "https"`; loopback HTTP só entra pela validação geral, então `http://localhost:2099/v1` **não** dispara descoberta implícita (leitura do código, `models_endpoint.rs:103`).
- Corpo esperado: `{"models":[ModelInfo...]}` (`codex-api/src/endpoint/models.rs:79`). Campos obrigatórios de `ModelInfo` (`protocol/src/openai_models.rs`): `slug`, `display_name`, `supported_reasoning_levels` (lista, pode ser vazia), `shell_type`, `visibility` (`list`/`hide`...), `supported_in_api`, `priority`, `support_verbosity`, `truncation_policy`, `experimental_supported_tools`. Opcionais úteis: `context_window`, `max_context_window`, `auto_compact_token_limit`, `default_reasoning_level`, `apply_patch_tool_type` (`freeform`), `input_modalities`, `description`. Slugs vazios ou repetidos são rejeitados.
- Falha da busca: com 401/403 o Codex limpa o catálogo do gateway e volta ao embutido; outros erros (inclusive corpo que não decodifica) mantêm o último catálogo bom e registram "failed to refresh available models" (`models-manager/src/manager.rs:935-1010`). A inferência continua.
- Sucesso: com catálogo do gateway, o Codex **não mistura** o catálogo embutido (`manager.rs:1103-1110`): o seletor mostra só os modelos do gateway.
- Slug ausente do catálogo: metadados de fallback (janela 272.000, sem `apply_patch` freeform, sem níveis de raciocínio, aviso "Model metadata ... not found") (inalterado desde 0.166.0).
- Provedor `http://` em LAN: sem descoberta; vale o fallback e `model_context_window` do snippet.

### Gasto e limites (0.175.0)

- `usage_url`: URL completa do gasto do usuário atual ("tipicamente `/v1/usage/me`"). Só em provedor customizado com autenticação própria (`env_key`, `auth` ou `gateway_oauth`); proibido com `requires_openai_auth`, AWS ou GCP (`lib.rs:362-377`). `GET` com as credenciais do provedor, timeout de 5 s, sem redirecionamento (`model-provider/src/usage_endpoint.rs`).
- Resposta exigida (`codex-api/src/endpoint/usage.rs:25-58`): `{reached: bool, usage_periods: [ {period: "month", period_start: <unix>, period_end: <unix>, current_usage_amount: {amount: "<d>.<2-9 dígitos>", unit: "usd"}, effective_usage_limit: {amount, unit:"usd"} | null} ]}`; exatamente um período; `null` explícito = sem teto. Qualquer desvio vira "Invalid monthly usage response from the gateway".
- Limites por cabeçalho: em toda resposta Responses o Codex lê famílias `x-<id>-primary-used-percent`, `-primary-window-minutes`, `-primary-reset-at` (e `-secondary-*`), além de `x-codex-credits-*`, e o evento SSE `codex.rate_limits` (`codex-api/src/rate_limits.rs`, `sse/responses.rs:47`). Desde 0.175.0 os limites de provedor customizado aparecem em `/status` (release notes, #65091).

### Cabeçalhos e sessão

| Cabeçalho / campo | Valor | Quando | Fonte |
|---|---|---|---|
| `session-id` | id da sessão (UUID) | sempre | `codex-api/src/requests/headers.rs:30` |
| `thread-id` | id da thread | sempre | `headers.rs:33` |
| `x-client-request-id` | = thread id | sempre | `endpoint/responses.rs:106`, `core/src/client.rs:1734` |
| `x-openai-subagent` | `review`, `compact`, `memory_consolidation`, `collab_spawn` ou rótulo | subagente/compactação/revisão | `headers.rs:43-49` |
| `x-codex-parent-thread-id` | thread-mãe | subagente | `core/src/responses_metadata.rs` |
| `x-codex-window-id`, `x-codex-turn-metadata` | id da janela; JSON ASCII do turno | sempre / quando há | `responses_metadata.rs` |
| `x-codex-exclude` | `tools` ou `tools,usage.attribution` | sempre (novo, 0.174.0 #62863) | `client.rs:3019-3030` |
| `x-codex-exclude-stream-fields` | `delta.sequence_number,reasoning.added.encrypted_content` | sempre, salvo override em `http_headers` (novo, 0.174.0 #63461) | `client.rs:3046-3056` |
| `x-codex-beta-features`, `x-codex-turn-state` | features beta; token pegajoso só se o servidor devolver | condicional | `client.rs:3031-3043` |
| `x-codex-installation-id` | id da instalação | **só para hosts da OpenAI** (não chega ao Thinker) | `client.rs:2991-3009` |
| `originator` / `User-Agent` | `codex_cli_rs` / `codex_cli_rs/<versão> (<SO>; <arq>) <terminal>` | sempre (originator só se diferente do padrão) | `login/src/auth/default_client.rs` |
| `prompt_cache_key` (corpo) | session id | corpo | `client.rs:1396` |
| `client_metadata` (corpo) | mapa com `x-codex-installation-id`, `session_id`, `thread_id`, `x-codex-window-id`, `turn_id`, subagente, thread-mãe | **sempre** (antes era condicional) | `client.rs:1384`, `responses_metadata.rs:415-445` |

- Até ~0.130 os cabeçalhos eram `session_id`/`thread_id` (sublinhado); o Thinker lê os dois.
- Cabeçalhos próprios: `http_headers`/`env_http_headers`.

### Outros endpoints

- `POST {base_url}/responses`: inferência e compactação local (compactação remota continua desligada para provedor customizado).
- `GET {base_url}/models?client_version=…`: só com `base_url` HTTPS ou `model_catalog_url` (ver acima).
- `GET {usage_url}`: só se configurado.
- OAuth do gateway (`authorization_url`, `token_url`, `device_authorization_url`): só se `gateway_oauth` estiver configurado.
- Telemetria vai para a OpenAI, não para o gateway.

### Recursos usados

- Corpo Responses (`codex-api/src/common.rs`, `ResponsesApiRequest`; campos de roteamento primeiro de propósito): `model`, `stream: true`, `service_tier?`, `input`, `tools?`, `tool_choice: "auto"`, `parallel_tool_calls`, `reasoning`, `store: false`, `stream_options?` (só OpenAI), `include` (`reasoning.encrypted_content`; `output.encrypted_content` só OpenAI), `prompt_cache_key?`, `prompt_cache_options?` (`{ttl}`, novo, só quando um TTL é definido para o turno), `text?`, `client_metadata`, `access_programs?`/`request_country?` (programas da OpenAI; omitidos fora dela). Sem `previous_response_id` por HTTP.
- Ferramentas: `function`, `namespace`, `tool_search`, `web_search`, `custom` (freeform `apply_patch` quando o modelo declara `apply_patch_tool_type`). Itens de entrada: `function_call`/`function_call_output`, `custom_tool_call`/`custom_tool_call_output`, `reasoning` (com `encrypted_content`), `input_image`.
- `parallel_tool_calls` é forçado a `false` quando o modelo usa Responses Lite (`client.rs:1390`).

### Erros e retentativas

- HTTP: `request_max_retries` 4, backoff exponencial a partir de 200 ms; retenta 5xx e transporte; **não retenta 429** (`lib.rs:521`).
- No SSE (`response.failed`/`error`): `context_length_exceeded`, `rate_limit_exceeded`/`slow_down` (espera lida da mensagem), `server_is_overloaded`, `invalid_prompt`, `usage_limit_reached`; `budget_reached` passou a ser erro terminal de orçamento (0.169.0 #59228). Erros do stream aparecem assim que chegam (0.172.0 #62356).
- Erros do Thinker devem sair como `{"error":{"code","message"}}` com status HTTP, ou `response.failed` no stream.

### Snippet de setup do Thinker

Correto para 0.175.0: `model = "auto"`, `model_provider = "thinker"`, `model_context_window`, `[model_providers.thinker]` com `name`, `base_url`, `env_key = "THINKER_AGENT_KEY"`, `wire_api = "responses"`. Porém o comentário do snippet e `docs/usuario/conectar-harnesses.md:60` dizem que "o Codex não lê `/v1/models`", o que deixou de ser verdade para `base_url` HTTPS (G7).

### Formato na rede

Base: [OpenAI Responses](../api/api-openai.md#formato-na-rede). Abaixo só o que o Codex manda além da base e o que ele exige na resposta.

#### POST /responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `stream:true`, `store:false`, `tool_choice:"auto"`, `include:["reasoning.encrypted_content"]`; `client_metadata` sempre presente (mapa string→string com ids de sessão/thread/janela/turno e `x-codex-installation-id`); `prompt_cache_key` = session id; `prompt_cache_options:{ttl}` opcional; campos de roteamento (`model`, `stream`, `service_tier`) antes de `input`. Cabeçalhos extras: tabela "Cabeçalhos e sessão". | sdk openai/codex@rust-v0.175.0 `codex-api/src/common.rs`, `core/src/client.rs:1336-1406` | não verificado em produção |
| Resposta | Só stream; não há caminho sem stream. | sdk idem | não verificado em produção |
| Uso | Lido de `response.usage` em `response.completed`/`response.incomplete`: `input_tokens`, `output_tokens`, `total_tokens` obrigatórios; `input_tokens_details.cached_tokens` e `output_tokens_details.reasoning_tokens` opcionais. Uso ausente ou inválido vira `None` e a estimativa de contexto passa a ser local (0.168.0 #58404). | sdk `codex-api/src/sse/responses.rs:121-135` | não verificado em produção |
| Stream | SSE `data:` com `type`. Eventos tratados: `response.created`, `response.output_item.added`, `response.output_item.done`, `response.output_text.delta`, `response.custom_tool_call_input.delta`, `response.reasoning_summary_text.delta/done`, `response.reasoning_summary_part.added`, `response.reasoning_text.delta`, `response.completed`, `response.incomplete`, `response.failed`, `error`, `codex.rate_limits`. Demais eventos (inclusive `response.function_call_arguments.delta/done`) são ignorados sem erro. Fim obrigatório: `response.completed` ou `response.incomplete`; fechar antes disso = "stream closed before response.completed" e reconexão. Sem atividade por `stream_idle_timeout_ms` (300 s) = "idle timeout waiting for SSE". O cliente pede para o servidor omitir `sequence_number` em deltas e `encrypted_content` em `reasoning` adicionado (`x-codex-exclude-stream-fields`) e o eco de `tools` (`x-codex-exclude`); o Thinker pode ignorar ambos. | sdk `sse/responses.rs:398-580,608-650`, `core/src/client.rs:3019-3056` | não verificado em produção |
| Ferramentas | Chamadas são montadas **só** a partir de `response.output_item.done` (item `function_call`, `custom_tool_call`, `tool_search_call`, `web_search_call`...); deltas de argumentos não são usados. Paralelas: vários itens `output_item.done` no mesmo turno, com `parallel_tool_calls:true` (falso em modelos Responses Lite). Resultados voltam como `function_call_output`/`custom_tool_call_output` com `call_id`. Tipos de definição enviados: `function`, `namespace`, `custom`, `tool_search`, `web_search`. | sdk `sse/responses.rs:407-414`, `core/src/client.rs:1390` | não verificado em produção |
| Raciocínio | Itens `reasoning` com `encrypted_content` voltam inalterados no `input` dos turnos seguintes; resumo via `reasoning_summary_text`. | sdk `core/src/client.rs:1343` | não verificado em produção |
| Erro | HTTP: corpo `{"error":{code,message}}`; 5xx retentado 4x, 429 não. No stream: `response.failed` com `response.error.code` ou evento `error`; códigos na seção "Erros e retentativas". Cabeçalhos `x-<id>-primary-*` em qualquer resposta são lidos como limites. | sdk `codex-api/src/api_bridge.rs`, `rate_limits.rs`, `model-provider-info/src/lib.rs:521` | não verificado em produção |

#### GET /models (formato nativo do Codex, não segue base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET {base_url}/models?client_version=<x.y.z>` com `Authorization: Bearer <env_key>` (ou token do gateway), só com `base_url` HTTPS ou `model_catalog_url` de mesma origem. | sdk `model-provider/src/models_endpoint.rs:89-105,194-320` | não verificado em produção |
| Resposta | `{"models":[{slug, display_name, description?, supported_reasoning_levels:[{effort, description}], shell_type, visibility, supported_in_api, priority, support_verbosity, default_verbosity?, apply_patch_tool_type?, truncation_policy, experimental_supported_tools:[], context_window?, max_context_window?, auto_compact_token_limit?, input_modalities?}]}`; ETag opcional; corpo até 1 MiB. | sdk `codex-api/src/endpoint/models.rs`, `protocol/src/openai_models.rs` | não verificado em produção |
| Erro | 401/403: catálogo do gateway descartado, volta ao embutido. Outro erro ou corpo inválido: mantém último catálogo e registra erro. | sdk `models-manager/src/manager.rs:935-1010` | não verificado em produção |

#### GET {usage_url} (formato próprio)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{reached, usage_periods:[{period:"month", period_start, period_end, current_usage_amount:{amount:"12.34", unit:"usd"}, effective_usage_limit:{amount, unit}|null}]}` (um único período; `amount` com 2 a 9 casas decimais). | sdk `codex-api/src/endpoint/usage.rs:16-120` | não verificado em produção |

## Como o Thinker implementa hoje

- Superfície: Responses; plataforma `codex` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:38`), categoria `coding` (`agent-type.ts:140`).
- Rotas: `GET /v1/models` (`proxy.controller.ts:318-343`) devolve `{object:'list', data:[...]}` no formato OpenAI (variantes só para TypeSafe e Anthropic); não reconhece `client_version` nem o Codex. `POST /v1/responses` em `proxy.controller.ts:653`. `GET /v1/key` (`:305`) descreve a chave. Não existe rota de gasto no formato do Codex (`usage/me`).
- **Sessão:** `harness-session.ts:22-80` lê `session-id`, `session_id`, `conversation_id` e, com `originator`, `x-client-request-id`; mãe por `x-codex-parent-thread-id`. Usado em `proxy.controller.ts:680,1400`, no hub de sessões ao vivo (`live-session-hub.service.ts:156`) e na afinidade de saída (`egress-affinity.interceptor.ts:19`). `live-wire.ts:54` rotula a sessão como "Codex CLI" por `originator`, `session-id` ou `x-codex-parent-thread-id`.
- **Adaptador Responses para Chat:** `responses-tools.ts` converte ferramentas `custom` em função com um argumento de texto e de volta (`:7-30,75,100`); `responses-adapter.ts:89,108` traduz `custom_tool_call` e sua saída.
- Classificação do chamador (`caller-classifier.ts`): reconhece SDKs OpenAI/Anthropic, Nod, curl etc.; **não** reconhece `codex_cli_rs/<versão>` (G5).
- Cliente Codex emulado na saída (escopo `sub-openai`): `subscription-clients.ts:21` fixa `CODEX_CLI_VERSION = '0.172.0'`; última estável é 0.175.0.
- Setup: `packages/shared/src/setup-snippets.ts:166-192` (`model = "auto"`, `model_context_window = 128000` via `SNIPPET_CONTEXT_WINDOW`, `env_key = "THINKER_AGENT_KEY"`, `wire_api = "responses"`); o comentário diz que o Codex não lê `/v1/models`. `docs/usuario/conectar-harnesses.md:38-60` documenta o mesmo, e `:60` afirma que o Codex não lê `GET /v1/models` de provedor customizado (desatualizado para HTTPS). `CodexSetup.tsx` mostra o snippet; `packages/cli/src/agent-runtime.ts` detecta o Codex por `CODEX_SANDBOX`/`CODEX_HOME`.
- Leitura de cotas `x-codex-*` existe só no sentido Thinker → ChatGPT (`quota/quota-header-reader.ts:98-146`); o Thinker não emite cabeçalhos de limite para o harness.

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
| G4 | oportunidade | Servir catálogo nativo e apontar `model_catalog_url` para ele. | backend-dev | — | descartada (absorvida por G7: desde 0.174.0 o Codex busca `{base_url}/models` sozinho com `base_url` HTTPS; `model_catalog_url` exige HTTPS ou loopback e a mesma origem) |
| G5 | oportunidade | `caller-classifier.ts` não reconhece `User-Agent: codex_cli_rs/<versão> (...)` nem `originator`; o chamador Codex aparece sem versão. `x-openai-subagent` daria o tipo do subagente (review, compact). | backend-dev | — | aberta |
| G6 | oportunidade | O Codex não retenta 429 e retenta 5xx 4 vezes; ao esgotar rotas, responder 429 com `retry-after` e preferir 503 `server_is_overloaded` para falhas transitórias. | backend-dev | — | aberta |
| G7 | degradação | Codex ≥0.174.0 com `base_url` HTTPS (ex.: produção) chama `GET {base_url}/models?client_version=…` e espera `{"models":[ModelInfo]}`; o Thinker devolve `{object,data}` (`proxy.controller.ts:318-343`), a decodificação falha a cada atualização, o seletor não mostra `auto` nem os virtuais e a janela segue em 272K. Docs e comentário do snippet dizem que o Codex não lê `/v1/models` (`conectar-harnesses.md:60`, `setup-snippets.ts:170`). Sugestão: em `GET /v1/models`, quando houver `client_version` na query e o chamador for Codex (`originator`/UA `codex_cli_rs`), responder no formato nativo com `context_window` real por modelo/virtual (menor janela de `auto`), `supported_reasoning_levels`, `apply_patch_tool_type: "freeform"` quando o destino aceita ferramentas custom, `input_modalities`; corrigir a doc. | backend-dev | [#743](https://github.com/patrickbrandao/thinker/issues/743) | aberta |
| G8 | oportunidade | `usage_url` (0.175.0): o Codex mostra em `/status` o gasto mensal do usuário lido de um endpoint do gateway no formato `{reached, usage_periods:[{period:"month", ...}]}`. O Thinker poderia servir `GET /v1/usage/me` com o gasto do mês da chave/harness e o limite configurado, e incluir `usage_url` no snippet (só HTTPS ou loopback). | backend-dev | [#744](https://github.com/patrickbrandao/thinker/issues/744) | aberta |
| G9 | oportunidade | O Codex lê limites de qualquer resposta pelos cabeçalhos `x-<id>-primary-used-percent`/`-window-minutes`/`-reset-at` e os mostra em `/status` (0.175.0). O Thinker poderia emitir uma família `x-thinker-primary-*` com o consumo do limite da chave. | backend-dev | — | aberta |
| G10 | oportunidade | `gateway_oauth` (OAuth com PKCE e device code) permite logar no gateway sem `export` de chave. O Thinker poderia expor um fluxo OAuth que emite chave de agente. Baixo valor hoje. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `rust-v0.166.0`. G1 comentada em #320/#318; G2 (#376) e G3 (#377) abertas; G4-G6 como oportunidade.
- 2026-12-09: revisão contra `rust-v0.175.0` (e238de1), notas de 0.167.0 a 0.175.0. G1, G2 e G3 marcadas resolvidas. Novidades: descoberta de catálogo no gateway HTTPS (0.174.0), `usage_url`, limites de provedor customizado em `/status`, `gateway_oauth` com device code, cabeçalhos `x-codex-exclude*`, `client_metadata` sempre presente, `prompt_cache_options`, `-c` obsoleto. G4 absorvida por G7 (#743); G8 (#744), G9 e G10 novas. `Formato na rede` escrito a partir do fonte (nível doc).
