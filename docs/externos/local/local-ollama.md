---
id: local-ollama
categoria: local
entidade: Ollama
agente: local-ollama
thinker_ids: [ollama]
revisado_em: 2026-12-12
versao_observada: ollama v0.40.22 (estável, commit e6d2dbc2); docs 2026-12-09
---

# Ollama (runtime local)

Especificação mantida pelo agente `local-ollama` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Ollama v0.40.22 (commit `e6d2dbc2`, 2026-12-10) é a estável. Cadência de 1 a 3 releases por semana, sempre 0.40.x. Nenhuma quebra de API desde o corte (2026-11-04).
- Serve API nativa (`/api/*`), OpenAI-compatível (`/v1/*`, incluindo `/v1/responses`, embeddings e áudio) e Anthropic-compatível (`/v1/messages`).
- O Thinker usa `/v1/chat/completions`, lista modelos por `/api/tags` e sonda `/api/version`, `/api/ps`, `/api/show`. O raciocínio do Ollama vem no campo `reasoning` (não `reasoning_content`) e o Thinker não o normaliza nem o devolve no histórico (G5, #721). `keep_alive` é aceito também em `/v1/chat/completions` (G4).
- Os níveis de raciocínio de cada modelo são legíveis: `POST /api/show` devolve `thinking: {values, default}` desde v0.34.3. Ver "Parâmetros e raciocínio por modelo".

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Ollama repository and releases | <https://github.com/ollama/ollama> | v0.40.22 (commit `e6d2dbc2`, 2026-12-10), código lido nesta tag |
| API docs | <https://docs.ollama.com/api> (fonte: `docs/api.md` em v0.40.21) | 2026-12-09 |
| OpenAI compatibility | <https://docs.ollama.com/api/openai-compatibility> (fonte: `docs/api/openai-compatibility.mdx` em v0.40.21) | 2026-12-09 |
| Anthropic compatibility | <https://docs.ollama.com/api/anthropic-compatibility> (fonte: `docs/api/anthropic-compatibility.mdx` em v0.40.21) | 2026-12-09 |
| FAQ (rede, keep_alive, contexto) | <https://docs.ollama.com/faq> | 2026-12-09 |
| Context length | <https://docs.ollama.com/context-length> (fonte: `docs/context-length.mdx`) | 2026-12-09 |
| Thinking | <https://docs.ollama.com/capabilities/thinking> | 2026-11-04 |
| Código OpenAI/Anthropic compat | `openai/openai.go`, `middleware/openai.go`, `anthropic/anthropic.go`, `server/routes.go` em `ollama/ollama` | v0.40.22 (OpenAI e nativo); v0.40.21 (Anthropic) |
| Código de raciocínio e padrões | `server/model_thinking.go`, `model/renderers/`, `types/model/thinking.go`, `types/model/generation.go`, `api/types.go`, `llm/llama_server.go`, `mlxrunner/` em `ollama/ollama` | v0.40.22 |
| llama.cpp embutido | `tools/server/` em `ggml-org/llama.cpp` (versão fixada em `LLAMA_CPP_VERSION`) | b13085 |

## Contrato

### Versões

- Última estável v0.40.22 (tag no commit `e6d2dbc2`, 2026-12-10; a página da release mostra 2026-12-05, data do rascunho). Anteriores: 0.40.21 (12-04), 0.40.20 (11-28), 0.40.19 (11-26), 0.40.18 (11-24), 0.40.17 (11-10), 0.40.16 (11-09), 0.40.15 (11-03). Fonte: <https://github.com/ollama/ollama/releases>.
- Mudanças relevantes para gateways desde o corte:
  - v0.40.20: ids de resposta OpenAI (`chatcmpl-`, `cmpl-`, Responses) passam a usar `crypto/rand.Text()` em vez de 999 valores possíveis (PR #20077, #20080); falha depois de iniciado o stream em `/v1/chat/completions` e `/v1/completions` agora emite um frame SSE de erro seguido de `data: [DONE]` (PR #20105); chamadas de ferramenta malformadas do Gemma 4 viram erro em vez de serem descartadas em silêncio (PR #20046, #20049). `/api/show` ganha `serving_context_length` (PR #17058).
  - v0.40.17: desligar thinking mapeia para o nível mais baixo suportado pelo modelo; definições de ferramenta preservam palavras-chave de JSON Schema que o Ollama não modela; MLX no Apple silicon atende vários pedidos em paralelo.
  - v0.40.16: `/v1/responses` respeita `truncation` (antes truncava em silêncio; a doc ainda marca como não suportado); `/v1/models` devolve lista vazia em vez de `null`.
  - v0.40.22: modelos MLX passam a respeitar `stop` (antes ignoravam, PR #20051); Qwen4 anuncia só `off`, `low`, `high`, `xhigh` (PR #20178, #20185); `openai/openai.go` sem mudança no Chat Completions em relação a v0.40.21.
- v0.40.14 fez os endpoints OpenAI respeitarem os padrões de amostragem do modelo quando o cliente não manda `temperature`/`top_p`.

### APIs

| API | Caminhos | Observações |
|---|---|---|
| Nativa | `/api/chat`, `/api/generate`, `/api/embed`, `/api/tags`, `/api/ps`, `/api/show`, `/api/version` | `keep_alive` e `options.num_ctx` por pedido. Raciocínio em `message.thinking` (chat) ou `thinking` (generate). |
| OpenAI | `/v1/chat/completions`, `/v1/responses` (sem estado), `/v1/completions`, `/v1/models`, `/v1/models/{model}`, `/v1/embeddings`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `/v1/audio/translations` | Base `http://localhost:11434/v1/`; chave ignorada no servidor local. |
| Anthropic | `/v1/messages` | Header `anthropic-version: 2023-06-01`. |

`/v1/chat/completions`: a lista do que é mapeado, ignorado ou rejeitado está em "Parâmetros e raciocínio por modelo".

`/v1/responses`: sem `previous_response_id`/`conversation`; extensão `think`. `/v1/messages`: `tool_choice` e `metadata` são lidos mas ignorados (doc); sem `cache_control`, `count_tokens`, batches, PDF; `thinking.type` enabled/disabled liga/desliga (modelos que não desligam usam o nível mais baixo); `budget_tokens` aceito sem efeito; `output_config.effort` aplicado com os nomes do modelo.

### Modelos e carregamento

- `GET /api/tags`: baixados (`name`, `model`, `size`, `details.*`). `GET /api/ps`: carregados (`expires_at`, `size_vram`, `context_length`). `POST /api/show {model}`: `capabilities` (`completion`, `vision`, `tools`, `thinking`, ...), `model_info.<arch>.context_length` (máximo da arquitetura), `serving_context_length` (v0.40.20+; contexto fixo por `num_ctx` do Modelfile ou `OLLAMA_CONTEXT_LENGTH`, só GGUF, ausente quando o contexto é automático), `parameters`, `thinking {values, default}` (v0.34.3+), `renderer`, `parser` e, desde v0.40.21, `licenses`. `/api/tags` traz `capabilities` por modelo desde v0.30.0, mas não `thinking` nem `parameters`.
- Id `nome:tag`; `:latest` implícito. `ollama cp` cria alias.
- Carregamento sob demanda no primeiro pedido. Descarga após `keep_alive` (padrão `5m`; `OLLAMA_KEEP_ALIVE` global). `keep_alive` por pedido em `/api/chat`, `/api/generate`, `/api/embed` e, como extensão, em `/v1/chat/completions` (duração `"10m"`, segundos, negativo = fixo, `0` = descarrega). Fonte: FAQ e `openai/openai.go@v0.40.21` (`ChatCompletionRequest.KeepAlive`, já presente em v0.40.14).
- Contexto padrão por VRAM: menos de 24 GiB = 4k, 24-48 GiB = 32k, 48 GiB ou mais = 256k; `OLLAMA_CONTEXT_LENGTH` sobrescreve; `ollama ps` mostra o contexto alocado. A FAQ ainda diz "4096" (desatualizada). Fonte: `docs/context-length.mdx` e `envconfig/config.go` em v0.40.21.
- Concorrência: `OLLAMA_MAX_LOADED_MODELS` (3 x GPUs, 3 em CPU), `OLLAMA_NUM_PARALLEL` (0 = padrão do backend: 1, ou automático no MLX/Metal), `OLLAMA_MAX_QUEUE` (512, depois 503).

### Capacidades por família de modelo

- Tools e thinking dependem do modelo; usar `capabilities` de `/api/show` (ou `/api/tags`, v0.30.0+). Valores: `completion`, `tools`, `insert`, `vision`, `embedding`, `thinking`, `image`, `audio`, `decision`, `speech` (`types/model/capability.go@v0.40.22`).
- Thinking: `think` nativo aceita `true`, `false`, `null` ou um nome da lista do modelo. Rota OpenAI: ver a subseção seguinte.
- Modelos novos nas releases: Ripple Preview (65B), Inkling 2 Mini (só Apple silicon), Medgemma 2, Molmo 3 (só Apple silicon), Qwen4-35B-A3B.

### Parâmetros e raciocínio por modelo

Tudo lido no código de v0.40.22 (nada sondado). Não vale para modelos `:cloud` servidos pelo Ollama local: `cloudPassthroughMiddleware` repassa o corpo cru para ollama.com antes do mapeamento (`server/routes.go`, `server/cloud_proxy.go`); ver o dossiê `sub-ollama-cloud`.

#### Parâmetros de `/v1/chat/completions`

O decodificador ignora campos desconhecidos sem erro (`ShouldBindJSON` sem `DisallowUnknownFields`); tipo errado em campo conhecido dá 400. O Ollama não valida faixa, exceto `top_logprobs`: as faixas abaixo são a semântica do amostrador, não um limite imposto.

| Campo | Vira | Tipo e faixa útil | Padrão embutido | Situação |
|---|---|---|---|---|
| `temperature` | `temperature` | float, 0 ou mais (0 = guloso) | 0.8 (antes da v0.40.14, a rota OpenAI forçava 1.0 quando omitido, por cima do Modelfile) | honrado |
| `top_p` | `top_p` | float, 0 a 1 | 0.9 (antes da v0.40.14, 1.0 forçado quando omitido) | honrado |
| `seed` | `seed` | int; negativo = aleatório | -1 | honrado |
| `stop` | `stop` | string ou lista; itens não string são descartados | nenhum | honrado; em modelos MLX só desde v0.40.22 |
| `max_tokens` | `num_predict` | int, 1 ou mais | -1 (GGUF: até 10 vezes o contexto; MLX: o que resta do contexto) | honrado |
| `frequency_penalty`, `presence_penalty` | iguais | float (convenção -2 a 2) | 0 | honrados |
| `response_format` | `format` | `json_object`, ou `json_schema` (só `json_schema.schema` é lido; `name` e `strict` ignorados) | texto livre | honrado |
| `reasoning_effort`, `reasoning.effort` | `think` | ver abaixo | o do modelo | honrados; se o objeto `reasoning` existir, `reasoning_effort` é ignorado mesmo com `reasoning.effort` vazio |
| `logprobs`, `top_logprobs` | iguais | bool; int 0 a 20 (fora disso 400); `top_logprobs` só age com `logprobs: true` | desligado | honrados no código (v0.12.11+); a doc diz não suportado |
| `keep_alive` | `keep_alive` | string de duração Go com unidade (`"10m"`) ou número JSON em segundos; negativo = fixo; 0 = descarrega. String sem unidade (`"300"`, `"-1"`) dá 400 (`Duration.UnmarshalJSON`); `"0"` é aceita | `5m` ou `OLLAMA_KEEP_ALIVE` | honrado (v0.35.0+) |
| `tools`, `stream`, `stream_options.include_usage` | iguais | | | honrados |
| `max_completion_tokens` | nada | | | **ignorado em silêncio**: converter para `max_tokens` |
| `top_k`, `min_p`, `repeat_penalty`, `typical_p`, `repeat_last_n` | nada | | `top_k` 40, `min_p` 0, `repeat_penalty` 1.0 (era 1.1 até v0.32.9) | **ignorados em silêncio**: só Modelfile ou `/api/chat` |
| `options`, `num_ctx`, `think`, `format` | nada | | | **ignorados em silêncio** nesta rota |
| `tool_choice`, `parallel_tool_calls`, `n`, `logit_bias`, `user`, `verbosity` | nada | | | **ignorados em silêncio** |

Fonte: `ChatCompletionRequest` e `FromChatRequest` (`openai/openai.go`), `ChatMiddleware` (`middleware/openai.go`), `DefaultOptions` (`api/types.go`), `mlxrunner/server.go`, `llm/llama_server.go`.

#### Padrões reais de um modelo

Ordem de precedência (`modelOptionsWithEmbeddingBatchDefault`, `server/routes.go`): padrão embutido, depois os do autor do modelo (`GenerationDefaults`, v0.33.3+), depois `PARAMETER` do Modelfile, depois o pedido.

- Modelfile: `/api/show` `parameters`, string com uma linha `nome valor` por parâmetro, em ordem aleatória; strings entre aspas; `stop` repete a linha.
- Autor, GGUF: não aparece em `parameters`, mas está em `model_info` como `general.sampling.temp`, `.top_p`, `.top_k`, `.min_p`, `.typ_p`, `.penalty_last_n`, `.penalty_repeat`, `.penalty_present`, `.penalty_freq`.
- Autor, safetensors/MLX (`generation_config.json`): usado, mas **não exposto** por nenhuma API.

#### Níveis de raciocínio

`/api/show` `thinking: {values:[bool|string], default}` (v0.34.3+, PR #18473) é o contrato efetivo. Ausente quando o Ollama não conhece os controles (template Go fora da lista interna, GGUF servido pelo template Jinja, modelo com renderer sem descritor). Valores na v0.40.22, já com o ajuste do servidor que liga por padrão os modelos alternáveis:

| Renderer (`/api/show` `renderer`) | `values` | `default` |
|---|---|---|
| gpt-oss (harmony, sem `renderer`) | low, medium, high | medium |
| `qwen4` | false, off, low, high, xhigh | high |
| `qwen3.8` | false, low, medium, xhigh | medium |
| `deepseek-v41` | false, true, low, medium, high, max | true |
| `glimmer` | false, none, minimal, low, medium, high, xhigh, ultra, max | high |
| `inkling2` | false, none, minimal, low, medium, high, xhigh, max | high |
| `nemotron-3.5-nano`, `nemotron-3.5-super` | false, true, medium | true |
| `qwen3.5`, `qwen3-vl-thinking`, `gemma4*`, `glm-4.7`, `deepseek3.1`, `cogito`, `cohere`, `laguna`, `poolside-v1`, `mimo-v2.6`, `nemotron-3-nano`, `lfm3`, `ornith` | false, true | true |
| `olmo3-think`, `olmo3-32b-think`, `lfm2-thinking` | true | true |
| `qwen3-coder`, `qwen3-vl-instruct`, `olmo3`, `functiongemma`, `glm-ocr`, `lfm2`, e todo renderer cujo modelo não tem a capacidade `thinking` | false | false |

Valores aceitos na rota OpenAI, por versão: `low`/`medium`/`high` (v0.11.5), `none` (v0.12.4), `max` (v0.22.0), `minimal`/`xhigh`/`ultra` (v0.32.11), nomes próprios do modelo (v0.34.3).

Efeito de um esforço (`ThinkingFromReasoningEffort`, `ResolveThinking`, `ChatHandler`):

| Caso | Nome listado | Nome não listado | `none` |
|---|---|---|---|
| Renderer com níveis | aplicado exatamente | cai no `default`, sem erro (ex.: `xhigh` no `deepseek-v41` vira o padrão, não `max`) | desliga |
| Renderer só liga/desliga | n/a | qualquer esforço liga (sem diferença entre níveis) | desliga; nos que só têm `true`, continua ligado |
| gpt-oss | aplicado | `minimal` vira low; `xhigh`, `ultra`, `max` viram high; outro nome dá 400 | vira low (v0.40.17+); não desliga |
| Com `thinking` mas sem renderer (ou renderer sem descritor: `ripple`, `molmo3`, `flint`) | low, medium, high, max ligam; o nível só muda algo se o template o usar | `minimal` vira low; `xhigh`/`ultra` viram max; outro nome dá 400 `invalid reasoning value` | desliga, se o template permitir |
| Sem `thinking`, com renderer que tem descritor (v0.34.3+; antes, 400) | n/a | ignorado | aceito, sem efeito |
| Sem `thinking`, sem renderer ou sem descritor (a maioria dos modelos antigos) | n/a | **400** `"<modelo>" does not support thinking` | aceito, sem efeito |

O relaxamento que evita esse 400 (`relax_thinking`) existe em `/v1/messages` e `/v1/responses`, não em `/v1/chat/completions`. Regra segura: só enviar esforço diferente de `none` a modelo com a capacidade `thinking`.

Para montar a lista de níveis: (1) sem `thinking` nas `capabilities`, nenhum; (2) com `thinking.values`, usar os nomes, escrever `false` como `none` e descartar `off`/`none` repetidos; `true` não tem nome na rota OpenAI (omitir o campo, ou enviar `high` nos só liga/desliga; no `nemotron-3.5-*`, `high` não é listado e cai no padrão `true`, enquanto `medium` é um esforço reduzido); sem `false` na lista não oferecer "desligado"; (3) sem `thinking.values` (servidor antigo ou template próprio), família `gptoss`/`gpt-oss` = low, medium, high; as demais = liga/desliga.

#### Capacidade ausente e estouro de contexto

- `tools` em modelo sem `tools`: 400 `<nome completo> does not support tools` (`CheckCapabilities`, `scheduleError`).
- Imagem em modelo sem `vision`: não há checagem de capacidade no chat; o erro vem do runtime. GGUF: 500 com `image input is not supported...` (template Jinja) ou `Multimodal data provided, but model does not support multimodal requests.` (renderer ou template Go). MLX: 400 `this model does not support image input`. Status inferido de `ex_wrapper` em llama.cpp b13085 e de `mlxrunner/server.go`. URL `http(s)` e formatos fora de jpeg, jpg, png, webp: 400.
- Contexto estourado, GGUF: em silêncio, remove as mensagens mais antigas (mantém as de sistema e a última). Se a última sozinha não cabe: com renderer ou template Go o prompt é cortado no meio, ou 400 `the prompt is longer than the context length...` quando o modelo não permite deslocamento de contexto (`deepseek2`); com template Jinja, ou com projetor de visão, 400 `request (N tokens) exceeds the available context size (N tokens)...`. Durante a geração o contexto desliza em vez de parar, exceto com projetor ou `deepseek2`. Não há aviso na resposta: o único sinal é `usage.prompt_tokens` menor que o esperado.
- Mensagem com `content: null` (ou ausente) e sem `tool_calls` dá 400 `invalid message content type`, mesmo com `reasoning`; enviar `""` (`FromChatRequest`).
- Janela em modelos MLX: o contexto que `/api/ps` mostra (faixa de VRAM ou `num_ctx`) é um limite recomendado; o corte real é o máximo do modelo (`mlxrunner/client.go` `softContextLength`, `mlxrunner/pipeline.go`).
- `/api/ps` `context_length` pode ser de outro cliente: com `num_ctx` do Modelfile ou `OLLAMA_CONTEXT_LENGTH`, um pedido pela rota OpenAI recarrega o modelo GGUF com o valor fixo (`reloadReason`, `server/sched.go`). Por isso `serving_context_length`, quando presente, vale mais que `/api/ps`. Um `num_ctx` acima do máximo é limitado ao máximo da arquitetura.
- Contexto estourado, MLX: não trunca; 400 `input length (N tokens) exceeds the model's maximum context length (N tokens)`.

### Rede e Docker

- Bind padrão `127.0.0.1:11434`; `OLLAMA_HOST=0.0.0.0:11434` expõe. CORS por `OLLAMA_ORIGINS`. Sem autenticação embutida.
- De um contêiner: `host.docker.internal` (Podman: `host.containers.internal`) com Ollama em `0.0.0.0`. Docker Desktop no macOS não dá GPU ao Ollama em contêiner.

### Novidades aproveitáveis

- `keep_alive` direto na rota OpenAI (G4): manter modelo quente ou descarregar sem mudar para `/api/chat`.
- `thinking` e `serving_context_length` de `/api/show` para níveis e janela por modelo (G8).
- `prompt_tokens_details.cached_tokens` no uso (reuso de cache de prompt) para estatística de cache local.
- `/v1/responses` e `/v1/embeddings` (Thinker não tem rota de embeddings, ver #365).

### Formato na rede

Ollama local não tem host público: nenhuma sonda feita (não havia servidor em `localhost:11434` na máquina de pesquisa em 2026-12-09 nem em 2026-12-12). Nenhuma captura em `docs/externos/capturas/local-ollama/`.

#### POST /v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `reasoning: {effort}`, `keep_alive`. Mensagens do assistente aceitam `reasoning` (string, vira `thinking` do histórico); `reasoning_content` é ignorado. `tool` aceita `tool_call_id` (o nome da ferramenta é deduzido do id). O histórico `reasoning` só é lido quando `content` é string, ou quando a mensagem tem `tool_calls`; com `content` em lista e sem `tool_calls` ele se perde. Cada renderer decide se o reapresenta ao modelo. `tool_choice`, `n`, `logit_bias`, `user`, `max_completion_tokens` e demais campos desconhecidos ignorados. Imagem só `data:` base64. | sdk `ollama/ollama@v0.40.22` `openai/openai.go`; doc <https://docs.ollama.com/api/openai-compatibility> (2026-12-09) | não verificado em produção |
| Resposta | `{id:"chatcmpl-<rand>", object:"chat.completion", system_fingerprint:"fp_ollama", choices:[{index:0, message:{role, content, reasoning?, tool_calls?}, finish_reason, logprobs?}], usage, timings?}`. `finish_reason` = `done_reason` do runtime (`stop`, `length`, ...); `stop` com tool_calls vira `tool_calls`. Extra `timings` (`prompt_n`, `predicted_per_second`, ...). | sdk `openai/openai.go` `ToChatCompletion` | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `total_tokens`; `prompt_tokens_details.cached_tokens` só quando o runtime informa. Sem tokens de raciocínio separados (ficam em `completion_tokens`). | sdk `openai/openai.go` `ToUsage` | não verificado em produção |
| Stream | SSE só `data:`. Primeiro chunk com `role:"assistant"`; quando um evento do runtime traz raciocínio e conteúdo juntos, vira dois chunks (primeiro `delta.reasoning`, depois `content`/`tool_calls`). Chunk final separado com `delta:{}` e `finish_reason`; com `include_usage`, mais um chunk `choices:[]` com `usage` e `timings`; depois `data: [DONE]`. Erro após HTTP 200 (v0.40.20+): `data: {"error":{"message","type":"api_error","param":null,"code":null}}` seguido de `data: [DONE]`. Sem keep-alive. | sdk `middleware/openai.go` (ChatWriter), PR #20105 | não verificado em produção |
| Ferramentas | Chamadas chegam completas, não em fragmentos de argumentos: cada `delta.tool_calls[]` traz `{index, id, type:"function", function:{name, arguments:"<json inteiro>"}}`. Id gerado pelo servidor: `call_` + 8 caracteres `[a-z0-9]` (ou o id que o parser do modelo fornecer). Paralelas: várias entradas com `index` distintos, no mesmo chunk ou em chunks seguidos; não há chave para desligar. Resultado: `role:"tool"` com `tool_call_id`. Chamada malformada pode virar erro (Gemma 4, v0.40.20). | sdk `openai/openai.go` `ToToolCalls`, `server/routes.go` `toolCallId` | não verificado em produção |
| Raciocínio | Campo `reasoning` (string) em `message` e `delta`; não existe `reasoning_content` nem assinatura. Para manter o histórico, devolver o texto em `messages[].reasoning` do assistente. | sdk `openai/openai.go` (`Message.Reasoning`, `FromChatRequest`) | não verificado em produção |
| Erro | `{error:{message, type, param:null, code:null}}`; `type` = `invalid_request_error` (400), `not_found_error` (404, ex.: modelo não baixado) ou `api_error`. Sem request-id nem retry headers. Fila cheia: 503. Erro do runtime antes do primeiro byte do stream mantém o status HTTP próprio. | sdk `openai/openai.go` `NewError`; FAQ | não verificado em produção |

#### POST /v1/messages (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `tool_choice` (incl. `disable_parallel_tool_use`) e `metadata` lidos e ignorados; `cache_control` ignorado; `thinking.budget_tokens` sem efeito; `output_config.effort` aplicado. Tools aceitam `defer_loading`. | sdk `anthropic/anthropic.go@v0.40.21`; doc anthropic-compatibility (2026-12-09) | não verificado em produção |
| Resposta / Uso | `usage` com `input_tokens`, `output_tokens` e `cache_read_input_tokens` opcional; sem `cache_creation_input_tokens`. | sdk `anthropic/anthropic.go` | não verificado em produção |
| Ferramentas | `tool_use.id` vem do runtime (`call_xxxxxxxx`, não `toolu_`); id de server tool `srvtoolu_`. | sdk `server/routes.go`, `middleware/anthropic.go` | não verificado em produção |
| Raciocínio | Blocos `thinking` com `signature` (vazia ou sem verificação; não confirmado). | sdk `anthropic/anthropic.go` | não verificado em produção |
| Erro | `{type:"error", error:{type, message}, request_id?}`; no stream, evento `error`. | sdk `anthropic/anthropic.go`, `middleware/anthropic.go` | não verificado em produção |

#### POST /api/chat (nativo, NDJSON; o Thinker não usa para inferência)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, messages:[{role, content, images?, thinking?, tool_calls?, tool_name?, tool_call_id?}], tools?, think?, format?, options?{num_ctx, num_predict, temperature, ...}, stream? (padrão true), keep_alive?, logprobs?}` | sdk `api/types.go@v0.40.21` | não verificado em produção |
| Resposta / Stream | Um objeto JSON por linha: `{model, created_at, message:{role, content, thinking?, tool_calls?:[{id, function:{index, name, arguments:{...objeto}}}]}, done}`; o último tem `done:true`, `done_reason`, `total_duration`, `load_duration`, `prompt_eval_count`, `prompt_eval_cached_count?`, `eval_count`. Erro no meio do stream: linha `{"error":"..."}`. | sdk `api/types.go` | não verificado em produção |

## Como o Thinker implementa hoje

- Tile `ollama` built-in, `requiresApiKey: false`, `localOnly: true` (`packages/shared/src/providers.ts:417`); setup `ollama pull llama3.1:8b   # then: ollama serve` (`providers.ts:646-648`).
- Base URL `process.env.OLLAMA_HOST || 'http://localhost:11434'` (`packages/backend/src/common/constants/ollama.ts:2`); `ollama-cloud` usa `https://ollama.com` (`:5`).
- Inferência do tile `ollama`: `/v1/chat/completions`, formato `openai`, só `Content-Type`, `stream_options.include_usage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:709-715`). Decisões (systemone) em `/v1/systemone` com timeout 30 s (`provider-endpoints.ts:1056-1062`).
- Inferência de servidor local (`custom_providers.local_type = ollama`): `buildCustomEndpoint` (`provider-endpoints.ts:792`) com `endpointKey` `custom`, não `ollama`. Só `llamacpp` recebe `nativeReasoningEffort` (`:809`), então `reasoning_effort` é descartado (`provider-client-converters.ts:506-515`), e `thinking` segue cru e é ignorado pelo Ollama.
- `max_completion_tokens` vira `max_tokens` (`provider-client-converters.ts:523-532`), o que o Ollama exige. Exceção: em `custom`, modelos cujo nome casa com `^(o\d|gpt-[5-9])` mantêm `max_completion_tokens` (`:182,192`); `gpt-oss` não casa.
- Raciocínio na ida (tile `ollama`): `reasoning_effort` repassado (`provider-client-converters.ts:142-153,506-515`); `thinking` Anthropic vira `reasoning_effort` (`none` se desligado, padrão do modelo se ligado) (`:159-163,536-547`). Raciocínio anterior do assistente vai como `reasoning_content` (`anthropic-messages-adapter.ts:146`), que o Ollama ignora.
- Raciocínio na volta: `getOpenAiReasoningStreamFormat` devolve `null` para `ollama`/`ollama-cloud` e lê só `reasoning_content` para `custom` (`reasoning-format.ts:131-145`); o adaptador Messages lê só `reasoning_content` (`anthropic-messages-adapter.ts:520,663`). O `reasoning` do Ollama passa cru para clientes OpenAI e se perde para clientes Anthropic.
- Política de parâmetros: remove `user`, `n`, `logit_bias`, `logprobs`, `top_logprobs`, `tool_choice` para `ollama`/`ollama-cloud` (`param-policy.ts:326-336`); não se aplica a servidores locais (`custom`), onde o próprio Ollama os ignora.
- `keep_alive`/`num_ctx`: nunca enviados (nenhuma referência no backend). Modelos frios: warm-up de stream de 60 s para provedores locais (`stream-warmup.ts:14,74`).
- Descoberta: `GET {OLLAMA_HOST}/api/tags`, remove `:latest` (`model-discovery/provider-model-fetcher.service.ts:936,1675`); sincronização no boot em `database/ollama-sync.service.ts`.
- Servidores locais do tipo Ollama: `LOCAL_SERVER_TYPE_DEFAULTS.ollama` (`common/constants/local-servers.ts:183`); sonda `/api/ps` (contexto carregado), `/api/show` (capabilities, `<arch>.context_length`, `num_ctx`), descarta modelos sem `completion` (`routing/custom-provider/local-server-probe.ts:156-205`); não lê `thinking` nem `serving_context_length`.
- Inferência de provedor: id com `:` sem `/` vira `ollama` (`packages/shared/src/provider-inference.ts:73`).

Pontos no código:

- `packages/backend/src/common/constants/ollama.ts`
- `packages/backend/src/common/constants/local-servers.ts`
- `packages/shared/src/providers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/stream-warmup.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/custom-provider/local-server-probe.ts`
- `packages/backend/src/database/ollama-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/proxy-servers/proxy-egress.service.ts`
- `packages/backend/src/routing/dto/custom-provider.dto.ts`
- `packages/backend/src/routing/provider.controller.ts`
- `packages/backend/src/routing/routing-core/provider-key.service.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/api/routing.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/shared/src/provider-inference.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `reasoning_effort` e `thinking` eram descartados para `ollama`/`ollama-cloud`. Arquivos: `provider-client-converters.ts`. | providers | [#449](https://github.com/patrickbrandao/thinker/issues/449) | resolvida (normalização de reasoning na entrada e na saída) |
| G2 | degradação | Contexto padrão do Ollama (hoje 4k/32k/256k por VRAM) trunca em silêncio; o Thinker anunciava `<arch>.context_length`. Arquivo: `local-server-probe.ts`. | backend-dev | [#450](https://github.com/patrickbrandao/thinker/issues/450) | resolvida (janela efetiva do /api/ps ou num_ctx; OLLAMA_CONTEXT_LENGTH documentado) |
| G3 | degradação | `tool_choice`, `n`, `logit_bias`, `logprobs`, `user` seguiam no pedido. | providers | [#338](https://github.com/patrickbrandao/thinker/issues/338) | resolvida (mesma regra do Ollama Cloud aplicada ao Ollama local) |
| G4 | oportunidade | `keep_alive` é aceito em `/v1/chat/completions` (extensão do Ollama, código v0.40.21); o Thinker nunca o envia. Permitiria fixar ou liberar o modelo por conexão sem trocar para `/api/chat` e reduzir cargas a frio. `num_ctx` continua só pela API nativa. Arquivos: `provider-endpoints.ts:709-715`, `local-server-probe.ts`. Sugestão: campo opcional `keep_alive` na conexão Ollama, injetado no corpo. Sem issue. | backend-dev | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G5 | degradação | O Ollama devolve o raciocínio em `message.reasoning`/`delta.reasoning` e só lê `reasoning` no histórico. O Thinker não normaliza `reasoning` para `ollama`/`ollama-cloud`/servidores locais Ollama (`reasoning-format.ts:131-145`), então clientes Anthropic perdem os blocos `thinking` (`anthropic-messages-adapter.ts:518,661`), e devolve o raciocínio anterior como `reasoning_content` (`:145`), que o Ollama ignora. Sugestão: formato com `['reasoning_content','reasoning']` como no Cerebras e renomear para `reasoning` na ida. Relacionada a #594. | providers | [#721](https://github.com/patrickbrandao/thinker/issues/721) | resolvida (2026-12-12) para servidores cadastrados e respostas `authType = local`; `ollama-cloud` aberta |
| G6 | oportunidade | O código aceita `logprobs`/`top_logprobs` em `/v1/chat/completions` (a doc diz não suportado); o Thinker os remove (`param-policy.ts:310`). Baixo valor; confirmar com captura antes de liberar. Sem issue. | providers | — | aberta |
| G7 | degradação | Servidores locais Ollama (`local_type = ollama`) usam `endpointKey` `custom`: `reasoning_effort` é descartado e `thinking` não vira esforço, ao contrário do tile `ollama` (G1). Ao liberar, respeitar a regra do 400 para modelos sem `thinking`. Arquivos: `provider-endpoints.ts:792-812`, `provider-client-converters.ts:506-547`. Sem issue (em implementação em 2026-12-12). | providers | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G8 | oportunidade | `/api/show` traz `thinking {values, default}` (níveis por modelo) e `serving_context_length` (janela fixa); a sonda não os lê. Arquivo: `local-server-probe.ts:156-205`. Sem issue (em implementação em 2026-12-12). | backend-dev | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G9 | quebra | Pedidos que o Ollama recusa com 400 e o Thinker envia a servidores locais: turno do assistente só com raciocínio vai com `content: null` (`anthropic-messages-adapter.ts:144`, `local-runtime-wire.ts:99-104`); `keep_alive` digitado sem unidade (`local-runtime-params.ts:98-105`). Sugestão: `content: ""` e converter número em texto para número. Sem issue. | providers | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G10 | degradação | Janela: `/api/ps` vence `serving_context_length` (`local-server-probe.ts:213-215`), `num_ctx` acima do máximo não é limitado, e a janela `loaded` antiga nunca volta a `max` (`packages/shared/src/local-model.ts:47`). Com contexto automático e modelo descarregado, o máximo da arquitetura é tratado como janela real pelo roteamento. Sem issue. | backend-dev | — | parcial (2026-12-12): `serving_context_length` vence e tudo é limitado ao máximo; janela lida com o modelo carregado é mantida depois que ele sai da memória |
| G11 | degradação | Padrões: `temperature`/`top_p` do modelo são mostrados mesmo em Ollama anterior à v0.40.14, que aplica 1.0 nesta rota; `num_predict` e `seed` do Modelfile não são lidos (`local-model-facts.ts:162-177`). Sem issue. | backend-dev | — | aberta |
| G12 | degradação | A sonda ignora `capabilities`, `details.context_length` e `remote_host` de `/api/tags`: modelos além do 40º ou com `/api/show` recusado ficam sem fatos, e modelos de nuvem listados pelo servidor aparecem como locais (`local-server-probe.ts:149-152,189-231`). Sem issue. | backend-dev | — | parcial (2026-12-12): `capabilities` e `details` de `/api/tags` são usados e os modelos configurados são lidos primeiro; modelos de nuvem ainda aparecem como locais |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (v0.40.14, docs de compatibilidade OpenAI/Anthropic, FAQ, thinking). Contrato preenchido; lacunas G1-G4; issues #449 e #450; G3 vinculada a #338.
- 2026-12-09: revisão periódica (v0.40.15 a v0.40.21, código de `openai/`, `middleware/`, `anthropic/` em v0.40.21). Formato na rede escrito a partir do código (sem sonda nem captura). `keep_alive` confirmado na rota OpenAI (G4 atualizada); contexto padrão por VRAM; G5 (#721) e G6 novas.
- 2026-12-12: revisão dirigida (v0.40.22) para parâmetros e raciocínio por modelo em servidores locais: tabela de parâmetros, níveis de `/api/show`, padrões, capacidade ausente e estouro de contexto. Corrigido: um valor fora da lista só dá 400 em modelo sem metadados. G7 e G8 novas, sem issue a pedido do Principal.
- 2026-12-12: revisão do suporte novo no Thinker (código sem commit). G4, G7 e G8 fechadas e G5 em parte; G9 a G12 novas. Acrescentados: 1.0 forçado antes da v0.40.14, formato de `keep_alive`, `content: null`, limite recomendado do MLX e prioridade de `serving_context_length`.
