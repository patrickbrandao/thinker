---
id: local-lmstudio
categoria: local
entidade: LM Studio
agente: local-lmstudio
thinker_ids: [lmstudio]
revisado_em: 2026-12-09
versao_observada: LM Studio 0.4.30 (2026-12-05); docs lmstudio-ai/docs@8c7159b (2026-10-20); lms f2451dc (2026-12-03)
---

# LM Studio (runtime local)

Especificação mantida pelo agente `local-lmstudio` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O LM Studio serve quatro famílias de superfície na mesma porta (1234): API REST nativa v1 (`/api/v1/*`; a v0 `/api/v0/*` continua servida, mas a doc recomenda a v1), compatível com OpenAI (`/v1/models`, `/v1/chat/completions`, `/v1/responses`, `/v1/embeddings`, `/v1/completions`, `/v1/decisions`), compatível com Anthropic (`POST /v1/messages`) e compatível com Jev/TypeSafe (`POST /v1/systemone`).
- Autenticação opcional e desligada por padrão (0.4.0+): com "Require Authentication", `Authorization: Bearer <token>`; o endpoint Anthropic aceita também `x-api-key`.
- Bind padrão `127.0.0.1`; `lms server start --bind 0.0.0.0` (ou `LMS_SERVER_HOST`) ou o toggle "Serve on Local Network" expõem na rede. CORS só com `--cors`/toggle.
- JIT ligado por padrão (TTL ocioso 60 min, `ttl` em segundos no payload do request que dispara o JIT); auto-evict mantém no máximo um modelo JIT.
- Desde o corte (2026-11-03): saíram 0.4.29 (2026-11-25, parser de raciocínio e tool calls do Inkling) e 0.4.30 (2026-12-05, conserto ao desligar raciocínio em modelos cuja opção se chama `none`; budgets de raciocínio no Splash/Mac). Nenhuma quebra de API. A doc oficial (repo `lmstudio-ai/docs`) não mudou desde 2026-10-20.
- Correção desta revisão: o changelog do LM Studio fica em `/changelog/lmstudio`; `/changelog` mostra só o produto irmão **Bionic** (agente desktop que usa o LM Studio como motor local e compartilha o `lms`). Os itens "Bionic 1.1.x" atribuídos ao LM Studio na revisão anterior foram corrigidos para as versões do LM Studio.
- Esta revisão leu a doc no código-fonte (`lmstudio-ai/docs`), não em resumo, e preencheu `### Formato na rede` (nível `doc`).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Developer docs (REST, OpenAI and Anthropic compatibility) | <https://lmstudio.ai/docs/developer> | lido em 2026-12-09 |
| Fonte da doc (Markdown) | <https://github.com/lmstudio-ai/docs> (`1_developer/`) | `main` @ `8c7159b` (2026-10-20); sem commits em `main` desde então |
| Changelog do app LM Studio | <https://lmstudio.ai/changelog/lmstudio> (notas por versão em `/changelog/lmstudio/lmstudio-v<versão>`) | 0.4.30 build 2, 2026-12-05 |
| Changelog Bionic (produto irmão) | <https://lmstudio.ai/changelog> | Bionic 1.2.5, 2026-12-05 (sem itens de API server) |
| API changelog (doc) | <https://lmstudio.ai/docs/developer/api-changelog> | última entrada 0.4.1 (`/v1/messages`) |
| Página de download | <https://lmstudio.ai/download> | 0.4.30 |
| Blog (release posts) | <https://lmstudio.ai/blog> | "Introducing Agent Remote Control" (2026-11-16, Bionic; sem mudança de API) |
| lms CLI repository | <https://github.com/lmstudio-ai/lms> | `package.json` 0.4.1; HEAD `f2451dc` (2026-12-03); sem GitHub Releases |
| lmstudio-js SDK repository | <https://github.com/lmstudio-ai/lmstudio-js> | HEAD `7112fd7` (2026-12-03): controles de raciocínio do Splash, metadados de engine; nada de API HTTP |
| Strings da UI (configurações do servidor) | <https://github.com/lmstudio-ai/localization> (`en/settings.json`, `en/config.json`) | `c6f5e3a` (2026-11-16) |

