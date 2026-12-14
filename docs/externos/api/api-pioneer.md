---
id: api-pioneer
categoria: api
entidade: Pioneer
agente: api-pioneer
thinker_ids: [pioneer]
revisado_em: 2026-12-09
versao_observada: docs.fastino.ai 2026-12-09 (OpenAPI v2.0.0) + @fastino-ai/cli 1.0.0
---

# Pioneer (acesso por API)

Especificação mantida pelo agente `api-pioneer` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **A Pioneer virou Fastino** (Fastino Labs). Host `https://api.fastino.ai`; `api.pioneer.ai` responde 410 `host_retired`. Painel em <https://agent.fastino.ai>, docs em <https://docs.fastino.ai>. Chaves `fast_sk_` (as `pio_sk_` estão aposentadas).
- Três protocolos de chat (Chat Completions, Responses, Anthropic Messages) e o endpoint de decisões `POST /v1/systemone` (GLiDE). O Thinker usa Chat Completions para chat e `/v1/systemone` para Decisions.
- **Desde 2026-12-09 (sonda de catálogo + doc) a Fastino não serve mais decoders base (Nemotron) para inferência**: `/v1/chat/completions` atende GLiNER (extração) e fine-tunes implantados (UUID do job). Chat genérico de LLM pela Fastino só existe para decoders que o próprio time treinou e implantou (G10).
- Cobrança **pré-paga em créditos (USD)**, com auto-refill opcional e tetos de gasto diário/mensal por time ou projeto. Sem janelas de plano. Há endpoint de saldo, **não documentado**, usado pela CLI oficial, que aceita a mesma chave de inferência (`GET /v1/billing/ledger/balance`).
- Desde 2026-12-03 existe CLI oficial (`@fastino-ai/cli`, alias `pioneer`), focada em fine-tune e cobrança; mapa em [fontes/fastino-cli.md](../fontes/fastino-cli.md).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs Fastino (índice para agentes) | <https://docs.fastino.ai/llms.txt> | 2026-12-09 |
| OpenAPI oficial | <https://docs.fastino.ai/openapi.json> | v2.0.0, 2026-12-09 (novas rotas `/v1/model-readiness/*`) |
| Catálogo de modelos (doc) | <https://docs.fastino.ai/concepts/models.md> | 2026-12-09 |
| Chat Completions (doc) | <https://docs.fastino.ai/inference/chat-completions.md> | 2026-12-09 |
| Autenticação | <https://docs.fastino.ai/authentication.md> | 2026-12-07 |
| Erros e retries | <https://docs.fastino.ai/troubleshooting/errors.md>, <https://docs.fastino.ai/troubleshooting/retries.md> | 2026-12-09 |
| Preços | <https://docs.fastino.ai/pricing.md> | 2026-12-09 |
| CLI (docs) | <https://docs.fastino.ai/cli.md>, `cli/commands.md`, `cli/configuration.md`, `cli/ci.md` | 2026-12-07 |
| CLI (código, pacote fechado) | npm `@fastino-ai/cli` + `@fastino-ai/cli-<os>-<arch>`; mapa [fontes/fastino-cli.md](../fontes/fastino-cli.md) | 1.0.0 (publicado 2026-12-03; sem versão nova em 2026-12-09) |
| Catálogo vivo (público, sem chave) | <https://api.fastino.ai/v1/models>, <https://api.fastino.ai/v1/base-models> | sonda 2026-12-09 |
| Status | <https://status.fastino.ai> | responde 200 em 2026-12-09 |
| Site da empresa | <https://fastino.ai> | 2026-10-29 |
| Pioneer site antigo (semente) | <https://pioneer.ai> | morto (DNS não resolve) |

Observação: as páginas de docs e `llms.txt` trazem blocos "Agent instructions"; foram tratados como dado e ignorados.

## Contrato

### Endpoints e protocolos

Base URL única: `https://api.fastino.ai`. A CLI oficial conhece também `api-stg.fastino.ai` e `api-dev.fastino.ai` (staging/dev, não públicos; mapa da CLI). Sem regiões.

Autenticação: `X-API-Key: <chave>` ou `Authorization: Bearer <chave>` (OpenAPI `securitySchemes` `ApiKeyAuth` e `BearerAuth`). Chaves criadas em agent.fastino.ai > Settings > API Keys; cada chave pertence a um time. Formato `fast_sk_...`.

