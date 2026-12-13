---
id: api-cohere
categoria: api
entidade: Cohere
agente: api-cohere
thinker_ids: [cohere]
revisado_em: 2026-12-13
versao_observada: docs 2026-12-13 (referência v2, modelos, compatibilidade, limites, changelog); sondas com chave de teste em 2026-12-13
---

# Cohere (acesso por API)

Especificação mantida pelo agente `api-cohere` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: só o que o Thinker usa, isto é, embeddings (`POST /v2/embed`), rerank (`POST /v2/rerank`), listagem (`GET /v1/models`) e chat pela API de compatibilidade com a OpenAI (`/compatibility/v1/chat/completions`). O chat nativo `/v2/chat`, transcrição, Parse, Embed Jobs, fine-tuning e Model Vault ficam de fora.

## Resumo

- Base `https://api.cohere.com` (`api.cohere.ai` responde igual), `Authorization: Bearer <chave>`.
- Embeddings nativos: `POST /v2/embed` com `texts` (ou `inputs`), `input_type`, `embedding_types`, `output_dimension`. A resposta **não é** no formato OpenAI: `{id, embeddings: {float: [[...]]}, texts, meta: {billed_units: {input_tokens, ...}}, response_type}`.
- Rerank: `POST /v2/rerank` → `{id, results[{index, relevance_score}], meta{billed_units}}`. A cobrança depende do modelo: **`rerank-v5.0-*` cobra por token** (`billed_units.input_tokens`); `rerank-v4.0-*`, `rerank-v3.5` e os v3 cobram por **busca** (`billed_units.search_units`).
- Listagem: `GET /v1/models` → `{models[]}` com `endpoints[]` dizendo o serviço. **O padrão são 20 itens e a resposta não trouxe `next_page_token`** mesmo havendo 39 modelos: peça sempre `page_size=1000`.
- Compatibilidade OpenAI: base `https://api.cohere.ai/compatibility/v1` (também em `api.cohere.com`), com `/chat/completions`, `/embeddings`, `/audio/transcriptions` e, sem documentação, `/models`. `/responses` devolve 403. No stream, `usage` só vem com `stream_options.include_usage: true`.
- A página pública de preços só lista modelos legados; os preços dos modelos atuais abaixo vêm de catálogos de terceiros.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Referência: embed v2 | <https://docs.cohere.com/reference/embed> | 2026-12-13 |
| Referência: rerank v2 | <https://docs.cohere.com/reference/rerank> | 2026-12-13 |
| Referência: listagem de modelos | <https://docs.cohere.com/reference/list-models> | 2026-12-13 |
| Modelos | <https://docs.cohere.com/docs/models> | 2026-12-13 |
| Embed (modelos) | <https://docs.cohere.com/docs/cohere-embed> | 2026-12-13 |
| Rerank (modelos) | <https://docs.cohere.com/docs/rerank> | 2026-12-13 |
| Compatibilidade OpenAI | <https://docs.cohere.com/docs/compatibility-api> | 2026-12-13 |
| Limites | <https://docs.cohere.com/docs/rate-limits> | 2026-12-13 |
| Changelog | <https://docs.cohere.com/changelog> | 2026-12-13 (Embed 5, Rerank 5, Command A+, Transcribe 2.0, retiradas de 2026-04-04) |
| Preços | <https://cohere.com/pricing> | 2026-12-13 (só legados e Model Vault) |
| Catálogos de terceiros (preço) | <https://openrouter.ai/api/v1/models>, `/api/v1/embeddings/models`, `/api/v1/rerank/models`; models.dev | 2026-12-13 |
| SDK oficial | <https://github.com/cohere-ai/cohere-python> | não lido nesta revisão |

Páginas lidas por resumo (WebFetch). As linhas marcadas `sonda 2026-12-13` vêm de chamadas reais feitas com uma chave de teste cedida pelo Principal, com entradas mínimas; a chave nunca foi lida nem impressa. Isso vai além da sonda sem credencial do procedimento e foi autorizado para esta revisão.

