---
id: local-vllm
categoria: local
entidade: vLLM
agente: local-vllm
thinker_ids: [vllm]
revisado_em: 2026-12-13
versao_observada: vLLM v0.35.0 (commit 4cc0dd4, 2026-12-07; release 2026-12-08)
---

# vLLM (runtime local)

Especificação mantida pelo agente `local-vllm` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- `vllm serve <modelo>` sobe um servidor HTTP na porta **8000**, em **todas as interfaces** (sem `--host`, o bind é `0.0.0.0`). Um modelo base por servidor; adaptadores LoRA aparecem como modelos extras.
- Superfícies: OpenAI (Chat Completions, Completions, Responses, Embeddings, transcrição e tradução de áudio), Anthropic (`/v1/messages` e `count_tokens`), Cohere (`/v2/embed`, `/v2/rerank`), Jina (`/rerank`), além de `/score`, `/classify` e `/pooling`. Não há `/v1/audio/speech` nem rota de imagens.
- `/v1/models` traz o contexto real em `max_model_len`, mas **não diz a tarefa** do modelo. As rotas só são registradas para as tarefas suportadas, então os caminhos de `GET /openapi.json` revelam a tarefa.
- O raciocínio sai em **`reasoning`** (não mais `reasoning_content`) e só é separado com `--reasoning-parser`.
- Ferramentas em `auto` exigem `--enable-auto-tool-choice --tool-call-parser <p>`; sem eles, um pedido com `tools` volta **400**.
- Tokens em cache só aparecem no uso com `--enable-prompt-tokens-details`.
- `--api-key` protege só `/v1`, `/v2`, `/inference` e `/cohere`; `/rerank`, `/score`, `/tokenize`, `/health` e `/version` ficam abertos.
- Cadência: uma versão menor a cada duas semanas, com remoções frequentes.
- Pesquisa feita lendo o código da tag `v0.35.0`; nenhum servidor para sondar. O frontend Rust opcional (`VLLM_USE_RUST_FRONTEND=1`) não foi analisado.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório e releases | <https://github.com/vllm-project/vllm> | `v0.35.0` (2026-12-08), commit `4cc0dd4` |
| Servidor compatível com OpenAI (docs) | <https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server/> | responde 200 em 2026-12-13; texto lido em `docs/` da tag |
| Código do servidor (`vllm/entrypoints/`) | <https://github.com/vllm-project/vllm/tree/v0.35.0/vllm/entrypoints> | `v0.35.0` |
| Guia de segurança (`docs/usage/security.md`) | <https://github.com/vllm-project/vllm/blob/v0.35.0/docs/usage/security.md> | `v0.35.0` |
| Raciocínio (`docs/features/reasoning_outputs.md`) e Docker (`docs/deployment/docker.md`) | mesmo repositório | `v0.35.0` |

Os caminhos citados abaixo são relativos a `vllm/` na tag `v0.35.0`, salvo os que começam com `docs/`.

## Contrato

### Versões

- Releases recentes: `v0.30.0` (2026-09-22), `v0.31.0` (10-05), `v0.32.0` (10-18), `v0.34.0` (11-16), `v0.35.0` (12-08).
- `GET /version` devolve `{"version":"0.35.0"}`. `system_fingerprint` das respostas é `vllm-<versão>-<hash8>`.
- `v0.35.0` (notas da release): `/health_generate`, `/v1/decisions`, `/v1/systemone` e `/generative_scoring` também no frontend Rust; imagens oficiais com Python 3.14; entrypoints antigos `api_server`, `grpc_server` e `run_batch` marcados para remoção em `v0.37.0` (usar `vllm serve`).

### APIs

Base: `http://<host>:8000`. Comando mínimo: `vllm serve Qwen/Qwen3-8B`.

