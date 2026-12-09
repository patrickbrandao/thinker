---
id: local-llamacpp
categoria: local
entidade: llama.cpp (llama-server)
agente: local-llamacpp
thinker_ids: [llamacpp]
revisado_em: 2026-12-09
versao_observada: llama.cpp b13099 (commit 6668410, 2026-12-08; release 2026-12-09)
---

# llama.cpp (llama-server) (runtime local)

Especificação mantida pelo agente `local-llamacpp` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- `llama-server` serve API compatível com OpenAI (`/v1/chat/completions`, `/v1/completions`, `/v1/responses`, `/v1/embeddings`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `WS /v1/realtime`), API compatível com Anthropic (`/v1/messages`, `/v1/messages/count_tokens`) e REST nativa (`/completion`, `/props`, `/slots`, `/health`, `/metrics`, `/tts`, `/v1/systemone`).
- Porta padrão **9931** (bind `127.0.0.1`); imagens Docker oficiais seguem em 8080.
- Novidades desde b12098 com efeito no Thinker: guarda contra DNS rebinding que devolve 403 quando `--cors-origins` não é `*` e o `Host` não é loopback (b12311, G7); níveis de `reasoning_effort` rejeitados pelo template agora voltam 400 e aparecem em `chat_template_caps.reasoning_effort_rejected` (b12431, G8); `tool_choice` nomeado e `allowed_tools` passam a funcionar (b12731; antes o objeto caía em `auto`); conexões keep-alive após stream corrigidas (b12404); URLs de mídia privadas recusadas por padrão (b12340).
- Modo router (sem `-m`) carrega/descarrega sob demanda e lista modelos com `status.value`, `context_length` e `architecture`; modo de modelo único lista um item e ignora o `model` do pedido.
- Cadência: cerca de 29 builds por dia (b12098 em 2026-11-04, b13099 em 2026-12-09). Sem versionamento semântico.
- Lacunas abertas: G2 (#452, reaberta: comando da dica ainda em 8080), G7 (#747), G8 (#746), além das oportunidades G3 a G5. Pesquisa lendo código e README da tag `b13099`; nenhum servidor público para sondar.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| llama.cpp repository and releases | <https://github.com/ggml-org/llama.cpp> | tag `b13099` (publicada 2026-12-09T14:05Z), commit `6668410` (2026-12-08) |
| llama-server README | <https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md> | lido na tag `b13099`; diff contra `b12098` |
| Código do servidor (`tools/server/server-http.cpp`, `server-common.cpp`, `server-task.cpp`, `server-chat.cpp`, `server-context.cpp`, `server-models.cpp`) e `common/chat.cpp`, `common/arg.cpp`, `common/common.h` | mesmo repositório | `b13099` |
| Docker (`docs/docker.md`, `.devops/*.Dockerfile`) | mesmo repositório | `b12098` (sem mudança de porta vista no diff) |
| PRs citados | #30159 (porta), #32098 e #32113 (CORS/Host), #32115 (SSRF), #32332 (esforço rejeitado), #31564 e #33931 (tool_choice nomeado), #30492 (keep-alive), #30244 (timings Anthropic) | mergeados entre 2026-10-09 e 2026-12-07 |

## Contrato

### Versões

- Versão = número do build (`bNNNN`), uma release por build no GitHub. Observado: `b12098` em 2026-11-04, `b13099` em 2026-12-09 (cerca de 1000 builds em 35 dias).
- `GET /props` devolve `build_info` (`b<build>-<hash>`); toda resposta OpenAI traz `system_fingerprint` com o mesmo valor (`server-task.cpp`, `b13099`).
- Mudanças desde o corte (b12098), com o primeiro build que as contém:

| Build | Mudança | Efeito no Thinker |
|---|---|---|
| b12229 | `response_format: {type:"json_schema", json_schema:{name, strict, schema}}` (forma OpenAI) aceito além do `schema` direto (#28697) | Saída estruturada OpenAI passa sem tradução. |
| b12238 | `POST /v1/audio/speech` compatível com OpenAI (só `wav`/`pcm`) (#31763) | Novo, não usado. |
| b12240 | `/v1/responses` converte `text.format.json_schema` (#26145) | Só se G3 for feito. |
| b12311 | Guarda de DNS rebinding: com `--cors-origins` diferente de `*`, conexão em loopback exige `Host` loopback ou de origem permitida; senão 403 `permission_error` (#32098) | G7. |
| b12340 | `--cors-origins` vira `localhost` também com `--ui-mcp-proxy`; `--tools`/MCP num endereço não-loopback exigem `--api-key` ou `--allow-unauthenticated-tools` (#32113); URLs http(s) de mídia para endereços privados recusadas sem `--media-allow-private-urls` (#32115) | G7; imagens por URL local falham (o Thinker manda data URLs, sem efeito típico). |
| b12404 | Conexão HTTP reutilizável após resposta em stream (#30492) | Antes disso, keep-alive após SSE podia falhar `(não confirmado: sintoma no cliente)`. |
| b12415 | `/v1/messages` deixa de descartar `output_config.effort` (#32321) | Só se G3. |
| b12431 | Nível de `reasoning_effort` que o template rejeita volta **400** (antes 500) e é listado em `chat_template_caps.reasoning_effort_rejected` (#32332) | G8. |
| b12624 | `reasoning_effort: none` repassado ao template quando suportado (#32763) | Reforça o `thinking` desligado virar `none`. |
| b12637 | `GET /models/sse` também em modo de modelo único, antes do carregamento (#32398) | G5. |
| b12731 | `tool_choice` nomeado (`{type:"function",function:{name}}`) e `allowed_tools` implementados; nome precisa casar com exatamente uma ferramenta, senão 400; força `parallel_tool_calls=false` (#31564) | Antes o objeto virava `auto` silenciosamente. |
| b12855 | `timings` também nas respostas de `/v1/messages` (#30244) | Campo extra, inofensivo. |
| b12903 | `repetition_penalty` como alias de `repeat_penalty` (#33439) | — |
| b13040 | `/v1/messages` converte `tool_choice {type:"tool",name}` em escolha nomeada (#33931) | Só se G3. |
| b13084 | Progresso de download notificado a clientes do router (#33835) | G5. |

- Sem quebras de API para Chat Completions desde o corte.

### APIs

Base: `http://<host>:9931` (nativo) ou `:8080` (Docker). Prefixo opcional `--api-prefix`.

| Superfície | Caminhos | Observações |
|---|---|---|
| Saúde | `GET /health` (também `/v1/health`) | Público. 503 `Loading model` enquanto carrega; 200 `{"status":"ok"}` pronto. |
| OpenAI-compat | `GET /v1/models`, `POST /v1/chat/completions`, `/v1/completions`, `/v1/embeddings`, `/v1/responses`, `/v1/responses/input_tokens`, `/v1/chat/completions/input_tokens`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `WS /v1/realtime` | README `b13099`; sem garantia de compatibilidade total com a OpenAI. |
| Anthropic-compat | `POST /v1/messages`, `POST /v1/messages/count_tokens` | Convertido internamente para Chat Completions (`server-chat.cpp`). |
| Nativa | `/completion`, `/tokenize`, `/detokenize`, `/apply-template`, `/embedding`, `/reranking` (= `/rerank`, `/v1/rerank`, `/v1/reranking`; formato em `### Formato na rede`), `/infill`, `/tts`, `/props`, `/slots`, `/metrics`, `/lora-adapters` | `/props` só leitura sem `--props`. |
| Decisões | `POST /v1/systemone` | Modelos de decisão (clef, cloudflare-clef-omni, lfm3-d1 etc.); refatoração interna (#33305, b12921) sem mudança de contrato no README. |
| Router | `GET /models`, `POST /models/load`, `POST /models/unload`, `GET /models/sse`, `DELETE /models` | `GET /models` = `GET /v1/models`. `/models/sse` também em modo único desde b12637. |
| `/tools` | API interna do Llama Chat (novo nome da Web UI); não usar. | Só com `--tools`/`--agent`. |

Parâmetros de `/v1/chat/completions` relevantes: `response_format` (`json_object`, `json_schema` nas duas formas), `chat_template_kwargs`, `reasoning_effort` (`none` desliga; níveis em `reasoning_effort_rejected` dão 400), `reasoning_format`, `reasoning_control`, `parallel_tool_calls`, `tool_choice` (`auto`, `none`, `required`, nomeado, `allowed_tools`), `stream_options.include_usage` (padrão false), `timings_per_token`, `return_progress`, `cache_prompt`, `repeat_penalty`/`repetition_penalty`. Conteúdo multimodal `image_url`, `input_audio`, `input_video`; URL http(s) privada exige `--media-allow-private-urls`; arquivo local exige `--media-path` e `file://`. `grammar` com `ignore_eos` volta 400 (b12489, #32377).

### Modelos e carregamento

- Modo de modelo único (`-m`/`-hf`): `GET /v1/models` devolve 1 item; `id` = primeiro `--alias` ou nome do arquivo. Campos: `owned_by: "llamacpp"`, `architecture.input_modalities`/`output_modalities`, `meta` (`n_ctx_train`, `n_params`, `size`...), `null` durante o carregamento. O campo `model` do pedido é ignorado e a resposta ecoa o nome do servidor (`server_get_model_name`, `server-common.cpp`; `oaicompat_model = meta->model_name`, `server-context.cpp`, `b13099`).
- `GET /props`: `default_generation_settings.n_ctx`, `total_slots`, `model_path`, `chat_template`, `chat_template_caps` (inclui `reasoning_effort_levels`, do menor ao maior, e `reasoning_effort_rejected`), `modalities`, `voices`, `build_info`, `is_sleeping`. Em router, `/props?model=<id>`.
- Modo router: lista todos os modelos conhecidos (`LLAMA_CACHE`, `--models-dir`, `--models-preset`) com `id`, `aliases`, `tags`, `status{value,args,preset,exit_code,failed}`, `architecture`, `source`, `can_remove`, `context_length`, `memory`. `status.value`: `downloading`, `incomplete`, `downloaded`, `unloaded`, `loading`, `loaded`, `sleeping`.
- Roteamento por `model` (POST) ou `?model=` (GET). Autoload ligado (`--no-models-autoload`; `?autoload=`). `--models-max` (padrão 4) com LRU; `--models-memory-margin`.
- Sleep ocioso: `--sleep-idle-seconds` (padrão -1). Desde b12340 (#32133) o servidor fica acordado enquanto uma requisição usa o estado.
- Parâmetros de carga: `-c/--ctx-size`, `-np/--parallel`, `-kvu`, `--cache-ram` (8192 MiB), `--context-shift` (desligado), `-a/--alias`, `--mmproj`; novos: tipo de KV `f8_e4m3`, `--shard`/`--ple`. Contexto não muda por requisição.

### Capacidades por família de modelo

- Template: `--jinja` ligado por padrão; sem template compatível, ChatML. Novos modelos desde o corte: qwen4, MiniCPM5 MoE, Apertus v1.5, clef-omni e vários TTS/ASR (`(não confirmado: lista completa)`).
- Tool calling: com `--jinja`; `parallel_tool_calls` depende do template; `tool_choice` nomeado restringe a gramática à ferramenta escolhida e desliga chamadas paralelas (b12731).
- Raciocínio: `--reasoning-format` padrão `deepseek` no código (`common.h`; README diz `auto`) → `message.reasoning_content`; `none` deixa no `content`; `deepseek-legacy` mantém `<think>`. `-rea on|off|auto`, `--reasoning-effort`, `--reasoning-budget`, `--reasoning-preserve` (padrão ligado: o template recebe `preserve_reasoning=true` e mantém o raciocínio de todo o histórico quando suporta). O servidor lê `reasoning_content` em mensagens `assistant` de entrada (`common/chat.cpp`).
- Visão e áudio: `--mmproj`; `/props.modalities`, `architecture.input_modalities`.
- Saída estruturada: `response_format` com `json_schema` (gramática GBNF); `--json-schema` também é passado ao parser de chat (b12853).

### Rede e Docker

- Bind `127.0.0.1` (`--host`), porta 9931 (`--port`, `LLAMA_ARG_PORT`). Container Docker precisa de `--host 0.0.0.0` no host.
- Imagens `ghcr.io/ggml-org/llama.cpp:server*` com `LLAMA_ARG_PORT=8080`.
- Autenticação: `--api-key` / `--api-key-file`; `Authorization: Bearer` ou `X-Api-Key`. `/health` público. 401 `authentication_error`.
- CORS e Host (b12311+): `--cors-origins` padrão `*`; com `--tools`, `--agent`, MCP ou `--ui-mcp-proxy` vira `localhost` (= só mesma origem). Quando não é `*`, toda conexão recebida num endereço loopback precisa de `Host` `localhost`/`0.0.0.0`/`::`/127.x/`::1` ou do host de uma origem listada; caso contrário 403 `{"error":{"code":403,"message":"Cross-origin request not allowed (see --cors-origins)","type":"permission_error"}}` (`server-http.cpp`). Pedidos sem `Origin` e sem `Sec-Fetch-Site` cross-site passam. Um cliente em Docker que use `Host: host.docker.internal` pode cair nisso (G7).
- Segurança: `--tools`/MCP em endereço não-loopback sem `--api-key` são recusados salvo `--allow-unauthenticated-tools` (b12340).
- SSE keep-alive: comentário `:` a cada `--sse-ping-interval` s (padrão 30).

### Novidades aproveitáveis

- `/v1/messages` e `/v1/responses` nativos, agora com `tool_choice` nomeado, `output_config.effort` e `json_schema` (G3).
- `chat_template_caps.reasoning_effort_levels`/`reasoning_effort_rejected` para limitar o esforço (G8) e marcar raciocínio (G4).
- `tool_choice` nomeado em Chat Completions: tradução Anthropic `{type:"tool"}` → OpenAI agora respeitada.
- Router e `/models/sse` (progresso de download e carga) para a UI (G5).

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede) (canônico em `api-openai`). O Thinker só usa `POST /v1/chat/completions` neste runtime. Nenhum servidor público para sondar; nenhuma captura em `docs/externos/capturas/local-llamacpp/`.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` ignorado no modo de modelo único (roteia em router). Extras aceitos: `chat_template_kwargs`, `reasoning_format`, `reasoning_control`, `cache_prompt`, `timings_per_token`, `return_progress`, amostradores nativos (`top_k`, `min_p`, `repeat_penalty`...). Mensagem `assistant` aceita `reasoning_content`. Partes `image_url`, `input_audio`, `input_video`. | sdk ggml-org/llama.cpp@b13099 `common/chat.cpp`, `tools/server/server-schema.cpp` | não verificado em produção |
| Resposta | `{id:"chatcmpl-<32 alfanum>", object:"chat.completion", created, model:<nome do servidor>, system_fingerprint:"b<build>-<hash>", choices:[{index, finish_reason, message:{role, content, reasoning_content?, tool_calls?}}], usage, timings}`. `finish_reason`: `stop`, `tool_calls`, `length`. `timings` é extra. | sdk llama.cpp@b13099 `tools/server/server-task.cpp` (`to_json_oaicompat_chat`) | não verificado em produção |
| Uso | `{prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details:{cached_tokens}}`; `prompt_tokens` inclui os cacheados. Sem `reasoning_tokens` (raciocínio conta em `completion_tokens`). No stream, só com `stream_options.include_usage: true` (padrão false), num chunk final com `choices: []`. | sdk llama.cpp@b13099 `server-task.cpp` (`usage_json_oaicompat`), `server-task.h` | não verificado em produção |
| Stream | SSE só `data:`; `chat.completion.chunk` com `delta.reasoning_content` e `delta.content`; chunk com `finish_reason` e `delta:{}`; chunk de uso (opcional); `timings` no último chunk; terminador `data: [DONE]`. Keep-alive: linha de comentário `:` a cada 30 s. | sdk llama.cpp@b13099 `server-context.cpp` (handler de stream), `server-chat.cpp` | não verificado em produção |
| Ferramentas | Definição OpenAI `function`. `tool_choice`: `auto`, `none`, `required`, `{type:"function",function:{name}}`, `{type:"allowed_tools",allowed_tools:{mode,tools}}` (b12731+). Id da chamada: 32 caracteres alfanuméricos **sem prefixo `call_`**, gerado pelo servidor quando o template não traz id. Paralelas: cada chamada no stream tem `index` próprio; `id`+`type` só no primeiro delta dela; `function.name`/`arguments` em deltas; uma chamada por chunk. `parallel_tool_calls` depende do template; nomeado força false. Resultados: `role:"tool"` com `tool_call_id`. | sdk llama.cpp@b13099 `server-common.cpp` (`gen_tool_call_id`), `server-chat.cpp` (`server_chat_msg_diff_to_json_oaicompat`), `common/chat.cpp` | não verificado em produção |
| Raciocínio | `message.reasoning_content` / `delta.reasoning_content` (com `reasoning_format` padrão). Sem assinatura. Com `--reasoning-preserve` (padrão), devolver `reasoning_content` nas mensagens `assistant` mantém o raciocínio no prompt dos templates que suportam. | sdk llama.cpp@b13099 `common/chat.cpp`, `common/arg.cpp` | não verificado em produção |
| Erro | `{"error":{code, message, type}}`; tipos: `invalid_request_error` 400, `authentication_error` 401, `permission_error` 403, `not_found_error` 404, `server_error` 500, `not_supported_error` 501, `unavailable_error` 503, `exceed_context_size_error` 400 (com `n_prompt_tokens`, `n_ctx`). Erro após HTTP 200 no stream: `data: {"error":{...}}` e o stream fecha sem `[DONE]`. | sdk llama.cpp@b13099 `server-common.cpp` (`format_error_response`), `server-task.cpp`, `server-context.cpp` | não verificado em produção |

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

Não usado pelo Thinker hoje (G3); registrado para quando for. Resposta com `id` `chatcmpl-...`, `thinking` com `signature: ""`, `tool_use.id` sem prefixo `toolu_`, `usage {input_tokens (sem cache), cache_read_input_tokens, output_tokens}`, `timings` extra; erro no stream como `event: error`. Fonte: sdk llama.cpp@b13099 `server-task.cpp`, `server-chat.cpp`. Ao vivo: não verificado em produção.

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

Não usado pelo Thinker hoje (G3). Ids `resp_`, `rs_`, `msg_` + 32 alfanuméricos; chamadas `fc_<id>` com `call_id: "call_<id>"`; `usage.input_tokens_details.cached_tokens`. Fonte: sdk llama.cpp@b13099 `server-task.cpp`. Ao vivo: não verificado em produção.

#### POST /v1/rerank (rerank nativo, estilo Jina/TEI)

Não segue nenhum protocolo base (o README avisa que não é compatível com a OpenAI e "pode mudar"); estrutura completa aqui. Relevante para a rota `/v1/rerank` do Thinker (#768). Lido em ggml-org/llama.cpp@b13099 (commit `6668410`, 2026-12-08). Sem streaming.

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Caminhos | `POST /rerank`, `/reranking`, `/v1/rerank`, `/v1/reranking`, todos no mesmo handler (mais `--api-prefix`, se houver). Em modo router, o pedido é repassado à instância do modelo indicado em `model` (como chat/embeddings). | sdk llama.cpp@b13099 `tools/server/server.cpp` (rotas, `post_rerank = models_routes->proxy_post`) | não verificado em produção |
| Flags do servidor | `--rerank`/`--reranking` (env `LLAMA_ARG_RERANKING`), que equivale a `--embedding --pooling rank`; exige um modelo reranker (cabeça de classificação, ex. bge-reranker-v2-m3, Qwen3-VL-Reranker). Padrão: desligado. Um servidor de chat comum não responde rerank. Encoder bidirecional precisa caber em `--ubatch-size`. | sdk llama.cpp@b13099 `common/arg.cpp`; doc `tools/server/README.md`@b13099 | não verificado em produção |
| Pedido | `{query, documents, top_n?, model?}` (formato Jina) ou `{query, texts, return_text?}` (formato TEI; escolhido quando o corpo tem `texts`). `query` e cada documento: string ou objeto `{text?: str\|[str], image?: url\|data-uri\|base64\|[urls]}` (imagem só com `--mmproj` e modelo com template de rerank; `video`/`fps`/`max_frames` dão 400). Objeto `{text}` estilo Cohere é aceito. `top_n` padrão = todos; `< 0` dá 400; `0` devolve `results: []`. `return_documents` (Cohere) e `return_text` no formato Jina são **ignorados**. `model` não muda nada no modo de modelo único. | sdk llama.cpp@b13099 `server-context.cpp` (`handle_rerank_impl`) | não verificado em produção |
| Resposta | Jina: `{model, object:"list", usage, results:[{index, relevance_score}]}`. Sem `id`, sem `document`/`text`, sem `meta`. `model` ecoa o `model` do pedido ou, se ausente, o nome do servidor. `results` ordenado por score decrescente e cortado em `top_n`; `index` é a posição em `documents`. `relevance_score` é o valor bruto da cabeça de rank (logit, float sem normalização: pode ser negativo ou > 1). TEI: **array puro** `[{index, score, text?}]` (`text` só com `return_text:true`), sem `usage` nem `model`. | sdk llama.cpp@b13099 `server-common.cpp` (`format_response_rerank`), `server-task.cpp` (`server_task_result_rerank`), `server-context.cpp` (`send_rerank`) | não verificado em produção |
| Uso | Só no formato Jina: `usage:{prompt_tokens, total_tokens}`, ambos = soma dos tokens avaliados de todos os pares query+documento. Sem `completion_tokens`. | sdk llama.cpp@b13099 `server-common.cpp` (`format_response_rerank`) | não verificado em produção |
| Stream | n/a | sdk llama.cpp@b13099 `server-context.cpp` | não verificado em produção |
| Ferramentas | n/a | n/a | n/a |
| Raciocínio | n/a | n/a | n/a |
| Erro | Envelope comum `{"error":{code, message, type}}`. Servidor sem `--reranking`: **501** `not_supported_error`, mensagem `This server does not support reranking. Start it with \`--reranking\``. Sem `query`: 400 `"query" must be provided`; `documents`/`texts` ausente ou vazio: 400 `"documents" must be a non-empty array of strings or objects`; JSON inválido: 400. Entrada maior que `--ubatch-size` (reranker não causal): 500 `server_error` `input (N tokens) is too large to process...`. | sdk llama.cpp@b13099 `server-context.cpp`, `server-common.cpp` (`format_error_response`), `server.cpp` (`ex_wrapper`) | não verificado em produção |

## Como o Thinker implementa hoje

- Tipos de servidor local: `LOCAL_SERVER_TYPES = ['ollama','lmstudio','llamacpp']` em `packages/backend/src/common/constants/local-servers.ts`. Para `llamacpp`: porta padrão 9931 (`local-servers.ts:11-12`), env `THINKER_LLAMACPP_BASE_URL` (`:20`), defaults do formulário com saúde `/health` e listagem `/v1/models` (`:174-176`, `:203`). `getLocalServerBaseUrl` em `:94`, `buildLocalServerHeaders` (só `Authorization: Bearer` quando há chave) em `:118`.
- Chat: `localServerEndpoint('llamacpp')` com formato `openai`, caminho `/v1/chat/completions`, `streamUsageReporting: 'openai_stream_options'` (manda `stream_options.include_usage`) e `nativeReasoningEffort: true` (`packages/backend/src/routing/proxy/provider-endpoints.ts:126`, `:145-154`, `:724`, `:809`, `:1070-1071`).
- `reasoning_effort` do cliente repassado sem checar níveis; `thinking` desligado vira `none` (`packages/backend/src/routing/proxy/provider-client-converters.ts:449-453`, `:508-515`, `:539-546`). Ver G8.
- Contexto ao vivo: `packages/backend/src/model-discovery/live-context.ts` lê `GET /props` → `default_generation_settings.n_ctx` (só isso; `:9`, `:184-186`).
- Descoberta (tile legado): `GET <base>/v1/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1691-1692`).
- Sonda de conexão (`packages/backend/src/routing/custom-provider/local-server-probe.ts:320-353`): `/health` opcional, `/v1/models` obrigatório, filtra embeddings e `status.value` `downloading`/`incomplete`; `/props` só com 1 modelo; contexto `n_ctx` → `context_length` → `meta.n_ctx_train`; visão por `modalities.vision` ou `architecture.input_modalities`; `tools` e `reasoning` fixos em `false` (`:346`, `:350`); versão = `build_info`. Dica: `llama-server -m <model.gguf> --port ${port}` (`:45`). Não trata o 403 de Host/CORS (G7).
- Dica no frontend: `LOCAL_SERVER_HINTS.llamacpp` com `defaultPort: 9931`, mas `setupCommand` e `dockerBindCommand` com `--port 8080` (`packages/shared/src/providers.ts:662-677`). Ver G2.
- Registro: `id: 'llamacpp'`, aliases `llama.cpp`, `llama-cpp` (`packages/shared/src/providers.ts:391`).
- Decisões: `llamacpp` usa o perfil local de decisão (`packages/backend/src/routing/decisions/local-decision-profiles.ts:329`).
- Egress: `LOCAL_PROVIDERS` (`packages/backend/src/proxy-servers/proxy-egress.service.ts:33`); `model-capabilities.ts:25`.

Pontos no código:

- `packages/backend/src/common/constants/local-servers.ts`
- `packages/shared/src/providers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/live-context.ts`
- `packages/backend/src/routing/custom-provider/local-server-probe.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`

Arquivos que citam `llamacpp`:

- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/proxy-servers/proxy-egress.service.ts`
- `packages/backend/src/routing/custom-provider/custom-provider.service.ts`
- `packages/backend/src/routing/dto/custom-provider.dto.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/decisions/decision-proxy.service.ts`
- `packages/backend/src/console/topology.service.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/main.ts`
- `packages/frontend/src/components/LocalServerForm.tsx`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/api/routing.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/shared/src/custom-provider-alias.ts`
- `packages/cli/src/index.ts`, `packages/cli/src/commands/manage.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Modo router: contexto em `context_length`, `status.value` e `architecture.input_modalities`. | `providers` | [#451](https://github.com/patrickbrandao/thinker/issues/451) | resolvida (context_length do router e modelos downloading/incomplete ocultos) |
| G2 | degradação | Porta padrão 9931 (Docker 8080). Constantes e `defaultPort` já estão em 9931, mas `LOCAL_SERVER_HINTS.llamacpp.setupCommand` e `dockerBindCommand` ainda mandam `--port 8080` (`packages/shared/src/providers.ts:664`, `:669`): quem segue a dica sobe na 8080 com o formulário em 9931. Sugestão: `--port 9931` ou omitir `--port`. | `frontend-dev` | [#452](https://github.com/patrickbrandao/thinker/issues/452) | aberta (reaberta 2026-12-09; constantes resolvidas no #462) |
| G3 | oportunidade | `llama-server` fala `/v1/messages` e `/v1/responses` nativamente (agora com `tool_choice` nomeado, `output_config.effort`, `json_schema`); o Thinker só usa Chat Completions e traduz. Sem issue (tradução atual funciona). | `providers` | — | aberta |
| G4 | oportunidade | Sonda com `tools: false` e `reasoning: false` fixos (`local-server-probe.ts:346`, `:350`). `/props.chat_template_caps` (com `reasoning_effort_levels`) permitiria derivar. Parcial: `reasoning_effort` repassado e `n_ctx` ao vivo. Sem issue. | `providers` | — | aberta |
| G5 | oportunidade | Router: `status.value`, `POST /models/load`/`unload`, `/models/sse` (progresso de download e carga, inclusive em modo único desde b12637) e `--sleep-idle-seconds` para mostrar e controlar o carregamento na UI. Sem issue. | `frontend-dev` | — | aberta |
| G6 | oportunidade | Servidor aceita `Authorization: Bearer` e `X-Api-Key`; Bearer basta. | `backend-dev` | — | descartada (Bearer cobre o caso) |
| G7 | degradação | Desde b12311, com `--cors-origins` diferente de `*` (automático com `--tools`, `--agent`, MCP ou `--ui-mcp-proxy`), conexão em loopback com `Host` não-loopback (ex.: `host.docker.internal:9931`) leva 403 `permission_error` "Cross-origin request not allowed". A sonda (`local-server-probe.ts:322-323`) e a dica (`providers.ts:662-677`) não reconhecem o caso. Sugestão: mapear o 403 para a dica `--cors-origins http://host.docker.internal:<porta>`. | `backend-dev` | [#747](https://github.com/patrickbrandao/thinker/issues/747) | aberta |
| G8 | degradação | Desde b12431, `reasoning_effort` num nível que o template rejeita volta 400 (listado em `chat_template_caps.reasoning_effort_rejected`). O Thinker repassa o esforço do cliente sem checar (`provider-client-converters.ts:508-515`). Sugestão: ler os níveis em `live-context.ts` junto com `n_ctx` e ajustar ao nível suportado mais próximo. | `providers` | [#746](https://github.com/patrickbrandao/thinker/issues/746) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (tag `b12098`). Abertas G1 (#451) e G2 (#452); G3 a G5 oportunidades; G6 descartada.
- 2026-12-09: revisão periódica (tag `b13099`, diff do README e de `tools/server` desde `b12098`). Contrato atualizado (tabela de mudanças por build, CORS/Host, `reasoning_effort_rejected`, `tool_choice` nomeado). `### Formato na rede` preenchido a partir do código (`doc`, sem sonda nem captura). G1 confirmada resolvida; G2 reaberta (#452: comando da dica ainda em 8080); novas G7 (#747) e G8 (#746). G5 ampliada com `/models/sse`.
- 2026-12-09: complemento pontual para #768: `#### POST /v1/rerank` em `### Formato na rede` (caminhos, flag `--reranking`, formatos Jina/TEI, uso, erros), lido em `b13099` (`6668410`). Só fonte escrita (`sdk`), sem sonda nem captura.
