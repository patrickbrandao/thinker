---
id: sub-mistral
categoria: assinatura
entidade: Mistral Vibe
agente: sub-mistral
thinker_ids: [mistral]
revisado_em: 2026-12-09
versao_observada: mistral-vibe v3.2.2 (56f9435), docs 2026-12-09
---

# Mistral Vibe (assinatura)

Especificação mantida pelo agente `sub-mistral` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Mistral Vibe é o plano de código da Mistral (CLI, IDE, web), incluído nos planos Le Chat (Free limitado, Pro, Student, Team). A credencial pode ser uma **chave de plano** (chave de API Mistral criada em Code > Vibe Code CLI), usada como `Authorization: Bearer` em `https://api.mistral.ai/v1`, ou, **desde o Vibe 3.2.2, um login OIDC** (`auth.mistral.ai`, ID token com refresh e cabeçalhos de tenant), que virou o padrão do cliente oficial.
- O único modelo do cliente é **Mistral Large 4** (`mistral-large-4-0`, 1M de contexto). Desde 3.2.2 a API **recusa Medium 3.5 a chaves Vibe Free e Pro** sob todos os nomes, inclusive `mistral-vibe-cli-latest`, que é o único modelo que o Thinker expõe (G3, quebra).
- Cota: **orçamento mensal em moeda** ("Vibe budget"), separado do orçamento de API. O restante pode ser lido sem inferência por `GET https://api.mistral.ai/v1/billing/budget` com a própria chave (beta, documentado): `usage_percentage`, `initial_budget`, `currency`, `reset_at`, `payg_enabled`. Esgotado sem pay-as-you-go, a inferência é recusada (402 no cliente oficial) até `reset_at`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Mistral Vibe repository | <https://github.com/mistralai/mistral-vibe> | v3.2.2 (CHANGELOG 2026-12-08; commit 56f9435 de 2026-12-09, sem release no GitHub ainda) |
| Mapa do código-fonte do Vibe | [fontes/mistral-vibe.md](../fontes/mistral-vibe.md) | v3.2.1 |
| Mistral docs (Vibe, API keys e perfis) | <https://docs.mistral.ai/vibe/code/cli/api-keys-profiles> | lido em 2026-12-09 |
| Mistral docs (Billing API beta) | <https://docs.mistral.ai/api/endpoint/beta/billing> | lido em 2026-12-07 |
| Mistral docs (uso e limites) | <https://docs.mistral.ai/admin/billing-usage/usage-limits> | lido em 2026-12-07 |
| Help Center: rate limits vs Vibe budget | <https://help.mistral.ai/en/articles/698531> | artigo de 2026-08-12, lido em 2026-12-07 |
| Mistral docs (modelos) | <https://docs.mistral.ai/getting-started/models/models_overview/> | lido em 2026-11-03 |
| Preços e planos | <https://mistral.ai/pricing> | lido em 2026-12-09 |
| UsagePricing (terceiro, pista) | <https://www.usagepricing.com/blueprint/activity/mistral-ai-2026-11-24-vibe-pro-api-credits-removed> | 2026-11-24, lido em 2026-12-09 |
| CodexBar (terceiro, pista) | <https://github.com/steipete/CodexBar/blob/main/docs/mistral.md> | v0.85.0, lido em 2026-12-07 |

## Contrato

### Planos

Fonte: <https://mistral.ai/pricing> (2026-12-09) e [docs API keys e perfis](https://docs.mistral.ai/vibe/code/cli/api-keys-profiles) (2026-12-09).

| Plano | Preço | Vibe |
|---|---|---|
| Free | US$ 0 | "sessões de código limitadas"; só a cota Vibe |
| Pro | US$ 14,99/mês | uso longo no CLI, IDE e web; cotas Vibe e API |
| Education (estudantes verificados) | US$ 5,99/mês (FAQ), até 12 meses | igual ao Pro |
| Team | US$ 24,99/usuário/mês | limites maiores que Pro |
| Enterprise | sob consulta | conforme contrato |

