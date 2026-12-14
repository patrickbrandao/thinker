---
id: sub-openai
categoria: assinatura
entidade: ChatGPT Plus / Pro / Team (Codex)
agente: sub-openai
thinker_ids: [openai]
revisado_em: 2026-12-09
versao_observada: openai/codex rust-v0.175.0 (740b6bc), docs 2026-12-09
---

# ChatGPT Plus / Pro / Team (Codex) (assinatura)

Especificação mantida pelo agente `sub-openai` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Thinker usa o login ChatGPT (OAuth PKCE do Codex CLI) e fala com o backend privado `https://chatgpt.com/backend-api/codex/responses` em Responses API, imitando o Codex CLI (`originator: codex_cli_rs`).
- Última estável do cliente: `rust-v0.175.0` (2026-12-09); o Thinker fixa `0.172.0` (catálogo de modelos idêntico de 0.172.0 a 0.177.0-alpha.2; sem impacto hoje). `client_version` filtra o que `/codex/models` devolve.
- Catálogo atual: `gpt-6.2-sol` (500K), `gpt-6.2-astra`, `gpt-6-astra`, `gpt-6.1-sol` (500K), `gpt-6.1-terra` (500K), `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-sol/terra/luna`, `gpt-5.5`. O Thinker não lista `gpt-6.2-sol` e subestima contextos (G7, #628). Free e Go só têm GPT-6 Luna, e o Thinker suplementa todos os `knownModels` mesmo assim (G9, #724).
- Uso restante é legível sem gastar inferência: `GET /backend-api/wham/usage` com o mesmo token (endpoint não documentado que o `/status` do Codex usa) e, passivamente, os cabeçalhos `x-codex-*` de toda resposta de inferência. O Thinker já lê os dois (painel Quota da conexão).
- Cota esgotada: 429 `usage_limit_reached` com `resets_at`; o Thinker já esfria a rota até o reset (G4 resolvida).
- Termos para tráfego de terceiros via gateway: nenhuma fonte primária autoriza ou proíbe; tratar como risco.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Codex repository (login, client, models) | <https://github.com/openai/codex> | tag `rust-v0.175.0`, commit 740b6bc (2026-12-09) |
| Mapa do código-fonte do Codex | [`docs/externos/fontes/codex.md`](../fontes/codex.md) (cópia local em `tmp/fontes/codex`) | `rust-v0.174.0` (deltas de 0.175.0 nesta revisão) |
| Codex releases | <https://github.com/openai/codex/releases> | estável `rust-v0.175.0` (2026-12-09); pré-lançamento `rust-v0.177.0-alpha.2` (2026-12-09) |
| Using Codex with your ChatGPT plan | <https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan> | 2026-12-09 ("Updated 3 days ago") |
| Codex pricing (antes developers.openai.com/codex/pricing, 308) | <https://learn.chatgpt.com/docs/pricing> | 2026-12-09 (sem data na página) |
| Codex auth (antes developers.openai.com/codex/auth, 308) | <https://learn.chatgpt.com/docs/auth> | 2026-11-03 |
| Painel de uso (web, exige login) | <https://chatgpt.com/codex/settings/usage> | não lido (exige conta) |

## Contrato

### Planos

Fonte: <https://learn.chatgpt.com/docs/pricing> e central de ajuda (2026-12-09).

| Plano | Preço | Codex |
|---|---|---|
| Free | US$ 0 | só app desktop, só GPT-6 Luna em Standard ("sujeito a rollout"); sem Codex Cloud. A central de ajuda diz que Codex está em todos os planos sem citar a restrição; se o backend recusa CLI/terceiros nesses planos não está confirmado |
| Go | US$ 8/mês | igual ao Free |
| Plus | US$ 20/mês | web, CLI, IDE, iOS, integrações cloud; créditos extras compráveis |
| Pro | US$ 100, 200 ou 500/mês | inclui Plus; sem limite de 5 h hoje; Ultrafast nos planos elegíveis |
| Business | US$ 20/usuário/mês anual (US$ 25 mensal), 2+ usuários | créditos extras, SSO/MFA |
| Enterprise / Edu | sob consulta | com preço flexível não há limite fixo; consome créditos; contas token-based cobram em USD |
| Chave de API | preço da API | não conta na franquia do ChatGPT |

Enum de planos do backend (`codex-backend-openapi-models/src/models/rate_limit_status_payload.rs:97-148`): `guest`, `free`, `go`, `plus`, `pro`, `prolite`, `promax`, `free_workspace`, `team`, `self_serve_business_prolite`, `self_serve_business_usage_based`, `business`, `ent26`, `enterprise_cbp_automation`, `enterprise_cbp_usage_based`, `education`, `quorum`, `k12`, `enterprise`, `edu`, `edu_plus`, `edu_pro`, `sci`, `sci_plus`, `unknown`.

### Autenticação

Fonte: `codex-rs/login/*`, tag `rust-v0.174.0` (linhas no [mapa](../fontes/codex.md)); <https://learn.chatgpt.com/docs/auth>.

| Item | Valor |
|---|---|
| Fluxo | Authorization code + PKCE S256 no navegador; callback `http://127.0.0.1:<porta>/auth/callback` (porta padrão 1455, `login/src/server.rs:79`) |
| Também existe | device code (`codex login --device-auth`) e `--with-access-token` (Enterprise) |
| Issuer | `https://auth.openai.com` (`/oauth/authorize`, `/oauth/token`) |
| `client_id` | `app_EMoamEEZ73f0CkXaXp7hrann` (`login/src/auth/manager.rs:1897`; override `CODEX_APP_SERVER_LOGIN_CLIENT_ID`) |
| Escopos | `openid profile email offline_access api.connectors.read api.connectors.invoke` |
| Extras do authorize | `id_token_add_organizations=true`, `codex_cli_simplified_flow=true`, `originator`; opcionais `allowed_workspace_id`, `current_workspace_id`, `login_hint`, `connection` |
| Refresh | POST `/oauth/token` form-urlencoded, `grant_type=refresh_token`, `client_id`, `refresh_token` (`login/src/oauth/client.rs:102`) |
| Renovação preventiva | refresh quando o último tem mais de 8 dias (`manager.rs:232`) e após 401 |
| Erros de refresh | `refresh_token_expired`, `refresh_token_reused` (rotação), `refresh_token_invalidated`; 401 ou 400 `invalid_grant` são permanentes |
| Claims | `https://api.openai.com/auth` com `chatgpt_account_id`, `chatgpt_plan_type` |

### Endpoints

Base `https://chatgpt.com/backend-api`. O `backend-client` escolhe o estilo de path pela base: com `/backend-api` usa `/wham/*`; sem, usa `/api/codex/*` (`backend-client/src/client.rs:168-181`).

| Uso | Endpoint |
|---|---|
| Inferência | `POST {base}/codex/responses` (SSE; o cliente também usa WebSocket) |
| Modelos | `GET {base}/codex/models?client_version=<versão>` |
| Uso/limites | `GET {base}/wham/usage` (ver "Cotas, créditos e saldo") |
| Créditos de reset | `GET {base}/wham/rate-limit-reset-credits`, `POST …/consume` |
| Uso por thread | `POST {base}/wham/usage/thread_usage/query`, `…/thread-estimates/query` |
| Conta | `GET {base}/wham/accounts/check`, `GET {base}/wham/profiles/me` |

Catálogo embutido no Codex 0.175.0 (`models-manager/models.json`; idêntico byte a byte em 0.172.0, 0.174.0 e 0.177.0-alpha.2; o valor ao vivo de `/codex/models` pode diferir e, por plano, provavelmente é menor; não confirmado):

| slug | visibility | context_window | max_context_window |
|---|---|---|---|
| gpt-6.2-sol | list | 500000 | 872000 |
| gpt-6.2-astra | list | 272000 | 872000 |
| gpt-6-astra | list | 272000 | 872000 |
| gpt-6.1-sol | list | 500000 | 872000 |
| gpt-6.1-terra | list | 500000 | 872000 |
| gpt-6-sol, gpt-6-luna | list | 272000 | 872000 |
| gpt-5.6-sol / terra / luna | list | 272000 | 872000 |
| gpt-5.5 | list | 272000 | 272000 |
| gpt-daybreak-blue-latest, gpt-daybreak-red-latest, codex-auto-review | hide | 272000-372000 | 372000-872000 |

Todos exceto `gpt-5.5` têm `use_responses_lite: true` (ver "Formato na rede").

### Identificação do cliente

Fonte: `codex-api/src/requests/headers.rs`, `core/src/client.rs:172-179`, `login/src/auth/default_client.rs`, `backend-client/src/client.rs:382-405` (0.174.0); `x-codex-installation-id` em openai/codex#65183 (0.175.0).

| Cabeçalho | Valor / quando |
|---|---|
| `Authorization` | `Bearer <access_token>` |
| `ChatGPT-Account-ID` | `chatgpt_account_id` do token, em inferência e em `wham/*` |
| `originator` | `codex_cli_rs` |
| `User-Agent` | `codex_cli_rs/<versão> (<SO> <versão>; <arquitetura>) <terminal>`; o `backend-client` cai para `codex-cli` sem UA |
| `session-id`, `thread-id` | ids estáveis da conversa |
| `x-codex-turn-state` | token sticky devolvido pela resposta e reenviado no turno |
| `x-openai-subagent` | `review`, `compact`, `memory_consolidation`, `collab_spawn` ou rótulo livre |
| `x-codex-installation-id` | desde 0.175.0, em todo pedido autenticado de Responses (HTTP e handshake WebSocket) para endpoint da OpenAI; mesmo id persistido que já ia em `client_metadata`; omitido sem `Authorization` ou para terceiros |
| `x-codex-parent-thread-id`, `x-codex-window-id`, `x-codex-routing-hint`, `x-codex-turn-metadata`, `x-codex-beta-features` | contexto do cliente; opcionais |
| `OpenAI-Beta` | flags (WebSocket) |
| `X-OpenAI-Fedramp: true` | contas FedRAMP |

Gate de versão: só `client_version` em `/codex/models`. Nenhuma fonte indica validação do `User-Agent` (não confirmado).

### Clientes permitidos e termos

- A central de ajuda (2026-12-09) cobre só clientes da OpenAI (app, CLI, extensão de IDE, web; a extensão do VS Code funciona na maioria dos forks) e diz que os termos do ChatGPT valem para dados trocados entre Codex e ChatGPT; não fala de clientes de terceiros. A doc de auth recomenda chave de API para automação.
- Nenhuma fonte primária autoriza ou proíbe gateway de terceiros com o OAuth do Codex. Tratar como risco de ação na conta (não confirmado).
- Administradores podem forçar método de login e workspace (`forced_login_method`, `forced_chatgpt_workspace_id`).

### Erros

Fonte: `codex-api/src/api_bridge.rs:140-335`, `codex-api/src/error.rs:95-160` (0.174.0) e os deltas de 0.175.0 nos mesmos arquivos.

| Situação | Sinal |
|---|---|
| Janela esgotada | 429, `error.type = usage_limit_reached`, com `plan_type`, `resets_at` (epoch s), `limit_window_minutes`; cabeçalhos `x-codex-active-limit` (qual família), `x-codex-rate-limit-reached-type`, `x-codex-promo-message` e a família `x-<limite>-*` |
| Plano sem Codex | 429 `type = usage_not_included` |
| Crédito/saldo | 429 `type = insufficient_quota` ou `code` em `insufficient_quota`, `credit_balance_exhausted`, `organization_usage_limit_exceeded` |
| Limite de gasto | `code` `api_key_spend_limit_exceeded`, `project_spend_limit_exceeded`, `organization_spend_limit_exceeded` (429 ou em stream) |
| 429 sem corpo reconhecido | tratado como rate limit comum; o Codex não lê `Retry-After` em 429 de inferência |
| Sobrecarga | 503 `code` `server_is_overloaded`, `slow_down`, `policy_capacity_unavailable` |
| Contexto | `context_length_exceeded` (400 ou em stream) |
| Modelo fora do plano | 400 com `error.subreason = model_not_in_accessible_catalog` (desde 0.175.0 o Codex o trata como `ModelNotFound`) |
| Valor não suportado | 400 `type = invalid_request_error`, `code = unsupported_value` (0.175.0 classifica à parte) |
| Rate limit de rota | 429 `code = route_rate_limit_exceeded` (rate limit comum, sem `resets_at`; 0.175.0 registra como subreason) |
| Política | 400 `cyber_policy`, `bio_policy`, `invalid_prompt`, `content_policy_violation`; 400/403 `misalignment_policy_violation`; 403 `inference_hook_denied` |
| Workspace | 403 `invalid_workspace_selected`, `codex_workspace_access_denied`, `access_program_not_enabled` |
| Autorização negada | 403 com `code = request_authorization_denied` (0.175.0) |
| Sem credencial | 401 `{"detail":"Unauthorized"}` (sonda 2026-12-07) |
| Autorização | cabeçalho `x-openai-authorization-error`; 401 dispara refresh |
| Rastreio | `x-request-id`, depois `x-oai-request-id`, depois `cf-ray` (0.175.0 centraliza em `CodexHeaderMap::preferred_request_id`, caindo para o próximo quando vazio) |

Modelo fora da assinatura (modelos só de API): o bloqueio do Thinker cita 400 "not supported with a ChatGPT account" para `gpt-5.3-codex`, `gpt-5.2-codex`, `gpt-5.2`, `gpt-5.1-codex(-max)` (mensagem original não reconferida).

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Plano mensal com franquia em duas janelas móveis: primária de 5 h e secundária semanal, medidas em % usado (o backend não expõe contagem de mensagens). Pro hoje não tem limite de 5 h. Há limites adicionais por família de modelo (`additional_rate_limits`, ex. um limite separado para um modelo; `metered_feature` = id do limite). Planos com crédito (Plus, Pro, Business, Enterprise flexível) pagam o excedente com créditos; Enterprise token-based cobra em USD. Créditos por 1M tokens (Standard, entrada/cache/saída): GPT-6.2 Astra 200/10/1.000, GPT-6 Astra 250/25/1.250, GPT-6.2 Sol e GPT-6.1 Sol 50/2,5/250, GPT-6 Sol 50/5/250, GPT-6.1 Terra 25/1,25/125, GPT-6 Luna 2,5/0,25/12,5, GPT-5.6 Sol 125/12,5/750, GPT-5.6 Terra 50/5/300, GPT-5.6 Luna 5/0,5/30; uma tarefa típica com GPT-6.2 Sol custa 2-15 créditos; preço do crédito em moeda não publicado. Fast consome 2-2,5x da franquia e 2x créditos; Ultrafast 6-8x e 3-6x (o excedente de 3x nos GPT-6.2 vale até 2027-02-28; depois 6x). Estimativa por 5 h (Plus/Business): GPT-6.2 Astra 6-50, GPT-6 Astra 5-45, GPT-6.2 Sol 17-180, GPT-6.1 Sol 15-160, GPT-6 Sol 15-150, GPT-6.1 Terra 35-285, GPT-6 Luna 350-3.000 mensagens. Fonte: <https://learn.chatgpt.com/docs/pricing> (2026-12-09). Há ainda "créditos de reset" de janela (`rate_limit_reset_credits.available_count`), resgatáveis pelo usuário.

**2. Endpoint de consulta (não documentado).** `GET https://chatgpt.com/backend-api/wham/usage`, usado pelo `/status` e pela barra de uso do Codex (`backend-client/src/client/rate_limit_resets.rs:70-81,128-133`, `rust-v0.174.0`).

| Item | Valor |
|---|---|
| Autenticação | a mesma do Thinker: `Authorization: Bearer <access_token>` + `ChatGPT-Account-ID`, `User-Agent` do Codex (`backend-client/src/client.rs:382-405`). Sem escopo extra |
| Cabeçalho opcional | `x-openai-codex-luna-reserve: 1` só para clientes que aplicam a "Reserve"; leitores passivos não enviam (`rate_limit_resets.rs:28-31,74-76`) |
| Custo | não é inferência; não há indicação de que consuma franquia (não confirmado) |
| Frequência do cliente oficial | TUI a cada 60 s, 30 s com uso ≥ 75%, 15 s ≥ 90%, 5 s ≥ 99% (`tui/src/chatwidget/rate_limits.rs:219-244`) |
| Resposta | `plan_type`; `rate_limit{allowed, limit_reached, primary_window, secondary_window}`; janela = `{used_percent (int 0-100), limit_window_seconds, reset_after_seconds, reset_at (epoch s UTC)}`; `credits{has_credits, unlimited, balance (string), approx_local_messages[], approx_cloud_messages[]}`; `spend_control{reached, individual_limit{source, unit? (`credit` padrão \| `usd`; outro valor faz o Codex ignorar o limite, desde 0.175.0), limit, used, remaining (strings), used_percent, remaining_percent, reset_after_seconds, reset_at}}`; `additional_rate_limits[{limit_name, metered_feature, rate_limit{…}, normal_model_slug?}]`; `rate_limit_reached_type{type}` (`rate_limit_reached`, `workspace_owner_credits_depleted`, `workspace_member_credits_depleted`, `workspace_owner_usage_limit_reached`, `workspace_member_usage_limit_reached`); `rate_limit_reset_credits{available_count}`; `account_id`, `user_id`, `rate_limit_upsell` |
| Fonte dos campos | `codex-backend-openapi-models/src/models/rate_limit_*.rs`, `credit_status_details.rs`, `spend_control_limit_details.rs`, `additional_rate_limit_details.rs`; `backend-client/src/types.rs:56-67` |

Variante `GET {base}/api/codex/usage` para bases sem `/backend-api`. O `GET …/usage/me` (gasto mensal em USD) que entrou em 0.175.0 (`codex-api/src/endpoint/usage.rs`) é de gateways/provedores configurados, não do backend ChatGPT. Painel web equivalente: `chatgpt.com/codex/settings/usage` (cookie de sessão; fora do alcance do Thinker).

**3. Cabeçalhos da inferência.** Vêm nos cabeçalhos HTTP da resposta de `/codex/responses` (lidos no início do stream SSE em `codex-api/src/sse/responses.rs:47` e no 429 em `api_bridge.rs:229-261`); não vêm dentro dos eventos SSE. No WebSocket o servidor manda um evento `codex.rate_limits` com `{plan_type, rate_limits{primary, secondary: {used_percent, window_minutes, reset_at}}, credits, metered_limit_name}` (`rate_limits.rs:104-169`). Ausentes no 401 sem credencial (sonda 2026-12-07).

| Cabeçalho | Semântica |
|---|---|
| `x-codex-primary-used-percent`, `x-codex-primary-window-minutes`, `x-codex-primary-reset-at` | janela primária (5 h) do limite `codex`: % usado (float), duração em minutos, reset em epoch s |
| `x-codex-secondary-used-percent`, `…-window-minutes`, `…-reset-at` | janela secundária (semanal) |
| `x-<limite>-primary-*`, `x-<limite>-secondary-*`, `x-<limite>-limit-name` | outras famílias de limite (ex. `x-codex-secondary-primary-*` é a família `codex_secondary`, não a janela semanal; `x-codex-bengalfox-*`); o id vem do prefixo com `-` → `_` (`rate_limits.rs:28-102,263-275`) |
| `x-codex-credits-has-credits`, `x-codex-credits-unlimited`, `x-codex-credits-balance` | créditos (`true/false/1/0`; saldo em string) |
| `x-codex-active-limit` | no 429, qual família estourou |
| `x-codex-rate-limit-reached-type` | mesmo enum de `rate_limit_reached_type` |
| `x-codex-promo-message` | texto de upsell no 429 |

**4. Erros de cota.** Janela esgotada: 429 `usage_limit_reached` com `resets_at` (epoch s) e `limit_window_minutes`; o reset também está em `x-<limite>-*-reset-at` e em `/wham/usage`. Saldo zerado: 429 `insufficient_quota`/`credit_balance_exhausted` (não 402), sem horário de reset; `rate_limit_reached_type` distingue créditos do dono ou do membro do workspace. Rate limit comum: 429 sem esses tipos, ou `response.failed` com `rate_limit_exceeded`/`slow_down` no stream (mensagem "try again in Ns").

**5. Terceiros (pistas).** CodexBar (steipete/CodexBar, docs `docs/codex.md`) lê `GET /backend-api/wham/usage` com o token do `~/.codex/auth.json` e também tem caminhos por cookie do painel e por RPC do `codex app-server`; crates `codexusage`, `ai-usagebar`, `burnrate` e o pacote PyPI `codex-cli-usage` fazem o mesmo; `pi-spark` documenta `/wham/rate-limit-reset-credits`. Todos confirmados pelo código oficial acima; os terceiros alertam que a API WHAM não tem garantia de compatibilidade.

**6. Recomendação para o Thinker.**
- Leitura passiva (sem custo, sem chamada extra): gravar por conexão os cabeçalhos `x-codex-*` e `x-<limite>-*` de cada resposta de `/codex/responses` (200 e 429): % usado e reset de 5 h e semanal, créditos. É o mecanismo principal e não muda o perfil de tráfego.
- Polling sob demanda de `GET /wham/usage` com o token da conexão (como o `OpencodeGoUsageMeter` faz para o Go): ao abrir a página da conexão e, no máximo, a cada 60 s; nunca enviar `x-openai-codex-luna-reserve`. Dá plano, janelas, limites por modelo, saldo de créditos e créditos de reset.
- Roteamento: usar `x-codex-active-limit` e `additional_rate_limits[].normal_model_slug` para saber se o 429 atinge só uma família ou toda a conta; hoje o cooldown é por modelo e cada outro modelo da mesma conta gasta uma tentativa até receber o próprio 429 (G8).
- Riscos: endpoint privado e sem contrato (pode mudar sem aviso); tráfego fora do padrão do cliente oficial pode chamar atenção na conta (mesmo risco de termos já registrado); não confirmado se a consulta conta como uso.

**7. O que o Thinker faz hoje.** `parseQuotaSignal` reconhece `usage_limit_reached`/`usage_not_included`, lê `resets_at` ou `resets_in_seconds` e usa `x-codex-active-limit` para esfriar a conexão inteira (família `codex` ou ausente) ou só o modelo (outra família) (`packages/backend/src/routing/proxy/quota-reset.ts:268-292`); `insufficient_quota`/`credit_balance_exhausted` esfriam a conexão sem reset conhecido. `quota-header-reader.ts:98-150` lê passivamente os `x-codex-*` (famílias, janelas, créditos); `quota/poll/client-adapters.ts:242-340` consulta `GET /backend-api/wham/usage` (janelas, `additional_rate_limits`, `spend_control` em %, créditos). Não lê `spend_control.individual_limit.unit` (só usa o %, sem efeito prático).

### Formato na rede

Protocolo base: OpenAI Responses, seção canônica em [`api-openai`](../api/api-openai.md#formato-na-rede) ([índice](../README.md#formato-na-rede)).

#### POST /codex/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos do cliente oficial, nesta ordem: `model`, `stream`, `service_tier?`, `input[]`, `tools?`, `tool_choice`, `parallel_tool_calls`, `reasoning`, `store:false`, `stream_options?`, `include:["reasoning.encrypted_content"]`, `prompt_cache_key?`, `prompt_cache_options?{ttl:"30m"\|"12h"}`, `text?`, `client_metadata?`, `access_programs?`, `request_country?`. Não manda `instructions`: o prompt base vai como item no início de `input`; nos modelos `use_responses_lite` as ferramentas vão como item `{type:"additional_tools", role:"developer", tools}` em `input` em vez de `tools`. `max_output_tokens` é rejeitado (`unsupported_parameter`); sem `previous_response_id` (nada é armazenado) | sdk openai/codex@rust-v0.174.0 `codex-api/src/common.rs:403-436`, `core/src/client.rs:1284-1309`; `protocol/src/turn_input.rs:279` | não verificado em produção (o Thinker envia `instructions` e `tools` no topo e funciona, segundo o uso atual; sem captura) |
| Resposta | Só stream; o cliente oficial nunca pede `stream:false` | sdk `codex-api/src/common.rs:412` | não verificado em produção |
| Uso | `response.completed.response.usage` como na base | sdk `codex-api/src/sse/responses.rs:474` | não verificado em produção |
| Stream | SSE `event:`+`data:`. Eventos tratados: `response.created`, `response.output_item.added/.done`, `response.output_text.delta`, `response.custom_tool_call_input.delta`, `response.reasoning_summary_text.delta/.done`, `response.reasoning_text.delta`, `response.reasoning_summary_part.added`, `response.completed`/`response.incomplete`, `response.failed`, `error`; ignorados: `response.metadata`, `codex.response.metadata`, `response.in_progress`, `response.function_call_arguments.delta/.done`, `response.content_part.*`, `response.output_text.done`. Argumentos de função são lidos do `output_item.done`. Cabeçalhos extra na resposta: `x-codex-turn-state`, `x-models-etag`, `openai-model`, `x-reasoning-included`, `x-codex-*` de cota | sdk `codex-api/src/sse/responses.rs:35-60,404-572` | não verificado em produção |
| Ferramentas | Além de `function_call`, o backend emite `custom_tool_call` (ferramentas freeform, ex. `apply_patch`), `tool_search_call`, `web_search_call` | sdk `codex-api/src/sse/responses.rs:422` | não verificado em produção |
| Raciocínio | `reasoning.encrypted_content` sempre incluído e reenviado nos turnos seguintes (`store:false`) | sdk `codex-api/src/common.rs:424` | não verificado em produção |
| Erro | HTTP: corpo `{error:{type?, code?, subreason?, message, plan_type?, resets_at?, limit_window_minutes?}}` (`subreason` desde 0.175.0, ex. `model_not_in_accessible_catalog`) (ver "Erros"); sem credencial `401 {"detail":"Unauthorized"}` com `x-oai-request-id` e `cf-ray`. No stream: `response.failed` com `response.error{code, message}` ou evento `error` | sdk `codex-api/src/api_bridge.rs:229-276`, `error.rs:95-160` (0.174.0; `subreason` em 0.175.0) | sonda 2026-12-07 (POST sem credencial com corpo trivial → 401, `content-type: application/json`, corpo `{"detail":"Unauthorized"}`, cabeçalhos `x-oai-request-id`, `cf-ray`, `server: cloudflare`; nenhum `x-codex-*`) |

## Como o Thinker implementa hoje

- Autenticação: OAuth PKCE em popup com callback em `localhost:1455` (`packages/backend/src/routing/oauth/openai/openai-oauth.service.ts:30-38`): escopo `openid profile email offline_access`, `id_token_add_organizations` e `codex_cli_simplified_flow`, `client_id` `app_EMoamEEZ73f0CkXaXp7hrann`. Refresh form-urlencoded em `routing/oauth/core/redirect-pkce-oauth.base.ts`.
- Constantes (`packages/backend/src/common/constants/subscription-clients.ts:21-23`): `CODEX_CLI_VERSION = '0.172.0'` (estável atual 0.175.0), `CODEX_CLI_ORIGINATOR = 'codex_cli_rs'`, UA sintético `codex_cli_rs/0.0.0 (Unknown 0; unknown) unknown`.
- Inferência: endpoint `openai-subscription`, base `https://chatgpt.com/backend-api`, path `/codex/responses`, formato `chatgpt`, cabeçalhos `Authorization`, `Content-Type`, `originator`, `user-agent` e `ChatGPT-Account-ID` lido do JWT (`routing/proxy/provider-endpoints.ts:227-298`). Corpo com `store:false` e `instructions` extraídas das mensagens (`routing/proxy/chatgpt-adapter.ts:102-108`), stream forçado, sem `max_output_tokens`, `prompt_cache_key` repassado (`routing/proxy/provider-client.ts:993-1025`). Resposta qualificada por `chatgpt-response-qualifier.ts` (trata `error`/`response.failed`, `:294`).
- Afinidade de cache (`routing/proxy/codex-session-affinity.ts:86-135`, usada em `provider-client.ts:557-569`): `session-id` e `thread-id` derivados por SHA-256 do `prompt_cache_key`, injeta `prompt_cache_key`, reenvia `x-codex-turn-state` com TTL deslizante de 5 min (máx. 10.000 entradas). Não envia `x-client-request-id`, `x-openai-subagent` nem `x-codex-installation-id`.
- Modelos: `GET …/codex/models?client_version=${CODEX_CLI_VERSION}` (`model-discovery/provider-model-fetcher.service.ts:1484-1489`); aceita só `visibility === 'list'`, `context_window ?? 200000` (`:960-970`); bloqueados à mão `gpt-5.3-codex` e similares (`:545`).
- Config (`packages/shared/src/subscription/configs.ts:77-114`): `knownModels` exatos `gpt-6.2-astra`, `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-*`, `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`, `gpt-5.3-codex-spark` (sem `gpt-6.2-sol`); `maxContextWindow` 200000; `modelContextWindows` 272000 para os GPT-6/5.6 exceto `gpt-6.1-terra` 500000. `resolveSubscriptionContextWindow` dá prioridade ao mapa e corta o valor do provedor em 200000 (`model-discovery/model-fallback.ts:159-192`); `supplementWithKnownModels` adiciona todos os `knownModels` ausentes da descoberta, sem olhar o plano (`:354-390`, chamado em `model-discovery.service.ts:329`) (G9).
- Cotas: ver item 7 de "Cotas, créditos e saldo". Um 400 `model_not_in_accessible_catalog` não tem tratamento próprio (G9).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/codex-session-affinity.ts`
- `packages/backend/src/routing/proxy/chatgpt-adapter.ts`
- `packages/backend/src/routing/proxy/chatgpt-helpers.ts`
- `packages/backend/src/routing/proxy/chatgpt-response-qualifier.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/routing/oauth/openai/openai-oauth.service.ts`
- `packages/backend/src/routing/oauth/openai/openai-oauth.controller.ts`
- `packages/backend/src/routing/oauth/core/redirect-pkce-oauth.base.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`
- `packages/frontend/src/components/OpencodeGoUsageMeter.tsx` (precedente de medidor de uso)
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): `usage_limit_reached` esfria a conexão inteira até `resets_at`; quando `x-codex-active-limit` aponta uma família que não é `codex`, só o modelo pedido (G8 resolvida).
- Leitura passiva de cota (2026-12-07, `packages/backend/src/quota/quota-header-reader.ts`): lê `x-codex-*` de toda resposta (janelas primária e secundária por família, créditos e plano). O retrato fica por conexão (`provider_quota_snapshots`, gravação a cada 30 s no máximo) e aparece no painel **Quota** do detalhe da conexão. Nenhuma chamada extra ao provedor.
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /backend-api/wham/usage` com os cabeçalhos do Codex (`originator`, `ChatGPT-Account-ID`); janelas primária/secundária, limites adicionais, créditos e plano. Mínimo de 60 s. Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `CODEX_CLI_VERSION` atrás da estável; `client_version` filtra modelos | `providers` | [#348](https://github.com/patrickbrandao/thinker/issues/348) | resolvida (0.172.0); deriva atual 0.172.0 vs 0.175.0 com catálogo idêntico, subir junto com G7 |
| G2 | degradação | `knownModels` exato sem `gpt-6.1-terra`; modelos fora do catálogo | `providers` | [#350](https://github.com/patrickbrandao/thinker/issues/350) | resolvida (lista de modelos atualizada) |
| G3 | degradação | contexto fixo de 1.050.000 sobrepunha o `context_window` | `providers` | [#351](https://github.com/patrickbrandao/thinker/issues/351) | resolvida (janela de contexto por modelo) |
| G4 | degradação | 429 `usage_limit_reached` com cooldown de 15 s | `backend-dev` | [#352](https://github.com/patrickbrandao/thinker/issues/352) | resolvida (cooldown até o reset lido do corpo do erro) |
| G5 | degradação | sem `ChatGPT-Account-ID` e extras de login do Codex | `providers` | [#353](https://github.com/patrickbrandao/thinker/issues/353) | resolvida (ChatGPT-Account-ID do token e extras de login) |
| G6 | oportunidade | ~~ler `x-codex-*` e `GET /wham/usage`~~ (feito em #669-#671); resta espelhar o cliente: enviar `x-client-request-id`, `x-openai-subagent`, `x-codex-installation-id` (0.175.0) e UA real | `backend-dev` | — | aberta (parte de cota resolvida em #669/#671) |
| G7 | degradação | `gpt-6.2-sol` fora dos `knownModels`; `gpt-6.1-sol` fixo em 272K (Codex 500K); `gpt-6.2-sol`/`gpt-6.2-astra` sem entrada e cortados em 200K; `gpt-5.4`, `gpt-5.4-mini`, `gpt-5.3-codex-spark` suplementados sem estar no catálogo | `providers` | [#628](https://github.com/patrickbrandao/thinker/issues/628) | aberta |
| G8 | oportunidade | cooldown de cota é por modelo, mas o limite `codex` é da conta: após `usage_limit_reached` cada outro modelo da conexão gasta uma tentativa; usar `x-codex-active-limit`/`additional_rate_limits` para esfriar a conexão inteira ou só a família | `backend-dev` | — | resolvida em #669 (`quota-reset.ts` usa `x-codex-active-limit` para escopo conexão/modelo) |
| G9 | degradação | Free/Go só têm GPT-6 Luna e o catálogo varia por plano, mas `supplementWithKnownModels` devolve todos os `knownModels`; 400 `subreason: model_not_in_accessible_catalog` (0.175.0) não marca o modelo como fora do plano na conexão | `providers`, `backend-dev` | [#724](https://github.com/patrickbrandao/thinker/issues/724) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `openai/codex` `rust-v0.166.0`. Abertas G1-G5 (#348, #350-#353); G6 só registrada.
- 2026-12-07: revisão contra `rust-v0.174.0` (2d42293), preços e central de ajuda (agora acessível). Novos modelos GPT-6.2 Sol/Astra e `gpt-6.1-sol` em 500K (G7, #628); seção "Cotas, créditos e saldo" com `/wham/usage`, cabeçalhos e polling do cliente oficial; corrigido: `x-codex-secondary-primary-*` é outra família, a janela semanal é `x-codex-secondary-*`; `### Formato na rede` escrito (doc+sonda); G8 registrada; mapa de fontes `docs/externos/fontes/codex.md` criado.
- 2026-12-09: revisão contra `rust-v0.175.0` (740b6bc) e `rust-v0.177.0-alpha.2`. Catálogo idêntico; novos sinais de erro (`model_not_in_accessible_catalog`, `route_rate_limit_exceeded`, `request_authorization_denied`, `unsupported_value`), `x-codex-installation-id` em pedidos autenticados, `spend_control.individual_limit.unit`; Free/Go restritos a app desktop e GPT-6 Luna. G8 resolvida (#669), G6 reduzida a cabeçalhos de cliente, G9 aberta (#724).
