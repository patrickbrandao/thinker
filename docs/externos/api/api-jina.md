---
id: api-jina
categoria: api
entidade: Jina AI
agente: api-jina
thinker_ids: [jina]
revisado_em: 2026-12-13
versao_observada: OpenAPI `https://api.jina.ai/openapi.json` de 2026-12-13; catálogo público `/v1/models` de 2026-12-13; docs 2026-12-13
---

# Jina AI (acesso por API)

Especificação mantida pelo agente `api-jina` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: só o que o Thinker usa, isto é, embeddings (`POST /v1/embeddings`), rerank (`POST /v1/rerank`), classificação zero-shot (`POST /v1/classify`), segmentador (`POST /v1/segment`) e o catálogo (`GET /v1/models`). Reader (`r.jina.ai`), Search (`s.jina.ai`), embeddings em lote, OCR por chat e `/v1/decisions` ficam de fora.

## Resumo

- Base `https://api.jina.ai/v1`, `Authorization: Bearer <chave>` (chaves começam com `jina_`).
- `GET /v1/models` é **público** e traz preço por token. Os ids vêm com prefixo **`jina-ai/`** (`jina-ai/jina-embeddings-v3`), mas os pedidos usam o id **sem prefixo** (`jina-embeddings-v3`).
- Embeddings: resposta no formato da OpenAI (`{object, model, data[{object, index, embedding}], usage{total_tokens, prompt_tokens}}`). Campos próprios: `task`, `dimensions`, `late_chunking`, `embedding_type` (no lugar de `encoding_format`), `normalized`, `truncate`. O esquema aceito muda conforme o modelo.
- Rerank: `{model, query, documents, top_n?, return_documents?}` → `{model, object, usage{total_tokens}, results[{index, relevance_score, document?}]}`. **`return_documents` é `true` por padrão**.
- **Classificador e segmentador saíram da especificação OpenAPI e do guia para LLMs**, mas continuam no site e respondendo: `POST /v1/classify` devolve 401 sem chave (a rota existe) e `POST /v1/segment` responde 200 **sem chave**. O segmentador atende nos dois endereços, `https://api.jina.ai/v1/segment` e `https://segment.jina.ai/`, com a mesma resposta; é gratuito e não recebe `model`.
- Sem chave de teste: embeddings, rerank e classify vêm só da documentação. Ao vivo foram vistos o catálogo, o segmentador e os 401.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| OpenAPI | <https://api.jina.ai/openapi.json> | 2026-12-13 (12 operações; sem `/v1/classify` nem `/v1/segment`) |
| Guia para LLMs (meta-prompt) | <https://docs.jina.ai/> | 2026-12-13 (cita embeddings, lote, rerank, Reader e Search) |
| Catálogo público | <https://api.jina.ai/v1/models> | 2026-12-13 (30 modelos) |
| Embeddings | <https://jina.ai/embeddings/> | 2026-12-13 |
| Reranker | <https://jina.ai/reranker/> | não lido nesta revisão |
| Classificador | <https://jina.ai/classifier/> | 2026-12-13 |
| Segmentador | <https://jina.ai/segmenter/> | 2026-12-13 |
| Anúncio do classificador | <https://jina.ai/news/jina-classifier-for-high-performance-zero-shot-and-few-shot-classification> | lido por resultado de busca em 2026-12-13 |

O OpenAPI foi baixado e lido direto (`jq`); as páginas do site, por resumo (WebFetch). Sondas sem credencial: `GET /v1/models`, um `POST` sem chave em `/v1/embeddings`, `/v1/rerank`, `/v1/classify` e `/v1/decisions` (401), em `/v1/segment` e em `https://segment.jina.ai/` (200) e numa rota inexistente (404).

## Contrato

### Endpoints e autenticação

