---
id: harness-langchain
categoria: harness
entidade: LangChain
agente: harness-langchain
thinker_ids: [langchain]
revisado_em: 2026-12-09
versao_observada: langchain-openai 1.8.8 / langchain-anthropic 1.9.0 (Python) e @langchain/openai 1.8.7 / @langchain/anthropic 1.6.8 (JS)
---

# LangChain (harness)

Especificação mantida pelo agente `harness-langchain` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- LangChain não é um agente: é um **framework/SDK** (Python e JS) em que o app do usuário monta o cliente de modelo. Para o Thinker importam os pacotes de integração `langchain-openai` (`ChatOpenAI`, Chat Completions ou Responses) e `langchain-anthropic` (`ChatAnthropic`, Messages). Identificação com alta confiança.
- Para apontar para um gateway: `base_url` + `api_key` (Python) ou `configuration.baseURL` + `apiKey` (JS), ou `OPENAI_API_BASE` / `OPENAI_BASE_URL`. O modelo é o string passado pelo código (`model="auto"`); LangChain não chama `GET /v1/models`.
- **Não envia cabeçalho de sessão.** Só os cabeçalhos dos SDKs `openai` / `anthropic`. O snippet e o guia do Thinker já ensinam `x-session-key` (G1 resolvida).
- Novidades desde 2026-11-03 que tocam o Thinker: (1) erro dentro do stream só é retentável no Python se o código/tipo for `server_error` (o Thinker manda o motivo interno no `/v1/responses`, G5, [#732](https://github.com/patrickbrandao/thinker/issues/732)); (2) `stream_chunk_timeout` de 120 s (Python, async) agora também limita a **abertura** do stream, inclusive retentativas; (3) tools do Responses saem com `strict: false` explícito; (4) ChatAnthropic (Python e JS) lê usage só do `message_delta`, cumulativo; (5) o modo "LangSmith gateway" (`LANGSMITH_GATEWAY`) ganhou contexto por requisição e cabeçalhos, e é um caminho para apontar todas as integrações para um gateway próprio (G6).
- Armadilhas antigas que seguem valendo: Python com `base_url` não liga `stream_usage`; `ChatOpenAI` muda sozinho para `/v1/responses` em certos casos; `ChatOpenAI` ignora `reasoning_content` de provedores não OpenAI.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| LangChain (Python) repository | <https://github.com/langchain-ai/langchain> | `main` commit 68cf43f (2026-12-08): `langchain-openai` 1.8.8, `langchain-anthropic` 1.9.0, `langchain` 1.5.3, `langchain-core` 1.9.2 |
| LangChain.js repository | <https://github.com/langchain-ai/langchainjs> | `main` commit ce940e2 (2026-12-08): `@langchain/openai` 1.8.7, `@langchain/anthropic` 1.6.8, `langchain` 1.6.11, `@langchain/core` 1.5.3 |
| LangSmith LLM Gateway (docs) | <https://docs.langchain.com/langsmith/llm-gateway> | página sem data, lida em 2026-12-09 (beta; só cita `LANGSMITH_GATEWAY`) |

Leitura em clone raso de `main` (versões tiradas de `pyproject.toml` / `package.json`); mudanças desde o corte levantadas pelo histórico de commits de cada pacote (`gh api .../commits?path=...&since=2026-11-03`).

## Contrato

### Configuração do gateway

- **Python `ChatOpenAI`**: endpoint por kwarg `base_url`/`openai_api_base`, depois env `OPENAI_API_BASE`, depois `OPENAI_BASE_URL` (lida pelo SDK `openai`), depois LangSmith gateway (abaixo). Chave: `api_key` ou `OPENAI_API_KEY`. `default_headers` e `default_query` repassados ao cliente. Requer `openai>=2.45.0`, Python `>=3.11` (3.10 removido em nov/2026). Fonte: `libs/partners/openai/pyproject.toml` e `langchain_openai/chat_models/base.py:1473-1526` @68cf43f.
- **JS `ChatOpenAI`**: `configuration.baseURL`, depois `OPENAI_API_BASE`, depois `OPENAI_BASE_URL`. `apiKey` ou `OPENAI_API_KEY`. Requer `openai ^7.47.0` (`libs/providers/langchain-openai/package.json` @ce940e2).
- **`ChatAnthropic`**: Python `base_url` (alias de `anthropic_api_url`), env `ANTHROPIC_API_URL`, depois `ANTHROPIC_BASE_URL`; desde 1.8.x aceita também `auth_token` (Bearer, env `ANTHROPIC_AUTH_TOKEN`) e `credentials`, repassados ao SDK `anthropic>=0.120.0` (`langchain_anthropic/chat_models.py:1511-1517` @68cf43f). JS `anthropicApiUrl` com as mesmas envs. Fala `POST /v1/messages`.
- A URL base de `ChatOpenAI` deve incluir `/v1` (o SDK anexa `/chat/completions` ou `/responses`).
- **Modo LangSmith gateway** (`langchain_core/utils/_gateway.py` @68cf43f, módulo privado e instável):
  - `LANGSMITH_GATEWAY=true|<URL>` liga para o processo inteiro; o host recebe um caminho por provedor: `openai/v1` (ChatOpenAI), `anthropic` (ChatAnthropic, o SDK anexa `/v1/messages`), `deepseek/v1`, `xai/v1`, `mistral/v1`, `groq`, `fireworks`. Só vale quando o app **não** passou `base_url` nem env do provedor.
  - Chave: `LANGSMITH_GATEWAY_API_KEY`, com `LANGSMITH_API_KEY` como reserva.
  - Novo (2026-11-13/17, #41836 e #41900): contexto `langsmith_gateway(api_key, base_url, headers)` por thread/tarefa, com cabeçalhos fixos enviados em toda requisição (e que vencem os do modelo); ignora proxy configurado.
  - Quando a URL veio do gateway, `ChatOpenAI` liga `stream_usage=True` por padrão (`base.py:1489-1506`).
  - O cliente lê o cabeçalho de resposta `X-LangSmith-Gateway-Metadata` (JSON) e o põe em `generation_info["lc_gateway_metadata"]`, mas só se a chave começa com `lsv2_` ou `include_response_headers=True` (`base.py:1359-1369,792-804`).
  - `init_chat_model("...", model_provider="langsmith")` usa `ChatOpenAI` em `<gateway>/v1` com `use_responses_api=True`.
  - No JS o modo existe em `@langchain/core/utils/gateway.ts` e no `initChatModel` universal, mas o `ChatOpenAI` JS não o usa.

### Seleção de modelo

- Id vem do código do app. Sem descoberta via `GET /v1/models`. Nomes de modelos virtuais do Thinker passam sem alteração.
- **Escolha automática de API no `ChatOpenAI` Python** (`base.py:807-819,2087-2104` @68cf43f): `/v1/responses` se `use_responses_api=True`; ou modelo começa com `gpt-5-pro`, `gpt-5.2-pro`, `gpt-5.4-pro`, `gpt-5.5-pro`, `gpt-5.6-sol` ou contém `codex`; ou começa com `gpt-6` e há `tools`; ou `reasoning`, `include`, `truncation`, `context_management`, `use_previous_response_id`, `output_version="responses/v1"`, argumentos só de Responses no payload ou ferramenta nativa. Sem mudança desde o corte (GPT-6.2 Astra/Sol entraram só nos perfis de modelo, #41922).
- JS: `useResponsesApi` padrão `false`; liga com ferramentas nativas/custom, `previous_response_id`, `text`, `truncation`, `include`, `reasoning.summary`, ou modelo que prefere Responses. Modelo de raciocínio troca `max_tokens` por `max_completion_tokens`.
- Consequência: um virtual do Thinker chamado `gpt-6-...` com tools, ou contendo `codex`, vai a `/v1/responses`. O Thinker serve essa rota.
- `_ChatOpenAICodex` (privado, experimental, `chat_models/codex.py`) fala direto com `https://chatgpt.com/backend-api/codex` via OAuth do ChatGPT e manda `session-id`; não passa pelo Thinker.

### Cabeçalhos e sessão

- LangChain **não adiciona** cabeçalho de sessão, sessão-mãe, projeto ou nome de app. Único extra: o que o usuário põe em `default_headers` / `configuration.defaultHeaders` (ou os `headers` do contexto `langsmith_gateway`).
- Enviados de fato: os do SDK `openai` (`User-Agent: OpenAI/Python <v>` ou `OpenAI/JS <v>`, `x-stainless-*`, `Authorization: Bearer`), ou do SDK `anthropic` (`x-api-key` ou `Authorization: Bearer` com `auth_token`, `anthropic-version`). `organization` vira `OpenAI-Organization`.
- Subagentes/paralelismo (RunnableParallel, `batch`, subgrafos LangGraph) saem como requisições independentes e simultâneas, sem vínculo de sessão.

### Outros endpoints

- Só inferência: `POST {base}/chat/completions`, `POST {base}/responses`, `POST {base}/v1/messages`. `OpenAIEmbeddings` usa `POST {base}/embeddings` quando o app usa embeddings.
- Sem token counting, health ou telemetria contra o gateway (telemetria LangSmith vai para o LangSmith).

### Recursos usados

- Chat Completions com streaming, tools (`tools`, `tool_choice`, `parallel_tool_calls` só se o usuário passar), saída estruturada (`response_format` `json_schema` ou tool call), imagens/áudio/arquivo (partes `image_url`, `input_audio`, `file`; o JS passou a codificar binário em base64 corretamente em 1.8.x, #11846), `user`, `n`, `logprobs`, `max_completion_tokens`.
- Cache de prompt: `prompt_cache_key` / `prompt_cache_retention` só se o usuário passar. Os perfis de modelo agora declaram política de cache (`langchain-core` #42204), uso só no cliente.
- **Usage em streaming**: Python liga `stream_options.include_usage` só sem `base_url`/proxy/cliente próprio e sem `OPENAI_BASE_URL`, ou quando a URL veio do LangSmith gateway (`base.py:1489-1506`). Com `base_url` apontando para o Thinker fica desligado, salvo `stream_usage=True`. JS: `streamUsage = true` por padrão (`base.ts:306`).
- **ChatAnthropic usage**: Python e JS (desde @langchain/anthropic 1.6.x, #12145) leem o usage **só do `message_delta`**, tratado como cumulativo (input, cache e output); o `message_start` não conta mais.
- Raciocínio: `ChatOpenAI` ignora `reasoning_content`/`reasoning_details` de provedores não OpenAI; raciocínio só via Responses (`reasoning`) ou pacotes próprios (`ChatDeepSeek`, `ChatOpenRouter`).
- Recusa: `refusal` vira bloco de conteúdo padronizado e `ModelRefusalError` (Python #41582/#41715, JS #12122); `finish_reason` padronizado em eventos `message-finish` (#41926/#12252). Tudo no cliente.
- ChatAnthropic Python: `AnthropicPauseTurnMiddleware` (1.8.0) reenvia turnos com `stop_reason: "pause_turn"` (ferramentas de servidor).

### Erros e retentativas

- Python `ChatOpenAI`: `max_retries` repassado ao SDK `openai`. Desde 1.8.4 (#41952) erro dentro do stream após HTTP 200 vira `OpenAIStreamServerError` (retentável, `ModelAPIError`) **só** se `code` ou `type` for `server_error`; no Responses, `response.failed` ou evento `error` com `code == "server_error"` vira `OpenAIResponsesServerError`; qualquer outro código é `ValueError` (falha permanente para retry/fallback) (`base.py:694-712,781-788,5895-5908` @68cf43f).
- Python `stream_chunk_timeout` (async): padrão **120 s**, env `LANGCHAIN_OPENAI_STREAM_CHUNK_TIMEOUT_S`; mede silêncio entre chunks parseados (comentários SSE de keep-alive não contam). Desde 1.8.7 (#42252) também limita a abertura do stream (até chegarem os cabeçalhos), somando retentativas e esperas do SDK; estourou, `StreamChunkTimeoutError` (`base.py:1148-1192`). `ChatAnthropic` ganhou o mesmo campo em 1.9.0 (env `LANGCHAIN_ANTHROPIC_STREAM_CHUNK_TIMEOUT_S`, 120 s).
- JS: cliente `openai` com `maxRetries: 0` (`base.ts:732`); quem retenta é o `AsyncCaller` do `@langchain/core` (6 retentativas, backoff exponencial). Não retenta 400, 401, 402, 403, 404, 405, 406, 407, 409, 413; respeita `retry-after` até 60 s; `insufficient_quota` não retentável. Sem mudança desde o corte.
- Recomendação ao Thinker: 429/5xx com `retry-after`; 4xx claros para modelo inexistente; erro transitório dentro do stream com `server_error` (Chat Completions em `type`, Responses em `code`); cabeçalhos do stream antes de 120 s.

### Snippet de setup do Thinker

- Python: `ChatOpenAI(base_url=..., api_key=..., model="auto")` com `# default_headers={"x-session-key": ...}` comentado está **correto** para `langchain-openai` 1.8.8. Falta `stream_usage=True` (G2).
- JS: o guia cita `configuration.defaultHeaders`, mas a aba LangChain só gera Python (G3).

### Formato na rede

LangChain não define protocolo próprio: monta pedidos pelos SDKs oficiais. Abaixo, só o que ele envia ou exige além das seções canônicas ([Chat Completions e Responses](../api/api-openai.md#formato-na-rede), [Messages](../api/api-anthropic.md#formato-na-rede)). Não há sonda possível (é biblioteca, sem endpoint) e não há capturas em `docs/externos/capturas/harness-langchain/`.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos padrão. `stream_options:{include_usage:true}` só se `stream_usage` ligado (Python com `base_url` não liga). Mensagem `system` sai como `system` ou `developer` (preserva `__openai_role__`). Sem `metadata` nem campos extras do LangChain. | sdk langchain-ai/langchain@68cf43f `libs/partners/openai/langchain_openai/chat_models/base.py` | não verificado em produção |
| Resposta | Lê `choices[].message.content`, `tool_calls`, `function_call`, `refusal`, `finish_reason`. Ignora `reasoning_content`/`reasoning_details`. | sdk langchain-ai/langchain@68cf43f `base.py:572-590` | não verificado em produção |
| Uso | Lê `usage` (incl. `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`); no stream, do chunk final de usage se pedido. | sdk langchain-ai/langchain@68cf43f `base.py` | não verificado em produção |
| Stream | `data:`-only SSE com `[DONE]`. Erro após 200 como `data: {"error":{...}}`: retentável só se `type` ou `code` = `server_error`. Abertura do stream e silêncio entre chunks limitados a 120 s (Python async). | sdk langchain-ai/langchain@68cf43f `base.py:694-712,1148-1192` | não verificado em produção |
| Ferramentas | `{type:"function", function:{name, description, parameters, strict?}}`; resultados `role:"tool"` com `tool_call_id`; chamadas paralelas por `index` no delta. `parallel_tool_calls` só se o usuário passar. | sdk langchain-ai/langchain@68cf43f `base.py` | não verificado em produção |
| Raciocínio | Nenhum campo de raciocínio é lido nem devolvido. | sdk langchain-ai/langchain@68cf43f `base.py:1-12` | não verificado em produção |
| Erro | Corpo `{error:{message,type,code}}` via SDK `openai`; JS não retenta 400/401/402/403/404/405/406/407/409/413. | sdk langchain-ai/langchainjs@ce940e2 `libs/langchain-core/src/utils/async_caller.ts:7-18` | não verificado em produção |

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Usado automaticamente (ver Seleção de modelo). Tools de função saem com `strict:false` explícito quando o usuário não definiu `strict` (Python 1.8.8, #42311). `tool_choice` nativo `{type:"function", name}` aceito no JS desde #12182. | sdk langchain-ai/langchain@68cf43f `base.py`; sdk langchain-ai/langchainjs@ce940e2 | não verificado em produção |
| Stream | Exige `response.completed`/`response.incomplete`; argumentos de tool recuperados de `response.function_call_arguments.done` (#41923, #41963). `response.failed` ou `error` com `code:"server_error"` é retentável; qualquer outro código é falha permanente. | sdk langchain-ai/langchain@68cf43f `base.py:5890-5912` | não verificado em produção |
| Raciocínio | Itens `reasoning` lidos; reenviados nos turnos seguintes conforme `output_version`. | sdk langchain-ai/langchain@68cf43f `base.py` | não verificado em produção |

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos padrão via SDK `anthropic`; autenticação por `x-api-key` ou `Authorization: Bearer` (`auth_token`). | sdk langchain-ai/langchain@68cf43f `libs/partners/anthropic/langchain_anthropic/chat_models.py:1511-1517` | não verificado em produção |
| Uso | Usage tirado **só** do `message_delta`, tratado como cumulativo (input, cache e output). Um `message_delta` com apenas `output_tokens` deixa input e cache zerados no cliente. | sdk langchain-ai/langchainjs@ce940e2 `libs/providers/langchain-anthropic` (#12145); sdk langchain-ai/langchain@68cf43f | não verificado em produção |
| Stream | Bloco de thinking vazio gera chunk (#41907); `stop_reason:"pause_turn"` tratado por middleware opcional. | sdk langchain-ai/langchain@68cf43f | não verificado em produção |

## Como o Thinker implementa hoje

Plataforma `langchain` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:46`), superfície `chat_completions` (`:102`), nome `LangChain` (`:129`), categoria `app` (`:139`), ícone (`:165`).

Sessão: `detectHarnessSession` lê o primeiro de `SESSION_HEADERS` (`packages/backend/src/routing/proxy/harness-session.ts:22-37`: `x-session-key`, cabeçalhos de outros harnesses e os genéricos `x-session-id`/`x-session-affinity`), usado em `proxy.controller.ts:58`. LangChain não manda nenhum, então cai em `default` salvo `x-session-key` em `default_headers`. Classificação do chamador: `caller-classifier.ts:43-52` usa `User-Agent` e `x-stainless-*`; um `ChatOpenAI` aparece como SDK `openai-python`/`openai-js`, não como LangChain.

Usage em streaming: o Thinker pede `stream_options.include_usage` ao provedor (`provider-client.ts:1086`) independentemente do cliente. Na saída `/v1/messages` traduzida, o `message_delta` final leva o usage completo (`anthropic-messages-adapter.ts:885-895`, `toAnthropicUsage` em `:457`), compatível com a leitura cumulativa do ChatAnthropic.

Erros dentro do stream (`proxy.controller.ts:1347-1387`, `writeStreamError`): Chat Completions manda `data: {"error":{message,type,code,status,...}}` + `[DONE]` com `type` `server_error` para 5xx (`proxy-error-sanitizer.ts:190-196`), retentável no LangChain; Responses manda `event: error` com `code` igual ao motivo interno (`upstream_error`, `stream_interrupted`, `stream_idle_timeout`, `incomplete_stream`, `stream-protocol.ts:5-6`), nunca `server_error` (G5). Cabeçalhos do stream só saem depois do aquecimento (`stream-writer.ts:385`; janela padrão 15 s, local 60 s, por tentativa em `stream-warmup.ts`), então uma cadeia longa de fallbacks pode passar dos 120 s de abertura do LangChain Python async (caso raro; sem lacuna própria).

Rotas servidas (`@Controller('v1')`, `proxy.controller.ts:264`): `GET /v1/models` (`:318`), `POST /v1/embeddings` (`:455`), `POST /v1/messages/count_tokens` (`:503`), `POST /v1/chat/completions` (`:645`), `POST /v1/responses` (`:653`), `POST /v1/messages` (`:661`). Não há aliases `/openai/v1` ou `/anthropic` (G6).

Setup:
- `packages/frontend/src/services/framework-snippets.ts:228-252` gera o snippet Python `ChatOpenAI` com `# default_headers={"x-session-key": ...}` comentado (ou os cabeçalhos personalizados via `headerLine`, `:114`); `:456` e `:471` prendem a aba LangChain ao Python.
- `packages/frontend/src/components/SetupStepAddProvider.tsx:50` mapeia a plataforma para o snippet.
- `docs/usuario/conectar-harnesses.md:444` (URL base `/v1`, chave `thk_`) e `:451` (`x-session-key` em Python e JS).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/proxy-error-sanitizer.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/routing/proxy/stream-protocol.ts`
- `packages/backend/src/routing/proxy/stream-warmup.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/services/framework-snippets.ts`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | LangChain não envia cabeçalho de sessão e o snippet/guia não ensinava `x-session-key`. | frontend-dev | [#380](https://github.com/patrickbrandao/thinker/issues/380) | resolvida (snippet `framework-snippets.ts:234-238` e guia `conectar-harnesses.md:451`) |
| G2 | oportunidade | Python com `base_url` não liga `stream_usage`; o snippet poderia incluir `stream_usage=True` (comentado) para o app receber tokens no streaming. | frontend-dev | — (oportunidade) | aberta |
| G3 | oportunidade | Sem variante JS do snippet (`@langchain/openai`, `configuration.baseURL`); a aba LangChain só mostra Python (`framework-snippets.ts:456,471`). | frontend-dev | — (oportunidade) | aberta |
| G4 | oportunidade | Guia só cobre `ChatOpenAI`; `ChatAnthropic` (`base_url` / `ANTHROPIC_BASE_URL`) poderia usar `/v1/messages` do Thinker, com prompt cache e thinking nativos. Documentar em `conectar-harnesses.md`. | frontend-dev | — (oportunidade) | aberta |
| G5 | degradação | `langchain-openai` ≥ 1.8.4 só retenta/faz fallback de erro dentro do stream com `server_error`; no `/v1/responses` o Thinker manda `code` = motivo interno (`upstream_error`, `stream_idle_timeout`...), e o LangChain trata como falha permanente. Sugestão: `code:"server_error"` para 5xx/transitórios no modo `responses` de `writeStreamError` (`proxy.controller.ts:1373-1381`). | backend-dev | [#732](https://github.com/patrickbrandao/thinker/issues/732) | aberta |
| G6 | oportunidade | Modo LangSmith gateway: `LANGSMITH_GATEWAY=<URL do Thinker>` + `LANGSMITH_GATEWAY_API_KEY=thk_...` apontaria todas as integrações (ChatOpenAI em `/openai/v1`, ChatAnthropic em `/anthropic/v1/messages`, DeepSeek, xAI, Mistral...) sem mudar código, e já liga `stream_usage`. Exige aliases de rota no Thinker; API privada do LangChain, pode mudar. | backend-dev | — (oportunidade) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa. Fontes lidas em clone raso de `main` (commits f1ca47a e e95d84f). Contrato escrito, código mapeado, 4 lacunas (1 issue: #380).
- 2026-12-09: revisão periódica. `main` 68cf43f (Python) e ce940e2 (JS). Novidades: erro em stream retentável só com `server_error`, `stream_chunk_timeout` cobre abertura do stream, `strict:false` em tools do Responses, usage do ChatAnthropic só do `message_delta`, `langsmith_gateway` com cabeçalhos. Embeddings agora servido pelo Thinker. G1 marcada resolvida; novas G5 (#732) e G6. `### Formato na rede` escrito a partir do código dos SDKs (nível `doc`).
