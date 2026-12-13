---
id: local-sglang
categoria: local
entidade: SGLang
agente: local-sglang
thinker_ids: [sglang]
revisado_em: 2026-12-13
versao_observada: SGLang v1.0.0 (commit 168f85b3, 2026-11-30; release 2026-12-04)
---

# SGLang (runtime local)

Especificação mantida pelo agente `local-sglang` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- `sglang serve --model-path <modelo>` (ou `python3 -m sglang.launch_server`) sobe na porta **30000** em **`127.0.0.1`**. Para Docker ou outra máquina é preciso `--host 0.0.0.0`.
- Superfícies: OpenAI (Chat Completions, Completions, Responses, Embeddings, transcrição), Anthropic (`/v1/messages` e `count_tokens`), Ollama (`/api/*`), `/v1/rerank`, `/v1/score`, `/v1/classify` e a API nativa (`/generate`, `/encode`). Não há `/rerank`, `/v2/rerank`, `/score`, tradução de áudio, `/v1/audio/speech` nem `/version`.
- Todas as rotas existem para qualquer modelo. A tarefa vem de **`GET /model_info`** (`is_generation`, `architectures`, `has_image_understanding`, `has_audio_understanding`), e o contexto vem de `max_model_len` em `/v1/models`.
- O raciocínio sai em **`reasoning_content`** e só é separado com `--reasoning-parser`.
- Ferramentas usam só `--tool-call-parser`. Sem ele, `auto` **não dá erro**: a chamada volta como texto em `content`.
- `/v1/rerank` devolve um **array puro** com `score`, sem `usage`, `id` ou `model`.
- Erros de Chat Completions são **planos** (`{"object":"error","message",...}`), sem o objeto `error`.
- Entrada + `max_tokens` acima do contexto dá **400**; o vLLM reduz em silêncio.
- Tokens em cache só aparecem no uso com `--enable-cache-report`.
- `--api-key` protege quase tudo, inclusive `/v1/models`, `/model_info` e `/openapi.json`; só `/health`, `/ready` e `/metrics` ficam abertos.
- `v1.0.0` removeu as flags obsoletas da série 0.5, e as rotas administrativas passaram a exigir `--admin-api-key`.
- Pesquisa feita lendo o código da tag `v1.0.0`; nenhum servidor para sondar. O servidor Rust experimental (`SGLANG_RUST_SERVER=1`) não foi analisado.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório e releases | <https://github.com/sgl-project/sglang> | `v1.0.0` (2026-12-04), commit `168f85b3` |
| Documentação | <https://docs.sglang.io/> (`docs.sglang.ai` redireciona para lá) | responde 200 em 2026-12-13; texto lido em `docs/docs/` da tag |
| Código do servidor | <https://github.com/sgl-project/sglang/tree/v1.0.0/python/sglang/srt> | `v1.0.0` |
| Modelos de rerank (`docs/docs/supported-models/rerank_models.mdx`) | <https://docs.sglang.io/docs/supported-models/rerank_models> | `v1.0.0` |
| Docker (`docker/compose.yaml`, `docs/docs/get-started/install.mdx`) | mesmo repositório | `v1.0.0` |

Os caminhos citados abaixo são relativos a `python/sglang/srt/` na tag `v1.0.0`, salvo os que começam com `docs/` ou `docker/`.

## Contrato

### Versões

- Releases recentes: `v0.5.21` (2026-10-02), `v0.5.22` (10-19), `v0.5.23` (11-02), `v1.0.0` (12-04).
- Não há rota `/version`; a versão está no campo `version` de `GET /server_info`.
- `v1.0.0` (notas da release): configuração não suportada passa a falhar na subida ou com 4xx; flags e variáveis obsoletas da 0.5 foram removidas; rotas administrativas exigem `--admin-api-key`.

### APIs

Base: `http://<host>:30000`. Comando mínimo: `sglang serve --model-path Qwen/Qwen3-8B --host 0.0.0.0 --port 30000`.