## Contrato

### Versões

- App: **0.4.30** (2026-12-05), cadência de 1 a 3 semanas (0.4.26 em 2026-10-13, 0.4.27 em 10-29, 0.4.28 em 10-31, 0.4.29 em 11-25, 0.4.30 em 12-05). Fonte: <https://lmstudio.ai/changelog/lmstudio> (2026-12-09).
- Itens com efeito na API desde 0.4.24:
  - 0.4.24 (2026-09-09): `/api/v1/chat` deixou de dividir texto e imagem em mensagens de usuário separadas; overrides de argumentos do llama.cpp no load.
  - 0.4.26 (2026-10-13): `/v1/decisions` (compatível OpenAI) e `/v1/systemone` (Jev/TypeSafe); coexistência com Bionic 1.1.8+; correção do `lms` com Bionic.
  - 0.4.29 (2026-11-25): parser de raciocínio e de tool calls do modelo Inkling; override de engine e versão por modelo.
  - 0.4.30 (2026-12-05): conserto ao desligar raciocínio em modelos cuja opção de esforço se chama `none`; budgets de raciocínio e texto de fim de pensamento no Splash (Mac).
- Marcos anteriores que definem o contrato (fonte: `1_developer/api-changelog.md` @ `8c7159b`): 0.3.6 tools no `/v1/chat/completions`; 0.3.9 `ttl`/auto-evict e `reasoning_content` opcional; 0.3.15 `tool_choice`; 0.3.18 `stream_options.include_usage`, erros de stream no formato OpenAI, chamadas paralelas fragmentadas; 0.3.19 usage do stream corrigido; 0.3.23 raciocínio do gpt-oss em `message.reasoning`/`delta.reasoning`; 0.3.29 `/v1/responses`; 0.4.0 REST v1 e autenticação; 0.4.1 `/v1/messages`.
- Quebras desde o corte: nenhuma.

### APIs

Base: `http://<host>:1234`. Fonte: `1_developer/*/index.mdx` @ `8c7159b`.

| Superfície | Caminhos | Observações |
|---|---|---|
| OpenAI-compat | `GET /v1/models`, `POST /v1/chat/completions`, `/v1/responses`, `/v1/embeddings`, `/v1/completions`, `/v1/decisions` | Base URL do cliente `http://localhost:1234/v1`. `/v1/decisions` exige um modelo de decisão carregado. Codex funciona via `/v1/responses`. |
| Anthropic-compat | `POST /v1/messages` | Base URL do cliente sem `/v1`. A doc de Claude Code recomenda `CLAUDE_CODE_ATTRIBUTION_HEADER=0` (motivo não declarado) e contexto acima de ~25k. |
| Jev/TypeSafe | `POST /v1/systemone` | `state` + `questions` por id (`noul`, `choice`, `score`); imagens só em data URL base64. |
| REST nativa v1 | `POST /api/v1/chat`, `GET /api/v1/models`, `POST /api/v1/models/load`, `POST /api/v1/models/unload`, `POST /api/v1/models/download`, `GET /api/v1/models/download/status` | Chat com estado (`previous_response_id`, `store`), MCP, eventos de load e de prompt processing, `context_length` por request. **Sem ferramentas próprias do cliente** (custom tools ❌) e sem mensagens de assistente no pedido. |
| REST nativa v0 | `GET /api/v0/models`, `GET /api/v0/models/{model}`, `POST /api/v0/chat/completions`, `/api/v0/completions`, `/api/v0/embeddings` | Página com aviso "recomendamos a v1"; continua documentada. |

Comparação das superfícies de inferência (fonte `2_rest/index.mdx`): streaming em todas; chat com estado e MCP só em `/api/v1/chat` e `/v1/responses`; custom tools e histórico com mensagens de assistente em `/v1/responses`, `/v1/chat/completions` e `/v1/messages`; `context_length` no request só em `/api/v1/chat`.

