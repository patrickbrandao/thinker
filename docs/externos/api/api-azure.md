---
id: api-azure
categoria: api
entidade: Azure OpenAI e Azure AI Foundry
agente: api-azure
thinker_ids: [azure]
revisado_em: 2026-12-13
versao_observada: docs do Microsoft Foundry lidas em 2026-12-13; OpenAPI v1 Azure/azure-rest-api-specs@a6943a926f; openai-python@v3.68.0; anthropic-sdk-python@v2.20.0; sondas sem credencial em 2026-12-13
---

# Azure OpenAI e Azure AI Foundry (acesso por API)

Especificação mantida pelo agente `api-azure` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: acesso com **chave do recurso** (`api-key`) à API v1 (`/openai/v1`), ao Claude no Foundry (`/anthropic/v1`) e às rotas nativas da Cohere (`/providers/cohere/v2`). Microsoft Entra ID, Agent Service, fine-tuning, Batch, Realtime e vídeo ficam de fora, salvo onde limitam o acesso por chave.

## Resumo

- Base v1: `https://<recurso>.openai.azure.com/openai/v1` ou `https://<recurso>.services.ai.azure.com/openai/v1`. **`api-version` não é necessário.** Chave em `api-key: <chave>` ou `Authorization: Bearer <chave>`.
- **`model` é o nome do deployment**, escolhido pelo cliente, e não o id do modelo.
- `GET /openai/v1/models` lista os modelos disponíveis ao recurso, **não os deployments** (alta confiança, sem confirmação ao vivo). Deployments só por ARM ou pelo endpoint do projeto, ambos com Entra ID. Com chave, o usuário precisa digitar o nome.
- A v1 atende também modelos de outros fornecedores (Grok, DeepSeek, Llama, Mistral, Kimi) em Chat Completions e, para parte deles, em Responses.
- Há modelos **só de Responses** (`gpt-5-pro`, `gpt-5.x-codex`, `o3-pro`...) e modelos GPT-6 que **nunca aceitam ferramentas em Chat Completions**.
- Claude: `https://<recurso>.services.ai.azure.com/anthropic/v1/messages`, com `x-api-key`. Rerank da Cohere: `https://<recurso>.services.ai.azure.com/providers/cohere/v2/rerank`. Não existe rerank em `/openai/v1`.
- Toda resposta de chat pode trazer anotações do filtro de conteúdo, e o primeiro chunk do stream vem com `choices: []`.

## Fontes da verdade

`L` = `https://learn.microsoft.com/en-us/azure/foundry`. Todas lidas em 2026-12-13.

| Fonte | Link | Última versão vista |
|---|---|---|
| Ciclo de versões da API (v1) | <https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle> | atualizada em 2026-06-05 |
| Endpoints dos modelos | <https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/endpoints> | atualizada em 2026-10-19 |
| OpenAPI v1 (GA e preview) | <https://github.com/Azure/azure-rest-api-specs/tree/main/specification/ai/data-plane/OpenAI.v1> | commit a6943a926f (2026-06-01) |
| OpenAPI do projeto (deployments) | <https://github.com/Azure/azure-rest-api-specs/blob/main/specification/ai/data-plane/AIProjects/stable/v1/azure-ai-projects.json> | 2026-12-13 |
| Responses | <https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/responses> | 2026-12-13 |
| Responses com modelos de outros fornecedores | <https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/generate-responses> | 2026-12-13 |
| Modelos de raciocínio | <https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning> e `L/foundry-models/how-to/use-chat-reasoning` | 2026-12-13 |
| Filtro de conteúdo no stream | <https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/content-streaming> | 2026-12-13 |
| Cotas e cabeçalhos | <https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/quota> | 2026-12-13 |
| Claude no Foundry (Microsoft) | <https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-claude> | atualizada em 2026-11-24 |
| Claude no Foundry (Anthropic) | <https://platform.claude.com/docs/en/build-with-claude/claude-in-microsoft-foundry> | 2026-12-13 |
| Catálogo de modelos vendidos pela Azure | <https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure> | 2026-12-13 |
| Migração da Model Inference API | <https://learn.microsoft.com/en-us/azure/foundry/how-to/model-inference-to-openai-migration> | 2026-12-13 |
| Rerank da Cohere (amostra oficial) | <https://github.com/Azure-Samples/azure-sql-db-vector-search> (`Semantic-Reranking/02-rerank.sql`) e <https://github.com/Azure/azureml-examples> (`rerank-cohere-client.ipynb`) | 2026-01-05 e 2026-02-23 |
| Embed da Cohere (README oficial) | <https://github.com/microsoft/agent-framework> (`python/packages/cohere/README.md`) | 2026-12-03 |
| Preços de varejo (API pública) | <https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices> | 2026-12-13 |
| SDKs | <https://github.com/openai/openai-python> (`src/openai/lib/azure.py`), <https://github.com/anthropics/anthropic-sdk-python> (`src/anthropic/lib/foundry.py`) | v3.68.0, v2.20.0 |

