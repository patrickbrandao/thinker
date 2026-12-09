---
id: api-requesty
categoria: api
entidade: Requesty
agente: api-requesty
thinker_ids: [requesty]
revisado_em: 2026-12-09
versao_observada: docs.requesty.ai 2026-12-09 (changelog até 2026-12-07) + OpenAPI de inferência e de gestão 2026-12-09 + catálogo ao vivo router.requesty.ai/v1/models 2026-12-09
---

# Requesty (acesso por API)

Especificação mantida pelo agente `api-requesty` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

Roteador compatível com OpenAI em `https://router.requesty.ai/v1` (Chat Completions, Responses, Anthropic Messages e decisões `/v1/systemone` e `/v1/decisions`), com host UE `https://router.eu.requesty.ai/v1`. Ids `fornecedor/modelo`, nomes gerenciados sem fornecedor (listados em `GET /v1/models/managed`; o Requesty escolhe e faz failover) e `policy/<nome>`. O catálogo `GET /v1/models` é público sem chave (800 modelos de chat em 2026-12-09) e, com chave, mostra só os liberados para ela. Pré-pago em USD (402 com saldo zero), limite mensal por chave (412) e budgets por período; o limite de concorrência é derivado do saldo. A própria chave de inferência lê o seu gasto mensal e limite em `GET https://api-v2.requesty.ai/v1/manage/apikey/self`; saldo da organização e budgets exigem chave com permissão de gestão.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs (índice) | <https://docs.requesty.ai/llms.txt> | 2026-12-09 (161 páginas) |
| Changelog | <https://docs.requesty.ai/changelog.md> | 2026-12-09 (última entrada 2026-12-07) |
| Quickstart | <https://docs.requesty.ai/quickstart.md> | 2026-12-07 |
| Decisões | `/api-reference/endpoint/systemone-create.md` (OpenAPI embutida), `/api-reference/endpoint/decisions-create.md`, `/features/decisions.md` | 2026-12-09 |
| OpenAPI de inferência | <https://docs.requesty.ai/api-reference/openapi.json> | 2026-12-07 (`info.version` 1.0.0) |
| OpenAPI de gestão | <https://docs.requesty.ai/api-reference/requesty_management-openapi.json> | 2026-12-07 (`info.version` 1.0.0) |
| Listagens de modelos | `/api-reference/endpoint/models-list.md`, `models-managed-list.md`, `models-decision-list.md`, `models-all-list.md` | 2026-12-09 |
| Erros | <https://docs.requesty.ai/features/error-codes.md> | 2026-12-09 |
| Cobrança, limites, budgets, concorrência, modelos gratuitos | `/features/billing.md`, `/features/api-limits.md`, `/features/budgets.md`, `/features/in-flight-rate-limits.md`, `/features/free-models.md` | 2026-12-09 (budgets, erros, gratuitos e concorrência sem mudança) |
| API de gestão | `/api-reference/management-apis.md`, `/features/key-management-api.md`, `manage-apikey/manage-api-key-get.md`, `manage-org-get.md`, `manage-budget/*` | 2026-12-07 |
| Streaming, reasoning, cache, UE | `/features/streaming.md`, `/features/reasoning.md`, `/features/auto-caching.md`, `/features/manual-caching.md`, `/features/eu-routing.md` | 2026-12-07 |
| Catálogo público | <https://router.requesty.ai/v1/models> (+ `/managed`, `/decision`, `/all`) | 2026-12-09 (800 chat, 212 gerenciados, 13 decisão, 871 no total) |
| Terceiros (pista) | post DEV "Your API key can't see its own usage" (GoModel) citando `GET /v1/manage/apikey/self`: <https://dev.to/s-bandy/your-api-key-cant-see-its-own-usage-so-we-fixed-that-in-gomodel-13fd> | 2026-12-07 (não lido por inteiro) |

Agente próprio: o Requesty não tem CLI/cliente oficial próprio com fonte pública; sem mapa de fontes.

## Contrato

### Endpoints e protocolos