## Contrato

### Endpoints e autenticação

| Item | Valor | Fonte |
|---|---|---|
| Base URL | `https://api.cohere.com`; `https://api.cohere.ai` atende as mesmas rotas | doc; sonda 2026-12-13 (compatibilidade nos dois hosts) |
| Auth | `Authorization: Bearer <chave>`; opcional `X-Client-Name` | doc referência |
| Embeddings | `POST /v2/embed` | doc; sonda 2026-12-13 |
| Rerank | `POST /v2/rerank`; `POST /v1/rerank` ainda responde | doc; sonda 2026-12-13 |
| Listagem | `GET /v1/models` (`GET /v2/models` também responde 200) | doc; sonda 2026-12-13 |
| Chat nativo | `POST /v2/chat` (fora do escopo; formato próprio) | doc; sonda 2026-12-13 |
| Compatibilidade OpenAI | `https://api.cohere.ai/compatibility/v1`: `/chat/completions`, `/embeddings`, `/audio/transcriptions` (documentadas), `/models` (não documentada); `/responses` → 403 `{"message":"forbidden"}` | doc compatibility-api (2026-12-13); sonda 2026-12-13 |

Não há endpoint Anthropic Messages.

### Modelos

`GET /v1/models`: parâmetros `page_size` (padrão 20, máximo 1000), `page_token`, `endpoint` (`chat`, `embed`, `classify`, `summarize`, `rerank`, `rate`, `generate`), `default_only`. Resposta `{models: [...], next_page_token?}`.

Campos de cada item vistos na sonda: `name`, `endpoints[]`, `default_endpoints[]`, `finetuned`, `context_length`, `tokenizer_url`, `features[]` (pode ser `null`), `sampling_defaults` (pode faltar). A referência cita também `is_deprecated`, que **não veio** em nenhum item.

- Valores de `endpoints` vistos: `chat`, `generate`, `summarize`, `embed`, `embed_image`, `rerank`, `transcriptions`, `parse`.
- Valores de `features` vistos: `tools`, `tool_choice`, `strict_tools`, `json_mode`, `json_schema`, `logprobs`, `citations`, `safety_modes`, `reasoning`, `vision`, `tool_images`, `extended_output_dimensions`, `relevant_spans`, `rerank_token_based_billing`, `vad`, `transcript_mode`.
- Paginação: sem `page_size` vieram 20 de 39 modelos e nenhum `next_page_token`; com `page_size=1000` vêm todos. O filtro `endpoint=embed` e `endpoint=chat` funciona.

Modelos listados em 2026-12-13 (39 itens; os `*-image` são as variantes de imagem dos v3):

| Serviço | Ids (`context_length` da API) |
|---|---|
| Chat (`endpoints` contém `chat`) | `command-a-plus-05-2026` (436.000), `command-a-03-2025` (288.000), `command-a-reasoning-08-2025` (288.768), `command-a-vision-07-2025` (128.000), `command-a-translate-08-2025` (8.992), `command-r-plus-08-2024`, `command-r-08-2024` (128.000), `command-r7b-12-2024` (132.000), `command-r7b-arabic-02-2025` (128.000), `north-mini-code-1.0` (436.000), `north-small-translate-1.0` (32.768), `c4ai-aya-expanse-32b` (128.000), `c4ai-aya-vision-32b` (16.384), `tiny-aya-global`, `tiny-aya-earth`, `tiny-aya-fire`, `tiny-aya-water` (8.192) |
| Embeddings (`embed`) | `embed-v5.0-pro`, `embed-v5.0-fast`, `embed-v4.0` (8.192 na API; a documentação diz 128 mil), `embed-english-v3.0`, `embed-multilingual-v3.0`, `embed-english-light-v3.0`, `embed-multilingual-light-v3.0` (512) |
| Rerank (`rerank`) | `rerank-v5.0-pro`, `rerank-v5.0-fast`, `rerank-v4.0-pro`, `rerank-v4.0-fast` (32.768), `rerank-v3.5`, `rerank-english-v3.0`, `rerank-multilingual-v3.0` (4.096) |
| Transcrição (`transcriptions`) | `cohere-transcribe-2.0`, `cohere-transcribe-2.0-nano`, `cohere-transcribe-03-2026` |
| Parse (`parse`) | `parse-v5.0` |