| Superfície | Caminhos | Quando existe |
|---|---|---|
| Sempre | `GET /v1/models`, `GET /health`, `GET /version`, `GET /load`, `GET /metrics`, `GET\|POST /ping`, `/tokenize`, `/detokenize`, `/v1/decisions`, `/v1/systemone` | qualquer modelo |
| Geração | `/v1/chat/completions`, `/v1/chat/completions/batch`, `/v1/completions`, `/v1/responses` (+ `GET /{id}` e `/{id}/cancel`), `/v1/messages`, `/v1/messages/count_tokens`, `/generative_scoring` | tarefa `generate` |
| Cohere Chat | `/cohere/v2/chat` | `generate` e env `VLLM_ENABLE_COHERE_API=1` |
| Áudio | `/v1/audio/transcriptions`, `/v1/audio/translations` | tarefa `transcription` |
| Tempo real | `WS /v1/realtime` | tarefa `realtime` |
| Embeddings | `/v1/embeddings`, `/v2/embed` (Cohere; só `embed`) | tarefa de pooling `embed` ou `token_embed` |
| Rerank e score | `/rerank`, `/v1/rerank`, `/v2/rerank`, `/score`, `/v1/score` | `embed`, `token_embed`, ou `classify` com `num_labels == 1` |
| Classificação | `/classify` | tarefa `classify` |
| Pooling genérico | `/pooling` | qualquer tarefa de pooling |
| Desenvolvimento | `/server_info?config_format=text\|json`, `/sleep`, `/wake_up`, `/reset_prefix_cache` | env `VLLM_SERVER_DEV_MODE=1` |
| Tokenizador | `/tokenizer_info` (inclui o chat template) | `--enable-tokenizer-info-endpoint` |

- `/v1/rerank` e `/v1/score` funcionam e registram no log a recomendação de usar `/rerank` e `/score`. As três rotas de rerank têm o mesmo handler.
- Não existem `/v1/models/{id}`, `/v1/audio/speech` nem rota de imagens. Rota ausente: **404** `{"error":{"message":"Not Found","type":"Not Found","param":null,"code":404}}`.
- `/health`: 200 com corpo vazio; 503 com o motor morto. `/health_generate?timeout_s=20` gera um token e devolve 503 `{"status":"not_ready","reason":...}` se falhar.

Fontes: `entrypoints/launchers/api_server/routers.py`, `entrypoints/generate/api_router.py`, `entrypoints/pooling/factories.py`, `entrypoints/speech_to_text/factories.py`.

### Autenticação

- `--api-key` (aceita várias) ou env `VLLM_API_KEY`; a flag vence. Só `Authorization: Bearer <chave>`; `x-api-key` não é lido, nem em `/v1/messages`.
- A chave protege só caminhos que começam com `/v1`, `/v2`, `/inference` ou `/cohere` (`OPTIONS` isento). `/v1/models` **exige** a chave.
- Ficam abertos: `/health`, `/version`, `/load`, `/metrics`, `/openapi.json`, `/tokenize`, `/detokenize`, `/rerank`, `/score`, `/classify`, `/pooling`, `/invocations`, `/ping`, `/generative_scoring`. Por isso um `GET /health` com sucesso **não** valida a chave: usar `/v1/models`.
- Falha: **401** `{"error":"Unauthorized"}`, em que `error` é **string**.

Fontes: `entrypoints/serve/middleware/authenticate.py`; `docs/usage/security.md`.

### Parâmetros de `/v1/chat/completions`

Fonte: `entrypoints/openai/chat_completion/protocol.py`.

| Campo | Observação |
|---|---|
| `model` | opcional; desconhecido dá 404 |
| `max_completion_tokens`, `max_tokens` (obsoleto) | o primeiro vence. Valor acima do espaço restante é **reduzido**, sem erro |
| `temperature`, `top_p`, `top_k`, `min_p`, `repetition_penalty`, `presence_penalty`, `frequency_penalty`, `seed`, `stop` | de primeiro nível. Os padrões vêm do `generation_config.json` do modelo; `--generation-config vllm` usa os do vLLM |
| `min_tokens`, `stop_token_ids`, `ignore_eos`, `length_penalty`, `bad_words`, `allowed_token_ids` | extensões |
| `reasoning_effort`, `thinking_token_budget`, `include_reasoning` (padrão `true`) | ver "Esforço e raciocínio" |
| `chat_template_kwargs` | repassado ao template; soma-se a `--default-chat-template-kwargs` |
| `response_format` | `text`, `json_object`, `json_schema`, `structural_tag` |
| `structured_outputs` | `json`, `regex`, `choice` etc. Os antigos `guided_*` são ignorados |
| `logprobs`, `top_logprobs` | `top_logprobs` sem `logprobs`: 400 |
| `stream_options` | sem `stream: true`: 400 |
| `priority` | diferente de zero exige agendamento por prioridade no servidor |
| `cache_salt`, `session_id`, `parallel_tool_calls`, `truncate_prompt_tokens` | aceitos |
| `chat_template` | recusado sem `--trust-request-chat-template` |
| `mm_processor_kwargs`, `media_io_kwargs` | recusados sem `--trust-request-mm-kwargs` |

- **Desconhecidos são ignorados** (`extra="allow"`; só um log de debug).
- `messages` vazio: 400. `Content-Type` diferente de `application/json`: 400.