| Item | Valor | Fonte |
|---|---|---|
| Base URL | `https://api.jina.ai` (único servidor no OpenAPI) | openapi (2026-12-13) |
| Auth | `Authorization: Bearer jina_...`; toda rota exige chave, menos `GET /v1/models` (e, na prática, o segmentador) | openapi; sonda 2026-12-13 |
| Embeddings | `POST /v1/embeddings` | openapi |
| Rerank | `POST /v1/rerank` | openapi |
| Classificação | `POST /v1/classify` (zero-shot e few-shot); `POST /v1/train` para treinar um classificador few-shot. **Fora do OpenAPI atual** | doc classifier (2026-12-13); sonda 2026-12-13 (401 nas duas, rota existe) |
| Segmentador | `POST https://api.jina.ai/v1/segment` ou `POST https://segment.jina.ai/`; também `GET` com `content` na query. **Fora do OpenAPI atual** | doc segmenter (2026-12-13); sonda 2026-12-13 (200 nos dois) |
| Catálogo | `GET /v1/models`, `GET /v1/models/{model_id}` | openapi; sonda 2026-12-13 |
| Chat | `POST /v1/chat/completions` existe só para OCR (`jina-ocr-v1`) e `jina-vlm`; fora do escopo | openapi |
| Outros (fora do escopo) | `/v1/decisions`, `/v1/batch/*`, Reader e Search em outros hosts | openapi, guia |

O guia para LLMs pede `Accept: application/json` em todo pedido.

### Modelos

`GET /v1/models` devolve `{data: [...]}` (sem `object`). Cada item: `id` (com prefixo `jina-ai/`), `hugging_face_id`, `name`, `description`, `created`, `input_modalities[]` (`text`, `image`, `video`, `audio`), `output_modalities[]` (`embeddings` ou `text`), `context_length`, `max_output_length` (**dimensão do vetor** nos modelos de embeddings; tokens nos geradores), `quantization`, `pricing {prompt, completion, image, request, input_cache_read, input_cache_write}` (strings, US$ **por token**), `supported_sampling_parameters[]`, `supported_features[]`, `datacenters[]`.

Não há campo que diga o serviço. Regra prática: `output_modalities` contém `embeddings` → embeddings; id com `reranker` → rerank; `colbert` serve aos dois; o resto (`jina-ocr-v1`, `jina-vlm`, `reader-lm-*`, `ReaderLM-v2`) é texto e fica fora.

Catálogo em 2026-12-13 (id sem o prefixo `jina-ai/`):

| Id | Serviço | Contexto | Dimensão máxima | Preço por 1M tokens |
|---|---|---|---|---|
| `jina-embeddings-v5-text-small` | embeddings | 32.768 | 1024 | US$ 0,05 |
| `jina-embeddings-v5-text-nano` | embeddings | 8.192 | 768 | US$ 0,02 |
| `jina-embeddings-v5-omni-small` | embeddings (texto, imagem, vídeo, áudio) | 32.768 | 1024 | US$ 0,05 |
| `jina-embeddings-v5-omni-nano` | embeddings (texto, imagem, vídeo, áudio) | 8.192 | 768 | US$ 0,02 |
| `jina-embeddings-v4` | embeddings (texto, imagem) | 32.768 | 2048 | US$ 0,05 |
| `jina-embeddings-v3` | embeddings; classificação | 8.192 | 1024 | US$ 0,05 |
| `jina-clip-v2` | embeddings (texto, imagem); classificação | 8.192 | 1024 | US$ 0,05 |
| `jina-clip-v1` | embeddings (texto, imagem) | 8.192 | 768 | US$ 0,05 |
| `jina-code-embeddings-1.5b`, `jina-code-embeddings-0.5b` | embeddings de código | 32.768 | 1536, 896 | US$ 0,05 |
| `jina-colbert-v2`, `jina-colbert-v1-en` | embeddings multivetor; rerank | 8.192 | 128 | US$ 0,05 |
| `jina-embeddings-v2-base-en`, `-zh`, `-de`, `-es`, `-code` | embeddings | 8.192 | 768 | US$ 0,05 |
| `jina-embedding-b-en-v1` | embeddings | 512 | 768 | US$ 0,05 |
| `jina-reranker-v3.5` | rerank | 131.072 | — | US$ 0,05 |
| `jina-reranker-v3` | rerank | 134.144 | — | US$ 0,05 |
| `jina-reranker-m0` | rerank (texto, imagem) | 10.240 | — | US$ 0,05 |
| `jina-reranker-v2-base-multilingual` | rerank | 1.024 | — | US$ 0,05 |
| `jina-reranker-v1-base-en`, `-turbo-en`, `-tiny-en` | rerank | 8.192 | — | US$ 0,05 |

