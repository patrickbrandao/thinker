---
id: api-voyage
categoria: api
entidade: Voyage AI
agente: api-voyage
thinker_ids: [voyage]
revisado_em: 2026-12-13
versao_observada: docs 2026-12-13 (referência de embeddings e rerank, páginas de modelos e de preços); sondas com chave de teste em 2026-12-13
---

# Voyage AI (acesso por API)

Especificação mantida pelo agente `api-voyage` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: só o que o Thinker usa, isto é, embeddings de texto (`POST /v1/embeddings`) e rerank (`POST /v1/rerank`). Embeddings multimodais, contextualizados (`voyage-context-*`), a Batch API e a hospedagem dos mesmos modelos no MongoDB Atlas ficam de fora.

## Resumo

- Base `https://api.voyageai.com/v1`, `Authorization: Bearer <chave>`.
- Embeddings: parecido com o da OpenAI (`{object:"list", data[{object, embedding, index}], model, usage}`), com três diferenças: `usage` só tem **`total_tokens`** (sem `prompt_tokens`); a dimensão se pede com **`output_dimension`** (não `dimensions`); há `input_type`, `output_dtype` e `truncation`.
- Rerank **não é** no formato Cohere/Jina: o pedido usa **`top_k`** (não `top_n`) e a resposta traz **`data[]`** (não `results[]`), com `document` como string quando `return_documents: true`.
- **Não existe endpoint de listagem**: `GET /v1/models` responde 404. A lista de modelos precisa ser fixa; a própria API devolve os ids aceitos na mensagem do erro 400 de modelo inválido.
- Cobrança por token de entrada; rerank conta `tokens da consulta × nº de documentos + tokens dos documentos`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Referência: embeddings | <https://docs.voyageai.com/reference/embeddings-api> | 2026-12-13 |
| Referência: rerank | <https://docs.voyageai.com/reference/reranker-api> | 2026-12-13 |
| Modelos de embeddings | <https://docs.voyageai.com/docs/embeddings> | 2026-12-13 |
| Modelos de rerank | <https://docs.voyageai.com/docs/reranker> | 2026-12-13 |
| Preços | <https://docs.voyageai.com/docs/pricing> | 2026-12-13 |
| Índice da documentação | <https://docs.voyageai.com/llms.txt> | não lido nesta revisão |
| SDK oficial | <https://github.com/voyage-ai/voyageai-python> | não lido nesta revisão |

Páginas lidas por resumo (WebFetch). As linhas marcadas `sonda 2026-12-13` vêm de chamadas reais feitas com uma chave de teste cedida pelo Principal, com entradas mínimas; a chave nunca foi lida nem impressa. Isso vai além da sonda sem credencial do procedimento e foi autorizado para esta revisão.

## Contrato

### Endpoints e autenticação

| Item | Valor | Fonte |
|---|---|---|
| Base URL | `https://api.voyageai.com` (única documentada) | doc referência (2026-12-13) |
| Auth | `Authorization: Bearer <chave>` | doc; sonda 2026-12-13 |
| Embeddings | `POST /v1/embeddings` | doc; sonda 2026-12-13 |
| Rerank | `POST /v1/rerank` | doc; sonda 2026-12-13 |
| Listagem | **não existe**: `GET /v1/models` → 404 `{"detail":"Not Found"}` | sonda 2026-12-13 |
| Outros (fora do escopo) | `/v1/multimodalembeddings`, `/v1/contextualizedembeddings`, Batch API | doc |

Não há endpoint de chat.

### Modelos

Lista fixa. Ids aceitos hoje pela API, tirados da mensagem do erro 400 (sonda 2026-12-13), com dados da documentação.

Embeddings (serviço `embeddings`):