### Esforço e raciocínio

- Saída em `message.reasoning` e `delta.reasoning`, só com `--reasoning-parser <nome>`. Sem a flag, o pensamento fica dentro de `content`, com as marcas do modelo. `reasoning_content` não é mais emitido.
- No histórico do assistente são aceitos `reasoning` e `reasoning_content`.
- `reasoning_effort`: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; outro valor dá 400. Vai ao template e, se o pedido não trouxer `chat_template_kwargs.enable_thinking`, define `enable_thinking = (esforço != "none")`. `--reasoning-effort-map` traduz os níveis.
- Desligar: `reasoning_effort: "none"` ou `chat_template_kwargs: {"enable_thinking": false}`. Um template que não lê a variável ignora os dois.

### Detecção por modelo

| O que | Como |
|---|---|
| Contexto | `max_model_len` em `/v1/models` (`null` nos LoRA: herdar do item cujo `id` é o `parent`) |
| Tarefa | caminhos de `GET /openapi.json`, que não pede chave: `/v1/chat/completions` = chat; `/v1/audio/transcriptions` = transcrição (Whisper e afins não registram chat; alguns multimodais registram os dois); `/v1/embeddings` = embeddings; `/rerank` **sem** `/v1/embeddings` = reranker; `/classify` = classificador. Um modelo de embeddings também expõe `/rerank` (similaridade de cosseno) |
| Sem OpenAPI | `--disable-fastapi-docs` faz `/openapi.json` voltar 404; resta tentar a rota e tratar 404 como "não serve" |
| Raciocínio, ferramentas, visão | não são informados por rota pública. Um pedido com `tools` que volta 400 indica que faltam as flags |

### Modelos e carregamento

- Um modelo base por processo, carregado na subida; não há carga sob demanda. `--served-model-name` aceita vários nomes, e cada um vira um item em `/v1/models`.
- LoRA: itens com `root` = caminho do adaptador, `parent` = modelo base, `max_model_len: null`; são escolhidos pelo `id` em `model`. Carga dinâmica em `/v1/load_lora_adapter` só com `VLLM_ALLOW_RUNTIME_LORA_UPDATING`.
- Rotas de geração recusam modelo desconhecido com 404; as de pooling (embeddings, rerank, score, classify) **não validam** `model`.

### Rede e Docker

- `--host` ausente = todas as interfaces; `--port` 8000; `--uds` troca por socket Unix (`entrypoints/common/cli_args.py`, `entrypoints/launchers/launcher.py`).
- Docker: `docker run --rm --gpus all -v ~/.cache/huggingface:/root/.cache/huggingface -p 8000:8000 --ipc=host vllm/vllm-openai:latest Qwen/Qwen3-8B`. O entrypoint é `vllm serve`.
- `--root-path` define o `root_path` do FastAPI para uso atrás de proxy com prefixo; a checagem da chave desconta esse prefixo.
- CORS fechado por padrão (`--allowed-origins` vazio), sem efeito para o Thinker, que chama do servidor.
- `X-Request-Id` na resposta só com `--enable-request-id-headers`.

### Novidades aproveitáveis

- `/v1/messages` e `/v1/responses` nativos evitam tradução para clientes Anthropic e Codex.
- `/v1/decisions` e `/v1/systemone` servem modelos de decisão.
- `/tokenize` devolve `count` e `max_model_len` sem pedir chave.

### Formato na rede

Campos não listados seguem o protocolo base.