| Superfície | Caminhos | Observações |
|---|---|---|
| Saúde | `GET /health`, `/health_generate`, `/ready`, `/ping`, `GET /` | ver abaixo |
| Informação | `GET /model_info`, `/server_info`, `/v1/models`, `/v1/models/{id}`, `/v1/loads`, `/metrics` | `/get_model_info` e `/get_server_info` são nomes obsoletos que ainda respondem |
| OpenAI | `/v1/chat/completions`, `/v1/completions`, `/v1/responses` (+ consultar e cancelar), `/v1/embeddings`, `/v1/audio/transcriptions`, `WS /v1/realtime` | |
| Anthropic | `/v1/messages`, `/v1/messages/count_tokens` | |
| Rerank e classificação | `/v1/rerank`, `/v1/score`, `/v1/classify`, `/classify` (nativa) | `/v1/score` não é compatível com o do vLLM |
| Tokenização | `/tokenize`, `/v1/tokenize`, `/detokenize`, `/v1/detokenize` | |
| Decisões | `/v1/decisions`, `/v1/systemone` | |
| Ollama | `/api/chat`, `/api/generate`, `/api/tags`, `/api/show` | `/api/show` traz `num_ctx`; `capabilities` é sempre `["completion"]` |
| Nativa | `/generate`, `/encode`, `/invocations`, `/vertex_generate` | |

- `/health` e `/health_generate`: 503 durante a subida e o desligamento. Por padrão (env `SGLANG_ENABLE_HEALTH_ENDPOINT_GENERATION`, `true`), `/health` também **gera um token** e leva pelo menos 1 s. Com a env em `false`, `/health` responde 200 na hora. `/ready` e `/ping` devolvem 200 ou 503.

Fonte: `entrypoints/http_server.py`, `environ.py:374`.

### Autenticação

- `--api-key` protege todas as rotas normais, só com `Authorization: Bearer`. Isentos: `OPTIONS` e caminhos que começam com `/health`, `/ready` ou `/metrics`. Para validar a chave, usar `/v1/models` ou `/model_info`.
- `--admin-api-key` (env `SGLANG_ADMIN_API_KEY`) protege as rotas administrativas. As que sempre exigem essa chave (carga de LoRA, pesos, profiling) voltam 403 quando ela não está configurada.
- Falha: **401** `{"error":"Unauthorized"}`, em que `error` é **string**.

Fontes: `utils/auth.py`, `utils/auth_levels.json`.

### Informação do servidor

- `GET /model_info`: `model_path`, `served_model_name`, `tokenizer_path`, `is_generation`, `preferred_sampling_params`, `weight_version`, `load_format`, `reasoning_parser`, `tool_call_parser`, `disaggregation_mode`, `has_image_understanding`, `has_audio_understanding`, `model_type`, `architectures` e, quando houver, `embedding`. **Não traz o contexto.** (`http_server.py:856`, `build_model_info_fields`)
- `GET /server_info`: argumentos resolvidos (`context_length` é só a flag e pode ser `null`; `enable_cache_report`, `is_embedding`, `reasoning_parser`, `tool_call_parser`...), com segredos ocultados, mais `launch_command`, `max_total_num_tokens`, `max_req_input_len`, `startup_time`, `internal_states`, `version`, `frontend: "python"`.

### Parâmetros de `/v1/chat/completions`

Fonte: `entrypoints/openai/protocol.py:976-1300`.

| Campo | Observação |
|---|---|
| `model` | não é validado e a resposta repete o valor enviado; `base:adaptador` escolhe um LoRA (o id do adaptador sozinho não) |
| `max_completion_tokens`, `max_tokens` (obsoleto) | o primeiro vence. Entrada + saída acima do contexto: 400 |
| `temperature` (≥ 0), `top_p`, `top_k`, `min_p`, `repetition_penalty`, `presence_penalty`, `frequency_penalty`, `seed`, `stop`, `n` (até 128) | de primeiro nível. Os padrões vêm do `generation_config` do modelo; `--sampling-defaults openai` usa os da OpenAI |
| `min_tokens`, `stop_token_ids`, `stop_regex`, `ignore_eos` | extensões |
| `regex`, `ebnf`, `response_format` | geração restrita |
| `reasoning_effort`, `reasoning`, `thinking`, `separate_reasoning` e `stream_reasoning` (padrão `true`) | ver "Esforço e raciocínio" |
| `chat_template_kwargs` | soma-se a `--default-chat-template-kwargs`; `chat_template` dentro dele é recusado sem `--trust-request-chat-template` |
| `lora_path`, `priority`, `cache_salt`, `session_id`, `parallel_tool_calls` | aceitos |