**Não há credencial Azure nesta revisão.** As sondas foram feitas sem chave no host regional `https://eastus2.api.cognitive.microsoft.com`. Elas só mostram o envelope de erro e, em parte, se a rota existe: `/openai/v1/*`, `/models/*` e `/v1/rerank` devolvem 404 para rota inexistente, então um 401 ali indica rota existente. Já `/anthropic/*` e `/providers/*` devolvem 401 até para caminhos inventados, e ali o 401 **não prova nada**. Nenhum host de recurso foi sondado.

## Contrato

### Endpoints e autenticação

| Item | Valor | Fonte |
|---|---|---|
| Base v1, host OpenAI | `https://<recurso>.openai.azure.com/openai/v1` | doc api-version-lifecycle, endpoints |
| Base v1, host Foundry | `https://<recurso>.services.ai.azure.com/openai/v1` | doc endpoints |
| Base v1, projeto | `https://<recurso>.services.ai.azure.com/api/projects/<projeto>/openai/v1`; os exemplos usam Entra ID | doc use-chat-reasoning |
| Host `<recurso>.cognitiveservices.azure.com` | É um dos três nomes do mesmo recurso (doc `L/how-to/upgrade-azure-openai`), mas nenhuma página o mostra com `/openai/v1` `(não confirmado)` | doc |
| `api-version` | Opcional na v1 (`v1` é o padrão; `preview` liga recursos em prévia). Obrigatório só nas rotas antigas `/openai/deployments/<deployment>/...` | doc api-version-lifecycle |
| Auth na v1 | `api-key: <chave>` ou `Authorization: Bearer <chave>` | doc endpoints; OpenAPI v1 (dois esquemas de chave) |
| Claude | `https://<recurso>.services.ai.azure.com/anthropic/v1/messages` e `/messages/count_tokens`; `x-api-key: <chave>`. Sem endpoint de projeto. Host `openai.azure.com` `(não confirmado)` | doc Claude no Foundry |
| Cohere | `https://<recurso>.services.ai.azure.com/providers/cohere/v2/rerank` e `/v2/embed`. Cabeçalho da chave não documentado; o SDK da Cohere envia `Authorization: Bearer` | amostras oficiais no GitHub; nenhuma página do learn.microsoft.com |
| Decisões | `POST /openai/v1/decisions` (só `gpt-6-luna`); `POST /providers/microsoft/v1/systemone` (`Microsoft-Decision-1.1`), com `api-key` | doc `L/openai/how-to/decisions`, `L/foundry-models/how-to/use-foundry-models-microsoft-decision` |
| MAI-Thinking-1 | `https://<recurso>.services.ai.azure.com/mai/v1/chat/completions` (fora de `/openai/v1`) | doc do modelo |

Rotas sob `/openai/v1`:

| Rota | Estado | Sonda 2026-12-13 |
|---|---|---|
| `/chat/completions`, `/responses` (e `/{id}`, `/cancel`, `/input_items`), `/embeddings`, `/models`, `/completions` | GA na OpenAPI | 401 nas quatro primeiras; `/completions` não sondada |
| `/images/generations`, `/images/edits`, `/audio/speech`, `/audio/transcriptions`, `/audio/translations` | só na OpenAPI de prévia; a documentação usa `?api-version=preview` | 401 em generations, speech e transcriptions, sem `api-version` |
| `/responses/compact`, `/decisions` | só na documentação | `/decisions` 401 |
| `/rerank` | **não existe** | 404 |