Os mais recentes segundo o guia: `jina-embeddings-v5-text-small`, `jina-embeddings-v5-text-nano` e `jina-reranker-v3.5`. Classificação aceita `jina-embeddings-v3`, `jina-clip-v2` e `jina-embeddings-v4` (doc classifier); o segmentador não tem modelo.

### Capacidades e parâmetros

Embeddings: o campo `model` escolhe o esquema do pedido (openapi, discriminador por modelo).

| Campo | v5 (`jina-embeddings-v5-*`) | v4 | v3 | v2 (`jina-embeddings-v2-base-*`) |
|---|---|---|---|---|
| `input` | string, objeto (`{text}`, `{image}`, `{video}`, `{audio}`, `{pdf}`) ou lista | string, `{text}`, `{image}`, `{pdf}` ou lista | string, `{text}` ou lista | string ou lista |
| `task` | `retrieval.query`, `retrieval.passage`, `text-matching` (padrão), `clustering`, `classification` | `text-matching` (padrão), `retrieval.query`, `retrieval.passage`, `code.query`, `code.passage` | `retrieval.query`, `retrieval.passage`, `text-matching`, `classification`, `separation` | não tem |
| `dimensions` | 1 a 1024 | 1 a 2048 | 1 a 1024 | não tem |
| `late_chunking` | **não tem** | bool | bool | não tem |
| `embedding_type` | `float`, `base64`, `binary`, `ubinary` ou lista deles | igual | igual | igual |
| `normalized` | bool, padrão `true` | não tem | bool, padrão `true` | bool |
| `truncate` | bool, padrão `false` (erro quando passa do contexto) | igual | igual | igual |
| Outros | — | `return_multivector`, `return_tokenized_input` | — | — |

- `jina-clip-v2` aceita `task`, `dimensions`, `normalized` e `truncate`; `jina-colbert-v2` aceita `dimensions` e `input_type`; `jina-code-embeddings-*` aceita `task`, `dimensions` e `truncate`.
- Não há `encoding_format` nem `user`. O equivalente a `encoding_format: "base64"` é `embedding_type: "base64"`.
- Rerank: `model`, `query` (string; imagem em `jina-reranker-m0`), `documents` (lista de strings ou `{text}`), `top_n` (≥ 1), `return_documents` (padrão `true`). Só em `jina-reranker-v3` e `v3.5`: `max_doc_length` (1 a 8192) e `return_embeddings`.
- Classificação (doc classifier): `model` (zero-shot) ou `classifier_id` (few-shot), `input` (lista de strings ou de objetos `{text}` / `{image}`), `labels` (lista de strings). Limites: até 1.024 entradas por pedido, 8.192 tokens por entrada, 256 classes em zero-shot.
- Segmentador (doc segmenter): `content` (obrigatório), `tokenizer` (padrão `cl100k_base`; `o200k_base` aceito na sonda), `return_tokens`, `return_chunks`, `max_chunk_length` (em caracteres, padrão 1000), `head` e `tail` (primeiros ou últimos N tokens, excludentes).

### Uso e cobrança

- Tudo é cobrado por token de entrada, de um saldo único de tokens pré-pagos por chave (o mesmo saldo serve a todos os produtos). Pedidos que falham não são cobrados.
- Embeddings: `usage {total_tokens, prompt_tokens}`; nos modelos omni há também `image_tokens`, `audio_tokens`, `video_tokens`, e `total_tokens` é a soma.
- Rerank: `usage {total_tokens}`.
- Classificação: `usage {total_tokens}`; em zero-shot cobra tokens das entradas mais tokens dos rótulos.
- Segmentador: `usage {tokens}`; gratuito (com chave, o saldo não é debitado). Sem chave veio `tokens: 0`.

### Preços

- Por modelo, em `pricing.prompt` do catálogo (US$ por token): US$ 0,05 por 1M tokens em quase todos; US$ 0,02 nos `*-nano` da v5; `jina-ocr-v1` US$ 0,50 entrada e US$ 2,00 saída por 1M. Fonte: sonda 2026-12-13.
- Classificação usa o preço do modelo de embeddings escolhido (não confirmado; a página só diz que cobra por token).
- Segmentador: gratuito.