### Modelos e carregamento

- `GET /api/v1/models` → `{models:[...]}` (detalhe em Formato na rede). `type` é `llm | embedding | decision` (na v1 não existe `vlm`; visão vem em `capabilities.vision`). `GET /api/v0/models` → `{object:"list", data:[...]}` com `type` `llm | vlm | embeddings` e `state` `loaded | not-loaded`.
- `GET /v1/models`: devolve os modelos visíveis ao servidor; com JIT ligado pode listar todos os baixados. Fonte `3_openai-compat/models.md`.
- JIT: padrão ligado. TTL ocioso padrão 60 min para modelos JIT, renovado a cada request; `ttl` (s) no payload vale só no request que causa o JIT (OpenAI-compat e REST). Modelos de `lms load` não têm TTL salvo `--ttl`. Auto-evict padrão ligado: no máximo um modelo JIT; modelos não-JIT não são afetados. Configurações do servidor: "Just in Time Model Loading", "Auto Unload Unused JIT Models", "Only Keep Last JIT Loaded Model". Fonte `0_core/ttl-and-auto-evict.md`, `0_core/0_server/settings.md`.
- Contexto: `POST /api/v1/models/load` aceita `context_length`, `eval_batch_size`, `flash_attention`, `num_experts`, `offload_kv_cache_to_gpu`, `echo_load_config`; responde `{type, instance_id, load_time_seconds, status:"loaded", load_config?}`. Unload: `{instance_id}`. O modo AutoFit (llama.cpp/MLX) escolhe o contexto no load conforme a memória, então o contexto carregado pode ser menor que `max_context_length` (fonte: `localization` `en/config.json` `llm.load.*.autoFit`).
- CLI (`lms` @ `f2451dc`, `src/subcommands/load.ts`): `--ttl`, `--gpu`, `-c/--context-length`, `--identifier`, `--parallel`, `--estimate-only`, `--auto`, opções de speculative decoding (`--speculative-draft-*`) e de engine.

### Capacidades por família de modelo

- Tool calling (`/v1/chat/completions`, `/v1/responses`, `/v1/messages`): o LM Studio injeta as ferramentas pelo template do modelo e parseia o texto de volta em `tool_calls`; se a chamada sair malformada, o texto fica em `content`. Suporte "nativo" (template + parser próprio) para Qwen, Llama 3.1/3.2 e Mistral/Ministral, mais famílias adicionadas por versão (Seed-OSS 0.3.24, Nemotron Nano v2 0.3.25, Inkling 0.4.29); os demais usam o modo "default" (prompt de sistema próprio, mensagens `tool` viram `user`). `capabilities.trained_for_tool_use` na listagem. Fonte `3_openai-compat/tools.mdx`.
- Raciocínio: `capabilities.reasoning{allowed_options, default}` com valores `off | on | low | medium | high`. Saída em Chat Completions: `message.reasoning`/`delta.reasoning` para gpt-oss (0.3.23); `reasoning_content` quando a configuração "separar `reasoning_content` e `content`" está ligada, para modelos que pensam entre `<think>` (0.3.9; padrão da opção `(não confirmado)`). Para os demais modelos de raciocínio, qual campo sai `(não confirmado)`. Entrada: `reasoning.effort` em `/v1/responses`; `reasoning` em `/api/v1/chat`; `reasoning_effort` em `/v1/chat/completions` não documentado `(não confirmado)`.
- Visão: `capabilities.vision`; Chat Completions aceita `image_url`.
- Embeddings (`type:"embedding"`) e decisão (`type:"decision"`, com `decision_type`, `has_vision_adapter`) não são modelos de chat.

### Rede e Docker