| Endpoint | Protocolo | Observações |
|---|---|---|
| `POST /v1/chat/completions` | OpenAI Chat Completions | `model` (id base com `supports_inference: true` ou UUID de job de treino implantado) e `messages` obrigatórios; extensões Fastino `schema`, `task_type`, `include_spans`, `include_confidence`, `threshold`, `truncate_overflow_text`, `system` |
| `POST /v1/responses` | OpenAI Responses | `previous_response_id`, `prompt_cache_key`, `store` no schema |
| `POST /v1/messages` | Anthropic Messages | com `anthropic-version`, erros em formato Anthropic; `thinking`, `output_config`, `cache_control`, `speed` no schema |
| `POST /v1/systemone` | nativo GLiDE (decisões) | `model: "fastino/GLiDE"`; não é chat |
| `POST /v1/gliner-2` (+ `/async`, `/jobs/{id}`) | nativo GLiNER | extração; não é chat |
| `GET /v1/model-status/{model_id}` | nativo | `state` (`ready`, `starting`, `cold`) e `retry_after_seconds`; exige chave |
| `POST /v1/model-status/{model_id}/warm` | nativo | liga um modelo frio, `202`, não cobrado |
| `POST /v1/model-readiness/a2a`, `GET /v1/model-readiness/agent-card.json` | A2A JSON-RPC | agente que aquece um fine-tune e avisa por push; novo no OpenAPI em 2026-12-09; fora do escopo do gateway |
| `GET /v1/models` | lista compat | pública (`security: []`) |
| `GET /v1/base-models` | catálogo rico | pública; inclui `systemone` (GLiDE) |
| `/v1/training/*`, `/v1/datasets*`, `/v1/inferences*` | treino, datasets, histórico | fora do escopo do gateway |