| Id | Contexto (tokens) | Dimensões (padrão em negrito) | Preço por 1M tokens | Estado |
|---|---|---|---|---|
| `voyage-4-large` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,12 | atual |
| `voyage-4` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,06 | atual |
| `voyage-4-lite` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,02 | atual |
| `voyage-code-4` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,12 | atual |
| `voyage-finance-2` | 32.000 | 1024 | US$ 0,12 | atual |
| `voyage-law-2` | 16.000 | 1024 | US$ 0,12 | atual |
| `voyage-3-large` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,18 | geração anterior |
| `voyage-3.5` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,06 | geração anterior |
| `voyage-3.5-lite` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,02 | geração anterior |
| `voyage-code-3` | 32.000 | **1024**, 256, 512, 2048 | US$ 0,18 | geração anterior |
| `voyage-code-3.5` | não documentado | não documentado | não documentado | aceito pela API, ausente da documentação |
| `voyage-3` | 32.000 | 1024 | US$ 0,06 | geração anterior |
| `voyage-3-lite` | 32.000 | 512 | US$ 0,02 | geração anterior |
| `voyage-multilingual-2` | 32.000 | 1024 | US$ 0,12 | geração anterior |
| `voyage-large-2-instruct` | 16.000 | 1024 | US$ 0,12 | antigo → `voyage-3` |
| `voyage-large-2` | 16.000 | 1536 | US$ 0,12 | antigo → `voyage-3` |
| `voyage-code-2` | não documentado | não documentado | não documentado | aceito pela API, ausente da documentação |
| `voyage-2`, `voyage-02`, `voyage-01`, `voyage-lite-01`, `voyage-lite-01-instruct`, `voyage-lite-02-instruct` | 4.000 | 1024 | US$ 0,10 | deprecados → `voyage-3` / `voyage-3-lite` |

Os modelos da série 4 produzem vetores compatíveis entre si. Os modelos atuais têm cota grátis (200M tokens; 50M em `voyage-finance-2` e `voyage-law-2`).

Rerank (serviço `rerank`):

| Id | Contexto (tokens) | Preço por 1M tokens | Estado |
|---|---|---|---|
| `rerank-3` | 32.000 | US$ 0,05 | atual |
| `rerank-3-lite` | 32.000 | US$ 0,02 | atual |
| `rerank-2.5` | 32.000 | US$ 0,05 | legado |
| `rerank-2.5-lite` | 32.000 | US$ 0,02 | legado |
| `rerank-2` | 16.000 | US$ 0,05 | legado |
| `rerank-2-lite` | 8.000 | US$ 0,02 | legado |
| `rerank-lite-1` | 4.000 | não listado | legado |

`rerank-1` ainda aparece na referência, mas não está na lista que a API devolve.

### Capacidades e parâmetros

- Embeddings: `input` (string ou lista de até 1.000 strings), `model`, `input_type` (`null`, `query` ou `document`; acrescenta um prompt de recuperação), `truncation` (padrão `true`; `false` dá erro quando passa do contexto), `output_dimension` (256, 512, 1024, 2048 nos modelos das séries 4, 3.5, `voyage-3-large` e `voyage-code-3`), `output_dtype` (`float`, `int8`, `uint8`, `binary`, `ubinary`; os binários devolvem 1/8 dos valores), `encoding_format` (`null` = arrays, `base64` = NumPy codificado).
- Limite de tokens por lista: 1M em `voyage-4-lite` e `voyage-3.5-lite`; 320 mil em `voyage-4`, `voyage-3.5` e `voyage-2`; 120 mil em `voyage-4-large`, `voyage-3-large`, `voyage-code-3`, `voyage-finance-2` e `voyage-law-2`.
- Rerank: `query`, `documents` (até 1.000 strings), `model`, `top_k` (nulo = todos), `return_documents` (padrão `false`), `truncation` (padrão `true`). Limites por modelo: consulta de até 8.000 tokens e consulta + documento de até 32.000 em `rerank-2.5*`; total de 600 mil tokens.

### Uso e cobrança

- Embeddings: `usage.total_tokens` é a base da cobrança. Não há `prompt_tokens`.
- Rerank: `usage.total_tokens` = tokens da consulta × número de documentos + soma dos tokens dos documentos (doc reranker). Na sonda, entradas de um caractere devolveram `total_tokens: 0`.
- Batch API: 33% mais barata, fora do escopo.