- Global: `https://router.requesty.ai/v1`. UE (Frankfurt): `https://router.eu.requesty.ai/v1`; o host UE mantém na UE só o processamento do Requesty, e a inferência na UE exige sufixo de região no modelo (ex.: `@eu`). Fonte: `llms.txt`, `eu-routing.md` (2026-12-07).
- Base Anthropic sem `/v1`: `https://router.requesty.ai` (ou `https://router.eu.requesty.ai`); o quickstart ainda cita `/anthropic/v1/messages` numa frase, em conflito com o resto das páginas (a canônica é `/v1/messages`; não confirmado se a outra rota existe).
- Autenticação: `Authorization: Bearer <chave>`; `/v1/messages` e `/v1/responses` aceitam também `x-api-key`. Formato da chave não documentado (exemplos `sk-...`).
- Rotas de inferência: `POST /v1/chat/completions`, `POST /v1/messages` (`anthropic-version` opcional, padrão `2023-06-01`), `POST /v1/responses`, `POST /v1/embeddings`, `/v1/images/generations`, `/v1/images/edits`, `/v1/audio/speech`, `/v1/audio/transcriptions`, decisões `POST /v1/systemone` (formato TypeSafe System One, sem stream) e `POST /v1/decisions` (formato OpenAI Decisions, imagens dentro de `state`). As duas rotas de decisão não estão no `openapi.json` agregado; cada página de endpoint traz a sua OpenAPI. Fonte: `systemone-create.md` (2026-12-09).
- MCP Gateway: `https://router.requesty.ai/v1/mcp` e, desde 2026-12-04, perfis em `/v1/mcp/<perfil>` (changelog). Não usado pelo Thinker.
- API de gestão: `https://api-v2.requesty.ai/v1/manage/*` (ver "Cotas, créditos e saldo").
- Cabeçalhos opcionais de origem: `HTTP-Referer`, `X-Title`; `X-Requesty-*` vira metadado de análise.
- Corpo opcional `"requesty": {"auto_cache": true|false}` (Chat e Responses); sem ele, o padrão depende do cliente identificado (Cline, Roo Code, Hermes, Pi etc. ligam cache por padrão).
- Todas as respostas trazem `x-request-id` segundo a doc; a sonda de 401 sem chave não trouxe esse cabeçalho.

### Modelos

- A doc agora instrui agentes, em todas as páginas, a preferir nomes gerenciados sem fornecedor (failover automático) e a obter ids de `/v1/models/managed` e `/v1/models` em vez de fixá-los (`llms.txt`, 2026-12-09).
- `GET /v1/models` (alias de `/v1/models/chat`): chave opcional; sem chave, todos os modelos públicos; com chave, só os aprovados para a organização e a chave, incluindo aliases e políticas da organização; chave inválida dá 403. Só `api: "chat"`.
- Outras listas: `/v1/models/managed` (212 políticas gerenciadas, ids sem fornecedor, ex.: `glm-5.4@eu`, `gpt-6.2-sol`; mesmos campos da lista de chat, sem `reasoning` e `discount_percentage`), `/v1/models/decision` (13), `/embedding`, `/image`, `/transcription`, `/speech`, `/all` (871 de todas as modalidades).
- Envelope `{"object":"list","data":[...]}`. Campos em chat (sem mudança entre 2026-12-07 e 2026-12-09; todos presentes em 800 modelos salvo indicação): `id`, `api`, `object`, `created`, `updated`, `owned_by`, `context_window`, `max_output_tokens`, `input_price`, `output_price`, `cached_price` (leitura; 754), `caching_price` (escrita; 438), `pricing[]` (faixas com `prompt_tokens_threshold`; `caching_5m_price`/`caching_1h_price` em alguns), `supports_caching`, `supports_vision`, `supports_vision_inline`, `supports_vision_url`, `supports_computer_use`, `supports_reasoning`, `reasoning.supported_efforts` (703), `supports_image_generation` (21 verdadeiros), `supports_tool_calling`, `supports_role_developer`, `supports_web_search`, `supports_system_mid_conversation`, `supports_output_json_object`, `supports_output_json_schema`, `supports_output_questions`, `supports_output_text`, `description`, `data_retention`, `data_retention_days`, `data_used_for_training`, `privacy_comments`, `geolocation`, `open_weights`, `model_lab`, `model_canonical_name`, `retires` (unix s; 199), `hugging_face_id`, `quantization`, `discount_percentage` (9).
- Lista de decisão tem forma própria: `pricing` é objeto `{input, output}` (USD/token; `output` 0), sem `input_price` nem `context_window`. 12 dos 13 também aparecem em `/v1/models` como `api: "chat"`; `perplexity/pplx-decider-v1.1-27b` só na lista de decisão; `openai/gpt-6-luna` é híbrido.
- Divergências OpenAPI × ao vivo: a OpenAPI fala em `supports_json_schema` e `retires_at` (ISO); o ao vivo tem `supports_output_json_schema` e `retires` (unix).
- Ids: `fornecedor/modelo` (39 prefixos em `/v1/models`, incluindo `vertex`, `bedrock`, `azure`, `coding`, `typesafe`), sufixos de região `@eu`, `@us`, `@eu-central-1` e variante `:flex`. O id vai inteiro.