### Limites e erros

Limites por chave (openapi, 2026-12-13); acima deles, 429.

| Rota | Grátis | Pago | Premium |
|---|---|---|---|
| `/v1/embeddings`, `/v1/rerank` | 500 RPM, 1M TPM | 500 RPM, 10M TPM | 5.000 RPM, 100M TPM |
| `/v1/chat/completions` | 100 RPM, 500 mil TPM | 100 RPM, 5M TPM | 1.000 RPM, 50M TPM |

As páginas do site ainda citam valores antigos (100 RPM e 100 mil TPM no grátis); vale o OpenAPI. Há também limite por IP (10.000 pedidos por 60 s). Classificador e segmentador não têm limite próprio documentado.

Corpo de erro: `{detail, code, request_id, errors?}`; rota inexistente devolve só `{detail: "Invalid endpoint", request_id}`.

| `code` | Status | Significado |
|---|---|---|
| `INPUT_MODEL_NOT_FOUND`, `INPUT_TOKEN_LIMIT_EXCEEDED`, `INPUT_INVALID_LABELS`, `INPUT_LABEL_LIMIT_EXCEEDED` | 400 | modelo inexistente; entrada maior que o contexto; rótulos inválidos ou em excesso |
| `AUTH_MISSING_API_KEY`, `AUTH_INVALID_API_KEY`, `AUTH_INVALID_FORMAT` | 401 | sem chave; chave inválida; cabeçalho malformado |
| `AUTHZ_INSUFFICIENT_BALANCE`, `AUTHZ_CREDIT_LIMIT_REACHED` | 402 | saldo de tokens esgotado; limite de crédito |
| `AUTHZ_RESOURCE_LIMIT_EXCEEDED` | 403 | limite de recurso do plano |
| `RATE_REQUEST_LIMIT_EXCEEDED`, `RATE_TOKEN_LIMIT_EXCEEDED`, `RATE_CONCURRENCY_LIMIT_EXCEEDED`, `RATE_IP_LIMIT_EXCEEDED` | 429 | limites de taxa (retentável) |
| `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`, `SERVICE_TIMEOUT` | 500, 503, 504 | falha do serviço (retentável) |

### Formato na rede

Embeddings se parece com OpenAI Embeddings, que não é um dos quatro protocolos base; a estrutura completa fica aqui.

#### `POST /v1/embeddings` (nativo Jina, parecido com OpenAI Embeddings)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, input, task?, dimensions?, late_chunking?, embedding_type?, normalized?, truncate?}`; os campos aceitos dependem do modelo (tabela em [Capacidades](#capacidades-e-parâmetros)). `model` sem o prefixo `jina-ai/` | openapi <https://api.jina.ai/openapi.json> (2026-12-13) `EmbeddingsV5Request`, `EmbeddingsV4Request`, `EmbeddingsV3Request` | não verificado em produção |
| Resposta | `{model, object: "list", usage, data: [{object: "embedding", index, embedding: number[] \| string}]}`. Com `return_multivector` ou modelos ColBERT: `data[] {object: "embeddings", index, embeddings[]}`. Com `embedding_type` em lista, o item traz um valor por tipo (não confirmado o formato exato) | openapi `EmbeddingResponse`, `SingleEmbeddingData`, `MultiEmbeddingData` | não verificado em produção |
| Uso | `usage {total_tokens, prompt_tokens, image_tokens?, audio_tokens?, video_tokens?}`; em texto puro `prompt_tokens == total_tokens` | openapi `EmbeddingUsage` | não verificado em produção |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{detail, code, request_id, errors?}`; cabeçalho `x-request-id` | openapi `ErrorResponse` | sonda 2026-12-13: POST sem credencial → 401 `{"detail":"Authentication required. ...","request_id":"...","code":"AUTH_MISSING_API_KEY"}` |

#### `POST /v1/rerank` (nativo Jina; o formato que a Cohere popularizou)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, query, documents: (string \| {text})[], top_n?, return_documents?: bool = true}`; em `jina-reranker-v3*` também `max_doc_length?`, `return_embeddings?` | openapi `TextRerankerRequest`, `RerankerV3Request`, `RerankerM0Request` (2026-12-13) | não verificado em produção |
| Resposta | `{model, object: "list", usage: {total_tokens}, results: [{index, relevance_score, document?: string \| {text}, embedding?}]}`, ordenado por `relevance_score` decrescente | openapi `RerankingResponse`, `RerankingResult` | não verificado em produção |
| Uso | `usage.total_tokens` | openapi `BaseUsage` | não verificado em produção |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Igual ao de embeddings | openapi | sonda 2026-12-13: POST sem credencial → 401 `AUTH_MISSING_API_KEY` |