### Preços

Nas tabelas de [Modelos](#modelos) (doc pricing, 2026-12-13). Não há preço de saída: tudo é por token de entrada.

### Limites e erros

- Corpo de erro: `{"detail": "<mensagem>"}` em 4xx.
- **Argumento desconhecido dá 400**: `dimensions` e `top_n` foram recusados com `Argument '<nome>' is not supported by our API`; `output_dimension: 768` deu 400 com a lista de valores aceitos (sonda 2026-12-13). Nunca repasse campos extras do cliente.
- Vistos na sonda: 401 `{"detail":"Provided API key is invalid."}`; 400 de modelo inválido com a lista dos modelos aceitos (`Model <x> is not supported. Supported models are [...]`); 404 `{"detail":"Not Found"}` em rota inexistente.
- Cabeçalhos de resposta: `x-request-id`, `x-served-by`, `x-api-warning`. Nenhum cabeçalho de limite de taxa veio na resposta 200.
- Limites de RPM e TPM por nível de uso não foram pesquisados nesta revisão.

### Formato na rede

Nenhuma superfície segue um protocolo base; a estrutura completa fica aqui.

#### `POST /v1/embeddings` (nativo Voyage, parecido com OpenAI Embeddings)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{input: string \| string[], model, input_type?: "query"\|"document"\|null, truncation?: bool, output_dimension?: int, output_dtype?: "float"\|"int8"\|"uint8"\|"binary"\|"ubinary", encoding_format?: "base64"\|null}`. Campos fora dessa lista dão 400 (`dimensions` testado) | doc <https://docs.voyageai.com/reference/embeddings-api> (2026-12-13) | sonda 2026-12-13: `{input: [2 textos], model: "voyage-3.5-lite", input_type: "document", output_dimension: 256}` → 200; `input` como string com `voyage-4` → 200, vetor de 1024 |
| Resposta | `{object: "list", data: [{object: "embedding", embedding: number[] \| string, index}], model, usage: {total_tokens}}` | doc | sonda 2026-12-13: chaves da raiz exatamente `data, model, object, usage`; com `encoding_format: "base64"` + `output_dtype: "int8"` + `output_dimension: 256`, `embedding` veio como string de 344 caracteres |
| Uso | `usage.total_tokens` apenas (sem `prompt_tokens`) | doc | sonda 2026-12-13: `{"total_tokens": 3}` para dois textos curtos |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{detail: string}`; cabeçalho `x-request-id` | doc | sonda 2026-12-13: 401 `{"detail":"Provided API key is invalid."}`; 400 `{"detail":"Model nope is not supported. Supported models are [...]"}` |

#### `POST /v1/rerank` (nativo Voyage)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{query, documents: string[], model, top_k?: int, return_documents?: bool, truncation?: bool}` | doc <https://docs.voyageai.com/reference/reranker-api> (2026-12-13) | sonda 2026-12-13: três documentos, `top_k: 2`, `return_documents: true`, `rerank-2.5-lite` → 200 |
| Resposta | `{object: "list", data: [{index, relevance_score, document?: string}], model, usage: {total_tokens}}`, ordenado por `relevance_score` decrescente. `document` só com `return_documents: true` | doc | sonda 2026-12-13: `data` com 2 itens (`top_k` respeitado), `document` como string; sem `return_documents`, itens só com `relevance_score` e `index` |
| Uso | `usage.total_tokens` | doc reranker | sonda 2026-12-13: `17` (consulta curta, três documentos); `0` com entradas de um caractere |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{detail: string}` | doc | sonda 2026-12-13: 400 de modelo inválido lista `rerank-3`, `rerank-3-lite`, `rerank-lite-1`, `rerank-2-lite`, `rerank-2`, `rerank-2.5`, `rerank-2.5-lite` |

## Como o Thinker implementa hoje

O provedor `voyage` ainda **não está cadastrado** em `packages/shared/src/providers.ts`. O que existe é trabalho em andamento, não versionado, na árvore local de 2026-12-13 (as linhas podem mudar):

- Embeddings: `POST {apiRoot}/embeddings` com `{model, input, input_type?, output_dimension?, encoding_format: "base64"?}`; a resposta passa direto ao cliente e o uso é lido por `readOpenAiUsage`, que aceita `total_tokens` quando não há `prompt_tokens` (`packages/backend/src/routing/services/embedding-services.ts:134-147`; `packages/backend/src/routing/services/service-wire.ts:42-62`).
- Rerank: o módulo de rerank só conhece os dialetos `openrouter`, `qwen`, `edenai`, `llamacpp` e `cohere` (`packages/backend/src/routing/rerank/rerank-wire.ts:88`); não há dialeto para a Voyage.
- Preços semeados: `voyage-(3.5|4)-lite` US$ 0,02; `voyage-(3.5|4)` US$ 0,06; `voyage-(4-large|context-4|code-4)` US$ 0,12; demais `voyage-*` US$ 0,18; `rerank-*lite` US$ 0,02; demais `rerank-*` US$ 0,05 (`packages/backend/src/routing/services/service-price-seeds.ts:148-158`).

Pontos no código:

- `packages/backend/src/routing/services/embedding-services.ts`
- `packages/backend/src/routing/services/service-wire.ts`
- `packages/backend/src/routing/services/service-price-seeds.ts`
- `packages/backend/src/routing/rerank/rerank-wire.ts`
- `packages/backend/src/routing/rerank/rerank-proxy.service.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | Rerank da Voyage não cabe no dialeto `cohere`: o pedido usa `top_k` (`top_n` dá 400 `Argument 'top_n' is not supported by our API`, sonda 2026-12-13) e a resposta traz `data[]` com `document` em string, não `results[]`. É preciso um dialeto `voyage` em `rerank-wire.ts` (tradução `top_n → top_k`, leitura de `data[]`, `usage.total_tokens`) | providers | — | aberta |
| G2 | degradação | A regra de preço genérica `^voyage-` (US$ 0,18) erra em `voyage-3` (0,06), `voyage-3-lite` (0,02), `voyage-finance-2`, `voyage-law-2`, `voyage-multilingual-2`, `voyage-large-2*` (0,12) e nos `voyage-2`/`-01`/`-02` (0,10); só `voyage-3-large` e `voyage-code-3` custam 0,18 (`service-price-seeds.ts:148-156`) | providers | — | aberta |
| G3 | oportunidade | A Voyage recusa com 400 qualquer argumento desconhecido (`dimensions`, `top_n`, e por extensão `user`) e qualquer `output_dimension` fora de 256, 512, 1024 e 2048. O corpo montado campo a campo em `embedding-services.ts:134-147` já traduz `dimensions → output_dimension`; manter assim (nunca repassar o corpo do cliente) e devolver erro claro para dimensão inválida | providers | — | aberta |
| G4 | oportunidade | Sem endpoint de listagem: a descoberta precisa da lista fixa de [Modelos](#modelos). O erro 400 de modelo inválido devolve a lista aceita e serve para conferir a lista fixa a cada revisão | providers | — | aberta |
| G5 | oportunidade | `output_dtype` (`int8`, `binary`...) e `truncation` não são repassados; `encoding_format: "base64"` da Voyage é NumPy float32, compatível com o base64 da OpenAI só quando `output_dtype` é `float` | providers | — | aberta |

## Verificações para o mantenedor com chave real

- `encoding_format: "base64"` com `output_dtype: "float"`: confirmar que os bytes são float32 little-endian, como os da OpenAI.
- Um 429: corpo e cabeçalhos (não foram vistos cabeçalhos de limite em respostas 200).
- `voyage-code-3.5` e `voyage-code-2`: dimensão padrão e contexto reais.

## Histórico

- 2026-12-13: dossiê criado com a primeira revisão. Contrato de embeddings e rerank, lista fixa de modelos com preços; sondas com chave de teste (embeddings, rerank, erros, 404 de `/v1/models`). Lacunas G1 a G5 abertas, sem issues (a pedido do Principal).