- Pro e Team têm **duas cotas mensais separadas** segundo a doc: Vibe (Vibe Code e playground do Studio) e API ("suas aplicações e ferramentas de terceiros"). Free só tem a Vibe. O Vibe Code consome a cota Vibe antes de qualquer pay-as-you-go. Fonte: docs API keys e perfis (2026-12-09). Um rastreador de terceiro registra que o cartão do Pro deixou de listar os créditos de API em 2026-11-24, e a página de preços não cita créditos de API em nenhum plano (não confirmado).
- **Modelos por plano**: Medium 3.5 não é mais servido a chaves Vibe até o tier t3 (Free e Pro); Team e Enterprise ainda podem usá-lo declarando-o em `[[models]]` (`vibe/core/config/_retired_medium_3_5.py:3-41`; CHANGELOG 3.2.2 "Removed"). A lista do que o plano roda vem do catálogo `GET /v1/model-catalog?surface=vibe-code` (ver Endpoints). Nem a doc nem a página de preços publicam essa restrição.
- Pay-as-you-go vem desligado: esgotada a cota, o Vibe Code para até o próximo período; ligado, consome créditos pré-pagos até zerar. Pro comprado via parceiros (Google, Apple, Free Mobile, Orange) não pode ligar. Fonte: idem.
- Valores da cota por plano não são publicados; a fixture do cliente oficial usa `initial_budget: 300.0` EUR (`tests/app_server/test_billing.py:48-53`, v3.2.1), valor ilustrativo.

### Autenticação

- **OIDC (padrão desde 3.2.2)**: issuer `https://auth.mistral.ai`, `client_id` público `829da7e7-628f-4795-829a-8cca609c76d4`, audience `https://api.mistral.ai`, escopo `openid offline_access email profile`, cliente público (`token_endpoint_auth_method=none`), endpoints por discovery (`/.well-known/openid-configuration`). Dois fluxos: navegador com callback em `http://127.0.0.1:8766/callback` e **device code RFC 8628** (para SSH/contêiner). O cliente valida o ID token (RS256, tolerância de 5 min de relógio) e **manda o ID token** (não o access token) como Bearer, junto com `x-external-organization-id` e, se houver, `x-external-workspace-id`. O tenant é descoberto com o próprio ID token em `GET https://api.mistral.ai/v1/users/me/workspaces?limit=100&offset=` (primeiro workspace, ou o fixado por `VIBE_CLI_OIDC_WORKSPACE_ID`/`VIBE_CLI_OIDC_ORGANIZATION_ID`). Refresh pelo `refresh_token` no token endpoint, com a identidade conferida a cada refresh; logout revoga o refresh token. Vida útil dos tokens: a do `expires_in` do servidor (valor não confirmado). `VIBE_CLI_OIDC_ENABLED=0` volta ao fluxo de chave. Fontes: `vibe/setup/auth/_oidc_config.py:44-131`, `_oidc_client.py:33`, `:150-450`, `_oidc_tenant.py:40-120`, `_cli_oidc_platform_credentials.py:1-6` (v3.2.2).
- **Login no navegador legado (mint de chave)**: `POST {console}/api/vibe/sign-in` com `code_challenge` (S256) devolve `process_id`, `sign_in_url`, `poll_url`, `expires_at`; o cliente consulta `poll_url` e troca o `exchange_token` em `/vibe/sign-in/{process_id}/exchange` por `{ "api_key": ... }`. Base `https://console.mistral.ai`; desde 3.2.1 respeita `console_base_url` self-hosted (`vibe/setup/auth/http_browser_sign_in_gateway.py`; CHANGELOG 3.2.1). Desde 3.2.2 só é usado com `VIBE_CLI_OIDC_ENABLED=0`. Desde 3.2.2 a configuração por chave aceita hosts regionais `api.eu.mistral.ai` e `api.us.mistral.ai` (CHANGELOG 3.2.2).
- **Chave colada**: `MISTRAL_API_KEY` (env, `~/.vibe/.env`, keyring). Não expira por refresh. 3.2.0 adicionou `credential_command` por provedor (relido quando a chave é recusada).
- **Tipos de chave** (Help Center, 2026-08-12): *plan key* (Code > Vibe Code CLI) consome o Vibe budget; *pay-as-you-go API key* (console) segue os rate limits da API. Logo depois do e-mail de cota Vibe, um 401 pode aparecer com plan key (o artigo manda contatar o suporte).
- **Conta e plano**: `GET {console}/api/vibe/whoami` com Bearer devolve `plan_type` (`api`, `chat`, `mistral_code`), `plan_name`, `prompt_switching_to_pro_plan`, `organization_kind`, `customer_id`, `api_base`, `vibe_base`, `has_paid_vibe_entitlement`, `primitive_access_scope`. 401 = chave recusada; 403 = conta/plano/RBAC recusado, não a chave (`vibe/setup/auth/whoami.py:65-99`; `vibe/app_server/_account.py:338-360`). `plan_type=chat` identifica uma chave Vibe.