Dimensões de embeddings (doc cohere-embed): `embed-v5.0-pro` e `embed-v5.0-fast` 256, 512, 768, 1024, 1536, **2048**; `embed-v4.0` 256, 512, 1024, **1536**; `embed-*-v3.0` 1024 fixo; `embed-*-light-v3.0` 384 fixo. `output_dimension` só vale para `embed-v4.0` e mais novos.

Retirados em 2026-04-04: `embed-english-v2.0`, `embed-english-light-v2.0`, `embed-multilingual-v2.0`, `c4ai-aya-expanse-8b`, `c4ai-aya-vision-8b`. Deprecados em 2025-09-15: `command`, `command-light`, `command-r`, `command-r-03-2024`, `command-r-plus`, `command-r-plus-04-2024`.

### Capacidades e parâmetros

- `/v2/embed`: `model` (obrigatório); `texts` (até 96 strings), `images` (data URIs) ou `inputs` (até 96 itens `{content: [{type: "text", text} \| {type: "image_url", image_url: {url}}]}`); `input_type` (`search_document`, `search_query`, `classification`, `clustering`, `image`; a referência diz obrigatório do v3 em diante, mas `embed-v4.0` respondeu sem ele); `embedding_types` (lista: `float`, `int8`, `uint8`, `binary`, `ubinary`, `base64`; padrão `["float"]`); `output_dimension`; `max_tokens`; `truncate` (`NONE`, `START`, `END`; padrão `END`); `priority`.
- `/v2/rerank`: `model`, `query`, `documents` (lista de strings; recomendado até 1.000), `top_n`, `max_tokens_per_doc` (padrão 4096), `priority`, `relevant_spans {mode, threshold, max_spans}` (só Rerank v5). `return_documents: true` não está na referência v2, mas foi aceito e devolveu `document: {text}`.
- Compatibilidade, chat: aceita `model`, `messages`, `stream`, `stream_options`, `tools`, `response_format`, `reasoning_effort` (só `none` e `high`), `temperature`, `max_tokens`, `stop`, `seed`, `top_p`, `frequency_penalty`, `presence_penalty`. Não suporta `store`, `metadata`, `logit_bias`, `top_logprobs`, `n`, `modalities`, `prediction`, `audio`, `service_tier`, `parallel_tool_calls`.
- Compatibilidade, embeddings: `input`, `model`, `encoding_format` (`float` ou `base64`). A documentação diz que `dimensions` e `user` não são suportados, mas `dimensions: 256` foi respeitado na sonda. Não há `input_type`.

### Uso e cobrança

- Nativo: `meta.billed_units` é o que se cobra; `meta.tokens` (quando vem) é o total processado, que pode ser maior. Em `/v2/embed`: `billed_units {input_tokens, text_tokens, image_tokens}`. Em `/v2/rerank`: `billed_units {search_units}` ou, nos modelos com a feature `rerank_token_based_billing` (Rerank v5), `billed_units {input_tokens}`.
- Busca (search unit): uma consulta com até 100 documentos; documento com mais de 500 tokens (contando a consulta) é dividido em pedaços e cada pedaço conta como um documento (doc pricing).
- Compatibilidade: `usage` no formato OpenAI com os tokens **cobrados** (na sonda, `prompt_tokens: 2` na compatibilidade contra `tokens.input_tokens: 497` no `/v2/chat` para o mesmo pedido).
- `/v2/embed` também devolve os cabeçalhos `num_tokens` e `num_chars`.

### Preços