### Capacidades

- Ferramentas, visão e raciocínio pelas flags acima.
- Raciocínio: `reasoning_effort` (`none`/`min` sinônimos, `low`, `medium`, `high`, `xhigh`, `max` ou orçamento numérico em string). Em Anthropic vira orçamento (min/none/low 1024, medium 8192, high 16384, max = máximo de saída − 1); em Vertex (high 24576). `xhigh` e `max` só em Chat e Responses. Saída em `reasoning_content`; assinatura/conteúdo cifrado em `reasoning_signature` na mensagem do assistente (delta no stream), que precisa voltar na mesma mensagem, inclusive em mensagens só com `tool_calls`; sem ela o modelo perde o raciocínio anterior (Gemini zera `reasoning_tokens` após uma ou duas chamadas). Fonte: `reasoning.md` (2026-12-07).
- Cache: OpenAI, DeepSeek e Gemini implícitos; Anthropic com `requesty.auto_cache` ou com `cache_control` manual nos blocos de conteúdo (TTL `1h` aceito). Fonte: `auto-caching.md`, `manual-caching.md`.

### Streaming e uso

- Sem usage no stream a menos que se mande `stream_options: {"include_usage": true}`; o usage chega num chunk extra com `choices` vazio antes do `[DONE]`. Sem stream, `usage` (com `cost`) vem por padrão.
- Usage Chat (OpenAPI `Usage`): `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`, `prompt_tokens_details.caching_tokens` (escrita de cache), `completion_tokens_details.reasoning_tokens`, `cost` (USD). Responses: `input_tokens_details.cached_tokens`, `output_tokens_details.reasoning_tokens`, `cost` (no `response.completed` em stream). Messages: OpenAPI documenta só `input_tokens` e `output_tokens` (sem `cost`; não confirmado se vem).

### Preços

- USD por token (números). `cached_price` = leitura, `caching_price` = escrita (5 min); faixas em `pricing[]` por `prompt_tokens_threshold`.
- Preço de lista do fornecedor; taxa de serviço de 5% cobrada na recarga (US$ 100 custam US$ 105) e também aplicada ao tráfego BYOK (`llms.txt`).
- Modelos gratuitos (lista em `free-models.md`, 13 ids; só 4 aparecem com preço zero no catálogo em 2026-12-07), com limite por organização (ver abaixo).

### Cotas, créditos e saldo

**Modelo de cobrança e limites** (fontes: `billing.md`, `api-limits.md`, `budgets.md`, `in-flight-rate-limits.md`, `free-models.md`, 2026-12-07):

- Pré-pago: saldo da organização em créditos USD; cada requisição debita seu custo; saldo zero dá **402**. Organizações pós-pagas (por acordo) continuam com saldo negativo. Auto top-up opcional.
- Limite mensal de gasto por chave (`monthly_limit`, 0 = sem limite) e por service account: ao atingir, **412**. Reset no mês calendário (UTC).
- Budgets por organização, membro, grupo, service account ou chave, com frequência diária, semanal (segunda), mensal, trimestral ou "forever", em UTC; o pedido é bloqueado quando qualquer budget que o cobre é atingido. Status do bloqueio por budget não documentado (provavelmente o mesmo 412; não confirmado).
- Sem limite de RPM próprio: limita requisições simultâneas ("in-flight") = saldo (arredondado para cima) × multiplicador do tier (tier 0/1: 5, tier 2 > US$ 250 gastos: 10, tier 3 > US$ 1.000: 15); Enterprise/fatura têm limite próprio. Excesso dá **429** sem fila.
- Modelos gratuitos: 200 req/dia e 20 RPM (organização nova) ou 1.000/dia e 60 RPM (pagante), somando todos os modelos gratuitos; janela diária (fuso não documentado). Excesso dá "erro de limite de taxa" (corpo não documentado).
- 429 de fornecedor (`origin: "provider"`, `Too many requests`) é repassado; políticas de fallback do Requesty o absorvem.

