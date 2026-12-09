---
id: api-byteplus
categoria: api
entidade: BytePlus ModelArk
agente: api-byteplus
thinker_ids: [byteplus]
revisado_em: 2026-12-09
versao_observada: docs ModelArk 2026-12-09 (markdown de docs.byteplus.com/docs/en/modelark/*.md; arkcli 1.0.77, repo byteplus-sdk/ark-cli@de66129)
---

# BytePlus ModelArk (acesso por API)

Especificação mantida pelo agente `api-byteplus` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- A API paga (pay-as-you-go) do ModelArk fica em `https://ark.ap-southeast.bytepluses.com/api/v3`, com `Authorization: Bearer $ARK_API_KEY`. A Messages estilo Anthropic fica em outro caminho: `/api/compatible/v1/messages`. O Coding Plan usa `/api/coding` (dossiê `sub-byteplus`), e usar a base errada gera cobrança avulsa.
- **O Thinker não tem provedor para essa API.** O id `byteplus` cobre só o Coding Plan. G1 (#397) foi fechada como não planejada pelo mantenedor em 2026-11-05.
- Novidades desde 2026-11-04: existe `GET /api/v3/models` na API de dados (com contexto, saída máxima, `effort`, `status: Retiring`); `reasoning_effort` (`none`..`max`) convive com `thinking.type`; preços e limites RPM/TPM por modelo agora são legíveis (as docs têm versão `.md`); modelos `dola-seed-2-1-turbo-260628`, `deepseek-v4-1-flash-*`, `glm-5-4-261123`, `glm-5-3-flash-260828`.
- Cotas: cobrança por saldo da conta (consumo pós-faturado a cada ~5 min; conta em débito por 2 h é suspensa). **Nenhum saldo ou cota é consultável com a API key**: saldo, cota gratuita e faturas ficam no plano de controle (AK/SK ou SSO). Nenhum cabeçalho `x-ratelimit-*` documentado nem visto em sonda.
- Confiança: alta para endpoints, erros e preços (docs `.md` lidas em 2026-12-07 e reconferidas em 2026-12-09: modelos de texto, preços e códigos de erro iguais; sondas sem credencial); média para o formato de stream (sem captura).
- Desde 2026-12-07 o Thinker classifica os erros de cota/saldo do ModelArk no id `byteplus` (`byteplusRule`, commit `e6e5667a`), o que cobre a parte de erros da G3 para o Coding Plan.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice LLM das docs ModelArk (lista todas as páginas `.md`) | <https://docs.byteplus.com/docs/en/modelark/llms.txt> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Base URL e autenticação | <https://docs.byteplus.com/docs/en/modelark/base-url-and-authentication.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Chat API | <https://docs.byteplus.com/docs/en/modelark/chat-api.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Messages API (estilo Anthropic) | <https://docs.byteplus.com/docs/en/modelark/messages-api.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Count tokens (Messages) | <https://docs.byteplus.com/docs/en/modelark/messages-count-tokens-api.md> | 2026-12-07 |
| Responses API | <https://docs.byteplus.com/en/docs/modelark/create-model-responses-api> | 2026-11-04 (não relida) |
| Models API (`GET /api/v3/models`) | <https://docs.byteplus.com/docs/en/modelark/models-api.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Catálogo de modelos (contexto, RPM, TPM) | <https://docs.byteplus.com/docs/en/modelark/model-list.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Pricing | <https://docs.byteplus.com/docs/en/modelark/model-pricing.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| Ciclo de cobrança | <https://docs.byteplus.com/docs/en/modelark/model-service-pricing.md> | 2026-12-07 |
| Cota gratuita de inferência | <https://docs.byteplus.com/docs/en/modelark/free-inference-quota.md> | 2026-12-07 |
| Model Activation (limites por conta) | <https://docs.byteplus.com/docs/en/modelark/1159200.md> | 2026-12-07 |
| Códigos de erro | <https://docs.byteplus.com/docs/en/modelark/error-codes.md> | 2026-12-09 (sem mudança nas tabelas de texto) |
| API keys (formato novo desde 2026-09-17) | <https://docs.byteplus.com/docs/en/modelark/api-key.md> | 2026-12-07 |
| Ark CLI: usage / billing / doctor | <https://docs.byteplus.com/docs/en/modelark/usage-and-diagnostics.md>, <https://docs.byteplus.com/docs/en/modelark/ark-cli.md> | 2026-12-07 (arkcli 1.0.77) |
| Ark CLI skills (fonte pública; o binário Go é fechado) | <https://github.com/byteplus-sdk/ark-cli> | `de66129` (2026-12-03) |
| SDK de billing (`QueryBalanceAcct`) | `byteplus-sdk/byteplus-python-sdk-v2` `byteplussdkbilling/` | `9a85aa2` |
| Mapa de fontes do Ark CLI | [`docs/externos/fontes/ark-cli.md`](../fontes/ark-cli.md) (dono: `sub-byteplus`) | ver mapa |

Dica: toda página da doc tem versão markdown em `https://docs.byteplus.com/docs/en/modelark/<slug>.md` (o site em si é SPA). Os slugs estão no `llms.txt`. A URL antiga `docs/ModelArk/1544106` (pricing) não tem `.md`; use `model-pricing.md`.

## Contrato

### Endpoints e protocolos

| Item | Valor | Fonte |
|---|---|---|
| Base da API de dados | `https://ark.ap-southeast.bytepluses.com/api/v3` (só ap-southeast documentada) | base-url-and-authentication.md (2026-12-07) |
| Autenticação | `Authorization: Bearer $ARK_API_KEY`; alternativa: assinatura AK/SK (aí `model` tem de ser endpoint id) | idem |
| Chat Completions | `POST /api/v3/chat/completions` | chat-api.md |
| Responses | `POST /api/v3/responses`, `GET /api/v3/responses/{id}/input_items` | create-model-responses-api (2026-11-04) |
| Messages (estilo Anthropic) | `POST https://ark.ap-southeast.bytepluses.com/api/compatible/v1/messages`; só API key | messages-api.md; sonda 2026-12-07 (401, rota existe) |
| Count tokens | `POST /api/compatible/v1/messages/count_tokens` | messages-count-tokens-api.md |
| Listagem de modelos | `GET /api/v3/models` (API key) | models-api.md |
| Chat com cache de contexto | `POST /api/v3/context/chat/completions`, exige endpoint id | context-cache (2026-11-04) |
| Cabeçalhos opcionais | `x-is-encrypted: true` (criptografia de sessão, grátis); `X-Ark-Max-Wait-Timeout-Ms` (Flex, espera por recurso até 20 min) | sdk-common-examples; online-inference-flex.md |
| Chaves | até 50 por conta principal; presas ao projeto; podem ser restritas por modelo/endpoint e IP; formato do texto mudou para chaves criadas após 2026-09-17 12:00 UTC+8 (antigas continuam válidas) | api-key.md |
| Plano de controle | OpenAPI `Action`+`Version` (ex. `2024-01-01`), só AK/SK (ou STS via SSO do Ark CLI); região fixa `ap-southeast-1` | base-url-and-authentication.md; ark-cli skills `arkcli-shared/SKILL.md` |

### Modelos

- `GET /api/v3/models` devolve `{object:"list", data:[{id, name, version, created, domain, status, context_window, max_output_tokens, token_limits{context_window,max_input_token_length,max_output_token_length,max_reasoning_token_length}, effort{supported_levels,default_level}, modalities{input_modalities,output_modalities}, features{thinking{type}, tools{function_calling,web_search}, structured_outputs{...}, cache{prefix_cache,session_cache}, batch{...}}, api_supported, task_type}]}`; `status` é `Published` ou `Retiring`. Lista só o que a conta vê (models-api.md, 2026-12-07).
- Texto/código em 2026-12-07 (model-list.md), contexto / saída máx. / RPM / TPM padrão por conta:

| Modelo | Contexto | Saída máx. | RPM | TPM |
|---|---|---|---|---|
| `dola-seed-2-1-turbo-260628` | 256K | 256K | 500 | 1.000K |
| `seed-2-0-lite-260428`, `seed-2-0-mini-260428` (LTS), `seed-2-0-pro-260328`, `seed-2-0-code-preview-260328` | 256K (entrada 224K) | 128K | 30K | 1.500K |
| `deepseek-v4-1-flash-261017`, `-260910`, `deepseek-v4-1-flash-economy-261017` | 1024K | 384K | 3K | 5.000K |
| `deepseek-v4-pro-ga-260813`, `deepseek-v4-flash-ga-260731` | 1024K | 384K | 500 | 1.000K |
| `deepseek-v4-pro-260425`, `deepseek-v4-flash-260425` | 1024K | 384K | 15K | 1.500K |
| `glm-5-4-261123` | 1024K | 128K | 3K | 3.000K |
| `glm-5-3-flash-260828`, `glm-5-2-260617` | 1024K | 128K | 500 | 1.000K |

- Saída padrão 4K quando não se pede mais; a saída máxima inclui o raciocínio.
- Endpoint id (`ep-...`) também serve como `model`; algumas contas só aceitam endpoint id (404 `InvalidEndpointOrModel.ModelIDAccessDisabled`). Modelo não ativado: 404 `ModelNotOpen`.

### Capacidades

- Raciocínio: `thinking: {type: enabled|disabled|auto}` (Chat; na Messages `adaptive` em vez de `auto`) e `reasoning_effort` `none|minimal|low|medium|high|xhigh|max` (Chat) / `output_config.effort` (Messages); mapeamento entre os dois em deep-thinking.md (chat-api.md, messages-api.md, 2026-12-07).
- Raciocínio criptografado: `encrypted_content` na mensagem do assistente e em `choices.delta.encrypted_content`; deve voltar intacto nos turnos seguintes (senão `Invalid signature`) e tem prioridade sobre `reasoning_content` (chat-api.md).
- `max_completion_tokens` (inclui raciocínio) anula `max_tokens`; DeepSeek V4.1 Flash tem padrão 128K.
- Ferramentas: `tools` tipo `function`, `tool_choice` string ou objeto, `parallel_tool_calls` (padrão `true`; `false` limita a uma chamada).
- `stop`: até 4 (DeepSeek V4 até 16); modelos de raciocínio que não sejam DeepSeek V4/GLM só aceitam `stop` com raciocínio desligado.
- Saída estruturada: `response_format` `text`/`json_object`/`json_schema` (beta); na Messages `output_format`.
- Cache: implícito automático e explícito (`caching` na Responses, `context_id` na API de contexto); `instructions` não combina com cache na Responses.

### Streaming e uso

- Chat: `usage.prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`.
- Stream: `usage` só com `stream_options.include_usage=true` (chunk extra `choices: []` antes de `data: [DONE]`); `stream_options.chunk_include_usage=true` põe uso cumulativo em cada chunk. `deepseek-v4-1-flash-261017` e `-economy-261017` ignoram a opção e mandam `usage` no chunk que tem `finish_reason`, sem chunk extra (chat-api.md, 2026-12-07).
- Messages: `cache_creation_input_tokens` sempre 0; `cache_read_input_tokens` traz o cache.
- Responses: `input_tokens`, `input_tokens_details.cached_tokens`, `output_tokens`, `output_tokens_details.reasoning_tokens`.

### Preços

- USD por milhão de tokens; armazenamento de cache em USD por milhão de tokens por hora (`$0.0083`). Faixas por tamanho de prompt (Seed 2.0: `[0,128]` e `(128,256]` K) e, no DeepSeek V4.1 Flash, por horário (pico UTC+8 seg-sex 09-12h e 14-18h) (model-pricing.md, 2026-12-07).
- Exemplos Standard (entrada / entrada em cache / saída): `dola-seed-2-1-turbo-260628` 0,50 / 0,10 / 2,50; `seed-2-0-pro-260328` ≤128K 0,50 / 0,10 / 3,00; `seed-2-0-mini-260428` ≤128K 0,10 / 0,02 / 0,40; `deepseek-v4-pro-ga-260813` 1,32 / 0,044 / 3,96; `deepseek-v4-flash-ga-260731` 0,44 / 0,014 / 1,32; `deepseek-v4-1-flash-261017` fora do pico 0,15 / 0,003 / 0,60, pico 0,30 / 0,006 / 1,20; `glm-5-4-261123` 1,40 / 0,26 / 4,40; `glm-5-3-flash-260828` 0,15 / 0,03 / 0,50.
- `service_tier`: `default`, `auto`, `fast`, `flex`. Flex: entrada e saída cerca de 50% do Standard, cache igual, só cache implícito, cota TPM própria.

### Limites e erros

Corpo de erro: `{"error":{"code","message","param","type"}}`, com `x-request-id` e `x-error-code` (código interno, ex. `AuthN_MissOrInvalidAuthorizationHeader`) nos cabeçalhos (sonda 2026-12-07). Tabela completa em error-codes.md (2026-12-07):

| HTTP | `error.code` | Significado | Tratar como |
|---|---|---|---|
| 401 | `AuthenticationError` | chave ausente ou inválida | credencial |
| 401 | `InvalidAccountStatus` | conta com status anormal | bloqueio de conta, não retentável |
| 403 | `AccountOverdueError` | conta em débito (saldo < 0) ou item de cobrança não ativado | saldo zerado, não retentável até recarga |
| 403 | `OperationDenied.ServiceOverdue` | fatura vencida | idem |
| 403 | `OperationDenied.ServiceNotOpen` | serviço de modelo não ativado | configuração |
| 404 | `ModelNotOpen`, `InvalidEndpointOrModel.NotFound`, `InvalidEndpointOrModel.ModelIDAccessDisabled` | modelo não ativado / inexistente / conta só aceita endpoint id | configuração |
| 429 | `RateLimitExceeded.EndpointRPMExceeded`, `...EndpointTPMExceeded`, `...EndpointFlexTPMExceeded` | limite do endpoint | retentável com espera |
| 429 | `ModelAccountRpmRateLimitExceeded`, `ModelAccountTpmRateLimitExceeded`, `ModelAccountFlexTpmRateLimitExceeded`, `APIAccountRpmRateLimitExceeded`, `AccountRateLimitExceeded` | RPM/TPM por modelo/conta | retentável com espera |
| 429 | `RequestBurstTooFast`, `ServerOverloaded` | rajada / sobrecarga (comum em endpoint ocioso) | retentável com backoff |
| 429 | `InflightBatchsizeExceeded` | concorrência máxima para o valor recarregado | retentável; sobe com recarga |
| 429 | `QuotaExceeded` (msg. "exhausted its free trial quota") | cota gratuita do modelo esgotada | cota sem reset; exige ativar cobrança |
| 429 | `QuotaExceeded` (msg. "exceeded the quota") | fila de tarefas cheia (geração assíncrona) | retentável |
| 429 | `QuotaExceeded` (msg. "5-hour/weekly/monthly usage quota. It will reset at {reset_time}") | janela de plano (Coding/Agent Plan) | ver `sub-byteplus` |
| 429 | `SetLimitExceeded` | limite do "Safe Experience Mode" atingido; modelo pausado | cota sem reset; exige ação no console |
| 500 | `InternalServiceError` | erro interno | retentável |

### Cotas, créditos e saldo

**Modelo de cobrança.** Pay-as-you-go por token debitado do saldo da conta BytePlus. Inferência online usa cobrança "quase em tempo real": fatura a cada 5 min, emitida 5-10 min depois do ciclo; armazenamento de cache é por hora (model-service-pricing.md, 2026-12-07). Conta com saldo insuficiente ou negativo entra em débito; após 2 h em débito os serviços de modelo são suspensos até a recarga (model-pricing.md, "Billing notes"). Cada modelo tem cota gratuita inicial para novos usuários, por modelo, compartilhada pela conta principal e pelos modelos ajustados, que só abate tokens de inferência online (free-inference-quota.md). O "Safe Experience Mode" pausa o modelo quando a cota gratuita/limite definido acaba (`SetLimitExceeded`). Limites de taxa: RPM e TPM por modelo base e conta principal (compartilhados por todas as versões e endpoints do modelo; não incluem Model Units), valores na tabela de Modelos; endpoints podem ter limite próprio (1159200.md). Não há janelas de 5 h/semana/mês na API paga; elas só existem no Coding/Agent Plan (`sub-byteplus`).

**Endpoints de consulta.** Nenhum aceita a API key de inferência:

| Dado | Chamada | Credencial | Resposta | Fonte |
|---|---|---|---|---|
| Saldo da conta | OpenAPI billing `Action=QueryBalanceAcct`, `Version=2022-01-01` (POST) | AK/SK (IAM) ou STS do SSO | `AccountID`, `AvailableBalance`, `CashBalance`, `CreditLimit`, `ArrearsBalance`, `FreezeAmount`, `Currency`, todos string | sdk `byteplus-sdk/byteplus-python-sdk-v2@9a85aa2` `byteplussdkbilling/models/query_balance_acct_response.py`; ark-cli `skills/arkcli-doctor/references/scope-account.md` |
| Cota gratuita / pacotes por modelo | plano de controle `ListModelChargeItems` (Ark, `2024-01-01`) | AK/SK ou SSO | por modelo: `free_usage{total,consumed,remaining}` em tokens, `resource_packs[]{type: FreeInference\|DataPermission, total, consumed, remaining, sync_time}`, `is_overdue` (projeção do arkcli) | ark-cli `skills/arkcli-usage/references/arkcli-usage-balance.md`; usage-and-diagnostics.md |
| Consumo (tokens/requisições) | `arkcli usage stats` (ação de plano de controle não nomeada) | SSO/AK-SK | atraso de 5-30 min | usage-and-diagnostics.md |
| Fatura | `arkcli billing list` (split-bill) | SSO/AK-SK | valores liquidados T+1 | idem |
| Limites RPM/TPM da conta | console Model Activation; `arkcli doctor model` | console / SSO | n/a | 1159200.md |

Nenhum desses é documentado como gratuito ou limitado em frequência; são leituras do plano de controle sem custo de inferência (não confirmado). O console mostra o débito da cota gratuita "em tempo real".

**Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou limite documentado (`x-ratelimit-*`, `retry-after`) nas docs de Chat, Messages ou erros (2026-12-07). A sonda sem credencial devolveu só `x-request-id` e `x-error-code`. Se respostas 429 reais trazem `retry-after`: não verificado em produção.

**Erros de cota/saldo.** Saldo zerado vem como **403** `AccountOverdueError` ou `OperationDenied.ServiceOverdue` (não 402). Cota gratuita esgotada vem como 429 `QuotaExceeded` com mensagem "free trial quota", e o Safe Experience Mode como 429 `SetLimitExceeded`; nenhum dos dois tem horário de reset. Rate limit comum são os 429 `*RateLimitExceeded*`, `RequestBurstTooFast`, `ServerOverloaded`, sem `retry-after` documentado (janela de 1 min implícita em RPM/TPM). Só o `QuotaExceeded` de plano traz `It will reset at {reset_time}` na mensagem (formato e fuso não documentados).

**Terceiros.** O Ark CLI oficial (`@byteplus/ark-cli` 1.0.77; binário Go fechado, skills abertas em `byteplus-sdk/ark-cli`) é o único cliente encontrado que lê saldo e cota gratuita. Ele usa SSO/AK-SK e separa explicitamente o plano de controle (saldo, uso, fatura) do plano de dados (API key). Não achei CodexBar, ccusage, LiteLLM ou OmniRoute lendo saldo do ModelArk (não confirmado).

**Recomendação para o Thinker.** Com a credencial que um provedor ModelArk pago guardaria (a API key), **não dá para ler saldo nem cota**: a doc e o Ark CLI dizem que a API key serve só para inferência. Monitorar exigiria guardar AK/SK de IAM (com política de leitura de billing) e assinar requisições OpenAPI, o que é uma credencial muito mais poderosa e um fluxo novo; não recomendado. Dá para fazer só por erros e contagem local: tratar 403 `AccountOverdueError`/`ServiceOverdue` e 429 `QuotaExceeded` ("free trial") / `SetLimitExceeded` como cota esgotada (cooldown longo, mensagem clara ao usuário); tratar os 429 de RPM/TPM como rate limit curto; e mostrar os RPM/TPM publicados por modelo como contexto. Tudo isso depende de existir o provedor (G1, não planejado). Risco: as mensagens de `QuotaExceeded` distinguem casos só pelo texto.

**O que o Thinker faz hoje.** Não há provedor para a API paga, mas o id `byteplus` (Coding Plan) já tem regra própria em `byteplusRule` (`packages/backend/src/routing/proxy/quota-reset.ts:481-491`, registrada em `:720`): 403 `AccountOverdueError`/`OperationDenied.ServiceOverdue` → cooldown da conexão sem reset; 429 `SetLimitExceeded` → cooldown do modelo; 429 `QuotaExceeded` → cooldown da conexão até o `reset_time` lido em horário da China (`untilChinaTime`, `:176`), exceto a mensagem de fila cheia ("request has exceeded the quota"), que volta a ser rate limit curto. Os 429 de RPM/TPM continuam no caminho genérico de rate limit curto. 401 vai para `CredentialRejectionCooldown` (5 min) (`packages/backend/src/routing/proxy/credential-rejection-cooldown.ts:2`). Sem painel de saldo (nenhum endpoint de saldo aceita a API key).

### Formato na rede

#### POST /api/v3/chat/completions (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Extras: `thinking{type: enabled\|disabled\|auto}`, `reasoning_effort` com `none`/`xhigh`/`max` além dos valores OpenAI, `service_tier` `default\|auto\|fast\|flex`, `max_completion_tokens` (inclui raciocínio, anula `max_tokens`), `stream_options.chunk_include_usage`; `model` aceita endpoint id `ep-...`; mensagem do assistente pode levar `reasoning_content` e `encrypted_content`; partes de vídeo e `file_id` em modelos multimodais | doc chat-api.md (2026-12-07) | não verificado em produção |
| Resposta | `choices[].message.reasoning_content` (string) e `encrypted_content`; `finish_reason` `stop\|length\|content_filter\|tool_calls` (`length` cobre `max_tokens`, `max_completion_tokens` e janela de contexto) | doc chat-api.md (2026-12-07) | não verificado em produção |
| Uso | Igual ao base + `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`; em stream, chunk extra com `choices: []` só com `include_usage`; `chunk_include_usage` dá uso cumulativo por chunk; DeepSeek V4.1 Flash manda uso no chunk do `finish_reason` | doc chat-api.md (2026-12-07) | não verificado em produção |
| Stream | `data:`-only SSE, `data: [DONE]`; deltas `choices[].delta.reasoning_content`; `delta.encrypted_content` completo chega depois do raciocínio e antes do texto, num chunk com `content` e `reasoning_content` vazios | doc chat-api.md (2026-12-07) | não verificado em produção |
| Ferramentas | `parallel_tool_calls` padrão `true`; `tool_call_id` liga o resultado; id ausente vira string vazia no servidor; `arguments` pode vir com JSON inválido; formato do id (prefixo) não documentado | doc chat-api.md (2026-12-07) | não verificado em produção |
| Raciocínio | `encrypted_content` tem de voltar intacto (senão erro `Invalid signature`) e tem prioridade sobre `reasoning_content` | doc chat-api.md (2026-12-07) | não verificado em produção |
| Erro | `{"error":{"code","message","param","type"}}`, `type` = classe HTTP (`Unauthorized`, `TooManyRequests`...), `code` = código ModelArk; cabeçalhos `x-request-id`, `x-error-code`; nenhum `retry-after`/`x-ratelimit-*` documentado; erro dentro do stream: não documentado | doc error-codes.md (2026-12-07) | sonda 2026-12-07: POST sem credencial, `{model:"x",max_tokens:1}` → 401, corpo `{"error":{"code":"AuthenticationError","message":"the API key or AK/SK ... request id: <id>","param":"","type":"Unauthorized"}}`, cabeçalhos `x-error-code: AuthN_MissOrInvalidAuthorizationHeader`, `x-request-id`, `server: istio-envoy` |

#### GET /api/v3/models

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{object:"list", data:[{id, object:"model", name, version, status, context_window, max_output_tokens, token_limits, effort, modalities, features, api_supported, task_type, domain, created}]}` | doc models-api.md (2026-12-07) | sonda 2026-12-07: GET sem credencial → 401 com o mesmo corpo `AuthenticationError` |

#### POST /api/compatible/v1/messages (diferenças em relação a [Anthropic Messages](api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Caminho fora de `/api/v3`; só API key; `thinking.type` `enabled\|disabled\|adaptive`; `output_config.effort` `none..max`; `output_format` para saída estruturada; prefill do assistente pode ser ignorado conforme o modelo | doc messages-api.md (2026-12-07) | não verificado em produção |
| Uso | `cache_creation_input_tokens` sempre 0 | doc messages-api.md (2026-12-07) | não verificado em produção |
| Raciocínio | blocos `thinking` com `signature`; `signature_delta` no stream | doc messages-api.md (2026-12-07) | não verificado em produção |
| Erro | corpo no formato ModelArk (`{"error":{code,message,param,type}}`), não no formato Anthropic (`{type:"error", error:{type,message}}`) | sonda 2026-12-07 | sonda 2026-12-07: POST sem credencial com `anthropic-version` → 401 com o corpo `AuthenticationError` do ModelArk |

#### POST /api/v3/responses (diferenças em relação a [OpenAI Responses](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `thinking.type`; `caching{type:"enabled"}`; `instructions` não combina com cache; `previous_response_id` com intervalo recomendado de ~100 ms | doc create-model-responses-api (2026-11-04) | não verificado em produção |
| Raciocínio | itens `reasoning` com `summary`; `reasoning.encrypted_content` via `include` a partir de `seed-2-0-pro-260328` | doc idem (2026-11-04) | não verificado em produção |
| Demais itens | Pendente: não relido nesta revisão | n/a | não verificado em produção |

## Como o Thinker implementa hoje

Estado conferido no código em 2026-12-09 (commit `ee8669e6`):

- Não existe provedor para a API paga `/api/v3` nem para `/api/compatible/v1/messages`. O id `byteplus` aponta para o Coding Plan: `BYTEPLUS_CODING_BASE = https://ark.ap-southeast.bytepluses.com/api/coding` (`packages/backend/src/routing/proxy/provider-endpoints.ts:228`), Chat em `/v3/chat/completions` (`:374-380`) e variante `byteplus-anthropic` em `/v1/messages` (`:381-387`).
- Registro: aliases `byteplus-plan`, `byteplus plan`, `modelark`, `modelark-coding-plan`, placeholder "ModelArk Coding Plan API key", sem prefixo, `minKeyLength: 10` (`packages/shared/src/providers.ts:143-153`). O novo formato de chave (2026-09-17) não quebra isso.
- Descoberta: `GET https://ark.ap-southeast.bytepluses.com/api/coding/v3/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:84`, parser `:409`, config `:1499`; filtro de mídia `:534`); `knownModels` só como fallback (`packages/shared/src/subscription/configs.ts:50`).
- Link de chave: console ap-southeast-1 (`packages/frontend/src/services/provider-api-key-urls.ts:45`). Hook `byteplus` → `byteplus-anthropic` (`packages/backend/src/routing/proxy/provider-hooks.ts:20`); BytePlus fora dos betas Anthropic (`packages/backend/src/routing/proxy/anthropic-beta.ts:98`).
- Cotas: `byteplusRule` classifica `AccountOverdueError`, `ServiceOverdue`, `SetLimitExceeded` e `QuotaExceeded` (`packages/backend/src/routing/proxy/quota-reset.ts:481-491`); ver "Cotas, créditos e saldo" acima.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/credential-rejection-cooldown.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/shared/src/subscription/configs.ts`

Arquivos que citam `byteplus`:

- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | Não há provedor para a API paga do ModelArk (`/api/v3`, chave `ARK_API_KEY`; Messages em `/api/compatible/v1/messages`). Hoje há `GET /api/v3/models` com contexto e saída por modelo, o que simplifica a descoberta. Falta base, caminhos, tradução de `thinking`/`reasoning_effort`, endpoint id `ep-...` e erros (ver G3). | providers | [#397](https://github.com/patrickbrandao/thinker/issues/397) | fechada: não planejada por ora (decisão do mantenedor, 2026-11-05) |
| G2 | oportunidade | Sem preços/contexto da API paga em `known-model-prices.ts`. Os dados agora são legíveis em model-pricing.md e model-list.md (ver Contrato). Depende de G1. | providers | (ver #397) | fechada: não planejada por ora (decisão do mantenedor, 2026-11-05) |
| G3 | oportunidade | Cotas e saldo da API paga: saldo e cota gratuita só pelo plano de controle (AK/SK), nunca pela API key; dá para inferir por erros: 403 `AccountOverdueError`/`OperationDenied.ServiceOverdue` (saldo) e 429 `QuotaExceeded` "free trial"/`SetLimitExceeded` (cota sem reset) como esgotamento em `quota-reset.ts`, os 429 de RPM/TPM como limite curto. A classificação de erros foi feita para o id `byteplus` em `e6e5667a` (`byteplusRule`). Resta, quando houver provedor pago: a cota gratuita esgotada (`QuotaExceeded` "free trial") é por modelo e sem reset, mas a regra atual a trata como da conexão (`quota-reset.ts:486-489`); a leitura de saldo continua impossível com a API key. Depende de G1. | backend-dev | (sem issue: oportunidade de monitoramento) | aberta (bloqueada por G1; erros resolvidos para o Coding Plan em `e6e5667a`) |

Relação com `sub-byteplus`: lista do Coding Plan e o `QuotaExceeded` de janela 5 h/semana/mês com `reset_time` são daquele dossiê.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Contrato escrito a partir das docs ModelArk (Context7); confirmado que o Thinker só cobre o Coding Plan; aberta a G1 (#397). Preços e limites de contexto por modelo ficaram sem confirmação.
- 2026-12-07: revisão com as docs em markdown (`.md` por página). Corrigido o caminho da Messages (`/api/compatible/v1/messages`); adicionados `GET /api/v3/models`, `reasoning_effort`, `encrypted_content`, `chunk_include_usage`, modelos novos com contexto/RPM/TPM e preços. Tabela de erros refeita (403 `AccountOverdueError`, 429 `SetLimitExceeded`, `RequestBurstTooFast`, `InflightBatchsizeExceeded`). Nova seção "Cotas, créditos e saldo" (saldo só via plano de controle, Ark CLI `QueryBalanceAcct`/`ListModelChargeItems`). `Formato na rede` escrito com sondas sem credencial. Aberta G3 (oportunidade, sem issue).
- 2026-12-09: revisão periódica. Docs `.md` relidas (lista de modelos de texto, preços, códigos de erro, Models API): sem mudanças desde 2026-12-07. Código: `byteplusRule` (`e6e5667a`) passou a classificar os erros de saldo/cota do ModelArk no id `byteplus`; G3 atualizada (resta escopo por modelo da cota gratuita, dependente de G1). Nenhuma issue nova.