#### `POST /v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | extensões de primeiro nível da tabela de parâmetros; desconhecidos ignorados | `entrypoints/openai/chat_completion/protocol.py` | não verificado em produção |
| Resposta | extras na escolha e na raiz: `stop_reason`, `token_ids`, `prompt_logprobs`, `kv_transfer_params`, `metrics`. `tool_calls` omitido quando vazio | idem | não verificado em produção |
| Uso | `{prompt_tokens, total_tokens, completion_tokens, completion_tokens_details, prompt_tokens_details}`. `completion_tokens_details.reasoning_tokens` só com parser de raciocínio. `prompt_tokens_details: {cached_tokens, created_cache_tokens, multimodal_tokens}` só com `--enable-prompt-tokens-details` | `entrypoints/serve/engine/protocol.py` | não verificado em produção |
| Stream | só linhas `data:`. Primeiro chunk `delta: {role:"assistant", content:""}`; com `include_usage`, chunk final com `choices: []`; termina em `data: [DONE]`, também após erro. `continuous_usage_stats` (exige `include_usage`) põe `usage` em todo chunk. `--enable-force-include-usage` liga os dois. Comentário `: keep-alive` só com `--sse-keep-alive-interval` | `entrypoints/openai/chat_completion/`, `entrypoints/serve/utils/sse_keep_alive.py` | não verificado em produção |
| Ferramentas | ids `chatcmpl-tool-<uuid>` (Kimi K2: `functions.<nome>:<n>`). `tools` sem `tool_choice` = `auto`. `required` e nomeado são aceitos, por geração restrita; `allowed_tools` não. `tool_choice` sem `tools`: 400 ``When using `tool_choice`, `tools` must be set.`` | `renderers/online_renderer.py` | não verificado em produção |
| Ferramentas sem flags | `auto`: 400 `"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set`. Forçadas: 400 `tool_choice="required" requires --tool-call-parser to be set` (ou `tool_choice=function "x" requires ...`). Exceções: tokenizador Mistral e gpt-oss | `renderers/online_renderer.py:285-310` | não verificado em produção |
| Raciocínio | `message.reasoning` (`null` se ausente) e `delta.reasoning` | `docs/features/reasoning_outputs.md`; `protocol.py` | não verificado em produção |
| Erro | `{"error":{"message","type","param","code"}}` com `code` inteiro = status HTTP. Tipos: `BadRequestError`, `NotFoundError`, `UnprocessableEntityError`, `InternalServerError`, `ServiceUnavailableError`, `NotImplementedError`. Validação: **400**, `type: "Bad Request"`. Autenticação: `{"error":"Unauthorized"}`. No stream: `data: {"error":{...}}` e `[DONE]` | `entrypoints/serve/exception_handling/`, `middleware/authenticate.py` | não verificado em produção |
| Modelo desconhecido | 404 `NotFoundError`, ``The model `x` does not exist. Valid aliases: ...`` (mensagem com o complemento em `entrypoints/serve/engine/serving.py`), `param: "model"` | `entrypoints/serve/engine/serving.py` | não verificado em produção |
| Contexto estourado | 400 `This model's maximum context length is {N} tokens. However, your prompt contains {n} input tokens, ...` (`param: "input_tokens"`; variante por caracteres com `param: "input_text"`). Também: `Input length (n) exceeds model's maximum context length (N).` e `The decoder prompt (length n) is longer than the maximum model length of N. ...` | `renderers/params.py:405-420,565-590`, `entrypoints/serve/utils/api_utils.py:234`, `v1/engine/input_processor.py:615-660` | não verificado em produção |

#### `GET /v1/models`

```json
{"object":"list","data":[{"id":"Qwen/Qwen3-8B","object":"model","created":1765584000,"owned_by":"vllm","root":"Qwen/Qwen3-8B","parent":null,"max_model_len":40960,"permission":[{"id":"modelperm-...","object":"model_permission","created":1765584000,"allow_create_engine":false,"allow_sampling":true,"allow_logprobs":true,"allow_search_indices":false,"allow_view":true,"allow_fine_tuning":false,"organization":"*","group":null,"is_blocking":false}]}]}
```

Exemplo montado a partir de `entrypoints/openai/models/serving.py` e `entrypoints/serve/engine/protocol.py` (valores ilustrativos); não verificado em produção. `created` é a hora do pedido.

#### `POST /v1/responses` (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Rotas | criar, consultar (`GET /v1/responses/{id}`) e cancelar. Armazenamento desligado por padrão (env `VLLM_ENABLE_RESPONSES_API_STORE`) | `entrypoints/openai/responses/api_router.py`, `envs.py` | não verificado em produção |
| Stream | SSE com `event:` e `data:` | idem | não verificado em produção |
| Uso | `{input_tokens, input_tokens_details, output_tokens, output_tokens_details, total_tokens}` | `entrypoints/openai/responses/protocol.py` | não verificado em produção |

#### `POST /v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | convertido para Chat Completions. `output_config.effort` aceito. `thinking: {type:"disabled"}` vira o esforço de `--anthropic-disabled-thinking-effort` (`auto` sonda o template) | `entrypoints/anthropic/serving.py` | não verificado em produção |
| Uso | `input_tokens` já sem o cache; `cache_read_input_tokens` e `cache_creation_input_tokens` quando conhecidos | `entrypoints/anthropic/{protocol,serving}.py` | não verificado em produção |
| Erro | `{"type":"error","error":{"type","message"}}` | `entrypoints/anthropic/protocol.py` | não verificado em produção |

#### Embeddings, rerank, score e classify