A página oficial só lista modelos legados (por 1M tokens: `command-r-plus-08-2024` US$ 2,50 entrada / US$ 10,00 saída; `command-r-03-2024` US$ 0,50 / US$ 1,50; Aya Expanse US$ 0,50 / US$ 1,50). Para os atuais, os valores abaixo vêm do catálogo da OpenRouter e do models.dev (2026-12-13) e ficam `(não confirmado)` até a Cohere publicá-los.

| Modelo | Preço | Unidade |
|---|---|---|
| `embed-v5.0-pro` | US$ 0,12 | por 1M tokens |
| `embed-v5.0-fast` | US$ 0,08 | por 1M tokens |
| `embed-v4.0` | US$ 0,12 | por 1M tokens (texto) |
| `embed-english-v3.0`, `embed-multilingual-v3.0` | US$ 0,10 | por 1M tokens |
| `rerank-v5.0-pro` | US$ 0,05 | por 1M tokens |
| `rerank-v5.0-fast` | US$ 0,02 | por 1M tokens |
| `rerank-v3.5` | US$ 2,00 | por 1.000 buscas |
| `rerank-v4.0-fast` / `rerank-v4.0-pro` | US$ 2,20 / US$ 2,75 na OpenRouter (guias de terceiros citam US$ 2,00 / US$ 2,50) | por 1.000 buscas |
| `command-a-03-2025`, `command-a-reasoning-08-2025`, `command-a-vision-07-2025`, `command-a-translate-08-2025` | US$ 2,50 / US$ 10,00 | entrada / saída por 1M tokens |
| `command-a-plus-05-2026` | US$ 0,30 / US$ 1,50 | entrada / saída por 1M tokens (OpenRouter) |
| `command-r-08-2024` | US$ 0,15 / US$ 0,60 | entrada / saída por 1M tokens |
| `command-r7b-12-2024` | US$ 0,0375 / US$ 0,15 | entrada / saída por 1M tokens |

Chaves de teste (trial) são gratuitas e limitadas; chaves de produção pagam por uso, com fatura no fim do mês ou ao atingir US$ 250.

### Limites e erros

| Rota | Chave trial | Chave de produção |
|---|---|---|
| Chat (Command A, R+, R, R7B, North Mini Code) | 20 pedidos/min | 500 pedidos/min |
| Chat (Command A+, Reasoning, Translate, Vision) | 20 pedidos/min | sob contrato |
| Embed | 2.000 entradas/min | 2.000 entradas/min |
| Embed (imagens) | 5 entradas/min | 400 entradas/min |
| Rerank | 10 pedidos/min | 1.000 pedidos/min |
| Demais | 500 pedidos/min | 500 pedidos/min |

Chaves trial têm ainda teto de 1.000 chamadas por mês. Fonte: doc rate-limits (2026-12-13).

Corpo de erro (nativo e compatibilidade): `{id, message}`. Status documentados: 400, 401, 403, 404 (modelo inexistente), 422 (campos faltando ou combinação inválida), 429, 498 (token bloqueado), 499, 500, 501, 503, 504. Cabeçalho de rastreio: `x-debug-trace-id`. Não vieram cabeçalhos de limite de taxa nas respostas 200.

### Formato na rede