**Model Inference API antiga** (`https://<recurso>.services.ai.azure.com/models/chat/completions?api-version=2024-05-01-preview`): o SDK `azure-ai-inference` foi retirado em 2026-08-26 e o guia de migração manda usar `/openai/v1`. Não achei aviso de retirada da rota REST, que ainda responde 401 (uma rota inventada sob `/models` dá 404). Não construa sobre ela.

### Modelos

- `GET /openai/v1/models` → `{object: "list", data: [{id, object: "model", created, owned_by}]}`. A referência da mesma operação na versão 2024-10-21 diz que ela devolve modelos base e fine-tunes concluídos acessíveis ao recurso. A da v1 diz só "modelos disponíveis". Que não lista deployments é dedução de alta confiança, `não verificado em produção`.
- Deployments:
  - **ARM**: `GET .../Microsoft.CognitiveServices/accounts/{conta}/deployments` → `{name, sku {name, capacity}, properties {model {format, name, version}, provisioningState}}`. Exige Entra ID.
  - **Projeto**: `GET https://<recurso>.services.ai.azure.com/api/projects/<projeto>/deployments?api-version=v1` → `{type: "ModelDeployment", name, modelName, modelVersion, modelPublisher, capabilities, sku}`. A OpenAPI declara só OAuth2 (`https://ai.azure.com/.default`), sem chave.
  - A rota antiga `GET /openai/deployments` não existe mais (sonda 2026-12-13: 404).
- **Outros fornecedores em Chat Completions**: sim, com `model=<deployment>`. Catálogo: Grok, DeepSeek, Llama, Mistral, Kimi, Cohere Command A, gpt-oss, MAI.
- **Outros fornecedores em Responses**: só parte. Citados: `grok-4`, `grok-4-fast-*`, `grok-3`, `grok-3-mini`, `grok-4.7`, `Llama-3.3-70B-Instruct`, `Llama-4-Maverick`, `DeepSeek-V3-0324`, `V3.1`, `V3.2`, `V3.2-Speciale`, `R1-0528`, `gpt-oss-120b`, `MAI-DS-R1`. Os demais devolvem 400 de modelo não suportado. Mistral, Cohere, Kimi e DeepSeek V4 não estão na lista `(não confirmado)`.
- **Só em Responses** (sem Chat Completions): `gpt-5.4-pro`, `gpt-5.3-codex`, `gpt-5.2-codex`, `gpt-5.1-codex-max`, `gpt-5.1-codex`, `gpt-5.1-codex-mini`, `gpt-5-pro`, `gpt-5-codex`, `codex-mini`, `o3-pro`.
- **Cohere vendida pela Azure**: `Cohere-rerank-v5-pro` e `-fast`, `v4.0-pro` e `-fast`, `Embed-V5-Pro` e `-Fast`, `embed-v-4-0`, Command A e A+.
- **Claude**: o nome do deployment é, por padrão, o id do modelo (`claude-opus-5-5`) e não muda depois de criado. Os modelos Mythos só aceitam Entra ID.

### Capacidades e parâmetros

Modelos de raciocínio em Chat Completions (doc reasoning):