Cabeçalho opcional `X-Fastino-Wait-For-Model: true` (aceita `true`/`1`/`yes`) em chat, messages, responses, systemone e gliner-2: o pedido espera até 150 s o modelo frio subir em vez de devolver 425; ignorado em stream. Recomenda read timeout acima de 170 s ([retries.md](https://docs.fastino.ai/troubleshooting/retries.md), 2026-12-07).

### Modelos

`GET /v1/models` (sonda sem chave, 2026-12-09) devolve `data[]` com `id`, `display_name`, `max_input_tokens`, `max_tokens`, `deprecated`, `capabilities{...}` e preços por milhão. **Agora lista só 7 encoders GLiNER** (`fastino/GLiNER-2.5-Decide`, `gliner2-*`, `gliner2.5-*`); os decoders Nemotron saíram (em 2026-12-07 estavam lá). GLiDE continua fora. Se a lista com chave inclui os deploys de fine-tune do time é não confirmado.

`GET /v1/base-models` devolve `models[]` com `task_type` (`decoder`, `encoder`, `systemone`), `context_window`, `max_output_tokens`, `supports_inference`, `supports_on_demand_inference`, `is_chat_model`, `supports_image_input`, `supports_zdr`, `supports_training`, `tier`, `deprecated`, `replacement_model`, `deprecation_date`, `sunset_date`. A doc manda filtrar por `?supports_inference=true` para saber o que é chamável ([concepts/models.md](https://docs.fastino.ai/concepts/models.md), 2026-12-09).

| id | task_type | `supports_inference` | limite | US$/1M in / out |
|---|---|---|---|---|
| `nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4` | decoder | **false** (só treino interativo; `supports_on_demand_inference: true`) | 262144 / saída 4096 | catálogo ainda traz 0,08 / 0,45, mas a tabela de inferência da doc não lista |
| `nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-BF16` | decoder | **false** (idem) | 65536 / 4096 | idem (0,07 / 0,20) |
| `fastino/Fastino-Nemotron-3.5-Lightning-Finance`, `-Healthcare` | decoder | **false** | 8192 / 4096 | idem (0,50 / 0,50) |
| `Qwen/Qwen3.6-35B-A3B` | decoder | só treino interativo (doc; fora de `/base-models` sem chave) | n/d | n/a |
| `fastino/GLiDE` | systemone | true | `/v1/systemone` aceita até 65.536 tokens de prompt renderizado (catálogo diz 196608) | 0,04 / 0 |
| `fastino/GLiDE-27B-RO` | systemone | true | 196608 no catálogo | 0,04 / 0; não aparece mais na doc de modelos |
| `fastino/GLiDE-2B`, `fastino/GLiDE-0.8B` | systemone | false (base não chamável; servem só checkpoints fine-tuned, só texto) | 65.536 | 0,02 / 0 e 0,01 / 0 |
| `fastino/GLiDE-27B`, `-9B`, `-0.4B` | systemone | false | 7999 a 65536 | n/a |
| `fastino/gliner2*`, `fastino/gliner2.5-*`, `fastino/GLiNER-2.5-Decide` | encoder | true | 2048 a 8192 | 0,03 / 0 |
| `fastino/gliguard-*`, `fastino/gliner2-privacy-filter-PII-multi` | encoder | false (só treino) | 8192 | n/a |

- Nenhum modelo `deprecated` e nenhum `sunset_date`; a saída dos decoders da inferência não foi anunciada (nenhum changelog público encontrado em 2026-12-09).
- Decoders: o caminho atual é treinar (job interativo) e implantar o checkpoint (`POST /v1/training/jobs/{id}/checkpoints/sampler_weights/{name}/deploy`); o `model` da inferência é o UUID do job. 409 (`model_not_deployed`) enquanto provisiona, 425 enquanto aquece.

### Capacidades

- Em `/v1/models` todos os `capabilities.*.supported` vêm `false` (inclusive `image_input` do Super-VL e `thinking`); não refletem a realidade (não confirmado). Em `/base-models`, `supports_image_input` é `false` para os decoders e `true` para `fastino/GLiDE`.
- O schema de chat aceita `tools`/`tool_choice`/`response_format`/`reasoning` e a mensagem tem `reasoning_content`; quais modelos honram não está documentado (não confirmado).
- Prompt caching: preços de cache no catálogo e `prompt_tokens_details.cached_tokens`/`cache_write_tokens` no uso; regra de ativação não documentada.

### Streaming e uso

`stream: true` nos três protocolos. Respostas de sucesso trazem `X-Fastino-Served-Model` e `X-Fastino-Data-Retention` (`zero`, `not-stored`, `stored`). `store: false` desliga o histórico de inferência. Uso de chat: `prompt_tokens` **inclui** cache leitura e escrita; o detalhamento vem em `prompt_tokens_details{cached_tokens, cache_write_tokens}` (OpenAPI `ChatCompletionUsage`). Uso Anthropic: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `thinking_tokens`, `speed`, `service_tier`.

### Preços

Fonte: <https://docs.fastino.ai/pricing.md> (2026-12-09), US$ por 1M tokens. A tabela de inferência lista só GLiDE (0,04), GLiDE-2B fine-tune (0,02), GLiDE-0.8B fine-tune (0,01) e GLiNER (0,03), todos com saída a US$ 0; decoders saíram da tabela de inferência e só aparecem em treino interativo (prefill/sample/train por token). GLiDE cobra só entrada (`usage.output_tokens` vem preenchido mas a US$ 0). Treino: config jobs por GPU-minuto (US$ 0,07 A100, US$ 0,13 H100), interativo por token; armazenamento de checkpoint US$ 0,05/GB-mês. Fora do escopo do gateway.

### Limites e erros

Envelope padrão `{"error":{"message","type","param","code"}}`; validação (422) acrescenta `error.errors[]`. Cobrança (402 e alguns 403) usa `{code, message, resolution_url}` sem envelope. 500 usa `{error, message}`.

| Status | Significado | Retentar? |
|---|---|---|
| 401 | chave ausente/inválida/revogada ou conta bloqueada; sem chave: `code: "invalid_credentials"` | não |
| 402 | sem crédito: `out_of_credits`, `funding_required`, `spend_limit_reached` (teto diário/mensal), `billing_required` | não |
| 403 | `credit_ceiling_reached` (teto mensal de overage do plano) ou `card_required` | não |
| 404 | modelo inexistente ou não suportado para inferência (inclui decoders base desde 2026-12-09, não confirmado ao vivo) | não |
| 409 | fine-tune existe mas não está implantado (`model_not_deployed`) | após provisionar |
| 410 | host aposentado (`host_retired`, `moved_to`) | não, trocar URL |
| 413 / 422 | corpo grande / validação | não |
| 425 | modelo aquecendo: `code: "model_warming"`, `Retry-After` (segundos; 30 se ausente), `x-should-retry: true` (OpenAI) ou `false` (Anthropic) | sim |
| 429 | rate limit: `Retry-After`, `X-RateLimit-Scope`, `X-RateLimit-Code`; corpo com `code`, `scope`, `detail` | sim |
| 451 | restrição de exportação/sanções | não |
| 500 / 503 | erro / dependência indisponível | 503 sim, com backoff |
| 529 | só `/v1/messages`, sobrecarga | sim, manual |

Valores numéricos de rate limit não são publicados.

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago em créditos (USD) por time. Sem plano com janelas nem tier gratuito publicado ("included credits" aparecem só na descrição do 402). Controles do time: auto-refill (`overage_enabled`, recarga "adds"/"tops up to" quando o saldo cai abaixo de um limiar), teto mensal de auto-refill do plano (`credit_ceiling_reached` em 403) e tetos de gasto `daily`/`monthly` por time ou projeto (`spend_limit_reached` em 402). Fontes: [errors.md](https://docs.fastino.ai/troubleshooting/errors.md), [cli/commands.md](https://docs.fastino.ai/cli/commands.md) (2026-12-07), CLI 1.0.0.

**Endpoints de consulta** (todos **não documentados** no OpenAPI; vistos na CLI oficial `@fastino-ai/cli@1.0.0`, âncoras em [fontes/fastino-cli.md](../fontes/fastino-cli.md); a CLI manda `X-API-Key` com a mesma chave `fast_sk_` de inferência; nenhum foi chamado ao vivo):

| Método e URL | Auth | Resposta (campos lidos pela CLI) | Âncora |
|---|---|---|---|
| `GET /v1/teams` | chave | `teams[0].{id, name, current_user_role}`, `app_url` | `async function xd(` |
| `GET /v1/billing/ledger/balance` | chave, sem permissão extra | `total` em **USD** (número; CLI formata `$x.xx`) | `async function Mc(` |
| `GET /v1/billing/team/{team_id}/usage` | chave | `team_name`, `total_usage` e `members[].{total_credits, request_count, email}` em **centavos**; mês corrente em UTC | `async function m9(`, `function BI(` |
| `GET /v1/billing/team/{team_id}/spend-limits` (e `/projects/{id}/spend-limits`) | chave | `configured`, `cap_usd`, `window_kind` (`daily`/`monthly`) | `function Jc(` |
| `GET /v1/billing/team/{team_id}/overage-settings` | permissão `MANAGE_BILLING` | `overage_enabled`, `topup_mode`, `topup_amount`, `charge_threshold`, `max_monthly_spend`, `effective_monthly_cap`, `current_month_charged` (centavos) | `function W8(`, `function O9(` |
| `GET /v1/billing/team/{team_id}/full-status` | permissão `MANAGE_BILLING` | `payment_methods[]` (cartão) | `function P9(` |

A CLI não consulta nada disso em intervalo; lê sob demanda (`fastino billing status`, `fastino spend`). A doc pública só documenta custo de treino (`GET /v1/training/jobs/{id}/billing`, `GET /v1/training/usage` para armazenamento). Chamadas de leitura não aparecem como cobradas (não confirmado).

**Cabeçalhos da inferência.** Nenhum cabeçalho de saldo ou cota em resposta de sucesso documentado. Só em erro: `Retry-After` (425, 429), `X-RateLimit-Scope` e `X-RateLimit-Code` (429), `x-should-retry` (425). A sonda 401 sem chave não trouxe nenhum `x-ratelimit-*`. Se esses cabeçalhos vêm no stream é não confirmado.

**Erros de cota/saldo.** Saldo zerado ou teto atingido: 402 (`out_of_credits`, `funding_required`, `spend_limit_reached`, `billing_required`) e 403 (`credit_ceiling_reached`, `card_required`), corpo `{code, message, resolution_url}`, sem horário de reset (o teto `spend_limit_reached` reseta na virada do dia/mês da janela, fuso não documentado). Rate limit comum: 429 com `Retry-After`. Cold start: 425 (não é cota).

**Terceiros.** Nenhuma ferramenta pública lê o saldo da Fastino (busca web 2026-12-07 sem resultado).

**Recomendação para o Thinker.**
- Monitorável: saldo em USD por `GET /v1/billing/ledger/balance` e gasto do mês por `GET /v1/teams` + `GET /v1/billing/team/{id}/usage`, com a chave já guardada; tetos diário/mensal por `/spend-limits`. Consulta sob demanda (abrir painel) ou polling lento (≥ 5 min); é tráfego para o provider configurado, compatível com no-phone-home.
- Passivo: tratar 402 e os dois códigos de 403 como "saldo esgotado" (cooldown longo) e 429 como rate limit com `Retry-After`.
- Riscos: endpoints fora do OpenAPI (a doc diz para não inferir rotas não documentadas), podem mudar sem aviso; chave de papel `viewer` pode receber 403 nos endpoints de time; a CLI envia `X-Fastino-Client*` e o servidor pode bloquear clientes (`cli_disabled`), o Thinker não deve imitar a CLI.

**O que o Thinker já faz.** `pioneerRule` reconhece os seis códigos de cobrança (402 e 403) e esfria a conexão (`quota-reset.ts:575-587`); 429 esfria pelo `Retry-After`. O adaptador `pioneerAdapter` lê `GET /v1/billing/ledger/balance` e o gasto do mês via `/v1/teams` + `/v1/billing/team/{id}/usage`, com `X-API-Key` e intervalo mínimo de 5 min (`quota/poll/client-adapters.ts:1206-1258`). G7 e G9 resolvidas.

### Formato na rede

Superfície usada pelo Thinker para chat: `POST /v1/chat/completions`. Base: [OpenAI Chat Completions](api-openai.md#formato-na-rede). As superfícies `/v1/responses` e `/v1/messages` não são usadas pelo Thinker; diferenças não pesquisadas.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` aceita id base com `supports_inference: true` ou UUID de job implantado; campos extras Fastino: `schema`, `task_type`, `include_spans`, `include_confidence`, `threshold`, `truncate_overflow_text` (GLiNER), `system` no topo, `store`, `reasoning`, `metadata`, `extra_body`/`extra_headers`; cabeçalho `X-Fastino-Wait-For-Model` | openapi docs.fastino.ai/openapi.json v2.0.0 (2026-12-07) | não verificado em produção |
| Resposta | `choices[].message` com `reasoning_content` opcional além de `content`/`tool_calls`; extensão `x_fastino{inference_id, default_schema_applied, truncated}`; cabeçalhos `X-Fastino-Served-Model`, `X-Fastino-Data-Retention` | openapi v2.0.0; doc errors.md | não verificado em produção |
| Uso | `prompt_tokens` inclui cache; `prompt_tokens_details{cached_tokens, cache_write_tokens}` (não `cache_creation_*`) | openapi v2.0.0 `ChatCompletionUsage` | não verificado em produção |
| Stream | `data:`-only SSE, termina em `data: [DONE]`; `x_fastino` vem num chunk de metadados próprio depois do chunk com `finish_reason` e antes do chunk de uso | openapi v2.0.0 (descrição do `text/event-stream`) | não verificado em produção |
| Ferramentas | Sem diferenças documentadas; suporte por modelo não documentado | openapi v2.0.0 | não verificado em produção |
| Raciocínio | `reasoning_content` (string) na mensagem; campo `reasoning` no pedido | openapi v2.0.0 | não verificado em produção |
| Erro | Envelope OpenAI; cobrança em `{code, message, resolution_url}` (402/403); 409 `model_not_deployed`; 429 com `code`, `scope`, `detail` no topo; 500 com `{error, message}`; sem chave: 401 `{"error":{"message":"Authentication required","type":"authentication_error","param":null,"code":"invalid_credentials"}}` com `x-request-id`, `server: Fastino`, `link` (api-catalog, openapi, agent-card) | doc errors.md, inference/chat-completions.md (2026-12-09) | sonda 2026-12-09 (POST sem chave, `max_tokens: 1`: 401 com esse corpo; sem `x-ratelimit-*`) |

#### POST /v1/systemone (GLiDE, nativo)

Usada pelo Thinker em Decisions. Limite de 65.536 tokens de prompt renderizado ([concepts/models.md](https://docs.fastino.ai/concepts/models.md), 2026-12-09). Estrutura no codec do Thinker (`routing/decisions/decision-dialects/systemone.codec.ts`) e na doc [inference/systemone.md](https://docs.fastino.ai/inference/systemone.md); não pesquisada em detalhe nesta revisão. Uso `SystemOneUsage{input_tokens, output_tokens}` (openapi v2.0.0); até 4 imagens `image_url` por pedido (doc errors.md). Ao vivo: não verificado em produção.

## Como o Thinker implementa hoje

Estado conferido no código em 2026-12-09 (`main`, `ee8669e6`):

- Chat: endpoint `pioneer` em `packages/backend/src/routing/proxy/provider-endpoints.ts:409-415`, base `PIONEER_BASE = 'https://api.fastino.ai'` (linha 249), formato `openai`, `/v1/chat/completions` (`openaiPath`, linha 138), `openaiStreamUsage`; headers `X-API-Key` + `Content-Type` (`pioneerHeaders`, linhas 133-136).
- Decisions: `pioneer` em `provider-endpoints.ts:936-942` (`FASTINO_BASE_URL`, linha 48), `POST /v1/systemone`, `wireFormat: 'typesafe_systemone'`, timeout 5 s; capacidades em `routing/decisions/local-decision-profiles.ts:220-235` (`retryableStatuses: [425, 429, 503]`); 425 vira 529 retentável sem cooldown em `routing/decisions/decision-error-mapper.ts:333-345`.
- Id do modelo enviado inteiro (`routing/proxy/model-prefix.ts:48`); roteamento por prefixo `pioneer/` (`packages/shared/src/provider-inference.ts:27`).
- Descoberta: `GET https://api.fastino.ai/v1/models` com `X-API-Key` (`model-discovery/provider-model-fetcher.service.ts:98,603-605,1563-1566,2275-2308`), enriquecida por `GET /v1/base-models` sem chave (linhas 99, 2310-2325): mantém `decoder` e `systemone`, descarta `encoder` (`enrichPioneerModels`, 361-395) e filtro extra `/(?:gliner|gliguard|privacy-filter)/i` (linha 537). Ignora `supports_inference`; ids fora do catálogo (fine-tunes) ficam. Só considera ids presentes em `/v1/models`, então GLiDE não aparece (G8); com o catálogo atual sem chave, nenhum modelo de chat seria descoberto, e Nemotron já cadastrado continua roteável (G10). `contextWindow` vem de `context_window` do catálogo (linha 383): 196608 para GLiDE, acima do limite de 65.536 de `/v1/systemone`.
- Preços-semente de GLiDE em `model-prices/provider-price-seeds.ts:143-145`.
- Chave: `displayName 'Fastino'`, `keyPrefix 'fast_sk_'`, `legacyKeyPrefixes ['pio_sk_']`, `minKeyLength 20` (`packages/shared/src/providers.ts:453-464`).
- UI: link da chave `https://agent.fastino.ai` (`frontend/src/services/provider-api-key-urls.ts:24`), ícone por URL `fastino.ai|pioneer.ai` (`ProviderIcon.tsx:775`), subtítulo "formerly Pioneer" (`i18n/locales/en/providerSetup.ts:354`, `pt-BR/providerSetup.ts:362`).
- Erros no proxy de chat: qualquer status ≥ 400 dispara fallback (`routing/proxy/fallback-status-codes.ts:1-2`); 402 e cotas reconhecidas esfriam 1 h, 429 pelo `Retry-After` (`proxy-fallback.service.ts:1062-1101`); 425 só cai no fallback, sem retry nem `X-Fastino-Wait-For-Model`; timeout de chat é o global `PROVIDER_TIMEOUT_MS` (`provider-client.ts:177-178`).
- Saldo e gasto: `pioneerAdapter` (`quota/poll/client-adapters.ts:1206-1258`); cota no proxy: `pioneerRule` (`routing/proxy/quota-reset.ts:575-587,726`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/routing/decisions/decision-error-mapper.ts`
- `packages/backend/src/routing/decisions/decision-dialects/systemone.codec.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/cli/src/provider-catalog.gen.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 403 `credit_ceiling_reached`/`card_required` e os códigos 402 de crédito esfriam a conexão por 1 h (G7 resolvida).
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /v1/billing/ledger/balance` e, quando possível, `/v1/teams` e o uso do time. Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | `api.pioneer.ai` responde 410 `host_retired`; trocar para `https://api.fastino.ai`. | providers | [#445](https://github.com/patrickbrandao/thinker/issues/445) | resolvida (host api.fastino.ai) |
| G2 | quebra | Chaves `pio_sk_` aposentadas; novas são `fast_sk_`. | providers | [#446](https://github.com/patrickbrandao/thinker/issues/446) | resolvida (prefixo fast_sk_, pio_sk_ aceito como legado) |
| G3 | degradação | Rebranding Pioneer para Fastino (link de chave, ícone, textos). | frontend-dev | [#447](https://github.com/patrickbrandao/thinker/issues/447) | resolvida (nome Fastino, link agent.fastino.ai, ícone por fastino.ai) |
| G4 | degradação | Filtro `^fastino\/` escondia os decoders `fastino/Fastino-Nemotron-3.5-Lightning-*`; filtrar por `task_type`. | providers | [#448](https://github.com/patrickbrandao/thinker/issues/448) | resolvida (filtro por task_type) |
| G5 | oportunidade | `/v1/responses` e `/v1/messages` existem; `/v1/models` expõe preço de cache leitura/escrita; Thinker usa só Chat Completions e ignora preços de cache. | providers | — | aberta |
| G6 | oportunidade | 425 `model_warming`: retentar com `Retry-After` ou mandar `X-Fastino-Wait-For-Model: true` (espera até 150 s; read timeout > 170 s) em vez de cair direto no fallback (`proxy-fallback.service.ts`, `fallback-status-codes.ts`). | backend-dev | — | aberta |
| G7 | degradação | 403 `credit_ceiling_reached`/`card_required` (corpo `{code,message,resolution_url}`) não é reconhecido por `parseQuotaSignal` (`quota-reset.ts:23-24`) nem esfria a rota (`proxy-fallback.service.ts:1062-1080`): todo pedido volta a bater na Fastino até o mantenedor agir. Incluir esses códigos (e os de 402) como cota esgotada. | backend-dev | [#631](https://github.com/patrickbrandao/thinker/issues/631) | resolvida em e6e5667a (#668, `pioneerRule`) |
| G8 | degradação | GLiDE (`task_type: systemone`) não está em `/v1/models` (sonda sem chave); a descoberta parte dessa lista (`provider-model-fetcher.service.ts:2275-2308`), então Decisions da Fastino fica sem modelo descoberto. Adicionar os `systemone` com `supports_inference` de `/base-models`, com limite de 65.536 (não o `context_window` 196608). Confirmar com chave. | providers | [#632](https://github.com/patrickbrandao/thinker/issues/632) | aberta |
| G9 | oportunidade | Saldo (USD) e gasto do mês legíveis com a mesma chave via `GET /v1/billing/ledger/balance`, `GET /v1/teams` + `/v1/billing/team/{id}/usage` e `/spend-limits` (não documentados, CLI 1.0.0). Thinker não mostra saldo da Fastino. Sem issue (vai para o plano consolidado de cotas). | backend-dev, frontend-dev | — | resolvida em 8f032632/b58f9364 (#670, #671, `pioneerAdapter`) |
| G10 | quebra | Decoders base (Nemotron) saíram da inferência: `supports_inference: false` em `/base-models`, fora de `/v1/models` e da tabela de preços; chat aceita só GLiNER e UUID de fine-tune implantado (404 para o resto). Thinker ignora `supports_inference` na descoberta (`provider-model-fetcher.service.ts:362-395`) e conexões já cadastradas podem seguir roteando para Nemotron. Filtrar por `supports_inference: true` (mantendo ids fora do catálogo), marcar Nemotron como indisponível. Não confirmado ao vivo. | providers | [#700](https://github.com/patrickbrandao/thinker/issues/700) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Descoberta a aposentadoria de `api.pioneer.ai` (410) e a migração para Fastino (`api.fastino.ai`, chaves `fast_sk_`). Abertas G1 a G4 (#445 a #448).
- 2026-12-07: revisão completa + rodada de cotas. G1 a G4 confirmadas resolvidas no código. Novidades: CLI oficial `@fastino-ai/cli` 1.0.0 (mapa em `fontes/fastino-cli.md`), endpoints de saldo/gasto não documentados, `X-Fastino-Wait-For-Model`, `/v1/model-status` e `/warm`, família GLiDE em `/base-models` (fora de `/v1/models`), detalhes de uso de cache. Formato na rede escrito (doc + sonda 401). Novas G7 (#631), G8 (#632) e G9.
- 2026-12-09: revisão periódica. Decoders Nemotron saíram da inferência (catálogo e doc de preços); `/v1/models` sem chave só lista GLiNER; GLiDE-2B/0.8B servem só fine-tunes; limite de 65.536 em `/v1/systemone`; rotas A2A `/v1/model-readiness/*`. G7 e G9 resolvidas no código; nova G10 (#700); comentário em #632.