### Endpoints

- Inferência: `https://api.mistral.ai/v1/chat/completions` via SDK `mistralai` (`Backend.MISTRAL`), Bearer (`vibe/core/config/vibe_schema.py:219-227`).
- Modelos no Vibe v3.2.2:
  - `mistral-large-4-0` (Mistral Large 4): **único modelo embutido** (`vibe/core/config/vibe_schema.py:250-266`); contexto 1048576; compactação automática em 400000; raciocínio `low`/`medium`/`high` (padrão `high`); imagens; preço de referência no cliente US$ 0,7 entrada / 2,1 saída / 0,07 cache por 1M. Nome antigo `mistral-large-4-0-3` migrado (`_migration.py:88-89`).
  - `mistral-vibe-cli-fast`: utilitários (títulos, narração) (`vibe/core/llm/utility_completion.py:30`; `vibe/app_server/_narration.py:21`). Não está na lista de nomes recusados.
  - **Recusados a chaves Vibe Free/Pro** (todos apontam para Medium 3.5): `mistral-medium`, `mistral-medium-3`, `mistral-medium-3.5`, `mistral-medium-3-5`, `mistral-medium-2604`, `mistral-medium-latest`, `magistral-medium-latest`, `mistral-vibe-cli-latest`, `mistral-vibe-cli-with-tools` (`vibe/core/config/_retired_medium_3_5.py:18-31`). Status e corpo da recusa: não confirmados.
  - Medium 3.5 consta como depreciado em 2026-10-31 e aposentado para todos em 2027-04-30 (docs de modelos, 2026-11-03).
- **Catálogo do plano**: `GET {api_base}/model-catalog?surface=vibe-code` (`api_base` = `https://api.mistral.ai/v1`) com a mesma credencial; entradas `{id, label, aliases[], description?, publisher?, recommended, group?, max_context_length?, parameters:{temperature?, reasoning?[], auto_compact_threshold?}, capabilities:{completion_chat, function_calling, vision}, requires?}`; `requires: {kind:"higher_plan"}` marca modelo bloqueado pelo plano. Timeout 5 s, cache local de 30 dias, `enable_model_catalog=false` desliga (`vibe/core/model_catalog/_constants.py`, `models.py:26-60`; `vibe/core/config/models.py:612-618`). Sonda: rota responde 401 sem credencial (abaixo).
- Janela e visão por modelo também vêm de `GET {server}/v1/models/{model}` (`harness/.../completion_profile/catalogue.py`).

### Identificação do cliente

- User-Agent nas chamadas de modelo e no catálogo: `mistral-client-python/Mistral-Vibe/<versão>` quando o backend é Mistral; `Mistral-Vibe/<versão>` só no backend genérico (`vibe/utils/http.py:481-494`, v3.2.2). Chamadas MCP ao gateway de conectores usam `MistralAI-VibeCLI/<versão>` (`:489-493`). `extra_headers` com `User-Agent` próprio prevalece.
- `x-affinity: <id da sessão raiz>` em toda chamada de modelo, identidade de roteamento de cache (`harness/.../vibe/_runtime_config.py:636-642`, v3.2.2).
- Corpo leva `metadata` (`build_request_metadata`: `os`, `arch`, `version`, `session_id`, `parent_session_id`, `call_type`, `message_id`, `user_plan`) (`vibe/core/telemetry/build_metadata.py:65`; `adapters/mistral.py:210-211`).
- Nenhum bloqueio por UA/versão encontrado no cliente; se o servidor checa: não confirmado.
- Com OIDC, toda chamada leva também `x-external-organization-id` e opcionalmente `x-external-workspace-id` (`_oidc_tenant.py:46-50`).
- Cliente a espelhar: `mistral-vibe` v3.2.2.