- Porta padrão 1234; `lms server start -p/--port` (sem `-p`, reusa a última porta). Bind padrão `127.0.0.1`; `--bind <endereço>` ou `LMS_SERVER_HOST`. `--cors` libera CORS e a CLI avisa que qualquer site visitado passa a poder usar o servidor. Fonte: `lms` @ `f2451dc` `src/subcommands/server.ts`.
- Docker: o container não alcança `127.0.0.1` do host; use `--bind 0.0.0.0` ou "Serve on Local Network". CORS é desnecessário para chamadas servidor a servidor.
- Autenticação (0.4.0+): "Require Authentication" em Developer > Server Settings; tokens criados em "Manage Tokens" (exibidos uma vez, com permissões). `Authorization: Bearer`; `x-api-key` também no `/v1/messages`. "Allow calling servers from mcp.json" exige autenticação ligada. Fonte `0_core/authentication.mdx`, `4_anthropic-compat/index.mdx`.

### Novidades aproveitáveis

- `/v1/messages` nativo: clientes Anthropic sem tradução (G3).
- `/v1/responses` com `previous_response_id`, `reasoning.effort` e MCP remoto opt-in (G3).
- `ttl` por request para descarregar modelos JIT (G3).
- `GET /api/v1/models` com contexto da instância carregada e opções de raciocínio (G5, G4).
- `POST /api/v1/models/load` com `context_length`: permitiria ao Thinker carregar um modelo com contexto suficiente antes de rotear (sem lacuna aberta; avaliar).

### Formato na rede

Sem sonda: o LM Studio não tem host público e não havia servidor em `127.0.0.1:1234` na máquina de pesquisa (2026-12-09). Nenhuma captura em `docs/externos/capturas/local-lmstudio/`. Abreviação: **docs** = `lmstudio-ai/docs@8c7159b` (`1_developer/`), lido em 2026-12-09.

#### `POST /v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Parâmetros documentados: `model`, `messages`, `stream`, `stop`, `temperature`, `top_p`, `top_k`, `max_tokens`, `presence_penalty`, `frequency_penalty`, `logit_bias`, `repeat_penalty`, `seed`; mais `tools`, `tool_choice`, `stream_options.include_usage`, `response_format` (`json_schema`, `text`), `ttl` (s, só no JIT), `draft_model` (speculative decoding). `top_k`, `repeat_penalty`, `ttl`, `draft_model` são extensões. `max_completion_tokens`, `parallel_tool_calls`, `reasoning_effort` não documentados. Template de chat aplicado pelo servidor. | docs `3_openai-compat/chat-completions.md`, `api-changelog.md` (0.3.9, 0.3.10, 0.3.15, 0.3.18) | não verificado em produção |
| Resposta | `{id:"chatcmpl-<rand>", object:"chat.completion", created, model, choices:[{index, logprobs:null, finish_reason, message:{role, content, tool_calls?, reasoning? \| reasoning_content?}}], usage, system_fingerprint:<id do modelo>}`. `stats` extra quando há `draft_model`. | docs `3_openai-compat/tools.mdx` (exemplo), `api-changelog.md` 0.3.10/0.3.23 | não verificado em produção |
| Uso | `usage{prompt_tokens, completion_tokens, total_tokens}`; sem `prompt_tokens_details`/`completion_tokens_details` nos exemplos. Contagem inclui prompt de sistema e definições de ferramentas (0.3.17). No stream, só com `stream_options.include_usage: true` (0.3.18; valores corrigidos em 0.3.19). | docs `tools.mdx`, `api-changelog.md` | não verificado em produção |
| Stream | SSE `data:` com `chat.completion.chunk`, terminador `[DONE]` `(não confirmado)`. Argumentos de ferramenta chegam em fragmentos conforme gerados (0.3.17). `finish_reason:"tool_calls"` nos chunks (0.3.15). Erros de stream seguem o formato OpenAI (0.3.18). | docs `tools.mdx` "Streaming", `api-changelog.md` | não verificado em produção |
| Ferramentas | Definição OpenAI `{type:"function", function{name, description, parameters}}`; nomes normalizados (ex.: snake_case) antes de irem ao modelo (0.3.23). `tool_choice`: `"auto"`, `"none"`, `"required"` (este só no llama.cpp, não no MLX). **Id da chamada: string numérica gerada pelo servidor, sem prefixo** (ex.: `"365174485"`). Stream: primeiro fragmento `{index:0, id, type:"function", function{name, arguments:""}}`, os seguintes só `{index, function{arguments}}`. Paralelas: várias entradas com `index` distintos (chamadas divididas em vários chunks corrigidas em 0.3.18/0.3.19); sem chave documentada para desligar. Resultado: `{role:"tool", tool_call_id, content}`; no modo "default" o servidor converte `tool` em `user`. | docs `tools.mdx`, `api-changelog.md` 0.3.15–0.3.23 | não verificado em produção |
| Raciocínio | gpt-oss: texto em `message.reasoning` / `delta.reasoning` (não em `content`). Modelos com `<think>`: `reasoning_content` só com a opção "separate `reasoning_content`" ligada; desligada, o pensamento fica em `content`. Nada a reenviar nos turnos seguintes. | docs `api-changelog.md` 0.3.9, 0.3.23; `localization` `en/settings.json` `separateReasoningContentInResponses` | não verificado em produção |
| Erro | Não documentado para HTTP; supõe-se `{"error":{message, type?, param?, code?}}` (formato OpenAI citado em 0.3.18) `(não confirmado)`. Sem cabeçalhos de request-id ou retry documentados. | docs `api-changelog.md` 0.3.18 | não verificado em produção |