- Só `max_completion_tokens`; `max_tokens` é recusado. `temperature`, `top_p`, `presence_penalty`, `frequency_penalty`, `logprobs`, `top_logprobs` e `logit_bias` não são suportados. Para a família GPT-6 a página se contradiz sobre `temperature`, `top_p` e `logprobs`.
- `reasoning_effort`: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` e `max`, conforme o modelo. `max` só em Responses com GPT-5.6 e GPT-6. `gpt-5.1` usa `none` por padrão; `gpt-5-pro` só aceita `high`; `minimal` desliga chamadas paralelas. Grok: `low` a `xhigh`, só em Chat Completions.

Ferramentas com raciocínio em **Chat Completions**:

| Modelos | Regra |
|---|---|
| `gpt-5.6-*` | Só com `reasoning_effort` `none` ou ausente |
| `gpt-6-sol`, `gpt-6-luna`, `gpt-6.1-terra` | Só com `none` **explícito**; ausente falha |
| `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol` | Nunca: use Responses |

Responses: guarda a resposta por 30 dias por padrão; com `store: false`, devolve raciocínio criptografado sem precisar de `include`. `background` exige `store: true`. Não suporta upload com `purpose: user_data` (use `assistants`) nem edição de imagem em vários turnos com stream. Só existe nas regiões listadas na documentação.

Claude no Foundry:

- `anthropic-version: 2023-06-01`. `anthropic-beta` é aceito por recurso; `context-1m-2025-08-07` é recusado acima de 200 mil tokens no Sonnet 4.5 desde 2026-05-01.
- **Sem suporte**: Models API (`/v1/models`), Message Batches, Admin, Managed Agents, ferramenta advisor, `fallbacks` no servidor, perfis de usuário.
- Na hospedagem em Azure (padrão do portal) faltam também execução de código, Agent Skills, chamada programática de ferramentas, Files API e as versões de busca e leitura web mais novas que `web_search_20250305` e `web_fetch_20250910` (400).

### Uso e cobrança

- Chat Completions e Responses usam o `usage` da OpenAI. Cache: `prompt_tokens_details.cached_tokens`; do GPT-5.6 em diante, no Standard pago por uso, também `cache_write_tokens`.
- `service_tier` (`auto`, `default`, `priority`, `flex`) é aceito pelas páginas de prioridade e flex, embora ausente do esquema v1. Flex em modelo sem suporte dá 400, e a falta de capacidade dá 429 sem cair para o Standard.
- Claude é cobrado pelo Azure Marketplace em CCU, convertidas dos preços públicos da Anthropic; deployments antigos seguem por token.
- Não há rota de saldo ou gasto com a chave do recurso.

### Preços

Fonte pública e sem chave: `https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview&$filter=serviceName eq 'Foundry Models'`, paginada em 1.000 itens com `NextPageLink` (sonda 2026-12-13).

- Cobre OpenAI, DeepSeek, Grok, Kimi, Llama, Mistral, Cohere, MAI e FLUX. **Claude não aparece** (0 resultados).
- **Não há campo com o id do modelo**: cada medidor é um texto abreviado por região, como `6-astra ShortCo Inp Std Gl 1M Tokens`. `Gl` é global e `DZ` zona de dados; `PP` é prioridade; `ShortCo` e `LongCo` são a faixa de contexto. As unidades misturam `1K` e `1M`. O filtro diferencia maiúsculas.
- Usar essa API em produção seria uma nova chamada de saída do Thinker e exigiria ADR ([ADR 0003](../../adr/0003-excecao-catalogos-publicos.md)).

Amostra (`eastus2`, global, sonda 2026-12-13):

| Modelo | Preço | Unidade |
|---|---|---|
| GPT-6 Astra (contexto curto) | US$ 10 entrada; 50 saída; 1 leitura de cache; 12,50 escrita de cache | por 1M tokens |
| Rerank v5 Pro / Fast | US$ 0,05 / 0,02 | por 1M tokens |
| Rerank v4 Pro / Fast | US$ 2,50 / 2,00 | por 1.000 buscas |
| Embed v5 Pro / Fast; Embed v4 | US$ 0,12 / 0,08; 0,12 | por 1M tokens de texto |

### Limites e erros

- Cota por deployment, em tokens e pedidos por minuto. Cabeçalhos: `x-ratelimit-limit-*`, `-remaining-*` e `-reset-*`, para `requests` e `tokens`. Os exemplos de `reset` são inteiros sem unidade (`10`, `300`).
- 429 traz `retry-after-ms` (a documentação diz que o SDK também respeita `retry-after`). Falta de capacidade também dá 429 e pode reduzir `x-ratelimit-limit-tokens`.
- Claude: **sem** cabeçalhos `anthropic-ratelimit-*`; correlação por `request-id` e `apim-request-id`.
- Mais de 10 cabeçalhos próprios no pedido → 431.
- Deployment inexistente → 404. O corpo `{"error":{"code":"DeploymentNotFound","message":"The API deployment for this resource does not exist. ..."}}` vem de relatos no fórum da Microsoft (<https://learn.microsoft.com/en-us/answers/questions/1189174/how-do-i-resolve-error-deploymentnotfound-for-azur>, 2023, rota antiga); na v1, `(não confirmado)`.

### Formato na rede

#### `POST /openai/v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