**Endpoints de consulta** (base `https://api-v2.requesty.ai`, `Authorization: Bearer`; chamadas de gestão não passam pelo roteador de inferência; a doc não cita custo nem limite de taxa para elas):

| Endpoint | Credencial | Resposta | Observação |
|---|---|---|---|
| `GET /v1/manage/apikey/self` | a própria chave de inferência (consultar a si mesma não exige permissão de gestão) | `{id, name, logging, monthly_spend, monthly_limit, expires_at?, permissions:{manage, completions}, created_at, group?:{id}, labels?}`; valores em USD; `monthly_limit` 0 = ilimitado | reset implícito: 1º dia do mês, UTC. Fonte: `manage-api-key-get.md`, OpenAPI de gestão. Sonda sem chave: 401 `{"error":{"origin":"api-v2","message":"Unauthorized"}}` |
| `GET /v1/manage/apikey/{id}/usage` | chave com `manage: read` | corpo JSON `{start, end?, period?, group_by?}` num GET; resposta `{usage: {<período>: {total_requests, completions_requests, ..., spend, input_tokens, output_tokens, total_tokens, grouped_data?}}}` | intervalo máx. 100 dias |
| `GET /v1/manage/org` | chave com permissão de gestão (não confirmado se `read` basta; a doc não diz) | `{name, balance}` (USD, decimal) | único jeito documentado de ler o saldo da organização |
| `GET /v1/manage/org/usage` | chave de gestão | igual ao uso por chave, agregado na organização | |
| `GET /v1/manage/budget` e `/budget/{id}` | chave com `manage: read` (todos os planos; criar/alterar só Enterprise) | `{budget:{id, entity_type, api_key_id?, frequency, amount?, spend:{spent?, resets_at?, members?}}}`; `amount`/`spent` omitidos quando 0; `resets_at` RFC 3339 UTC, ausente em `FOREVER` | filtros `entity_type`, `api_key_id`, `group_id`, `service_account_id`, `user_id` |

Não há endpoint documentado que devolva o saldo da organização à chave de inferência comum, nem o limite de concorrência atual ou o consumo do limite diário de modelos gratuitos.

**Cabeçalhos de resposta da inferência**: a doc não lista `x-ratelimit-*` nem cabeçalho de saldo; a OpenAPI de inferência não declara cabeçalhos de resposta. A doc de erros recomenda respeitar `Retry-After` em 429 (presença real não confirmada) e cita `x-request-id`. A sonda de 401 trouxe só `content-type`, `strict-transport-security`, `vary`, `x-content-type-options`. Se o 429 de fornecedor repassa os `x-ratelimit-*` do upstream é desconhecido.

**Erros de cota e saldo** (todos com corpo `{"error":{"origin","message"}}`, sem campo de código):

| Situação | Status | `message` | Reset |
|---|---|---|---|
| Saldo da organização zerado | 402 | `Insufficient balance, top up at: https://app.requesty.ai/settings` | após recarga (manual ou auto top-up) |
| Limite mensal da chave atingido | 412 | `Reached monthly spend limit for API key` | início do próximo mês UTC |
| Budget de outro período/entidade | não documentado (412?) | não documentado | `spend.resets_at` do budget |
| Concorrência da organização | 429 (`origin: router`) | `Your organization reached its limit of concurrent requests` | assim que um pedido termina |
| Concorrência de usuário/grupo/service account | 429 (`origin: router`) | `You reached your user-level limit of concurrent requests` | idem |
| Limite diário/por minuto de modelos gratuitos | 429 (presumido) | não documentado | dia seguinte / minuto |
| Limite do fornecedor | 429 (`origin: provider`) | `Too many requests` | `Retry-After` se houver |