- **Desconhecidos são ignorados** (modelo pydantic sem `extra` proibido).
- Mídia num modelo só de texto: 400 `Model only supports text input; received unsupported content type '...'`.

### Esforço e raciocínio

- Saída em `message.reasoning_content` e `delta.reasoning_content`, só com `--reasoning-parser <nome>` (`auto` detecta pelo template). Sem a flag, o pensamento fica em `content`.
- `reasoning_effort`: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `ultra`, `max` ou um número de 0.0 a 0.99. Define `chat_template_kwargs.thinking` e `.enable_thinking` como `(esforço != "none")`, salvo valor explícito no pedido.
- Também são aceitos `reasoning: {effort, enabled}` e `thinking: {type: "enabled"|"disabled"|"adaptive", effort}`; `thinking.effort` tem a maior precedência.
- Desligar: `reasoning_effort: "none"`, `chat_template_kwargs: {"enable_thinking": false}` (Qwen3, GLM) ou `{"thinking": false}` (DeepSeek, Kimi).

### Detecção por modelo

| O que | Como |
|---|---|
| Contexto | `max_model_len` em `/v1/models` (`null` nos LoRA: herdar do `parent`) |
| Chat | `is_generation: true` em `/model_info`. Exceção: os Qwen3-Reranker são geradores e também vêm `true`; distinguir pelo nome ou pelo template |
| Embeddings, rerank, recompensa, classificação | `is_generation: false`; distinguir por `architectures` (`*ForSequenceClassification`, `*ForRewardModel`, `*Model`) e pelo campo `embedding`. Não há campo explícito de tarefa |
| Transcrição | `has_audio_understanding` e `architectures` (Whisper etc.); sem campo explícito |
| Visão | `has_image_understanding` |
| Raciocínio e ferramentas | `reasoning_parser` e `tool_call_parser`; `null` = não separa ou não interpreta |

`/openapi.json` não ajuda a detectar: todas as rotas são registradas sempre.

### Modelos e carregamento

- Um modelo base por processo. `--served-model-name` tem como padrão o caminho do modelo.
- Com `--enable-lora`, os adaptadores aparecem em `/v1/models` com `parent` = modelo base e `max_model_len: null`.
- Modelo de embeddings sem arquitetura reconhecida exige `--is-embedding`; sem a flag, `/v1/embeddings` dá 400 `This model does not appear to be an embedding model by default. Please add `--is-embedding` ...`.
- Reranker cross-encoder: com `--is-embedding`. Qwen3-Reranker: **sem** `--is-embedding` e com `--chat-template examples/chat_template/qwen3_reranker.jinja`.

### Rede e Docker

- Padrões: `--host 127.0.0.1`, `--port 30000` (`arg_groups/fields/serving.py:65-66`).
- Docker: `docker run --gpus all --shm-size 32g --ipc=host -p 30000:30000 -v ~/.cache/huggingface:/root/.cache/huggingface lmsysorg/sglang:latest sglang serve --model-path Qwen/Qwen3-8B --host 0.0.0.0 --port 30000` (montado a partir de `install.mdx` e `docker/compose.yaml`). Sem `--host 0.0.0.0`, a porta publicada não responde.
- Prefixo atrás de proxy: `--fastapi-root-path` (não existe `--root-path`). CORS aberto. `DISABLE_OPENAPI_DOC` desliga o OpenAPI.

### Novidades aproveitáveis

- `/v1/messages` e `/v1/responses` nativos.
- `/v1/decisions` e `/v1/systemone` para modelos de decisão.

### Formato na rede

Campos não listados seguem o protocolo base.

