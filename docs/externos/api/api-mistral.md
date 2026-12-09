---
id: api-mistral
categoria: api
entidade: Mistral
agente: api-mistral
thinker_ids: [mistral]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (changelog até 2026-12-03); SDK mistralai/client-python 3.11.0 (PyPI 2026-12-01, commit 5af31d9)
---

# Mistral (acesso por API)

Especificação mantida pelo agente `api-mistral` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md). A assinatura Vibe (orçamento Vibe Code, User-Agent, OAuth) é coberta por `sub-mistral`.

## Resumo

- Superfície usada pelo Thinker: Chat Completions em `https://api.mistral.ai/v1/chat/completions`, `Authorization: Bearer`. Há hosts regionais `api.eu.mistral.ai` e `api.us.mistral.ai` (G7).
- Novidade: a Mistral passou a servir uma API **Responses** sem estado (`POST /v1/responses`, `POST /v1/responses/input_tokens`) desde o SDK 3.4.0 (2026-10-23) (G8).
- Geração atual: Mistral Small 4 (`mistral-small-2603`), Mistral Large 4 (`mistral-large-4`, Public Preview, `reasoning_effort` só `low`/`medium`/`high` desde 2026-10-29), Ministral 3. Medium 3.5 e Large 3 deprecados (retirada 2027-04-30); **Codestral 25.08 deprecado em 2026-11-30, retirada em 2026-12-31**. Terceiros hospedados: GLM 5.3, GLM 5.3 Flash, GLM 5.4, DeepSeek V4.1 Flash.
- Cotas: pré-pago (créditos pay-as-you-go) sobre uso mensal incluído no plano; `GET /v1/billing/budget` devolve % usado e `reset_at` do orçamento de API e do Vibe com a mesma API key (permissão `see_org_inference_usage`). Erros de billing são 402/403 com `code` 23xx; o Thinker só os trata genericamente (G5, #650).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs | <https://docs.mistral.ai/> | 2026-12-09 |
| Models | <https://docs.mistral.ai/getting-started/models/> | 2026-12-09 (sem mudança desde 2026-12-07; GLM 5.4 não aparece entre os destaques) |
| Changelog | <https://docs.mistral.ai/getting-started/changelog/> | 2026-12-09: última entrada ainda 2026-12-03 (Vibe Slides, Workflows SDK v4) |
| Pricing | <https://mistral.ai/pricing#api-pricing> | 2026-12-07 (só Mistral Large com preço) |
| Chat Completions (referência) | <https://docs.mistral.ai/api/endpoint/chat> | 2026-11-04 |
| Responses (referência) | <https://docs.mistral.ai/api/endpoint/responses> | 2026-12-07 |
| Models endpoint | <https://docs.mistral.ai/api/endpoint/models> | 2026-11-04 |
| Reasoning | <https://docs.mistral.ai/capabilities/reasoning/> | 2026-12-07 |
| Function calling | <https://docs.mistral.ai/capabilities/function_calling/> | 2026-11-04 |
| Uso e limites | <https://docs.mistral.ai/admin/billing-usage/usage-limits> (antiga `/admin/user-management-finops/tier/` ainda responde) | 2026-12-07 |
| Glossário de erros | <https://docs.mistral.ai/resources/error-glossary> | 2026-12-07 |
| Limitações conhecidas | <https://docs.mistral.ai/resources/known-limitations> | 2026-12-07 |
| Billing (beta) | <https://docs.mistral.ai/api/endpoint/beta/billing> | 2026-12-07 |
| Admin API (Enterprise) | <https://docs.mistral.ai/admin/admin-api/usage-metrics>, <https://docs.mistral.ai/api/endpoint/beta/admin/billing> | 2026-12-07 |
| SDK Python oficial | <https://github.com/mistralai/client-python> | 3.11.0 (PyPI 2026-12-01, commit `5af31d9`; 3.10.0 e 3.11.0 sem release no GitHub, só em `RELEASES.md` e PyPI) |
| Cliente oficial Vibe (leitura de cota) | <https://github.com/mistralai/mistral-vibe>; mapa de fontes `mistral-vibe` é de `sub-mistral` | v3.2.1 (2026-12-03, commit `0634fdb`) |

Páginas lidas por resumo (WebFetch); campos e tipos conferidos no SDK Python v3.9.0 e no diff `6e9e31a...5af31d9` (3.10.0/3.11.0), (gerado por Speakeasy a partir do OpenAPI oficial). A página de preços continua sem tabela por modelo.

## Contrato

### Endpoints e protocolos

| Item | Valor | Fonte |
|---|---|---|
| Base URL | `https://api.mistral.ai` (global, sem garantia de local de inferência); regionais `https://api.eu.mistral.ai` e `https://api.us.mistral.ai` | doc known-limitations (2026-12-07) |
| Chat | `POST /v1/chat/completions`, formato OpenAI, SSE `data:` terminado por `data: [DONE]` | sdk client-python@v3.9.0 `chat.py:264` |
| Responses | `POST /v1/responses` (sem estado: `store`, `background`, `previous_response_id` não suportados) e `POST /v1/responses/input_tokens` (contagem sem gerar) | sdk `responses.py:438`, `:1108`; RELEASES.md 2026-10-23 (v3.4.0) |
| Auth | `Authorization: Bearer <key>`; 401 sem chave devolve `{"detail":"Missing or unsupported credentials"}` | sonda 2026-12-07 |
| Listagem | `GET /v1/models` (exige chave; 401 sem ela) | sonda 2026-12-07 |
| Identidade | `GET /v1/whoami`, `GET /v1/users/me` (beta) | sdk `users.py:749`, `:48` |
| Outros (fora do gateway de chat) | FIM, OCR, áudio/TTS, embeddings, moderação, Agents/Conversations, batch, Studio/Workflows | doc |

Não há endpoint Anthropic Messages documentado.

### Modelos

Ids e estado vistos na página de modelos e na de raciocínio (2026-12-07). Janelas de contexto vêm de `max_context_length` em `GET /v1/models`.

| Modelo | Id da API | Estado |
|---|---|---|
| Mistral Large 4 (26.10) | `mistral-large-4` / `mistral-large-4-0` (ambos citados na página de raciocínio) | Public Preview desde 2026-10-06 |
| Mistral Small 4 (26.03) | `mistral-small-2603` | vigente |
| Ministral 3 14B / 8B / 3B (25.12) | `ministral-14b-2512`, `ministral-8b-2512`, `ministral-3b-2512` | vigentes, com visão |
| Mistral Medium 3.5 (26.04) | `mistral-medium-3-5`, `mistral-medium-latest` | deprecado 2026-10-31, retirada 2027-04-30 → Large 4 |
| Mistral Large 3 (25.12) | `mistral-large-2512` | deprecado 2026-10-31, retirada 2027-04-30 → Large 4 |
| Codestral (25.08) | `codestral-2508`, `codestral-latest` | **deprecado 2026-11-30, retirada 2026-12-31**, sem substituto listado |
| Voxtral Small (25.07) | não listado na página | vigente, entrada de áudio |
| Z.ai GLM 5.3 / 5.3 Flash | `zai-glm-5-3`, `zai-glm-5-3-flash` | hospedados (Flash desde 2026-10-22) |
| Z.ai GLM 5.4 | `zai-glm-5-4` | novo, hospedado; parâmetros de raciocínio não documentados |
| DeepSeek V4.1 Flash | `deepseek-v4-flash-1017` | hospedado; parâmetros de raciocínio não documentados |
| Não-chat | `mistral-ocr-4-1`, Moderation 2, Voxtral 3 (transcribe, realtime, TTS; Public Preview 2026-10-20), `mistral-embed`, `codestral-embed`, Clipstral, Timestral, Shieldstral, `labs-*` | não servem chat |

Retirados recentes: GLM 5.2 (2026-10-31), OCR 4.0 e Leanstral 1.5 (2026-09-30), Medium 3/3.1 (2026-08-31), NeMo, Magistral 1.2, Devstral 2, Small 3.2 (2026-07-31). Tabela completa na página de modelos.

Listagem (`BaseModelCard`, sdk `models/basemodelcard.py`): `id`, `object`, `created`, `owned_by`, `name`, `description`, `max_context_length` (padrão 32768), `aliases`, `deprecation` (data-hora), `deprecation_replacement_model`, `default_model_temperature`, `billing_model_name`, `internal`, e `capabilities` com `completion_chat`, `completion_fim`, `function_calling`, `fine_tuning`, `vision`, `reasoning`, `classification`, `moderation`, `embedding` (novo no SDK 3.10.0), `ocr`, `audio*`, `unified_resources`. O campo `deprecation` que o Thinker lê existe (confirmado no SDK).

### Capacidades

- Tools: `tools` (até 128), `tool_choice` `none`/`auto`/`any`/`required` ou função específica; `parallel_tool_calls` (padrão `true`; ordem das chamadas paralelas não garantida). Resultado: `role:"tool"` com `tool_call_id` e `name`. Fonte: sdk `models/toolchoiceenum.py`, `toolmessage.py`; doc known-limitations.
- Id de tool call: o SDK trata `id` como string opcional sem padrão; o Thinker normaliza para `^[A-Za-z0-9]{9}$` (restrição histórica da API, não reconfirmada).
- Visão: `image_url` no `content` do usuário; ver `capabilities.vision` (imagem até 20 MB).
- Raciocínio: `reasoning_effort` com enum do SDK `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` (`max` acrescentado no SDK 3.5.0, 2026-10-25), mas cada modelo aceita um subconjunto: Small 4 e Medium 3.5 `high`/`none`; Large 4 `low`/`medium`/`high` (padrão `high`, rejeita `none`, `minimal`, `xhigh`, `max` desde 2026-10-29); GLM 5.3/5.3 Flash `low`/`high`/`max`. Também `prompt_mode: "reasoning"`. Fonte: doc reasoning (2026-12-07), sdk `models/reasoningeffort.py`.
- Saída de raciocínio: `message.content` vira lista de `{type:"thinking", thinking:[{type:"text", text}], signature?, closed?}` e `{type:"text"}`; com `none` é string; GLM 5.3 sempre lista. O histórico deve reenviar o ThinkChunk inteiro.
- Saída estruturada: `response_format` `text`, `json_object` (o prompt precisa conter "JSON"), `json_schema`.
- `service_tier` (pedido, SDK 3.10.0, 2026-11-30): `auto` (prioritária com volta à padrão), `priority` ou `fast` (exigem capacidade prioritária), `standard_only`; omitido = padrão, salvo organização configurada para `auto`. Sem direito: 403; limite prioritário esgotado: 429; serviço prioritário indisponível: 503. Fonte: sdk client-python@5af31d9 `chat.py` (docstring de `service_tier`), RELEASES.md 2026-11-30.
- `watermarking: bool` (SDK 3.11.0, 2026-12-01): marca d'água no texto gerado; há também `POST` de detecção (`sdk.watermarking.detect`), fora do gateway. Fonte: sdk client-python@5af31d9 RELEASES.md 2026-12-01.
- Outros parâmetros: `prediction`, `guardrails`, `metadata`, `top_k`, `min_tokens`, `repetition_penalty`, `random_seed`, `n`, penalidades, `logprobs`/`top_logprobs`/`prompt_logprobs`, `safe_prompt`, `prompt_cache_key` (sdk `models/chatcompletionrequest.py`).
- Cache de prompt: `prompt_cache_key`; leitura em cache custa até 10% da entrada.

### Streaming e uso

- `stream` padrão `false`; SSE `data:`, termina em `[DONE]`. Conexão de stream cai após 10 min de inatividade.
- `usage` (`UsageInfo`): `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_audio_seconds`, `prompt_tokens_details` (`cached_tokens`, `audio_tokens`; acrescentado às respostas de chat no SDK 3.9.0) e `service_tier` (`standard` ou `priority`). Sem campo de tokens de raciocínio no Chat.
- No stream, `stream_options.include_usage` precisa ser enviado para receber `usage` (doc known-limitations, 2026-12-07); o SDK não modela `stream_options`, mas a API o aceita segundo a doc (não verificado em produção).

### Preços

- Página pública: só Mistral Large, US$ 0,50 entrada / US$ 1,50 saída por 1M tokens. Cache até 90% de desconto; batch 50%. OCR por 1.000 páginas, voz por minuto, ferramentas por chamada.
- Por modelo, o Thinker herda preços do models.dev. `billing_model_name` em `/v1/models` indica o nome de cobrança.

### Limites e erros

- Limites por modelo: tokens por minuto e requisições por segundo (independentes); áudio em segundos por minuto/mês; OCR em páginas por minuto. Por organização, variam por plano. Valores só no Admin Panel > API > Rate limits. Batch não conta nos limites de tempo real.
- Corpo de erro padrão: `{object:"error", message, type, param, code:"<4 dígitos em string>", raw_status_code}`; 401 `{detail:"..."}`; 422 `{detail:[{loc, msg, ...}]}`. Fonte: doc error-glossary (2026-12-07).
- Códigos principais: 400 `1500` modelo inválido, `3051` argumento não suportado, `3059` prompt maior que o contexto; 429 `1300` `rate_limited`; 429/503 `3505`/`3801` sem capacidade (retentável); 402/403 `23xx` billing (ver abaixo); 500/503 `1000`/`1100`/`3800`.

### Cotas, créditos e saldo

**Modelo de cobrança** (doc usage-limits e billing, 2026-12-07; pricing):

- Cada plano (Free, Pro US$ 14,99/mês, Education, Team US$ 24,99/usuário/mês, Enterprise) tem um **uso mensal incluído** (orçamento em moeda) separado para API e para Vibe. Valores do orçamento não são publicados; aparecem só no console e em `initial_budget` (abaixo).
- **Free mode não inclui API**: chaves podem ser criadas, mas inferência responde 402 `2314` até ativar pay-as-you-go ou um plano pago.
- **Pay-as-you-go**: consome **créditos pré-pagos** além do incluído; saldo zerado dá 402 `2308`. "Monthly overage spending cap" limita o gasto extra (402 `2300`).
- **Spending limits** configuráveis por organização, workspace, grupo, usuário ou **API key** (402 `2309`-`2313`), com período minuto/hora/dia/semana/mês/ano em UTC.
- **Rate limits** por modelo (RPS e TPM) e limites mensais; sem valores públicos por tier.

**Endpoints de consulta**

| Endpoint | Credencial | Resposta | Observações |
|---|---|---|---|
| `GET https://api.mistral.ai/v1/billing/budget` (beta) | A mesma API key de inferência em `Authorization: Bearer` (é o que o Vibe envia, `vibe/core/platform_auth/_api_key.py:176`); o usuário dono da chave precisa da permissão `see_org_inference_usage`, senão 403 | `{api_budget, vibe_budget}`, cada um `{usage_percentage: 0-100, initial_budget: número na moeda, reset_at: date-time ISO UTC (início do próximo período), currency: ISO 4217 ou null, payg_enabled: bool}` | A referência mostra um esquema `DashboardContextAuth` (cabeçalho `x-api-key` no SDK, `models/billing_api_public_get_budgetop.py`) ao lado do Bearer; o cliente oficial usa só Bearer. Sem custo de inferência; o Vibe consulta ao montar o rodapé com timeout de 3 s (`vibe/app_server/_billing.py:27-30`, `:107-111`). |
| `GET https://api.mistral.ai/v1/billing/subscription` (beta) | Idem | `{plan_name: FREE\|INDIVIDUAL\|EDU\|TEAM, payg_enabled, vibe_payg_enabled, enterprise}` | Diz se a chave tem uso de API (FREE sem `payg_enabled` = 402 2314). |
| `GET /v1/admin/usage`, `/v1/admin/rate-limit`, `/v1/admin/spend-limit`, `POST /v1/admin/usage/query`, `/v1/admin/spending-limits` | **Admin API key** (só Enterprise, não self-service); chave comum não funciona | uso por categoria com `currency`; limites com `amount`, `used`, `resets_at` (UTC) | Fora do alcance de quem tem só a API key; não recomendado. |

Fonte: doc beta/billing e admin (2026-12-07); sdk client-python@v3.9.0 `billing.py:13-100`, `models/budgetdetail.py`, `models/getsubscriptionresponse.py` (operações adicionadas no SDK 3.8.0, 2026-11). Nenhuma resposta real foi vista (não verificado em produção).

**Cabeçalhos de resposta da inferência**

- `x-ratelimit-limit-*` e `x-ratelimit-remaining-*` (exemplo documentado: `x-ratelimit-limit-req-minute`, que vale 0 no Free mode) e `Retry-After`. A página de limitações cita `X-RateLimit-Remaining` para monitorar antes do limite, o que sugere que vêm também em respostas 2xx (não confirmado). Sufixos completos (por exemplo de tokens e de mês) não estão documentados. Fonte: doc error-glossary e known-limitations (2026-12-07).
- A sonda sem credencial (401) não trouxe nenhum desses cabeçalhos; trouxe `mistral-correlation-id` e `x-kong-request-id` (sonda 2026-12-07).
- No stream, os cabeçalhos chegam na resposta HTTP inicial (não há eventos de cota no SSE; não verificado em produção).

**Erros de cota e saldo**

| Situação | Status | `code` / `type` | Reset |
|---|---|---|---|
| Rate limit (s/min) | 429 | `1300` `rate_limited` | `Retry-After`; retentável com backoff |
| Limite mensal ou limite 0 | 429 | `1300` (identificado pelos `x-ratelimit-*`) | não limpa com retry; reset mensal (data não vem no erro) |
| Sem capacidade do modelo | 429 ou 503 | `3505`, `3801` `backend_out_of_capacity` | retentável |
| Teto de gasto extra mensal | 402 | `2300` | próximo período (`reset_at` do budget) |
| Pagamento falhou | 402 | `2302` | ação no console |
| Uso de API incluído esgotado, sem PAYG | 402 | `2303` `billing_api_budget_exhausted` | `api_budget.reset_at` |
| Orçamento Vibe esgotado | 402 | `2304` (assinatura, `sub-mistral`) | `vibe_budget.reset_at` |
| Créditos pré-pagos zerados | 402 | `2308` `billing_wallet_depleted` | ao recarregar |
| Limite de gasto org/workspace/grupo/usuário/chave | 402 | `2309`-`2313` | período do limite (UTC) |
| Plano sem API (Free) | 402 | `2314` `billing_no_api_budget_configured` | ao ativar PAYG |
| Organização inativa / tier pendente / spend check negado | 403 | `2305`, `2306`, `2307` | ação no console |

Fonte: doc error-glossary e usage-limits (2026-12-07). Nenhum erro de cota tem horário de reset no corpo; o horário só vem de `GET /v1/billing/budget`.

**Terceiros**: o próprio cliente oficial Vibe já lê `/v1/billing/budget` e `/v1/billing/subscription` (rodapé com % e `reset_at`, `vibe/app_server/models.py:124-130`) e mapeia 402 para `USAGE_LIMIT` (`vibe/app_server/_session_projection.py:184`). Blogs de terceiros citam `x-ratelimit-limit-requests`/`-tokens` (não confirmado).

**Recomendação para o Thinker**

- Monitorável com a credencial que o Thinker já guarda: % do orçamento de API do período, valor do orçamento, moeda, `reset_at` e plano/PAYG, por **polling** de `GET /v1/billing/budget` + `/v1/billing/subscription` com a própria API key (sem custo de inferência; algo como a cada 5-15 min ou sob demanda no painel). Tratar 403 como "chave sem permissão de leitura" e 404 como "não disponível", como o Vibe faz.
- Saldo de créditos pré-pagos em moeda **não** é exposto por nenhum endpoint acessível à chave comum; só se infere por 402 `2308`.
- Leitura passiva de `x-ratelimit-remaining-*` nas respostas para RPS/TPM, após captura confirmar nomes e presença em 2xx.
- Interpretar 402/403 `23xx` e 429 `1300` com limite mensal como cota esgotada, usando `reset_at` do budget como fim do cooldown (G5, #650).
- Riscos: endpoints marcados beta (podem mudar); esquema de auth ambíguo na referência (`DashboardContextAuth`); a consulta é tráfego para o provedor configurado, compatível com a regra de no phone-home.

**O que o Thinker já faz hoje**

- `mistralRule` (`packages/backend/src/routing/proxy/quota-reset.ts:595-604`, registrada em `:728`): `code` 2300-2399 esfria a conexão (1 h padrão, sem usar `reset_at` do budget); 429 `1300` só vira cota mensal quando um balde `x-ratelimit-*month*` está zerado, com cooldown até o início do próximo mês UTC (`untilNextMonthUtc`, `:155`). 429 `1300` comum segue `Retry-After`.
- Leitura passiva dos `x-ratelimit-*` de toda resposta, por conexão (`packages/backend/src/quota/quota-header-reader.ts`), exibida no painel Quota.
- Consulta `GET /v1/billing/budget` + `/v1/billing/subscription` (`packages/backend/src/quota/poll/documented-adapters.ts:149-200`, `mistralAdapter`); 403 = sem `see_org_inference_usage`, plano lido de `plan_name`. Sob demanda, a cada 10 min para conexões em uso e após erro de cota ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)).