### Clientes permitidos e termos

- A doc atribui à cota **API** o uso por "suas aplicações e ferramentas de terceiros", e o Help Center recomenda uma pay-as-you-go API key para automação. Ou seja, o caminho previsto para tráfego de terceiros (como um gateway) é a chave de API comum, não a plan key. Proibição explícita de usar a plan key fora do Vibe: não encontrada.
- Relatos de comunidade (mai/2026; não confirmado): a chave Vibe funciona em qualquer software, com possível cobrança como pay-as-you-go no uso externo.
- Risco de ação na conta por tráfego via gateway: não confirmado.

### Erros

- 401: chave recusada (inclusive plan key logo após o e-mail de cota, segundo o Help Center). 403: conta/modelo/escopo recusado, não pedir login de novo (`vibe/acp/exceptions.py:245-259`).
- **402**: recusa de pagamento. O cliente trata como `model_billing_denied` / `USAGE_LIMIT`, não tenta de novo e mostra a frase do provedor; o `type` do corpo distingue "orçamento gasto" de "limite de gasto" (`harness/.../vibe/_completion.py:1034-1041`, `:1064-1078`; `vibe/app_server/_session_projection.py:182-186`). Free mode com chave de API sem pay-as-you-go: `402`, `code` `2314` ([uso e limites](https://docs.mistral.ai/admin/billing-usage/usage-limits)).
- **429**: rate limit (RPS, tokens/min, tokens/mês por modelo; Help Center). O cliente tenta de novo respeitando `Retry-After` sem teto (`harness/.../adapters/_retry.py:211-230`) e, após um 429, relê o orçamento porque "um rate limit pode significar que a cota acabou" (`vibe/cli-rust/src/event_handler.rs:932-934`). Logo, cota Vibe esgotada pode chegar como 402 ou 429 (qual dos dois em produção: não confirmado).
- Corpo de erro Mistral: `code` no topo (numérico, ex. `3051`, `2314`), `message`/`detail`, `type` (`adapters/_provider_failure.py:334-389`). Sem credencial: `401 {"detail":"Missing or unsupported credentials"}` (sonda abaixo).
- Modelo fora do plano: a API recusa Medium 3.5 a chaves Free/Pro (fonte acima); status e corpo não confirmados. O cliente evita a chamada consultando o catálogo (`requires.kind=higher_plan`) e o ACP devolve `-31012` "requires a plan upgrade" (`vibe/acp/exceptions.py:26`).
- OIDC: 401 com ID token recusado manda refazer o login; relógio fora da tolerância de 5 min gera erro de clock skew (`_oidc_client.py:33-36`).

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Orçamento mensal em moeda por organização, separado em `vibe_budget` (plan key, Vibe Code, Studio playground) e `api_budget` (chaves de API). Reset no início do próximo período (`reset_at`, tipicamente dia 1 às 00:00Z na fixture). Sem janelas de 5 h ou semanais. Passada a cota: pausa até o reset, ou pay-as-you-go com créditos pré-pagos se `vibe_payg_enabled`. Rate limits da API (RPS e tokens/min por modelo, tokens/mês) existem à parte, por tier pay-as-you-go: Tier 1 ao ligar PAYG, Tier 2 acima de €/US$ 20 faturados, Tier 3 acima de 100, Tier 4 acima de 500 (Help Center). Números de cota por plano: não publicados.

**2. Endpoints de consulta** (não gastam inferência):

| Endpoint | Credencial | Resposta | Fonte |
|---|---|---|---|
| `GET https://api.mistral.ai/v1/billing/budget` | `Authorization: Bearer <plan key>`; exige a permissão `see_org_inference_usage` (membro de Team sem ela recebe 403) | `{api_budget, vibe_budget}`, cada um `{currency (ISO 4217 ou null), initial_budget (moeda), usage_percentage (0-100), reset_at (ISO 8601 UTC), payg_enabled}`; `payg_enabled` só vale para Vibe | [doc beta](https://docs.mistral.ai/api/endpoint/beta/billing) (2026-12-07); cliente `vibe/app_server/_billing.py:27-47` |
| `GET https://api.mistral.ai/v1/billing/subscription` | mesma | `{plan_name: FREE\|INDIVIDUAL\|EDU\|TEAM, payg_enabled, vibe_payg_enabled, enterprise}` | idem; `_billing.py:33-38` |
| `GET https://console.mistral.ai/api/vibe/whoami` | mesma | plano e tipo de chave, sem uso | `vibe/setup/auth/whoami.py:44` |

- A doc também lista um esquema `DashboardContextAuth`, mas o cliente oficial manda só o Bearer da chave (`vibe/core/platform_auth/_api_key.py:176`; `_billing.py:81-91`).
- A doc mostra exemplos com números entre aspas, embora o esquema diga `number`; aceitar os dois.
- O cliente lê os dois em paralelo com o `whoami` só para chaves `plan_type=chat` com modelo Mistral ativo, com timeout de 3 s, e trata qualquer falha (403, 404 de self-hosted, rede) como "sem dado" (`_billing.py:99-116`; `_account.py:308-318`, `:375-381`). Descarta o orçamento se `initial_budget <= 0` (`_account.py:466-476`).
- Frequência do cliente oficial: na abertura, depois de turnos no máximo 1x/min, e imediatamente depois de um `rate_limit` (`vibe/cli-rust/src/usage_gauge.rs:14-17`, `:59-67`). Exibição: barra no rodapé (amarela e depois vermelha, "PAYG" se pay-as-you-go cobre o excedente) e `/usage` no ACP: "Vibe plan: N% used, resets on D Mon YYYY" (`vibe/acp/commands/controller.py:420-440`).
- Não documentado, usado por terceiro (não confirmado): CodexBar lê com cookie de sessão do `admin.mistral.ai` `GET /api/billing/v2/usage?month=&year=`, `GET /subscription`, `GET /api/billing/credits` (saldo de créditos) e, como fallback, `console.mistral.ai/api-ui/trpc/billing.vibeUsage` com `X-CSRFTOKEN`. Exige cookie de console, que o Thinker não guarda.

**3. Cabeçalhos da inferência.** Nenhum cabeçalho de cota mensal é lido pelo cliente oficial; ele só usa `Retry-After` nos retries. Nomes de rate limit da API Mistral divergem entre fontes: a página de limitações conhecidas cita `X-RateLimit-Remaining`; um blog de terceiro cita `ratelimitbysize-limit`/`-remaining`/`-reset` (não confirmado). A resposta 401 sem credencial não traz nenhum deles (sonda). Assunto da superfície da API: ver `api-mistral`.

**4. Erros de cota.** Cota Vibe esgotada sem PAYG: 402 (o cliente o trata como "sem crédito", sem retry) e possivelmente 429 (o cliente relê o orçamento após 429). O horário de reset não vem no erro: o cliente busca `reset_at` em `/v1/billing/budget` (até 2 s) para montar "It resets on ..." (`vibe/acp/agent.py:236-254`). Saldo PAYG zerado ou limite de gasto atingido: 402 com `type` que nomeia a causa (valores exatos: não confirmados). Rate limit comum: 429 com `Retry-After` (presença do cabeçalho: não confirmada).

**5. Terceiros.** CodexBar (cookie de console, acima). Nenhum outro leitor de `/v1/billing/budget` encontrado; LiteLLM e OmniRoute não citam esse endpoint (não verificado a fundo).

**6. Recomendação para o Thinker.**
- Monitorar a cota Vibe por **polling de `GET /v1/billing/budget`** com a própria chave do cadastro: percentual usado, `reset_at`, moeda, valor inicial (dá o valor restante: `initial_budget * (1 - usage_percentage/100)`) e `payg_enabled`. Cadência como o cliente oficial: sob demanda no painel e no máximo 1x/min após tráfego, mais uma releitura após 402/429. Chamada gratuita e documentada (beta).
- Usar `reset_at` como fim do cooldown quando a rota Mistral receber 402 (ou 429 com orçamento em 100% e `payg_enabled=false`), em vez de 1 h fixa.
- Validar a chave e o tipo no cadastro com `GET /v1/billing/subscription` (ou `whoami`): `plan_name` e `vibe_payg_enabled`; avisar quando a chave não for de plano.
- Riscos: endpoint beta pode mudar; 403 para membros de Team sem `see_org_inference_usage` (tratar como "sem dado", como o cliente); orçamento é da organização inteira, não só do tráfego do Thinker; uso da plan key fora do Vibe não é o caminho previsto pela doc.

**7. O que o Thinker já faz.**
- Consulta de cota: `mistralAdapter` lê `GET /v1/billing/budget` (janelas `api` e `vibe`, com `usage_percentage`, `initial_budget`, moeda e `reset_at`) e `GET /v1/billing/subscription` (só `plan_name`), intervalo mínimo de 1 min; status diferente de 200 vira falha (`packages/backend/src/quota/poll/documented-adapters.ts:149-192`). Não lê `payg_enabled` nem `vibe_payg_enabled`.
- Sinal de cota no erro: `mistralRule` trata `code` 2300-2399 como cota da conexão e `1300` com 429 como mensal só se os cabeçalhos mostrarem o balde mensal gasto (`packages/backend/src/routing/proxy/quota-reset.ts:595-605`, `:728`). Qualquer 402 continua virando cooldown de cota (`proxy-fallback.service.ts`).

### Formato na rede

Superfície de inferência única: Chat Completions em `https://api.mistral.ai/v1`. As diferenças da API em si são de `api-mistral`; as linhas abaixo vêm do cliente oficial v3.2.2 e valem para a plan key e para o login OIDC.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

Base: [OpenAI Chat Completions em api-openai](../api/api-openai.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, messages, temperature, reasoning_effort?, top_p?, max_tokens?, metadata?, tools?, parallel_tool_calls: true}`; sem `stream_options` (o SDK manda a usage no último chunk). Com `temperature: 0` a API recusa (400) qualquer `top_p` diferente de 1, e Large 4 com raciocínio tem `top_p` padrão abaixo de 1, por isso o cliente manda `top_p: 1` nesse caso. Cabeçalhos extras: `x-affinity`, UA `mistral-client-python/Mistral-Vibe/<v>`; com OIDC, Bearer = ID token mais `x-external-organization-id`/`x-external-workspace-id` | sdk mistralai/mistral-vibe@56f9435 (v3.2.2) `harness/.../adapters/mistral.py:195-220`; `vibe/setup/auth/_oidc_tenant.py:46-50`; CHANGELOG 3.2.2 | não verificado em produção |
| Resposta | `choices[0].message.content` é `string` ou lista de chunks `{type:"text", text}` / `{type:"thinking", thinking:[{type:"text", text}], signature?, closed?}`; `finish_reason` extra `"error"` = geração abortada | sdk idem `:499-585`, `:104` | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`; no stream vem no último chunk | sdk idem `completion_profile/formats.py:118-123`, `adapters/mistral.py:368-381` | não verificado em produção |
| Stream | SSE `data:`; `delta.content` alterna entre `string` e lista de chunks no mesmo stream (texto e `thinking` misturados) | sdk idem `adapters/mistral.py:499-547` | não verificado em produção |
| Ferramentas | forma OpenAI (`type:"function"`); deltas por `index`; ids de 9 caracteres alfanuméricos (o Thinker reescreve, ver `api-mistral`); resultado `{role:"tool", tool_call_id, name, content}` com `content` em chunks (aceita imagem) | sdk idem `:721-800`, `:636-648` | não verificado em produção |
| Raciocínio | ativado por `reasoning_effort` (Large 4: `low`/`medium`/`high`; Medium 3.5: `off`/`high`); o cliente reenvia os chunks `thinking` no `content` do assistente nos turnos seguintes | sdk idem `:601-626`; `vibe_schema.py:235-264` | não verificado em produção |
| Erro | HTTP: `{code?, message? \| detail?, type?}` ou `{error:{message, code, type}}`; 402 = cobrança recusada, 429 = rate limit (ver "Erros"). No stream: evento `data: {"error": {code \| type, message, raw_status_code?}}` após HTTP 200. Sem credencial: `401 {"detail":"Missing or unsupported credentials"}`, cabeçalhos `mistral-correlation-id`, `x-kong-request-id`, sem `x-ratelimit-*` | sdk idem `_provider_failure.py:334-389`, `adapters/mistral.py:441-464` | sonda 2026-12-07: POST sem `Authorization`, corpo `{"model":"mistral-vibe-cli-latest","messages":[{"role":"user","content":"x"}],"max_tokens":1}` → 401 com o corpo acima |

#### GET /v1/model-catalog?surface=vibe-code (catálogo do plano, sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET` com a credencial do Vibe (Bearer da chave ou ID token + cabeçalhos de tenant); sem corpo | sdk mistralai/mistral-vibe@56f9435 `vibe/core/model_catalog/_constants.py`, `client.py:36-60` | não verificado em produção |
| Resposta | lista de entradas `{id, label, aliases[], recommended, group?, max_context_length?, parameters{temperature?, reasoning?[], auto_compact_threshold?}, capabilities{completion_chat, function_calling, vision}, requires?:{kind:"higher_plan"}}`; o envelope exato da lista não foi lido (não confirmado) | sdk idem `vibe/core/model_catalog/models.py:26-60` | não verificado em produção |
| Erro | sem credencial: `401 {"detail":"Missing or unsupported credentials"}`, `mistral-correlation-id`, `x-kong-request-id` | — | sonda 2026-12-09: `GET https://api.mistral.ai/v1/model-catalog?surface=vibe-code` sem `Authorization` → 401 com esse corpo (o gateway Kong pode devolver 401 antes de saber se a rota existe) |

## Como o Thinker implementa hoje

- Autenticação: token colado (`subscriptionAuthMode: 'token'`), rótulo "Mistral Vibe subscription", placeholder "Paste your Mistral Vibe API key"; modelo conhecido único `mistral-vibe-cli-latest` (correspondência exata, `:136`); `maxContextWindow: 262144`, cache de prompt sim, batch não (`packages/shared/src/subscription/configs.ts:131-144`). Sem OIDC.
- Inferência: `https://api.mistral.ai` + `/v1/chat/completions`, formato `openai`, `stream_options.include_usage`; na assinatura soma `User-Agent: Mistral-Vibe/3.0.4` (`packages/backend/src/routing/proxy/provider-endpoints.ts:450-458`; `packages/backend/src/common/constants/subscription-clients.ts:111-112`). Não envia `x-affinity`.
- Cache: `prompt_cache_key` com hash para `mistral` (`packages/backend/src/routing/proxy/provider-client.ts:1099-1101`); se a API aceita o campo: não confirmado (assunto de `api-mistral`).
- Descoberta: `GET https://api.mistral.ai/v1/models` com Bearer; para `mistral-subscription` o resultado é filtrado para `knownModels` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:635-638`, `:1553-1557`); filtros de não-chat (`:510-512`); `deprecation` só esconde após a data de aposentadoria (`:619-630`).
- Mapeamento id para provedor: `/^mistral-|^codestral|^pixtral|^open-mistral|^ministral-|^magistral-|^devstral-|^voxtral-/` (`packages/shared/src/provider-inference.ts:15`).
- Cota: consulta de `/v1/billing/budget` e `/v1/billing/subscription` (`packages/backend/src/quota/poll/documented-adapters.ts:149-192`); regra `mistralRule` para `code` 23xx e 1300 (`packages/backend/src/routing/proxy/quota-reset.ts:595-605`); 402 vira cooldown de cota. Não lê `whoami` nem `/v1/model-catalog`.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`

Outros arquivos que citam `mistral`:

- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/pages/Welcome.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/shared/src/providers.ts`
- Consulta de cota ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `maxContextWindow` de 200000 na assinatura `mistral`; o modelo padrão do Vibe declara 262144. | providers | [#336](https://github.com/patrickbrandao/thinker/issues/336) | resolvida (janela de contexto por modelo) |
| G2 | degradação | Identificação diverge do cliente oficial: o Thinker envia `User-Agent: Mistral-Vibe/3.0.4`, o Vibe 3.2.2 envia `mistral-client-python/Mistral-Vibe/3.2.2` no backend Mistral (`vibe/utils/http.py:481-490`); `x-affinity` (id da sessão raiz, roteamento de cache) não é enviado (`provider-endpoints.ts:450-458`). Impacto real: não confirmado. | providers | [#337](https://github.com/patrickbrandao/thinker/issues/337) | aberta (reaberta em 2026-12-07; a correção anterior cobriu só um UA parcial) |
| G3 | quebra | Só `mistral-vibe-cli-latest` é conhecido (`configs.ts:136`), e desde o Vibe 3.2.2 a API o recusa a chaves Vibe Free e Pro (todos os nomes de Medium 3.5; `_retired_medium_3_5.py:3-31`). O único modelo do cliente é `mistral-large-4-0` (1M de contexto). Incluir Large 4 em `knownModels` com janela de 1048576 por modelo e `mistral-vibe-cli-fast`; manter o alias para Team/Enterprise. (Era oportunidade até 2026-12-07.) | providers | [#730](https://github.com/patrickbrandao/thinker/issues/730) | aberta |
| G4 | oportunidade | Sem validação de plano no cadastro: `GET /v1/billing/subscription` (ou `whoami`) diz `plan_name`, `vibe_payg_enabled` e se a chave é de plano; permitiria avisar que cota esgotada sem PAYG pausa o uso e que a doc prevê a chave de API comum para ferramentas de terceiros. Parcial: a consulta de cota já mostra `plan_name` (`documented-adapters.ts:180-188`), mas não valida no cadastro nem lê `vibe_payg_enabled`. | backend-dev | — | aberta |
| G5 | oportunidade | Sem monitoramento da cota Vibe: `GET /v1/billing/budget` (beta, documentado, mesma chave, gratuito) dá `usage_percentage`, `initial_budget`, `currency`, `reset_at`, `payg_enabled`. | backend-dev, frontend-dev | — | resolvida em 8f032632 (#670: `mistralAdapter` em `documented-adapters.ts:149-192`) |
| G6 | oportunidade | Descoberta de modelos pelo catálogo do plano: `GET /v1/model-catalog?surface=vibe-code` devolve os modelos que o plano roda, com janela, raciocínio, visão e `requires.kind=higher_plan` nos bloqueados. O Thinker filtra `/v1/models` por uma lista fixa (`provider-model-fetcher.service.ts`, `configs.ts:136`), o que quebrou com a retirada de Medium 3.5 (G3). Endpoint não documentado na doc pública. | providers | — | aberta |
| G7 | oportunidade | Login OIDC: o cliente oficial passou a usar OIDC por padrão (device code RFC 8628 em `auth.mistral.ai`, ID token como Bearer, refresh, cabeçalhos `x-external-organization-id`/`x-external-workspace-id`); o Thinker só aceita chave colada. A chave de plano continua válida (fluxo legado com `VIBE_CLI_OIDC_ENABLED=0`), então hoje não quebra; vira quebra se a Mistral deixar de emitir chaves de plano. Usar o `client_id` do Vibe a partir de um gateway pode contrariar os termos (não confirmado). Acompanhar. | providers | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (mistral-vibe v3.0.4, docs e preços de 2026-11-03). Contrato escrito; G1 e G2 abertas com issues; G3 e G4 registradas como oportunidade.
- 2026-12-09: revisão (mistral-vibe v3.2.2, commit 56f9435; docs e preços de 2026-12-09). Login OIDC virou o padrão do cliente (issuer, client id, device code, ID token + cabeçalhos de tenant); Medium 3.5 removido do cliente e recusado pela API a chaves Free/Pro, inclusive `mistral-vibe-cli-latest`; catálogo do plano `/v1/model-catalog?surface=vibe-code` registrado com sonda de 401; regra de `top_p` com `temperature: 0`. G3 promovida a quebra (#730); G5 resolvida (#670); G4 parcial; G6 e G7 novas. Comentário em #337 com a versão 3.2.2.
- 2026-12-07: revisão (mistral-vibe v3.2.1, docs de 2026-12-07). Large 4 virou o modelo padrão do cliente; cotas Vibe e API separadas e tipos de chave documentados; endpoints `/v1/billing/budget` e `/v1/billing/subscription` (beta) e o tratamento de 402/429 do cliente registrados em "Cotas, créditos e saldo"; "Formato na rede" escrito a partir do SDK com sonda de 401. G2 reaberta (#337: UA sem o prefixo `mistral-client-python/`, versão defasada e sem `x-affinity`); G3 e G4 atualizadas; G5 nova (monitoramento de cota). Mapa de fontes criado em `docs/externos/fontes/mistral-vibe.md`.