#### `POST /v1/responses` (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model`, `input`, `stream`, `reasoning{effort}`, `previous_response_id` (estado guardado no servidor local), `tools` com funções e `{type:"mcp", server_label, server_url, allowed_tools}` (MCP remoto exige opt-in "Allow per-request MCPs"). Demais campos `(não confirmado)`. | docs `3_openai-compat/responses.md`, `0_core/0_server/settings.md` | não verificado em produção |
| Stream | SSE com `response.created`, `response.output_text.delta`, ..., `response.completed`; argumentos de função em stream. Lista completa de eventos `(não confirmado)`. | docs `responses.md` | não verificado em produção |
| Resposta, Uso, Ferramentas, Raciocínio, Erro | Sem diferenças documentadas; não confirmado. | docs `responses.md` | não verificado em produção |

#### `POST /v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` (id do LM Studio), `max_tokens`, `messages`, `stream`, `tools` (`input_schema`), `tool_choice` (`{type:"any"}` no exemplo). Autenticação: `x-api-key` ou `Authorization: Bearer` (opcional com auth desligada). `thinking`, `cache_control`, imagens, `count_tokens` não documentados `(não confirmado)`. | docs `4_anthropic-compat/messages.md`, `index.mdx`; blog <https://lmstudio.ai/blog/claudecode> (2026-01-30) | não verificado em produção |
| Stream | SSE `message_start`, `content_block_start`, `content_block_delta`, `content_block_stop`, `message_delta`, `message_stop`. | docs `messages.md` | não verificado em produção |
| Resposta, Uso, Ferramentas, Raciocínio, Erro | Não documentados além do exemplo; formato do id de `tool_use` e presença de blocos `thinking` `(não confirmado)`. | docs `messages.md` | não verificado em produção |

#### `POST /v1/decisions` e `POST /v1/systemone`

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `/v1/decisions`: formato da OpenAI Decisions (`model`, `input`, `questions[{type, name, instructions}]`, ex. `type:"predicate"`). `/v1/systemone`: `{model, state, questions:{<id>:{type:"noul"\|"choice"\|"score", instructions, criteria?}}}`. Ambos exigem modelo `type:"decision"` carregado. | docs `3_openai-compat/decisions.md`, `5_jev-compat/systemone.md` | não verificado em produção |
| Resposta | `answers` (lista na OpenAI Decisions; objeto por id no System One). | idem | não verificado em produção |