### Formato na rede

#### `POST /v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

Base: [api-openai, Formato na rede](api-openai.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `random_seed` (no lugar de `seed`), `safe_prompt`, `prompt_mode`, `min_tokens`, `top_k`, `repetition_penalty`, `prompt_logprobs`, `guardrails`, `prediction`, `service_tier` (`auto`/`priority`/`fast`/`standard_only`; 403/429/503 quando a capacidade prioritária falta), `watermarking`, `prompt_cache_key`, `reasoning_effort` (subconjunto por modelo). Assistant aceita `prefix: true`. Sem `user`, `seed`, `logit_bias` no esquema; campo inesperado dá 422 | sdk mistralai/client-python@v3.9.0 `models/chatcompletionrequest.py`, `assistantmessage.py`; sdk@5af31d9 (3.11.0) `chat.py`, RELEASES.md; doc error-glossary (2026-12-07) | não verificado em produção |
| Resposta | `message.content` pode ser string **ou lista** de chunks `{type:"text"}`/`{type:"thinking", thinking:[...], signature?, closed?}`; `finish_reason` `stop`, `length`, `model_length`, `error`, `tool_calls` | sdk `models/chatcompletionchoice.py`, `thinkchunk.py`; doc reasoning (2026-12-07) | não verificado em produção |
| Uso | `usage` com `prompt_tokens_details.cached_tokens`/`audio_tokens`, `prompt_audio_seconds`, `service_tier`; sem `completion_tokens_details` | sdk `models/usageinfo.py`, `prompttokensdetails.py` | não verificado em produção |
| Stream | SSE `data:`-only, `[DONE]`; `delta.content` passa por lista (thinking), lista mista e string; `finish_reason` de stream sem `model_length`; `usage` no último chunk só com `stream_options.include_usage` | sdk `models/completionresponsestreamchoice.py`, `completionchunk.py`; doc known-limitations, reasoning (2026-12-07) | não verificado em produção |
| Ferramentas | `tool_choice` aceita também `any`; `tool_calls[]` com `index` e `id` (formato não especificado; 9 alfanuméricos historicamente); paralelas por `index`, ordem não garantida, desligáveis por `parallel_tool_calls:false`; resultado `role:"tool"` com `tool_call_id` e `name` | sdk `toolcall.py`, `toolmessage.py`, `toolchoiceenum.py`; doc known-limitations | não verificado em produção |
| Raciocínio | Em chunks `thinking` dentro de `content`, não em `reasoning_content`; reenviar o ThinkChunk no histórico | doc reasoning (2026-12-07) | não verificado em produção |
| Erro | `{object:"error", message, type, param, code:"NNNN", raw_status_code}`; 401 `{detail:"..."}`; 422 `{detail:[{loc,msg}]}`; cabeçalhos `mistral-correlation-id`, `x-kong-request-id`, `Retry-After`, `x-ratelimit-*` | doc error-glossary (2026-12-07) | sonda 2026-12-07: POST sem credencial com `max_tokens:1` → 401 `{"detail":"Missing or unsupported credentials"}`, cabeçalhos `mistral-correlation-id`, `x-kong-request-id`, sem `x-ratelimit-*` |

#### `POST /v1/responses` (diferenças em relação a OpenAI Responses)

Não usado pelo Thinker (G8). Diferenças conhecidas: sem estado (`store:false`, `background:false`, `truncation:"disabled"`, `top_logprobs:0` fixos; `previous_response_id`, `conversation`, `prompt` devem ser nulos); só ferramentas de função executadas pelo cliente; `usage.input_tokens_details` tem `cached_tokens` e `cache_write_tokens`; erro `ResponsesError {code, message, misalignment}` com códigos extras (`data_residency_mismatch`, `misalignment_policy_violation`); `service_tier` inclui `fast`/`ultrafast`. Fonte: sdk client-python@v3.9.0 RELEASES.md (3.4.0, 3.8.0), doc responses (2026-12-07). Ao vivo: não verificado em produção.

## Como o Thinker implementa hoje

- Cadastro: id `mistral`, nome `Mistral`, prefixo OpenRouter `mistralai`, chave sem prefixo fixo e mínimo de 32 caracteres (`packages/shared/src/providers.ts:343-352`). URL de criação de chave: `https://console.mistral.ai/api-keys/` (`packages/frontend/src/services/provider-api-key-urls.ts:18`).
- Endpoint: base fixa `https://api.mistral.ai` (sem hosts regionais), caminho OpenAI, `Authorization: Bearer` + `Content-Type`; com `authType === 'subscription'` acrescenta `User-Agent: Mistral-Vibe/3.0.4`; `stream_options.include_usage` ligado (`packages/backend/src/routing/proxy/provider-endpoints.ts:450-460`, `:126`; `packages/backend/src/common/constants/subscription-clients.ts:112`).
- Cabeçalho `x-affinity: <sessionKey>` enviado para `mistral` em qualquer modo de auth (`packages/backend/src/routing/proxy/provider-hooks.ts:105-106`).
- Campos só-OpenAI removidos antes do envio, inclusive `service_tier`, `metadata`, `prediction` e `stream_options` (este recolocado pelo endpoint) (`packages/backend/src/routing/proxy/provider-client-converters.ts:125-135`); `reasoning_effort` é mantido para `mistral` (`:150`).
- Corpo: `prompt_cache_key` com hash (`packages/backend/src/routing/proxy/provider-client.ts:1099-1101`). `reasoning_effort` mantido para `mistral`; `thinking` Anthropic vira effort `none` ou `high` (`packages/backend/src/routing/proxy/provider-client-converters.ts:143-163`, `:507-523`).
- Raciocínio na resposta: chunks `thinking` levantados para `reasoning_content` (`packages/backend/src/routing/proxy/reasoning-format.ts:36-40`, `:140`, `:147`).
- Tool call ids: reescritos para 9 alfanuméricos sem colisão (`provider-client-converters.ts:164`, `:340-428`).
- Descoberta: `GET https://api.mistral.ai/v1/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1548-1552`); `parseMistral` só esconde modelos com `deprecation` já vencida e `completion_chat === false` (`:609-633`); filtro de não-chat (`:510-511`); bloqueio de `voxtral-mini-2602` (`:551-553`).
- Inferência por nome: `^mistral-|^codestral|^pixtral|^open-mistral|^ministral-|^magistral-|^devstral-|^voxtral-` (`packages/shared/src/provider-inference.ts:15`). Ids de terceiros hospedados (`zai-glm-*`, `deepseek-v4-flash-*`) não inferem `mistral`.
- Preços e capacidades: models.dev (`packages/backend/src/database/models-dev-sync.service.ts:37`, aliases `:243-244`, fallback `-latest` `:535-541`). Capacidades: `packages/backend/src/model-discovery/model-capabilities.ts:28`.
- Cota: ver "O que o Thinker já faz hoje" em [Cotas](#cotas-créditos-e-saldo).
- Assinatura Vibe reaproveita host e parser (`provider-model-fetcher.service.ts:512`, `:554`, `:635-638`, `:1553-1556`); fica com `sub-mistral`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | `reasoning_effort` removido para `mistral`; `thinking` Anthropic sem tradução | providers | [#434](https://github.com/patrickbrandao/thinker/issues/434) | resolvida (normalização de reasoning na entrada e na saída) |
| G2 | degradação | Raciocínio em lista de blocos em `content` sem conversão | providers | [#435](https://github.com/patrickbrandao/thinker/issues/435) | resolvida (normalização de reasoning na entrada e na saída) |
| G3 | degradação | `parseMistral` ocultava modelos deprecados ainda ativos | providers | [#436](https://github.com/patrickbrandao/thinker/issues/436) | resolvida (filtro por data de retirada) |
| G4 | degradação | Regex de inferência não cobria `ministral-`, `magistral-`, `devstral-`, `voxtral-` | providers | [#437](https://github.com/patrickbrandao/thinker/issues/437) | resolvida |
| G5 | degradação | Erros de billing da Mistral (402 `2300`/`2303`/`2308`-`2314`, 403 `2305`-`2307`) e 429 `1300` de limite mensal/zero não são reconhecidos: 402 esfria só 1 h genérico, 403 não esfria, 429 mensal esfria 15 s. Sugestão: `mistralSignal` em `quota-reset.ts` e cooldown até `reset_at` do budget | backend-dev | [#650](https://github.com/patrickbrandao/thinker/issues/650) | resolvida em #668 (`mistralRule`; 23xx esfria 1 h, não até `reset_at`) |
| G6 | oportunidade | Monitorar orçamento de API (% usado, `initial_budget`, moeda, `reset_at`) e plano/PAYG via `GET /v1/billing/budget` e `/v1/billing/subscription` com a própria API key | backend-dev, frontend-dev | — | resolvida em #670 (`mistralAdapter`, ADR 0017) |
| G7 | oportunidade | Hosts regionais `api.eu.mistral.ai` / `api.us.mistral.ai` não configuráveis (base fixa em `provider-endpoints.ts:451`) | providers | — | aberta |
| G8 | oportunidade | API Responses (`/v1/responses`, `/v1/responses/input_tokens`) disponível; o Thinker usa só Chat Completions | providers | — | aberta |

Relacionadas à assinatura (não duplicadas aqui): #336 e #337 (`sub-mistral`); o User-Agent fixo `Mistral-Vibe/3.0.4` está atrás do Vibe v3.2.1 (reportado a `sub-mistral`).

## Verificações para o mantenedor com chave real

- `GET /v1/billing/budget` e `/v1/billing/subscription` com a API key: status (200/403), corpo e se `Authorization: Bearer` basta.
- Resposta 2xx de chat (stream e não stream): quais `x-ratelimit-*` vêm e seus nomes exatos.
- Um 402 real (por exemplo chave de org Free, `2314`) e um 429 `1300`: corpo e cabeçalhos.
- `usage` com `prompt_tokens_details.cached_tokens` numa segunda chamada com o mesmo `prompt_cache_key`.
- Um pedido com `service_tier:"priority"` (hoje removido pelo Thinker) numa conta sem direito: confirmar 403 e o `code` do corpo.
- Se o id de Large 4 em `/v1/models` é `mistral-large-4` ou `mistral-large-4-0`, e `deprecation` de `codestral-2508`.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Quatro lacunas abertas (#434 a #437).
- 2026-12-07: revisão completa com SDK client-python v3.9.0 e Vibe v3.2.1. Novos: API Responses, hosts regionais, GLM 5.4 e DeepSeek V4.1 Flash, Codestral deprecado (retirada 2026-12-31), restrição de effort do Large 4, glossário de erros 23xx, endpoints `/v1/billing/budget` e `/v1/billing/subscription`. Seções "Cotas, créditos e saldo" e "Formato na rede" escritas (sonda 401). G1-G4 marcadas resolvidas; G5 (#650) a G8 abertas.
- 2026-12-09: revisão periódica (corte 2026-12-07). Changelog e página de modelos sem mudança; SDK 3.10.0/3.11.0: `service_tier` `priority`/`fast` (403/429/503), `watermarking`, `capabilities.embedding`. G5 resolvida em #668 e G6 em #670. Abertas: G7, G8.