#### `POST /v2/embed` (nativo Cohere)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, texts?: string[], inputs?: [{content: [{type: "text", text} \| {type: "image_url", image_url: {url}}]}], images?: string[], input_type?, embedding_types?: string[], output_dimension?: int, max_tokens?, truncate?: "NONE"\|"START"\|"END", priority?}` | doc <https://docs.cohere.com/reference/embed> (2026-12-13) | sonda 2026-12-13: `embed-v4.0` com `texts`, `input_type: "search_document"`, `embedding_types: ["float"]`, `output_dimension: 256` → 200; `embed-v5.0-fast` com `inputs` e três tipos → 200; só `{model, texts}` → 200 (float, 1536) |
| Resposta | `{id, embeddings: {float?: number[][], int8?: number[][], uint8?, binary?, ubinary?, base64?: string[]}, texts?: string[], inputs?, images?, meta: {api_version: {version: "2"}, billed_units, tokens?, warnings?}, response_type: "embeddings_by_type"}`. Uma chave em `embeddings` por tipo pedido; cada lista segue a ordem da entrada | doc (não cita `response_type`) | sonda 2026-12-13: chaves `embeddings, id, meta, response_type, texts` (com `inputs` no lugar de `texts` quando o pedido usa `inputs`); `embeddings.base64[0]` é string |
| Uso | `meta.billed_units {input_tokens, text_tokens, image_tokens}`; cabeçalhos `num_tokens`, `num_chars` | doc | sonda 2026-12-13: `{"input_tokens":4,"image_tokens":0,"text_tokens":4}`, `num_tokens: 4`, `num_chars: 20` |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{id, message}`; cabeçalho `x-debug-trace-id` | doc | sonda 2026-12-13: 401 `{"id":"...","message":"Incorrect API key provided: *******. ..."}`; 404 `{"id":"...","message":"model 'nope' not found, ..."}` |

#### `POST /v2/rerank` (nativo Cohere)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, query, documents: string[], top_n?, max_tokens_per_doc?, priority?, relevant_spans?: {mode, threshold?, max_spans?}}`; `return_documents` aceito sem estar na referência | doc <https://docs.cohere.com/reference/rerank> (2026-12-13) | sonda 2026-12-13: `rerank-v3.5` e `rerank-v5.0-fast` com `top_n` → 200; com `return_documents: true` → 200 |
| Resposta | `{id, results: [{index, relevance_score, document?: {text}, relevant_spans?: [{start, end, score}]}], meta: {api_version: {version: "2"}, billed_units, tokens?, warnings?}}`, do mais para o menos relevante; `relevance_score` entre 0 e 1 | doc (não cita `document`) | sonda 2026-12-13: sem `return_documents`, itens só com `index` e `relevance_score`; com ele, `document: {"text": "a"}` |
| Uso | `meta.billed_units.search_units` (modelos por busca) **ou** `meta.billed_units.input_tokens` (Rerank v5) | doc (lista os dois campos) | sonda 2026-12-13: `rerank-v3.5` → `{"search_units":1}`; `rerank-v5.0-fast` → `{"input_tokens":16}`, sem `search_units` |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{id, message}` | doc | não verificado em produção |

`POST /v1/rerank` respondeu com o mesmo corpo e `api_version.version: "1"` (sonda 2026-12-13).

#### `GET /v1/models` (nativo Cohere)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Query `page_size`, `page_token`, `endpoint`, `default_only` | doc <https://docs.cohere.com/reference/list-models> (2026-12-13) | sonda 2026-12-13 |
| Resposta | `{models: [{name, endpoints[], default_endpoints[], finetuned, context_length, tokenizer_url, features: string[] \| null, sampling_defaults?: {temperature?, p?, k?, max_tokens_per_doc?}}], next_page_token?}` | doc (cita também `is_deprecated`) | sonda 2026-12-13: `page_size=1000` → 39 modelos; sem `page_size` → 20 modelos e **nenhum** `next_page_token`; `is_deprecated` ausente |
| Uso | n/a | — | n/a |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{id, message}` | doc | não verificado em produção |

#### `POST /compatibility/v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