**Fontes de terceiros**: um post na DEV Community sobre o gateway GoModel usa `GET /v1/manage/apikey/self` com a mesma chave Bearer para mostrar `monthly_spend`/`monthly_limit` (não confirmado além da doc oficial, que já o descreve). Não achei LiteLLM, OmniRoute ou extensões lendo saldo do Requesty.

**Recomendação para o Thinker**:

- Monitorável com a chave já guardada: gasto do mês e limite mensal da chave (`/v1/manage/apikey/self`), com % = `monthly_spend / monthly_limit` e reset no 1º dia do mês UTC. Polling barato (ex.: a cada 5-15 min, ou sob demanda ao abrir o painel); não consome saldo. Risco: é um terceiro host (`api-v2.requesty.ai`) de tráfego para o provedor configurado, dentro da regra de no-phone-home; a chave pode ter `completions` sem `manage`, mas `self` não exige `manage`.
- Saldo da organização (`/v1/manage/org` → `balance`) só com chave de gestão: oferecer como campo opcional ("chave admin") ou tentar com a chave comum e tratar 401/403 como "indisponível".
- Passivo: `usage.cost` de cada resposta já dá a contagem local exata de gasto (o Thinker já grava).
- Por erro: 402 e 412 já esfriam a rota. 429 de concorrência deve continuar com cooldown curto; 429 de modelo gratuito diário precisaria de cooldown longo, mas o corpo não é conhecido (precisa captura).

**O que o Thinker já faz hoje**:

- Regra por provedor `requestyRule` (`packages/backend/src/routing/proxy/quota-reset.ts:563`, registrada em `:724`): qualquer 412 ou texto `monthly spend limit` esfria a conexão até o 1º dia do próximo mês UTC (G5, v0.48.5). Um 412 de budget de outro período cairia na mesma regra (status do bloqueio por budget não documentado).
- 402 vira cota esgotada com cooldown de 1 h (máx. 24 h, ou `Retry-After`): `packages/backend/src/routing/proxy/proxy-fallback.service.ts`.
- 429 sem `Retry-After` esfria 15 s (máx. 5 min): `proxy-fallback.service.ts:200-206`, `:1095-1100`.
- Qualquer status ≥ 400 aciona fallback: `packages/backend/src/routing/proxy/fallback-status-codes.ts:2`.
- Custo reportado por `usage.cost`: `packages/backend/src/routing/proxy/stream-writer.ts:162`, `readReportedCostUsd` em `:260`.
- Playground repassa só cabeçalhos `x-ratelimit-*`, `ratelimit-*` e `x-thinker-*`: `packages/backend/src/playground/playground-response-headers.ts:18`.
- Consulta de gasto do mês × limite da chave em `GET https://api-v2.requesty.ai/v1/manage/apikey/self` com a chave da conexão (`requestyAdapter`, `packages/backend/src/quota/poll/documented-adapters.ts:469`; v0.50.0, G8). Saldo da organização (`/v1/manage/org`) não é lido (G9).

### Limites e erros (demais)

| HTTP | Significado | Classe |
|---|---|---|
| 400 | payload, modelo (`Invalid model, expected: "provider/model"`), parâmetros, política desconhecida, guardrail, contexto excedido (mensagem com contagem de tokens) | não retentar |
| 401 | cabeçalho Authorization ausente ou vazio (`Unauthorized`) | chave ruim |
| 402 / 412 | saldo / limite mensal (ver acima) | cota |
| 403 | `Invalid authorization token`, conta restrita, IP não permitido, `Provider blocked by policy` (modelo fora da lista de acesso) | chave ruim / modelo |
| 404 | `Provider and/or model not supported` | modelo |
| 413 | corpo acima de 50 MB (32 MB transcrição, 20 MB edição de imagem) | reduzir |
| 422 | política só com modelos proibidos ou BYOK ausente | configuração |
| 424 | resposta do fornecedor ilegível ou sem usage | retentar |
| 429 | concorrência (router) ou fornecedor | retentar com espera |
| 499 | cliente fechou / stream interrompido | retentar |
| 500 | erro interno, política corrompida, smart routing falhou | retentar uma vez |
| 502, 503, 504, 529 | fornecedor fora, timeout, sobrecarga; 502 router `There was a problem with the provider stream` = erro no meio do SSE | retentar |