#### `GET /api/v1/models` (REST nativa, estrutura completa)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem parâmetros; `Authorization: Bearer` se auth ligada. | docs `2_rest/list.md` | não verificado em produção |
| Resposta | `{models:[{type:"llm"\|"embedding"\|"decision", publisher, key, display_name, architecture?, quantization{name, bits_per_weight}\|null, size_bytes, params_string\|null, loaded_instances[{id, config{context_length, eval_batch_size?, parallel?, flash_attention?, num_experts?, offload_kv_cache_to_gpu?}}], max_context_length\|null, format:"gguf"\|"mlx"\|null, capabilities?{vision, trained_for_tool_use, reasoning?{allowed_options[], default}}, decision_type?, has_vision_adapter?, description?, variants?, selected_variant?}]}`. `capabilities` ausente em embedding e decision. **A lista fica em `models`, não em `data`.** | docs `2_rest/list.md` | não verificado em produção |

#### `GET /api/v0/models` (REST nativa v0)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{object:"list", data:[{id, object:"model", type:"llm"\|"vlm"\|"embeddings", publisher, arch, compatibility_type, quantization, state:"loaded"\|"not-loaded", max_context_length, capabilities?:["tool_use",...]}]}`. Sem contexto da instância carregada documentado. | docs `2_rest/endpoints.mdx`, `api-changelog.md` 0.3.16 | não verificado em produção |

#### `POST /api/v1/chat` (REST nativa; o Thinker não usa)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, input (string ou partes texto/imagem), system_prompt?, integrations?, stream?, temperature?, top_p?, top_k?, min_p?, repeat_penalty?, max_output_tokens?, reasoning?, context_length?, store?, previous_response_id?}`. Sem ferramentas do cliente. | docs `2_rest/chat.md` | não verificado em produção |
| Resposta | `{model_instance_id, output[{type:"message"\|"reasoning"\|"tool_call"\|"invalid_tool_call", ...}], stats{input_tokens, total_output_tokens, reasoning_output_tokens, tokens_per_second, time_to_first_token_seconds, model_load_time_seconds?}, response_id?}`. | docs `2_rest/chat.md`, `streaming-events.md` | não verificado em produção |
| Stream | SSE com `event:` + `data:`; eventos `chat.start`, `model_load.start/progress/end`, `prompt_processing.start/progress/end`, `reasoning.start/delta/end`, `tool_call.start/arguments/success/failure`, `message.start/delta/end`, `error`, `chat.end` (com o resultado agregado). | docs `2_rest/streaming-events.md` | não verificado em produção |
| Erro | Evento `{type:"error", error{type, message, code?, param?}}` (ex.: `invalid_request`, `missing_required_parameter`). | docs `streaming-events.md` | não verificado em produção |

## Como o Thinker implementa hoje