#### `POST /v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | extensões de primeiro nível da tabela de parâmetros; desconhecidos ignorados | `entrypoints/openai/protocol.py` | não verificado em produção |
| Resposta | extra `matched_stop` na escolha; `tool_calls` omitido quando nulo. `finish_reason` também pode ser `abort` ou `server_interrupted` | `entrypoints/openai/{protocol,serving_chat}.py` | não verificado em produção |
| Uso | `{prompt_tokens, total_tokens, completion_tokens, reasoning_tokens, completion_tokens_details:{reasoning_tokens}, prompt_tokens_details}`. `prompt_tokens_details: {cached_tokens}` só com `--enable-cache-report`, senão `null` (em pedidos multimodais o objeto vem com `cached_tokens: 0`) | `entrypoints/openai/protocol.py` | não verificado em produção |
| Stream | só linhas `data:`. Com `include_usage` (ou `--stream-response-default-include-usage`), chunk final com `choices: []`; termina em `data: [DONE]`. `continuous_usage_stats` funciona sem `include_usage` | `entrypoints/openai/serving_chat.py` | não verificado em produção |
| Ferramentas | ids `call_<24 hex>` (Kimi K2: `functions.<nome>:<n>`). `required` e nomeado por geração restrita. Sem `tools`: 400 `Tools cannot be empty if tool choice is set to required.`; nome desconhecido: 400 `Tool 'x' not found in tools list.` | `entrypoints/openai/serving_chat.py` | não verificado em produção |
| Ferramentas sem parser | `auto`: **sem erro**; as ferramentas entram no template e a chamada volta como texto em `content`. `required` e nomeado caem numa restrição por JSON schema (não confirmado: lido só em parte) | `entrypoints/openai/serving_chat.py:995-1010,1820-1866` | não verificado em produção |
| Raciocínio | `message.reasoning_content` e `delta.reasoning_content` (a chave vem em todo delta, com `null` quando vazia) | `entrypoints/openai/protocol.py:1414,1481` | não verificado em produção |
| Erro | plano: `{"object":"error","message","type","param":null,"code":<int>}`. Validação: 400. Autenticação: `{"error":"Unauthorized"}`. No meio do stream: `data: {"error":{"object":"error","message",...,"code"}}` e `[DONE]`. Alguns modelos (Kimi K3) usam envelope próprio | `entrypoints/openai/serving_base.py`, `chat_encoding_adapters.py`, `utils/auth.py` | não verificado em produção |
| Contexto estourado | 400, com um destes textos: `The input ({n} tokens) is longer than the model's context length ({N} tokens).`; `Requested token count exceeds the model's maximum context length of {N} tokens. You requested a total of {t} tokens: ...`; `Input length (n tokens) exceeds the maximum allowed length (M tokens). ...`; com `--context-length`, `max_completion_tokens is too large: {m}.This model supports at most {N} completion tokens.` `--allow-auto-truncate` troca o erro por corte | `managers/tokenizer_manager.py:1443-1512`, `managers/utils.py:310-335`, `serving_chat.py:1113-1124` | não verificado em produção |

#### `GET /v1/models`

```json
{"object":"list","data":[{"id":"Qwen/Qwen3-8B","object":"model","created":1765584000,"owned_by":"sglang","root":"Qwen/Qwen3-8B","parent":null,"max_model_len":40960}]}
```

Exemplo montado a partir de `entrypoints/http_server.py:1998` (valores ilustrativos); não verificado em produção. `GET /v1/models/{id}` desconhecido: 404 `{"error":{"message":"The model 'x' does not exist","type":"invalid_request_error","param":"model","code":"model_not_found"}}`.

#### `POST /v1/responses` (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Modelo | validado, ao contrário do chat: desconhecido dá 404 `The model 'x' does not exist` | `entrypoints/openai/serving_responses.py:286-315` | não verificado em produção |
| Estado | respostas guardadas só com `--enable-response-store` | `entrypoints/openai/serving_responses.py:281` | não verificado em produção |
| Esforço | só os níveis em texto, sem número | `entrypoints/openai/protocol.py:925-930` | não verificado em produção |
| Erro | `{"error":{"message","type","param","code"}}` | idem | não verificado em produção |

#### `POST /v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Erro | envelope Anthropic `{"type":"error","error":{...}}` | `entrypoints/anthropic/` | não verificado em produção |
| Demais itens | Pendente: conversão de pedido, uso e stream não foram lidos a fundo | | Pendente |

#### Embeddings, rerank e score