Base: [api-openai, Formato na rede](api-openai.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem suporte a `n`, `logit_bias`, `top_logprobs`, `store`, `metadata`, `modalities`, `prediction`, `audio`, `service_tier`, `parallel_tool_calls`; `reasoning_effort` só `none` ou `high` (`low` e `medium` são recusados) | doc <https://docs.cohere.com/docs/compatibility-api> (2026-12-13) | sonda 2026-12-13: `{model, messages, max_tokens}` → 200 em `api.cohere.ai` e em `api.cohere.com` |
| Resposta | Mesmo formato; `id` é um UUID (sem prefixo `chatcmpl-`); sem `system_fingerprint` | — | sonda 2026-12-13: `{id, choices[{index, finish_reason: "length", message{role, content}, logprobs: null}], created, model, object: "chat.completion", usage}` |
| Uso | `usage {prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details {cached_tokens, audio_tokens}, completion_tokens_details {reasoning_tokens, audio_tokens, accepted_prediction_tokens, rejected_prediction_tokens}}`; valores são os tokens cobrados | — | sonda 2026-12-13: `prompt_tokens: 2`, `cached_tokens: 2` |
| Stream | SSE `data:`-only, termina em `data: [DONE]`. Com `stream_options.include_usage: true`, todo chunk traz `usage: null` e um chunk final com `choices: []` traz o `usage`. **Sem `include_usage` não vem `usage` nenhum** (o campo nem aparece) | doc não cobre `stream_options` | sonda 2026-12-13: as duas variantes |
| Ferramentas | `tools` no formato OpenAI. Chamada no stream: primeiro chunk com `tool_calls[{index, id, type: "function", function: {name}}]` (sem `arguments`), depois `tool_calls[{index, function: {arguments}}]`, fim com `finish_reason: "tool_calls"`. Id gerado pela Cohere no formato `<nome da função>_<12 alfanuméricos>`. `parallel_tool_calls` não é suportado; `tool_choice` não é citado na doc | doc | sonda 2026-12-13: uma chamada, id `get_weather_fwvc2c83fgnp`, argumentos num único chunk |
| Raciocínio | Só `reasoning_effort` `none`/`high`; onde o raciocínio aparece na resposta não está documentado | doc | não verificado em produção |
| Erro | `{id, message}` (não é o envelope `{error: {...}}` da OpenAI) | — | sonda 2026-12-13: `POST /compatibility/v1/responses` → 403 `{"id":"...","message":"forbidden"}` |

Outras rotas de compatibilidade (sonda 2026-12-13): `POST /compatibility/v1/embeddings` devolve `{id, object: "list", model, data[{object: "embedding", index, embedding}], usage {prompt_tokens, completion_tokens: 0, total_tokens, text_tokens}}` e respeitou `dimensions: 256`; `GET /compatibility/v1/models` devolve `{object: "list", data[{id, object: "model", owned_by: "cohere"}]}` com os 39 modelos, sem dizer o serviço de cada um.

## Como o Thinker implementa hoje

O provedor `cohere` ainda **não está cadastrado** em `packages/shared/src/providers.ts`. O que existe é trabalho em andamento, não versionado, na árvore local de 2026-12-13 (as linhas podem mudar):

- Embeddings: `POST {base}/v2/embed` com `{model, texts, input_type (padrão search_document), embedding_types: ["float"], output_dimension?}`; lê `embeddings.float`, `meta.billed_units.input_tokens` e `id`, e remonta a resposta no formato OpenAI (`packages/backend/src/routing/services/embedding-services.ts:119-132`, `:182-196`).
- Rerank: o dialeto `cohere` do módulo de rerank monta `{base}/v1/rerank` e lê `results[]`, `usage` e `meta.billed_units.search_units` (`packages/backend/src/routing/rerank/rerank-wire.ts:119-135`, `:232-245`); hoje só é usado por provedores customizados (`packages/backend/src/routing/rerank/rerank-proxy.service.ts:555-570`).
- Alias de entrada: `/v2/rerank` do cliente vira `/v1/rerank` do Thinker (`packages/backend/src/common/middleware/proxy-path-aliases.ts`).
- Preços semeados: `embed-v5.0-fast` US$ 0,08; `embed-v4`/`embed-v5` US$ 0,12; demais `embed-*` US$ 0,10; `rerank-v5.0-fast` US$ 0,02; `rerank-v5*` US$ 0,05 por 1M tokens (`packages/backend/src/routing/services/service-price-seeds.ts:164-169`). Na OpenRouter: `cohere/rerank-5-fast` e `cohere/rerank-5-pro` (`packages/backend/src/model-prices/rerank-price-seeds.ts:28-29`).
- Chat e descoberta de modelos para `cohere`: nada ainda.

Pontos no código:

- `packages/backend/src/routing/services/embedding-services.ts`
- `packages/backend/src/routing/services/service-price-seeds.ts`
- `packages/backend/src/routing/rerank/rerank-wire.ts`
- `packages/backend/src/routing/rerank/rerank-proxy.service.ts`
- `packages/backend/src/model-prices/rerank-price-seeds.ts`
- `packages/backend/src/common/middleware/proxy-path-aliases.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Rerank v5 cobra por token e devolve `meta.billed_units.input_tokens`, sem `search_units`; a normalização só lê `usage.*` e `billed_units.search_units`, então o uso do Rerank v5 nativo fica vazio e o custo zera. Sugestão: ler `billed_units.input_tokens` como `total_tokens` (`rerank-wire.ts:232-245`) | providers | — | aberta |
| G2 | degradação | Modelos de rerank por busca (`rerank-v3.5`, `rerank-v4.0-*`, v3) não têm preço semeado para `cohere`; sem ele o custo por `search_units` fica zero (`service-price-seeds.ts:164-169`) | providers | — | aberta |
| G3 | degradação | Listagem: sem `page_size=1000` a API devolve só 20 modelos e não dá `next_page_token`. A descoberta deve pedir `page_size=1000` e mapear `endpoints` (`chat` → chat, `embed` → embeddings, `rerank` → rerank, `transcriptions` → transcrição), ignorando `embed_image`, `parse`, `generate`, `summarize` | providers | — | aberta |
| G4 | degradação | No stream da compatibilidade, `usage` só vem com `stream_options.include_usage: true`; o endpoint de chat do provedor precisa ligar essa opção (como já faz para outros provedores) | providers | — | aberta |
| G5 | degradação | Erros vêm como `{id, message}` também na compatibilidade, fora do envelope `{error: {message, type, code}}` da OpenAI; o tratamento de erro do chat precisa aceitar esse formato | providers | — | aberta |
| G6 | oportunidade | `embedding_types: ["base64"]` existe no nativo: quando o cliente pede `encoding_format: "base64"`, dá para pedir direto em vez de converter os floats. `inputs` com imagem e `relevant_spans` do Rerank v5 também não são usados | providers | — | aberta |
| G7 | oportunidade | A rota de compatibilidade `/embeddings` aceitou `dimensions`, mas não tem `input_type`; manter o `/v2/embed` nativo como caminho principal | providers | — | aberta |

## Verificações para o mantenedor com chave real

- Um 429 de chave trial (rerank acima de 10 por minuto): corpo e cabeçalhos.
- `reasoning_effort: "high"` com `command-a-reasoning-08-2025` na compatibilidade, com e sem stream: onde o raciocínio aparece (`reasoning_content`? bloco próprio?) e o valor de `completion_tokens_details.reasoning_tokens`.
- Stream com duas chamadas de ferramenta na mesma resposta (como aparecem os `index`) e o envio do resultado (`role: "tool"`, `tool_call_id`).
- `tool_choice` (`required`, função específica) na compatibilidade: aceito ou recusado.
- Preço real de `embed-v5.0-*`, `rerank-v5.0-*` e `command-a-plus-05-2026` na fatura ou no painel, já que a página pública não os lista.
- `GET /v1/models?page_size=20`: se `next_page_token` aparece em alguma conta.

## Histórico

- 2026-12-13: dossiê criado com a primeira revisão. Contrato de `/v2/embed`, `/v2/rerank`, `/v1/models` e da compatibilidade OpenAI; sondas com chave de teste (embed em três variantes, rerank v3.5 e v5, listagem e paginação, chat com e sem stream, chamada de ferramenta, erros). Lacunas G1 a G7 abertas, sem issues (a pedido do Principal).