- Provedor canônico `lmstudio`: porta 1234 (`packages/backend/src/common/constants/local-servers.ts:9-13`), env `THINKER_LMSTUDIO_BASE_URL` (`local-servers.ts:18-21`), base `http://<alias do host>:1234` com `/v1` final removido (`getLocalServerBaseUrl`, `local-servers.ts:94`). `Authorization: Bearer` só quando há chave (`buildLocalServerHeaders`, `local-servers.ts:118-122`). Timeouts: request 600 000 ms, sonda 10 000 ms (`local-servers.ts:~207-208`).
- Servidores locais configuráveis: `LOCAL_SERVER_TYPES = ['ollama','lmstudio','llamacpp']` (`local-servers.ts:131`); defaults do LM Studio `healthPath`/`modelsPath` `/api/v1/models` (`local-servers.ts:191-198`). O endpoint de custom provider local usa formato `openai` com `stream_options` e `nativeReasoningEffort` só para llama.cpp (`packages/backend/src/routing/proxy/provider-endpoints.ts:~799-810`).
- Chat: `lmstudio: localServerEndpoint('lmstudio')` (`provider-endpoints.ts:723`), formato `openai`, `/v1/chat/completions`, `streamUsageReporting: 'openai_stream_options'` (`provider-endpoints.ts:126`, `:145-154`). O Thinker não usa `/v1/messages`, `/v1/responses`, `/api/v1/chat`, `ttl` nem `/api/v1/models/load`.
- `reasoning_effort` é removido para `lmstudio` (`OPENAI_ONLY_FIELDS`, `packages/backend/src/routing/proxy/provider-client-converters.ts:125-133`, regra em `:508-516`).
- Raciocínio na resposta: `getOpenAiReasoningStreamFormat` não tem caso para `lmstudio` (`packages/backend/src/routing/proxy/reasoning-format.ts:131-143`) e `supportsReasoningContent` só aceita `custom`/gateways (`reasoning-format.ts:55-60`); o adaptador Anthropic lê só `reasoning_content` (`packages/backend/src/routing/proxy/anthropic-messages-adapter.ts:~661`, `:518`). O campo `reasoning` do gpt-oss não é convertido (G6).
- Id do modelo enviado como está (hub id `qwen/qwen3-8b`) (`packages/backend/src/routing/proxy/model-prefix.ts:44-47`).
- Descoberta: `fetchLmStudioModels` pede `/api/v1/models`, mas só aceita corpo com `data[]` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:2037-2046`); como a v1 devolve `models[]`, sempre cai para `/api/v0/models` (`:2048-2056`) e, por fim, `/v1/models` (`:2059-2060`). O parser `parseLmStudio` aceita `llm`, `vlm`, `decision`, contexto de `loaded_context_length` ou `max_context_length`, ferramentas por `capabilities` como array (`:885-918`). Ver G5.
- Sonda de conexão: `probeLmStudio` lê corretamente `models[]` da v1 (filtra `type === 'llm'`, contexto da instância carregada, `trained_for_tool_use`, `vision`, `reasoning` como booleano), depois v0, depois `/v1/models` (`packages/backend/src/routing/custom-provider/local-server-probe.ts:241-290`). Dica: `lms server start --port <porta>` (`:44`).
- Decisões: endpoint `lmstudio` com `/v1/systemone` (padrão, `typesafe_systemone`) ou `/v1/decisions` (`openai_decisions`), timeout 30 s (`provider-endpoints.ts:1080-1090`); capacidades `partial`, `nativeSupported` (`packages/shared/src/decision-capabilities.ts:~338-345`); perfil local com `noul/choice/score`, até 255 opções, 8 imagens, 504 retentável (`packages/backend/src/routing/decisions/local-decision-profiles.ts:329-347`); custo zero (`decision-proxy.service.ts:~1185`).
- Frontend: registro `id: 'lmstudio'`, aliases `lm-studio`, `lm studio`, `localOnly`, `tileOnly` (`packages/shared/src/providers.ts:403-415`); dica Docker `lms server start --bind 0.0.0.0 --port 1234 --cors` (`providers.ts:651-661`, G2).
- Egresso/custo: `LOCAL_PROVIDERS` (`packages/backend/src/proxy-servers/proxy-egress.service.ts:33`), preço zero (`packages/backend/src/model-prices/provider-price-seeds.ts:187-189`).

Pontos no código:

- `packages/backend/src/common/constants/local-servers.ts`
- `packages/shared/src/providers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/custom-provider/local-server-probe.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/decisions/local-decision-profiles.ts`
- `packages/backend/src/routing/decisions/decision-proxy.service.ts`
- `packages/shared/src/decision-capabilities.ts`

Outros arquivos que citam `lmstudio`: `model-discovery/model-capabilities.ts`, `model-prices/provider-price-seeds.ts`, `proxy-servers/proxy-egress.service.ts`, `routing/custom-provider/custom-provider.service.ts`, `routing/dto/custom-provider.dto.ts`, `console/topology.service.ts`, `shared/src/custom-provider-alias.ts`, migrações `1777200000000-*`, `1777300000000-*`, `1803610000000-*`, `1804500000000-LocalServers.ts`; frontend `LocalServerForm.tsx`, `ProviderIcon.tsx`, `services/api/routing.ts`, `services/api/console.ts`, `services/providers.ts`, `i18n/locales/*/providerSetup.ts`.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | A descoberta lia só `GET /v1/models` (ids) e perdia tipo, contexto e capacidades. | `providers` | [#316](https://github.com/patrickbrandao/thinker/issues/316) | resolvida em `8d123a89` (descoberta por `/api/v0/models`; o uso da v1 ficou incompleto, ver G5) |
| G2 | oportunidade | Dica Docker manda `--cors`, desnecessário para o Thinker (servidor a servidor) e que, segundo a CLI, deixa qualquer site visitado usar o servidor. Remover `--cors` de `dockerBindCommand` (`packages/shared/src/providers.ts:657`) e sugerir "Require Authentication" ao expor na rede. | `frontend-dev` | — | aberta |
| G3 | oportunidade | Endpoints nativos não usados: `POST /v1/messages` (clientes Anthropic sem tradução), `POST /v1/responses` (`previous_response_id`, `reasoning.effort`) e `ttl` por request. | `providers` | — | aberta |
| G4 | oportunidade | `capabilities.reasoning.allowed_options` (`off/on/low/medium/high`) não é exposto; a sonda reduz a um booleano (`local-server-probe.ts:264`) e `reasoning_effort` é removido do pedido (`provider-client-converters.ts:133`). Mapear esforço para `/v1/responses` (`reasoning.effort`) ou confirmar se `/v1/chat/completions` aceita `reasoning_effort`. | `providers` | — | aberta |
| G5 | degradação | `GET /api/v1/models` devolve `{models:[...]}` com `key`, `type` `llm\|embedding\|decision`, `loaded_instances[].config.context_length` e `capabilities{trained_for_tool_use, vision, reasoning}`. `fetchLmStudioModels` só aceita `data[]` (`provider-model-fetcher.service.ts:2045`), então a resposta v1 é sempre descartada e o catálogo vem da v0 (desaconselhada pela doc), que não traz o contexto da instância carregada: com AutoFit/JIT o contexto real pode ser menor que `max_context_length` e o roteador pode mandar prompts que não cabem. Parsear `models[]` da v1 como a sonda já faz (`local-server-probe.ts:241-270`), mantendo v0 e `/v1/models` como fallback. | `providers` | [#748](https://github.com/patrickbrandao/thinker/issues/748) | aberta |
| G6 | degradação | O LM Studio devolve o raciocínio do gpt-oss em `message.reasoning`/`delta.reasoning` (0.3.23). Para `lmstudio` (e custom providers locais) o Thinker só reconhece `reasoning_content` (`reasoning-format.ts:131-143`; `anthropic-messages-adapter.ts:~661`), então clientes Anthropic (Claude Code) perdem os blocos `thinking` e o registro de raciocínio fica vazio. Dar ao `lmstudio` um formato com `outputStreamDeltaPaths: ['reasoning_content','reasoning']`, como o da Cerebras. | `providers` | [#749](https://github.com/patrickbrandao/thinker/issues/749) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (docs lidas em resumo; lms commit `43d4b26`). Contrato preenchido, G1 (issue #316) e oportunidades G2 a G4.
- 2026-12-09: revisão periódica. Fonte da doc lida no repositório `lmstudio-ai/docs@8c7159b` (sem mudanças desde 2026-10-20); app 0.4.30 (changelog em `/changelog/lmstudio`; `/changelog` é do Bionic, atribuição corrigida); lms `f2451dc`. Sem quebras. `### Formato na rede` preenchido (nível `doc`; sem servidor local para sonda). G1 marcada resolvida em `8d123a89`; novas G5 (descoberta descarta a resposta v1, #748) e G6 (campo `reasoning` não reconhecido, #749).