#### `POST /v1/classify` (nativo Jina, fora do OpenAPI atual)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Zero-shot: `{model, input: (string \| {text} \| {image})[], labels: string[]}`. Few-shot: `{classifier_id, input}` | doc <https://jina.ai/classifier/> (2026-12-13) | não verificado em produção |
| Resposta | `{usage: {total_tokens}, data: [{object: "classification", index, prediction, score, predictions?: [{label, score}]}]}`. `prediction` é o rótulo vencedor; a lista `predictions` com a pontuação de cada rótulo é `(não confirmado)` | anúncio do classificador (exemplo com `data[].prediction` e `score`); a página atual não mostra o corpo | não verificado em produção |
| Uso | `usage.total_tokens` (entradas + rótulos em zero-shot) | doc classifier | não verificado em produção |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Igual ao de embeddings; códigos próprios `INPUT_INVALID_LABELS` e `INPUT_LABEL_LIMIT_EXCEEDED` | openapi (tabela de erros) | sonda 2026-12-13: POST sem credencial → 401 `AUTH_MISSING_API_KEY` (rota inexistente daria 404 `Invalid endpoint`) |

#### `POST /v1/segment` (nativo Jina, fora do OpenAPI atual; também em `https://segment.jina.ai/`)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{content, tokenizer?, return_tokens?, return_chunks?, max_chunk_length?, head?, tail?}`; sem `model`; chave opcional | doc <https://jina.ai/segmenter/> (2026-12-13) | sonda 2026-12-13: sem credencial, `{content, return_chunks: true, return_tokens: false, max_chunk_length: 60, tokenizer: "o200k_base"}` → 200 |
| Resposta | `{num_tokens, tokenizer, usage: {tokens}, num_chunks?, chunk_positions?: [[início, fim]], chunks?: string[], tokens?}`. Sem `return_chunks`, só os três primeiros campos | doc (não mostra o corpo) | sonda 2026-12-13: `{"num_tokens":26,"tokenizer":"o200k_base","usage":{"tokens":0},"num_chunks":2,"chunk_positions":[[0,71],[71,117]],"chunks":[...]}`; mesma forma em `https://segment.jina.ai/` |
| Uso | `usage.tokens` (não é `total_tokens`); gratuito | doc segmenter | sonda 2026-12-13: `tokens: 0` sem chave |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Não observado | — | não verificado em produção |

#### `GET /v1/models` (nativo Jina, público)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem corpo, sem credencial | openapi (2026-12-13) | sonda 2026-12-13: 200 sem credencial |
| Resposta | `{data: [{id, hugging_face_id, name, description, created, input_modalities[], output_modalities[], quantization, context_length, max_output_length, pricing{prompt, completion, image, request, input_cache_read, input_cache_write}, supported_sampling_parameters[], supported_features[], datacenters[{country_code}]}]}` | openapi `ModelListResponse`, `ModelInfo` | sonda 2026-12-13: 30 modelos, ids com prefixo `jina-ai/`, preços como string por token |
| Uso | n/a | — | n/a |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Rota inexistente: 404 `{"detail":"Invalid endpoint","request_id":"..."}` | — | sonda 2026-12-13 |

## Como o Thinker implementa hoje

O provedor `jina` ainda **não está cadastrado** em `packages/shared/src/providers.ts`. O que existe é trabalho em andamento, não versionado, na árvore local de 2026-12-13 (as linhas podem mudar):