| Rota | Pedido | Resposta | Fonte | Ao vivo |
|---|---|---|---|---|
| `/v1/embeddings` | OpenAI, mais `encoding_format` `bytes` e `bytes_only`, `dimensions` e `messages` | `{id:"embd-...", object:"list", created, model, data:[{index, object:"embedding", embedding}], usage}`; `usage.prompt_tokens == total_tokens` | `entrypoints/pooling/embed/protocol.py`, `pooling/utils.py` | não verificado em produção |
| `/rerank`, `/v1/rerank`, `/v2/rerank` | `{query, documents, top_n, return_documents, model?, max_tokens_per_doc, max_tokens_per_query, instruction}`; `top_n` 0 = todos; `return_documents` padrão `true` | `{id, model, usage:{prompt_tokens,total_tokens}, results:[{index, document:{text, multi_modal}, relevance_score}]}`, em ordem decrescente; `document` omitido com `return_documents:false` | `entrypoints/pooling/scoring/protocol.py` | não verificado em produção |
| `/score`, `/v1/score` | `queries`+`documents`, `queries`+`items`, `data_1`+`data_2` ou `text_1`+`text_2` | `{id, object:"list", created, model, data:[{index, object:"score", score}], usage}` | idem | não verificado em produção |
| `/classify` | `{input, model?}` ou `messages` | `{id:"classify-...", object:"list", created, model, data:[{index, label, probs, num_classes}], usage}` | `entrypoints/pooling/classify/` | não verificado em produção |

#### Transcrição e tokenização

| Rota | Formato | Fonte | Ao vivo |
|---|---|---|---|
| `/v1/audio/transcriptions` | multipart; `response_format` `json`, `text`, `srt`, `verbose_json`, `vtt`, `diarized_json`. `json` devolve `{text, usage:{type:"duration", seconds}}`; `verbose_json` não traz uso. Opções de stream achatadas: `stream_include_usage`, `stream_continuous_usage_stats` | `entrypoints/speech_to_text/transcription/protocol.py` | não verificado em produção |
| `/tokenize` | `{prompt}` ou `{messages}`; devolve `{count, max_model_len, tokens, token_strs}` | `entrypoints/serve/tokenize/protocol.py` | não verificado em produção |

## Como o Thinker implementa hoje

Tipo local `vllm` (`packages/backend/src/common/constants/local-servers.ts`): porta 8000, `THINKER_VLLM_BASE_URL`.

- **Sonda** (`routing/custom-provider/local-server-probe.ts`, `probeVllm`): `/version`, `/v1/models` (`max_model_len`; um LoRA herda a janela do `parent`) e os caminhos de `/openapi.json` para saber se o modelo serve chat, embeddings, rerank ou transcrição (`output_modalities`); sem essa lista, decide pelo nome.
- **Pedido**: parâmetros em `routing/routing-core/local-runtime-params.ts` e esforço em `routing/proxy/local-runtime-wire.ts`.

Pontos no código já conferidos:

- `routing/proxy/upstream-error-classifier.ts`: reconhece `maximum context length` e `Input length ... exceeds`, mas não `longer than the maximum model length`.
- `routing/rerank/rerank-wire.ts` (`normalizeRerankResponse`): lê `results[].relevance_score` e `document.text`, o formato do vLLM.
- `routing/proxy/anthropic-messages-adapter.ts`: lê `reasoning` quando `reasoning_content` não vem. Os demais caminhos não foram conferidos.
- `routing/decisions/local-decision-profiles.ts`: perfis `vllm-decision2` e `vllm-d3`.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | Sem tipo local `vllm`: porta 8000, sonda por `/version` e `/v1/models`, contexto por `max_model_len` (com herança pelo `parent` nos LoRA) | backend | sem issue | resolvida |
| G2 | oportunidade | Tarefa do modelo (chat, embeddings, rerank, transcrição) não é deduzida de `/openapi.json` | backend | sem issue | resolvida |
| G3 | degradação | Estouro de contexto com o texto `The decoder prompt (length n) is longer than the maximum model length of N` não é classificado como contexto | backend | sem issue | resolvida |
| G4 | oportunidade | Orientar no painel as flags de que dependem ferramentas (400 sem elas), raciocínio separado e tokens em cache | frontend | sem issue | aberta |
| G5 | oportunidade | `/v1/messages` e `/v1/responses` nativos não são usados | backend | sem issue | aberta |

## Histórico

- 2026-12-13: criação do dossiê a partir do código da tag `v0.35.0`. Sem sonda: não havia servidor disponível.
- 2026-12-13: tipo local `vllm` implementado; G1 a G3 resolvidas no código, sem servidor real.