Base: [api-openai, Formato na rede](api-openai.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = nome do deployment. Aceita `stream_options.include_usage`. Campo extra `user_security_context {application_name, end_user_id, end_user_tenant_id, source_ip}`. Parâmetros recusados por modelos de raciocínio: ver "Capacidades e parâmetros" | openapi Azure/azure-rest-api-specs@a6943a926f; doc <https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning> (2026-12-13) | não verificado em produção |
| Resposta | Extra no topo: `prompt_filter_results [{prompt_index, content_filter_results}]`. Extra por choice: `content_filter_results`, com `hate`, `sexual`, `violence`, `self_harm` `{filtered, severity: safe\|low\|medium\|high}` e `jailbreak`, `protected_material_*` `{filtered, detected}`. Filtro fora do ar: `{error: {code: "content_filter_error", message}}` no lugar das categorias | doc <https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/content-streaming> e página clássica de filtro (2026-12-13) | não verificado em produção |
| Uso | Igual à base; `prompt_tokens_details.cache_write_tokens` do GPT-5.6 em diante | doc de prompt caching (2026-12-13) | não verificado em produção |
| Stream | Primeiro chunk `{id: "", object: "", created: 0, model: "", prompt_filter_results: [...], choices: [], usage: null}`. Com filtro assíncrono, chunks de anotação com `id: ""` e `choices[0]` **sem `delta`**, com `content_filter_results` e `content_filter_offsets {check_offset, start_offset, end_offset}`. Saída bloqueada: `finish_reason: "content_filter"`. Termina em `data: [DONE]` | doc content-streaming (2026-12-13) | não verificado em produção |
| Ferramentas | Formato igual. Combinação proibida com raciocínio: "Function tools with reasoning_effort are not supported for \<modelo\> in /v1/chat/completions. ..." | doc reasoning (2026-12-13) | não verificado em produção |
| Raciocínio | `reasoning_effort` no pedido. Alguns modelos de fora da OpenAI (DeepSeek) devolvem `message.reasoning_content`; a documentação manda não reenviá-lo no histórico | doc `L/foundry-models/how-to/use-chat-reasoning` (2026-12-13) | não verificado em produção |
| Erro | `{error: {code, message}}`, com `code` em **string**. A OpenAPI v1 declara `{code, message, param, type, inner_error}` sem o envelope. Prompt bloqueado: 400 com `code: "content_filter"`, `param: "prompt"`, `status: 400`. O detalhe vem em `inner_error` (OpenAPI 2024-10-21) ou `innererror` (relatos), com `code: "ResponsibleAIPolicyViolation"` e `content_filter_results` ou `content_filter_result`: aceite as duas grafias | openapi; doc (2026-12-13); relatos `(não confirmado)` | sonda 2026-12-13: 401 `{"error":{"code":"401","message":"Access denied due to invalid subscription key or wrong API endpoint. ..."}}`, cabeçalho `apim-request-id` |

#### `POST /openai/v1/responses` (diferenças em relação a OpenAI Responses)

Base: [api-openai, Formato na rede](api-openai.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = nome do deployment; `store`, `background` e `context_management` como em "Capacidades e parâmetros" | doc <https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/responses> (2026-12-13) | não verificado em produção |
| Resposta | Extra: `content_filters [{blocked, source_type, content_filter_results, content_filter_offsets, tool_call_id?}]` | doc (2026-12-13) | não verificado em produção |
| Uso | Igual à base | doc (2026-12-13) | não verificado em produção |
| Stream | Igual à base; onde `content_filters` aparece nos eventos não está descrito `(não confirmado)` | doc (2026-12-13) | não verificado em produção |
| Ferramentas | Igual à base; caminho obrigatório para ferramentas nos GPT-6 citados | doc reasoning (2026-12-13) | não verificado em produção |
| Raciocínio | `reasoning.effort` aceita `max` em GPT-5.6 e GPT-6; `encrypted_content` vem por padrão com `store: false` | doc (2026-12-13) | não verificado em produção |
| Erro | Mesmo envelope do Chat Completions; modelo sem Responses: 400 | doc generate-responses (2026-12-13) | sonda 2026-12-13: mesmo 401 |

#### `POST /openai/v1/embeddings` (diferenças em relação a OpenAI Embeddings)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{input, model, encoding_format?, dimensions?, user?}`; `model` = nome do deployment. Se os deployments Embed da Cohere respondem aqui: `(não confirmado)` | openapi; doc `L/openai/how-to/embeddings` (2026-12-13) | não verificado em produção |
| Resposta | Igual à OpenAI | openapi | não verificado em produção |
| Uso | Igual à OpenAI | openapi | não verificado em produção |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Mesmo envelope | — | sonda 2026-12-13: mesmo 401 |

#### `POST /anthropic/v1/messages` e `/count_tokens` (diferenças em relação a Anthropic Messages)

Base: [api-anthropic, Formato na rede](api-anthropic.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = nome do deployment. Chave em `x-api-key`. As fontes divergem sobre `api-key` sozinho: a Microsoft diz 401 (página do model router), a Anthropic diz que serve; o SDK envia os dois. `Authorization: Bearer` é para token do Entra | doc Microsoft e Anthropic (2026-12-13); sdk anthropic-sdk-python@v2.20.0 `src/anthropic/lib/foundry.py` | não verificado em produção |
| Resposta | Igual à base; modelos Fable podem devolver 200 com `stop_reason: "refusal"` | doc (2026-12-13) | não verificado em produção |
| Uso | Igual à base | doc (2026-12-13) | não verificado em produção |
| Stream | Igual à base | doc (2026-12-13) | não verificado em produção |
| Ferramentas | Igual à base; ferramentas de servidor limitadas pela hospedagem | doc (2026-12-13) | não verificado em produção |
| Raciocínio | Igual à base | doc (2026-12-13) | não verificado em produção |
| Erro | Erro do gateway **sem** o `type: "error"` do topo | — | sonda 2026-12-13: 401 `{"error":{"type":"authentication_error","code":"401","message":"..."}}`, cabeçalhos `request-id` e `apim-request-id` com o mesmo valor |

#### `POST /providers/cohere/v2/rerank` e `/v2/embed` (diferenças em relação à Cohere nativa)

Base: [api-cohere, Formato na rede](api-cohere.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Rerank: `{model, query, documents, top_n}`, com `model` = nome do deployment. Embed: corpo v2 da Cohere | sdk Azure-Samples/azure-sql-db-vector-search `Semantic-Reranking/02-rerank.sql` (2026-01-05); microsoft/agent-framework `python/packages/cohere/README.md` (2026-12-03) | não verificado em produção |
| Resposta | Rerank: `{results: [{index, relevance_score}]}`. Embed: formato v2 da Cohere | idem | não verificado em produção |
| Uso | Presumido igual à Cohere (`meta.billed_units`) `(não confirmado)` | — | não verificado em produção |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Sem chave, o envelope é o do gateway Azure, e não o `{id, message}` da Cohere | — | sonda 2026-12-13: 401 `{"error":{"code":"401","message":"..."}}` |

## Como o Thinker implementa hoje

Cada recurso Azure é um **provedor customizado** com `api_kind: 'azure'`, criado pelo cartão "Azure OpenAI / Foundry" (`packages/frontend/src/components/AzureProviderForm.tsx`). Não há provedor `azure` em `packages/shared/src/providers.ts`, porque cada recurso tem endereço e implantações próprios.

- **Implantações**: o usuário digita o nome e o modelo servido, guardado em `models[].base_model` (`packages/backend/src/entities/custom-provider.entity.ts`). O models.dev (`azure`) só sugere nomes de modelo e dá preço e contexto.
- **Escolha da API** (`packages/backend/src/routing/proxy/azure-endpoint.ts`, `buildAzureEndpoint`): Claude em `{recurso}.services.ai.azure.com/anthropic/v1/messages`; modelos da OpenAI em `/openai/v1/responses` quando o cliente fala Responses ou o modelo (ou as ferramentas dele) só funciona lá; o resto em `/openai/v1/chat/completions`.
- **Autenticação**: `api-key` (`x-api-key` no `/anthropic`); `auth_header` troca o cabeçalho. Entra ID não é aceito.
- **Limite de saída**: `max_tokens` vira `max_completion_tokens` conforme o modelo base (`openAiModel`), não o nome da implantação.
- **Rerank**: `azureRerankUrl`, `{foundry}/providers/cohere/v2/rerank`.
- **Embeddings, áudio e imagens**: `{base}/openai/v1/...`, sem `api-version` (`packages/backend/src/routing/services/service-proxy.service.ts`).
- **Passthrough**: `/passthrough/{alias}/openai/v1/...` e `/passthrough/{alias}/anthropic/...` (`packages/backend/src/routing/passthrough/`).
- **Espera no 429**: `retry-after-ms`, `retry-after` e `x-ratelimit-reset-*` (`packages/backend/src/routing/proxy/upstream-retry.ts`).

Nada disto foi testado com um recurso real: falta credencial.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | A listagem usa `/openai/v1/models`, que devolve modelos do recurso e não deployments; um id escolhido ali dá 404 se não houver deployment com esse nome. Sugestão: digitar o nome do deployment e tratar a listagem só como sugestão | providers | sem issue | resolvida (nomes digitados; a listagem é só sugestão) |
| G2 | quebra | Rerank com `api_kind: 'azure'` chama `{base}/v1/rerank` (404 na sonda); o certo é `/providers/cohere/v2/rerank` no host `services.ai.azure.com` (`rerank-proxy.service.ts:558-570`) | providers | sem issue | resolvida (`azureRerankUrl`) |
| G3 | quebra | O tipo `azure` só fala Chat Completions: modelos só de Responses falham, e os GPT-6 que exigem Responses recusam ferramentas. Sugestão: escolher a rota pelo modelo base do deployment | providers | sem issue | resolvida (`buildAzureEndpoint`) |
| G4 | quebra | A troca de `max_tokens` por `max_completion_tokens` depende do nome do modelo; um deployment chamado `producao` sobre GPT-5 recebe `max_tokens` e é recusado. Sugestão: guardar o modelo base de cada deployment | providers | sem issue | resolvida (`base_model`) |
| G5 | degradação | Claude não é alcançável pelo tipo `azure`. O contorno com `api_kind: 'anthropic'` perde a listagem, porque o Foundry não tem Models API | providers | sem issue | resolvida (`/anthropic`) |
| G6 | degradação | Deployment com nome próprio fica sem preço, porque a estimativa procura pelo nome. O modelo base (G4) resolveria; a API de preços de varejo não traz id de modelo | providers | sem issue | resolvida (preço do models.dev pelo `base_model`) |
| G7 | degradação | Nenhum código lê `content_filter` nem `inner_error`/`innererror` no erro 400 do filtro, então o bloqueio não é distinguido de um pedido inválido | providers | sem issue | aberta |
| G8 | degradação | Áudio e imagens vão sem `api-version=preview`, que a documentação usa nessas rotas; se é obrigatório, `(não confirmado)` | providers | sem issue | aberta |
| G9 | oportunidade | Sem suporte a Embed da Cohere em `/providers/cohere/v2/embed`, MAI-Thinking em `/mai/v1`, `/openai/v1/decisions` e `/providers/microsoft/v1/systemone` | providers | sem issue | aberta |

## Verificações para o mantenedor com chave real

- `GET /openai/v1/models` num recurso com um deployment de nome próprio: o nome aparece?
- `https://<recurso>.cognitiveservices.azure.com/openai/v1/models` com chave: 200 ou 404?
- Deployment inexistente na v1: status e corpo, em Chat Completions e em Responses.
- Chat com `stream: true` e `include_usage`: conteúdo do primeiro chunk e posição do `usage`.
- Prompt bloqueado pelo filtro: `innererror` ou `inner_error`, `content_filter_result` ou `content_filter_results`.
- Claude com `api-key` sozinho e com `x-api-key`; e em `<recurso>.openai.azure.com/anthropic`.
- Rerank da Cohere com `api-key` e com `Authorization: Bearer`; presença de `meta.billed_units`.
- Embed da Cohere em `/openai/v1/embeddings`.
- `/openai/v1/audio/speech` e `/images/generations` sem `api-version`.
- 429: `retry-after-ms`, `retry-after` e formato real de `x-ratelimit-reset-*`.

## Histórico

- 2026-12-13: dossiê criado com a primeira revisão, só por documentação, OpenAPI, SDKs e sondas sem credencial. Lacunas G1 a G9 abertas, sem issues (a pedido do Principal).
- 2026-12-13: conexão própria no painel, modelo base por implantação, Claude, Responses e rerank; G1 a G6 resolvidas no código, sem teste ao vivo.