| Rota | Pedido | Resposta | Fonte | Ao vivo |
|---|---|---|---|---|
| `/v1/embeddings` | OpenAI; `encoding_format` `float` ou `base64`; `dimensions` só em modelos Matryoshka | OpenAI, com `model` = caminho do modelo e `usage.completion_tokens: 0` | `entrypoints/openai/serving_embedding.py` | não verificado em produção |
| `/v1/rerank` | `{query, documents, instruct?, top_n?, return_documents}`; `top_n` < 1 dá 400; `return_documents` padrão `true`; `model` ignorado | **array** `[{score, document?, index, meta_info}]` em ordem decrescente; `document` é string; sem `usage` | `entrypoints/openai/protocol.py:1826-1880`, `serving_rerank.py` | não verificado em produção |
| `/v1/score` | `{query, items, label_token_ids, apply_softmax, item_first, model}` | `{scores:[[...]], model, usage, object:"scoring"}` | `entrypoints/openai/protocol.py` | não verificado em produção |

#### `POST /v1/audio/transcriptions`

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | multipart `file`, `model`, `language`, `response_format`, `temperature`, `stream`, `timestamp_granularities[]`; sem `prompt`. Formatos: `json`, `text`, `verbose_json`; outro dá 400 `{"error":{"message":"Only 'json', 'text', and 'verbose_json' formats supported"}}` | `entrypoints/openai/serving_transcription.py` | não verificado em produção |
| Resposta | `{text, usage:{type:"duration", seconds}}` | idem | não verificado em produção |
| Stream | `object: "transcription.chunk"` com `choices:[{delta, finish_reason}]`, diferente dos eventos `transcript.text.delta` da OpenAI | idem | não verificado em produção |

## Como o Thinker implementa hoje

Tipo local `sglang` (`packages/backend/src/common/constants/local-servers.ts`): porta 30000, `THINKER_SGLANG_BASE_URL`.

- **Sonda** (`routing/custom-provider/local-server-probe.ts`, `probeSglang`): `/v1/models` (`max_model_len`), `/model_info` (geração, visão e parsers de ferramenta e de raciocínio) e `/server_info` (versão). `/health` não é usado, porque gera tokens.
- **Pedido**: parâmetros em `routing/routing-core/local-runtime-params.ts` e esforço em `routing/proxy/local-runtime-wire.ts`.

Pontos no código já conferidos:

- `routing/proxy/upstream-error-classifier.ts`: lê o erro plano (usa a raiz quando falta `error`) e reconhece `maximum context length` e `Input length ... exceeds`. **Não** reconhece `is longer than the model's context length` nem `max_completion_tokens is too large` (expressões testadas com esses textos).
- `routing/rerank/rerank-wire.ts` (`normalizeRerankResponse`): já aceita o array puro com `score` e `document` em texto. O uso fica vazio, porque o servidor não o informa ali.
- `routing/proxy/anthropic-messages-adapter.ts`: lê `reasoning_content`.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | Sem tipo local `sglang`: porta 30000, sonda por `/model_info` e `/v1/models`, contexto por `max_model_len` | backend | sem issue | resolvida |
| G2 | degradação | Estouro de contexto com `The input (n tokens) is longer than the model's context length (N tokens).` não é classificado como contexto | backend | sem issue | resolvida |
| G3 | degradação | Entrada + `max_tokens` acima do contexto dá 400; não foi encontrado ajuste do limite de saída ao contexto em `routing/proxy` (busca por texto, a confirmar) | backend | sem issue | aberta |
| G4 | oportunidade | Tarefa, visão, raciocínio e ferramentas não são deduzidos de `/model_info` | backend | sem issue | resolvida |
| G5 | oportunidade | Orientar no painel: `--host 0.0.0.0` (o bind padrão é loopback), `--tool-call-parser`, `--reasoning-parser`, `--enable-cache-report` | frontend | sem issue | aberta |
| G6 | oportunidade | `/v1/messages` e `/v1/responses` nativos não são usados | backend | sem issue | aberta |

## Histórico

- 2026-12-13: criação do dossiê a partir do código da tag `v1.0.0`. Sem sonda: não havia servidor disponível.
- 2026-12-13: tipo local `sglang` implementado; G1, G2 e G4 resolvidas no código, sem servidor real.