- Chaves em <https://app.requesty.ai/api-keys>.

### Formato na rede

O Thinker usa Chat Completions (proxy) e `POST /v1/systemone` (decisões). Diferenças em relação à seção canônica do [api-openai](api-openai.md#formato-na-rede) e ao formato System One descrito em [api-typesafe](api-typesafe.md#formato-na-rede).

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` aceita `fornecedor/modelo`, nome gerenciado, sufixos `@região`/`:flex` e `policy/<nome>`; extra opcional `requesty: {auto_cache}`; `reasoning_effort` aceita `none`/`min`/`max` e orçamento numérico em string; `cache_control` em blocos de conteúdo para Anthropic | doc `reasoning.md`, `auto-caching.md`, `manual-caching.md` (2026-12-07) | não verificado em produção |
| Resposta | `choices[].message` pode trazer `reasoning_content` e `reasoning_signature` além dos campos OpenAI | doc `reasoning.md` (2026-12-07) | não verificado em produção |
| Uso | `usage.cost` (USD); `prompt_tokens_details.caching_tokens` = escrita de cache; em stream só com `stream_options.include_usage`, num chunk final com `choices: []` antes de `[DONE]` | openapi `openapi.json` (2026-12-07), doc `streaming.md` | não verificado em produção |
| Stream | `data:`-only SSE e `[DONE]` como OpenAI; `delta.reasoning_content` e `delta.reasoning_signature` extras; erro após início do stream vira 502 `There was a problem with the provider stream` (forma no stream não documentada) | doc `streaming.md`, `reasoning.md`, `error-codes.md` (2026-12-07) | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas além de `reasoning_signature` precisar acompanhar a mensagem do assistente com `tool_calls` | doc `reasoning.md` (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_signature` (Anthropic signature, Gemini thought signature, OpenAI encrypted reasoning) deve voltar inalterado na mesma mensagem | doc `reasoning.md` (2026-12-07) | não verificado em produção |
| Erro | `{"error":{"origin":"router"\|"provider","message"}}`, sem `type`/`code`; `x-request-id` segundo a doc; `Retry-After` recomendado em 429 | doc `error-codes.md` (2026-12-07) | sonda 2026-12-07: POST sem chave, corpo trivial → 401 `{"error":{"origin":"router","message":"Unauthorized"}}`, sem `x-request-id` nem cabeçalhos de limite |

#### POST /v1/systemone (diferenças em relação a TypeSafe System One)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, state, questions:{<id>:{type, instructions, criteria?}}, assets?}`; `model` obrigatório com prefixo de fornecedor (`typesafe/jev-1.13.0`, `cloudflare/clef`, `openai/gpt-6-luna`), lista em `/v1/models/decision`; `type` só `noul`/`choice`/`score` (sem `box`); imagens só em `assets` (`{type:"image", format, data_base64}` sem prefixo `data:`, ou `multipart/form-data` com parte `request` JSON e `part` por asset); imagem dentro de `state` é rejeitada (usar `/v1/decisions`); modelos `typesafe` rejeitam asset não citado em `state` | doc `systemone-create.md` com OpenAPI embutida (2026-12-09) | não verificado em produção |
| Resposta | `{answers:{<id>:{type, noul? \| choice? \| score?, confidence?, probabilities?, legend?}}, id, model, provider, usage}`; `type` pode ser `refusal` (sem valor); `id` com prefixo `rqsty-dcsn-` + UUID; `model` sem fornecedor e `provider` separado; `probabilities` de `score` vem como objeto por índice ou lista `[{value, probability}]` conforme o modelo; `legend` só em alguns modelos | doc `systemone-create.md` (2026-12-09) | não verificado em produção |
| Uso | `usage:{input_tokens, output_tokens}` (`output_tokens` 0 nos exemplos); sem `cost` | doc `systemone-create.md` (2026-12-09) | não verificado em produção |
| Stream | n/a (sem stream) | doc `systemone-create.md` (2026-12-09) | não verificado em produção |
| Ferramentas | n/a | | |
| Raciocínio | n/a | | |
| Erro | corpo do roteador `{"error":{"origin","message"}}`, não o do TypeSafe; status 400, 401, 402, 403 (chave inválida ou modelo fora da lista de acesso), 404, 413 (50 MB), 429 (`Retry-After`), 500, 502 | doc `systemone-create.md` (2026-12-09) | sonda 2026-12-09: POST sem chave, corpo trivial → 401 `{"error":{"origin":"router","message":"Unauthorized"}}`, cabeçalhos só `content-type`, `strict-transport-security`, `vary`, `x-content-type-options` |

#### POST /v1/messages e POST /v1/responses

Não usados pelo Thinker; não pesquisados em detalhe. OpenAPI simplificada (Messages com usage só `input_tokens`/`output_tokens`; Responses com `cost`).

## Como o Thinker implementa hoje

- Cadastro: `packages/shared/src/providers.ts:503` (id `requesty`, sem aliases, sem prefixo).
- Proxy: `REQUESTY_BASE = https://router.requesty.ai/v1` em `packages/backend/src/routing/proxy/provider-endpoints.ts:245`; endpoint em `:475` com formato `openai`, caminho `/chat/completions`, `openaiHeaders` (Bearer) e `stream_options.include_usage`. Não envia `HTTP-Referer`, `X-Title` nem `requesty.auto_cache`. Host UE só pela URL base editável.
- Id com barra preservado (`model-prefix.ts:26`); `reasoning_effort` repassado (`provider-client-converters.ts:145`); capacidade `stream` (`model-discovery/model-capabilities.ts:38`). `reasoning_signature` não é tratado em lugar nenhum (G1).
- Checagem de modelo servido ligada por padrão para `requesty` (`completion-repair.ts:379`).
- Usage: `usage.cost` vira o custo reportado (`stream-writer.ts:160`, `readReportedCostUsd` em `:249`); `prompt_tokens_details.caching_tokens` lido como escrita de cache (`stream-writer.ts:186`).
- Descoberta: `GET {base}/models` com Bearer (`provider-model-fetcher.service.ts:1542`); `fetchRequestyModels` (`:2069`) busca também `/models/decision` e funde; `parseRequesty` (`:1327`) descarta `api` não chat/decisão, `supports_image_generation` e `retires` no passado, lê preços, faixa longa, cache e flags; `parseRequestyDecision` (`:1385`, preço em `:1406`) lê `input_price`, que a lista de decisão não tem (G6); `HYBRID_REQUESTY_IDS = {openai/gpt-6-luna}` (`:2091`). Não lê `/v1/models/managed` (G7).
- Cota/erros: ver "O que o Thinker já faz hoje" em "Cotas, créditos e saldo".
- Decisões: entrada em `DECISION_PROVIDER_ENDPOINTS` (`packages/backend/src/routing/proxy/provider-endpoints.ts:952`) com base `https://router.requesty.ai`, `/v1/systemone`, `openaiHeaders`, formato `typesafe_systemone`, timeout 5 s; elegibilidade nativa em `packages/shared/src/decision-capabilities.ts:206`; perfil local `noul`/`choice`/`score`, imagens em `assets`, multipart e `refusal` (`packages/backend/src/routing/decisions/local-decision-profiles.ts:250`); normalização de `probabilities` em lista (`packages/backend/src/routing/decisions/decision-dialects/systemone.codec.ts:766`). Não usa `/v1/decisions`.
- URL do provedor: `packages/shared/src/provider-urls.ts:285` (`apiKeyBasic`).
- Dashboard: tile em `packages/frontend/src/services/providers.ts:648`, link da chave em `services/provider-api-key-urls.ts:27`.
- Testes: `packages/backend/src/model-discovery/provider-model-fetcher.aggregators.spec.ts`, `packages/backend/src/routing/proxy/__tests__/aggregator-endpoints.spec.ts`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/completion-repair.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/fallback-status-codes.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/routing/decisions/decision-dialects/systemone.codec.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 412 "monthly spend limit" esfria a conexão até o próximo mês UTC (G5 resolvida).
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET https://api-v2.requesty.ai/v1/manage/apikey/self`: gasto do mês contra o limite da chave (0 = sem limite). Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `reasoning_signature` (na mensagem do assistente e como delta no stream) não é guardado nem devolvido; a doc confirma que sem ele o modelo perde o raciocínio anterior (Gemini zera `reasoning_tokens` em loops de ferramenta). Confirmar com captura. | `providers` | sem issue (precisa de captura) | aberta |
| G2 | oportunidade | `requesty.auto_cache` não é enviado; o cache de Anthropic depende do padrão do Requesty para o cliente. | `providers` | sem issue | aberta |
| G3 | oportunidade | Host UE `https://router.eu.requesty.ai/v1` só pela URL base editável; não há seletor de região. | `frontend-dev` | sem issue | aberta |
| G4 | oportunidade | Rota nativa `POST /v1/messages` não usada para harnesses Anthropic. | `providers` | sem issue | aberta |
| G5 | degradação | 412 `Reached monthly spend limit for API key` não casa com `QUOTA_EXHAUSTED_RE` e não esfria a rota; o Thinker tenta o Requesty em todo pedido até virar o mês (`proxy-fallback.service.ts:1062`, `quota-reset.ts:24`). Sugestão: reconhecer a mensagem como cota esgotada com reset no próximo mês UTC. | `backend-dev` | [#613](https://github.com/patrickbrandao/thinker/issues/613) | resolvida em e6e5667a (v0.48.5) |
| G6 | degradação | `GET /v1/models/decision` traz preço em `pricing: {input, output}`; `parseRequestyDecision` lê `input_price` e perde o preço dos modelos só de decisão (ex.: `perplexity/pplx-decider-v1.1-27b`). | `providers` | [#622](https://github.com/patrickbrandao/thinker/issues/622) | aberta |
| G7 | oportunidade | `GET /v1/models/managed` (212 políticas gerenciadas sem fornecedor, com failover do Requesty, recomendadas pela doc, que desde 2026-12 instrui agentes a preferi-las) não é descoberto; a lista tem o mesmo formato da de chat. | `providers` | [#701](https://github.com/patrickbrandao/thinker/issues/701) | aberta |
| G8 | oportunidade | Monitorar gasto do mês × limite da chave via `GET https://api-v2.requesty.ai/v1/manage/apikey/self` (mesma chave), e saldo da organização via `GET /v1/manage/org` com chave de gestão opcional. | `backend-dev` / `frontend-dev` | sem issue (plano consolidado) | resolvida em 8f032632 (v0.50.0) para `/apikey/self`; o saldo da organização segue em G9 |
| G9 | oportunidade | Saldo da organização (`GET https://api-v2.requesty.ai/v1/manage/org` → `balance`) exige chave de gestão; o Thinker só lê o gasto da chave. Sugestão: campo opcional de chave de gestão na conexão, ou tentar com a chave comum e tratar 401/403 como indisponível. | `backend-dev` / `frontend-dev` | sem issue (baixo valor sem pedido do usuário) | aberta |

## Histórico

- 2026-11-12: primeira revisão completa (docs, OpenAPI e catálogo ao vivo) junto com o cadastro do provedor (issue #132). Registradas G1 a G4.
- 2026-12-07: revisão completa e rodada de cotas. Novos: 412 de limite mensal por chave, budgets por período, limite de concorrência por saldo × tier, limites dos modelos gratuitos, API de gestão em `api-v2.requesty.ai` (`/apikey/self`, `/org`, `/budget`), listas `/models/managed` e `/models/decision`, `reasoning_signature` na mensagem do assistente, cache manual com `cache_control`. Catálogo: 745 → 799 modelos de chat. "Formato na rede" escrito (doc+sonda). Registradas G5 (#613), G6 (#622), G7 e G8.
- 2026-12-09: revisão periódica. Sem mudança de contrato de chat, erros, cotas ou campos do catálogo; catálogo 799 → 800 modelos de chat (novo `meta/muse-ember-1.1`), 871 no total. Changelog: transferência bancária (2026-12-07) e perfis MCP (2026-12-04), sem impacto. A doc passou a recomendar nomes gerenciados. Documentado o formato de `POST /v1/systemone`, que o Thinker já usa para decisões (sonda 401). G5 resolvida (v0.48.5), G8 resolvida para `/apikey/self` (v0.50.0), G7 com issue #701, nova G9.