- Embeddings: `POST {apiRoot}/embeddings` repassando o corpo do cliente, sem `encoding_format` e com `embedding_type: "base64"` quando o cliente pediu base64; uso lido por `readOpenAiUsage` (`packages/backend/src/routing/services/embedding-services.ts:148-159`).
- Classificação e segmentação: `POST {apiRoot}/classify` (com `model`) e `POST {apiRoot}/segment` (sem `model`), só para `jina` ou provedor customizado; modelo padrão do segmentador `jina/segmenter`; uso lido de `usage` no formato OpenAI ou de `usage.tokens` (`packages/backend/src/routing/services/text-services.ts:278-359`).
- Rerank: o dialeto `cohere` do módulo de rerank (`{base}/v1/rerank`, resposta `{results, usage}`) é o formato da Jina (`packages/backend/src/routing/rerank/rerank-wire.ts:88`, `:119-135`), mas hoje só é usado por provedores customizados (`packages/backend/src/routing/rerank/rerank-proxy.service.ts:555-570`).
- Preços semeados: ids com `nano` US$ 0,02; demais `jina-*` US$ 0,05 por 1M tokens (`packages/backend/src/routing/services/service-price-seeds.ts:160-162`).

Pontos no código:

- `packages/backend/src/routing/services/embedding-services.ts`
- `packages/backend/src/routing/services/text-services.ts`
- `packages/backend/src/routing/services/service-wire.ts`
- `packages/backend/src/routing/services/service-price-seeds.ts`
- `packages/backend/src/routing/rerank/rerank-wire.ts`
- `packages/backend/src/routing/rerank/rerank-proxy.service.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O corpo de embeddings é repassado como veio; campos da OpenAI que a Jina não tem (`user`) e campos que o modelo escolhido não aceita (`late_chunking` na v5; `task`, `dimensions` e `late_chunking` na v2) podem dar erro de validação. Sugestão: montar o corpo com a lista de campos conhecida (`embedding-services.ts:148-159`) | providers | — | aberta |
| G2 | degradação | `/v1/classify` e `/v1/segment` não estão mais no OpenAPI nem no guia para LLMs; seguem no site e respondendo, mas o formato da resposta do classificador não tem fonte atual. Risco de remoção sem aviso; conferir a cada revisão (`text-services.ts:278-359`) | providers | — | aberta |
| G3 | degradação | Os ids do catálogo vêm com prefixo `jina-ai/`; a descoberta precisa tirá-lo antes de usar o id no pedido | providers | — | aberta |
| G4 | oportunidade | Descoberta e preço pelo catálogo público `GET /v1/models` (`pricing.prompt` por token, `max_output_length` como dimensão), no lugar das sementes fixas; `ReaderLM`, `reader-lm-*`, `jina-vlm` e `jina-ocr-v1` ficam fora | providers | — | aberta |
| G5 | oportunidade | `jina-reranker-m0`, `jina-clip-*` e os `v5-omni` aceitam imagem, áudio e vídeo; o segmentador responde sem chave, então não precisa de credencial nem gera custo | providers | — | aberta |

## Verificações para o mantenedor com chave real

- `POST /v1/embeddings` com `jina-embeddings-v5-text-nano`, `dimensions: 256` e `embedding_type: "base64"`: corpo e `usage`.
- O mesmo pedido com `user` e com `encoding_format` (campos da OpenAI): ignorados ou erro de validação (G1)?
- `POST /v1/rerank` com `jina-reranker-v3.5`, com e sem `return_documents: false`: formato de `document`.
- `POST /v1/classify` com `{model: "jina-embeddings-v3", input: ["..."], labels: ["a","b"]}`: corpo completo (confirma `predictions`) e `usage`.
- `POST /v1/segment` com chave: valor de `usage.tokens` e se o saldo muda.
- Um 402 (`AUTHZ_INSUFFICIENT_BALANCE`) e um 429: corpo e cabeçalhos.

## Histórico

- 2026-12-13: dossiê criado com a primeira revisão. Contrato de embeddings, rerank, classificador, segmentador e catálogo a partir do OpenAPI; sondas sem credencial (catálogo público, segmentador nos dois hosts, 401 das demais rotas). Não há chave de teste: embeddings, rerank e classify só pela documentação. Lacunas G1 a G5 abertas, sem issues (a pedido do Principal).
