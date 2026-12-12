---
id: local-llamacpp
categoria: local
entidade: llama.cpp (llama-server)
agente: local-llamacpp
thinker_ids: [llamacpp]
revisado_em: 2026-12-12
versao_observada: llama.cpp b13171 (commit 88405c1, 2026-12-10; release 2026-12-11); estável v1.1.1 (= b12977)
---

# llama.cpp (llama-server) (runtime local)

Especificação mantida pelo agente `local-llamacpp` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- `llama-server` serve API compatível com OpenAI (`/v1/chat/completions`, `/v1/completions`, `/v1/responses`, `/v1/embeddings`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `WS /v1/realtime`), API compatível com Anthropic (`/v1/messages`, `/v1/messages/count_tokens`) e REST nativa (`/completion`, `/props`, `/slots`, `/health`, `/metrics`, `/tts`, `/v1/systemone`).
- Porta padrão **9931** (bind `127.0.0.1`); imagens Docker oficiais seguem em 8080.
- Novidades desde b12098 com efeito no Thinker: guarda contra DNS rebinding que devolve 403 quando `--cors-origins` não é `*` e o `Host` não é loopback (b12311, G7); níveis de `reasoning_effort` rejeitados pelo template agora voltam 400 e aparecem em `chat_template_caps.reasoning_effort_rejected` (b12431, G8); `tool_choice` nomeado e `allowed_tools` passam a funcionar (b12731; antes o objeto caía em `auto`); conexões keep-alive após stream corrigidas (b12404); URLs de mídia privadas recusadas por padrão (b12340).
- Modo router (sem `-m`) carrega/descarrega sob demanda e lista modelos com `status.value`, `context_length` e `architecture`; modo de modelo único lista um item e ignora o `model` do pedido.
- Cadência: cerca de 29 builds por dia. Desde novembro há também releases semânticas (`v1.0.0` = b12359, `v1.1.0` = b12774, `v1.1.1` = b12977); os `bNNNN` são publicados como prerelease.
- Detecção por modelo: `GET /props` traz esforço, ferramentas e visão, mas **não** traz um booleano "raciocina" (receita em "Detecção por modelo"). No router, usar sempre `/props?model=<id>&autoload=false`: sem `autoload=false` a leitura **carrega o modelo**.
- Parâmetros: tabela completa em "Parâmetros de `/v1/chat/completions`". Campo desconhecido é ignorado; `null` vale como ausente.
- Lacunas abertas: G2 (#452, reaberta: comando da dica ainda em 8080), G7 (#747), além das oportunidades G3 e G5. Pesquisa lendo código, testes e README das tags `b13099` e `b13171`; nenhum servidor para sondar.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| llama.cpp repository and releases | <https://github.com/ggml-org/llama.cpp> | tag `b13171` (publicada 2026-12-11), commit `88405c1` (2026-12-10); estável `v1.1.1` (2026-12-04) |
| llama-server README | <https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md> | lido na tag `b13099`; diff contra `b12098` |
| Código do servidor (`tools/server/server-http.cpp`, `server-common.cpp`, `server-task.cpp`, `server-chat.cpp`, `server-context.cpp`, `server-models.cpp`) e `common/chat.cpp`, `common/arg.cpp`, `common/common.h` | mesmo repositório | `b13171` (parâmetros, capacidades, router, erros); demais itens `b13099`. Acrescidos: `server-schema.cpp`, `common/jinja/caps.cpp`, `tests/test-chat.cpp`, `tools/server/tests/unit` |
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

- Entre b13099 e b13171 nada mudou em `tools/server` ou `common` que afete Chat Completions (só normalização de blocos Anthropic, jinja e UI).
- Quebra desde o corte: `response_format`/`json_schema` junto com `tools` volta **400** desde b12853 (#31862); ver G9.

Build mínimo dos recursos por modelo (via `git blame` em `b13171`; contagem de commits = número do build):

| Build | Recurso |
|---|---|
| b7218 | `?autoload=` e `/props?model=` no router |
| b7813 | capacidades `supports_tools`, `supports_tool_calls`, `supports_parallel_tool_calls`, `supports_preserve_reasoning` |
| b9076 | `/v1/models` do router repassa os dados do filho carregado (`meta`) |
| b9967 | parâmetro `null` = ausente |
| b9982 | `reasoning_budget_tokens` por pedido (antes só `thinking_budget_tokens`) |
| b10117 | `reasoning_effort: "none"` desliga o raciocínio; antes o campo era ignorado |
| b10434 | demais valores de `reasoning_effort` chegam ao template; `supports_reasoning_effort` |
| b11428 | `architecture.input_modalities` em `/v1/models` (único e router, sem carregar) |
| b11536 | `context_length` no router |
| b11944 | `chat_template_caps.reasoning_effort_levels` |
| b12431 | `reasoning_effort_rejected` e 400 (antes 500) |
| b12969 | `reasoning_effort: "off"` = `"none"` |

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

### Parâmetros de `/v1/chat/completions`

Fonte, salvo indicação: `tools/server/server-schema.cpp` (esquema), `server-common.cpp` (`oaicompat_chat_params_parse`) e `common/common.h` (padrões) em `b13171`. "Ajusta" = valor fora da faixa é trazido ao limite em silêncio; "400" = recusado com `Field '<nome>': Value must be between ...`. Tipo errado também dá 400. Todos os campos são de primeiro nível no corpo.

| Campo | Tipo | Faixa | Padrão | Observação |
|---|---|---|---|---|
| `temperature` | number | ≥ 0, ajusta | 0.8 | 0 = guloso |
| `top_p` | number | 0 a 1, ajusta | 0.95 | 1 = desligado |
| `top_k` | integer | ≥ 0, ajusta | 40 | 0 = desligado |
| `min_p` | number | 0 a 1, ajusta | 0.05 | 0 = desligado |
| `typical_p` | number | sem limite | 1.0 | 1 = desligado; o nome `typ_p` não é aceito |
| `top_n_sigma` | number | sem limite | -1 | < 0 = desligado |
| `repeat_penalty` (alias `repetition_penalty`, b12903) | number | > 0 finito, senão 400 | 1.0 | 1 = desligado; erro vem de `common/sampling.cpp` |
| `repeat_last_n` | integer | ≥ 0, senão 400 | 64 | 0 = desligado; `-1` não vale mais |
| `presence_penalty`, `frequency_penalty` | number | finito | 0 | sem a faixa -2..2 da OpenAI |
| `seed` | integer | uint32 | 4294967295 | esse valor (ou -1) = aleatória |
| `stop` | string ou lista | — | `[]` | vazio volta ao padrão da linha de comando |
| `n_predict` > `max_completion_tokens` > `max_tokens` | integer | ≥ -1, senão 400 | -1 (ou `-n` do servidor) | nessa precedência; -1 = até encher o contexto; 0 = só avalia o prompt |
| `n` (nome nativo `n_cmpl`) | integer | 1 a `--parallel`, senão 400 | 1 | `--parallel` automático = 4 |
| `mirostat` | integer | 0 a 2, ajusta | 0 | com `mirostat_tau` (5.0) e `mirostat_eta` (0.1), sem limite |
| `dry_multiplier` | number | sem limite | 0 | 0 = desligado |
| `dry_base` | number | < 1 volta ao padrão | 1.75 | |
| `dry_allowed_length` / `dry_penalty_last_n` | integer | ≥ 0, senão 400 | 2 / 64 | |
| `dry_sequence_breakers` | lista de strings | não vazia, senão 400 | `["\n", ":", "\"", "*"]` | |
| `xtc_probability` / `xtc_threshold` | number | 0 a 1, ajusta | 0 / 0.1 | limiar > 0.5 desliga |
| `dynatemp_range` / `dynatemp_exponent` | number | sem limite | 0 / 1 | |
| `cache_prompt` | boolean | — | true | |
| `response_format` | objeto | `text`, `json_object` (+ `schema`), `json_schema`; outro tipo 400 | — | `json_object`/`json_schema` com `tools` ativas: 400 (b12853); `text` passa |
| `grammar` / `json_schema` | string GBNF / objeto | — | — | os dois juntos: 500; `grammar` com `tools`: 400; com `ignore_eos`: 400 (b12489) |
| `logprobs` + `top_logprobs` | boolean + integer | — | false; 20 | `top_logprobs` sem `logprobs`: 400; `logprobs` com `tools` e `stream`: 400 |
| `parallel_tool_calls` | boolean | — | `supports_parallel_tool_calls` do template | o padrão não é sempre `true` |
| `tool_choice` | string ou objeto | `auto`, `none`, `required`, nomeado, `allowed_tools` | `auto` | |
| `reasoning_effort` | string | ver "Esforço e raciocínio" | padrão do template ou `--reasoning-effort` | |
| `chat_template_kwargs` | objeto | — | `{}` | soma-se a `--chat-template-kwargs`; `enable_thinking` precisa ser booleano (string dá 400) |
| `reasoning_budget_tokens` (alternativa `thinking_budget_tokens`) | integer | ≥ -1, senão 400 | -1 (ou `--reasoning-budget`) | o primeiro tem precedência; 0 = encerra o raciocínio na hora; sem efeito se o template não tem marcas de raciocínio |
| `reasoning_format` | string | `auto`, `none`, `deepseek`, `deepseek-legacy` | `--reasoning-format` (`deepseek`) | valor desconhecido dá **500** |
| `reasoning_control` | boolean | — | false | permite `POST /v1/chat/completions/control` |
| `stream_options.include_usage` | boolean | — | false | |

Outros aceitos: `samplers`, `logit_bias`, `ignore_eos`, `min_keep`, `n_keep`, `n_discard`, `t_max_predict_ms`, `adaptive_target`, `adaptive_decay`, `timings_per_token`, `return_progress`, `sse_ping_interval`, `lora`, `id_slot`, `continue_final_message`, `add_generation_prompt`.

- **Desconhecidos são ignorados**: o corpo inteiro é copiado e só os nomes do esquema são lidos (`thinking`, `metadata` etc. não dão erro).
- **Padrões reais do servidor**: `GET /props` → `default_generation_settings.params`, com os mesmos nomes do pedido. Já inclui as flags da linha de comando e os valores de amostragem gravados no GGUF (`common_init_sampler_from_model`; flag explícita vence). Só a amostragem é confiável ali: `n_predict`/`max_tokens` saem sempre -1 e `reasoning_format` sempre `none`, mesmo com `-n` ou `--reasoning-format` (`get_res_props` copia só `params.sampling`). `stop`, `grammar` e `dry_sequence_breakers` não aparecem. Floats vêm com ruído de precisão simples (`0.949999988079071`): arredondar na UI.
- Conteúdo multimodal: `image_url`, `input_audio`, `input_video`/`video_url`; URL http(s) privada exige `--media-allow-private-urls`; arquivo local exige `--media-path` e `file://`.

### Esforço e raciocínio

- `reasoning_effort` de primeiro nível vira `chat_template_kwargs.reasoning_effort` e sobrepõe o valor enviado ali. O template também o recebe como `reasoning_strength` (`common/jinja/caps.cpp`).
- `none` e `off` (b12969) definem `enable_thinking=false`; só chegam ao template como esforço se estiverem em `reasoning_effort_levels`. Não dão 400. Em template que ignora os dois, não fazem nada.
- Outro valor: se está em `reasoning_effort_rejected`, **400** `invalid_request_error` com a lista de níveis. Caso contrário segue ao template, mesmo que seja um texto qualquer. Template que não lê a variável ignora em silêncio (ex.: Qwen3). Só os sete candidatos (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`) são testados; outro texto que o template rejeite dá 500, assim como um nível rejeitado enviado por `chat_template_kwargs`.
- Um esforço diferente de `none` **não** religa o raciocínio desligado por `--reasoning off` ou `enable_thinking:false`. Em Qwen4, `enable_thinking:false` com esforço faz o template levantar erro (500): nunca enviar os dois.
- `reasoning_effort_levels` lista os níveis que o template renderiza de forma distinta; sinônimos ficam só com o mais alto. Um nível fora das duas listas é aceito: ou é sinônimo de um nível mais alto, ou cai no padrão do template. Valores conferidos em `tests/test-chat.cpp`:

| Template | `levels` | `rejected` |
|---|---|---|
| gpt-oss, muse-glimmer | os sete (o texto é inserido como veio) | — |
| Qwen4-35B-A3B | low, high, xhigh | minimal, medium, max (lido no template) |
| DeepSeek-V4 / V4-Flash-0731 | max / high, max | — |
| K2-Horizon | low, medium, high | minimal, xhigh, max |
| Hy3 | low, high | minimal, medium, xhigh, max |
| muse-spark | minimal, low, medium, high | — |
| Inkling-2-Small | none, minimal, low, medium, high, max | não testado |
| Cohere2MoE | none | — |
| Qwen3 | vazio (só liga/desliga) | — |

- Em gpt-oss a lista não prova suporte: o modelo foi treinado só com low, medium e high `(não confirmado nesta revisão)`, e `none` apenas escreve `Reasoning: none` no prompt.

### Detecção por modelo

| Fato | Onde ler | Regra |
|---|---|---|
| Ferramentas | `/props.chat_template_caps` | `supports_tools && supports_tool_calls` (ausente = desconhecido, não falso) |
| Chamadas paralelas | idem | `supports_parallel_tool_calls` |
| Visão | `/v1/models` `architecture.input_modalities` contém `image`, ou `/props.modalities.vision` | funciona no router com o modelo descarregado (lê o mmproj do disco) |
| Níveis de esforço | `/props.chat_template_caps.reasoning_effort_levels` / `_rejected` | ver "Níveis a oferecer" abaixo: `levels` sozinha é curta demais |
| Raciocina? | **não há campo** | verdadeiro se `supports_reasoning_effort`, ou `supports_preserve_reasoning`, ou `/props.chat_template` casa com a expressão abaixo |
| Contexto | `/props.default_generation_settings.n_ctx` ou `/v1/models` `meta.n_ctx` | por pedido (por slot), já limitado ao treino |

- Expressão: `enable_thinking|reasoning_content|reasoning_effort|<think|\[THINK\]|<\|channel\|?>|START_THINKING|thinking`. Testada nos templates de `models/templates` (b13171): nenhum template de raciocínio conhecido escapa, salvo MiniMax-M1 e MiMo-VL, cujos templates não dão pista; falso positivo em Qwen3-ASR.
- **Níveis a oferecer** (corrigido em 2026-12-12; a regra anterior, "oferecer só `levels`", estava errada):
  - b12431 ou mais novo (há `reasoning_effort_rejected`): `levels` mais `low`, `medium` e `high` que não estejam em `rejected`. Um nível igual ao padrão do template não entra em `levels`: Solar-Open-100B tem `levels: ["low"]` e padrão `high`; DeepSeek-V4 tem só `["max"]`. Usar só `levels` rebaixa `high` para `low` no Solar.
  - b11944 a b12430 (há `levels`, não há `rejected`): não dá para separar "igual ao padrão" de "rejeitado"; um nível rejeitado pelo template pode dar 500.
  - b10434 a b11943 (`supports_reasoning_effort: true`, sem a chave `levels`): o esforço funciona, mas os níveis são desconhecidos. Ausente não é lista vazia.
  - `levels` vazia e presente: sem níveis, no máximo liga/desliga.
- **Desligar (`none`)**: vale se o template usa `enable_thinking`, ou se `none` está em `levels` de um template que não insere o texto como veio (Cohere2MoE, Inkling-2-Small). `none` só é testado, e só pode aparecer em `levels`, a partir de um build entre b12432 e b12731. Com os sete níveis listados, `none` não prova nada: Olala desliga, gpt-oss só escreve o texto. Em Hy3 `none` também desliga, sem aparecer em nenhum campo (o esforço é apagado e o padrão do template é `no_think`).
- Confirmação exata do liga/desliga, sem gerar tokens: `POST /apply-template` duas vezes, com `chat_template_kwargs.enable_thinking` `true` e `false`; se `prompt` muda, o modelo tem a chave. No router vai `model` no corpo e `?autoload=false` na URL. Acorda um servidor em sleep.
- `models[].capabilities` (bloco estilo Ollama em `/v1/models` de modelo único) traz só `completion` e `multimodal`: não serve para ferramentas nem raciocínio. `/v1/models` `data[]` não tem `capabilities`.
- `chat_template_caps` descreve o template mesmo com `--no-jinja`; nesse modo `tools` falha (500) e não há campo que denuncie.

**Router.** `GET /props` sem `model` devolve `role: "router"`, `n_ctx: 0`, `params` nulo e nenhuma capacidade. `GET /props?model=<id>` é repassado ao filho:

| Estado do modelo | `autoload=false` | sem `autoload` (padrão ligado) |
|---|---|---|
| `loaded`, `sleeping` | 200 com tudo; não acorda nem conta como uso | igual |
| `loading` | 503 `unavailable_error` `Loading model` (inferido: o filho responde; antes de ele abrir a porta, erro de proxy) | espera carregar |
| `unloaded` | 400 `invalid_request_error` `model is not loaded` | **carrega o modelo** (pode descarregar outro) |

Sem carregar, o router informa apenas visão/áudio (`architecture`) e `context_length`, que é o contexto **de treino** (`n_ctx_train`), não o de execução. Com o modelo carregado, o item de `/v1/models` ganha `meta.n_ctx`, o valor real. Capacidades de template devem ser guardadas na primeira leitura com o modelo carregado.

### Modelos e carregamento

- Modo de modelo único (`-m`/`-hf`): `GET /v1/models` devolve 1 item; `id` = primeiro `--alias` ou nome do arquivo. Campos: `owned_by: "llamacpp"`, `architecture.input_modalities`/`output_modalities`, `meta` (`n_ctx_train`, `n_params`, `size`...), `null` durante o carregamento. O campo `model` do pedido é ignorado e a resposta ecoa o nome do servidor (`server_get_model_name`, `server-common.cpp`; `oaicompat_model = meta->model_name`, `server-context.cpp`, `b13099`).
- `GET /props` (503 até o modelo terminar de carregar): `default_generation_settings.n_ctx`, `total_slots`, `model_path`, `chat_template`, `chat_template_caps` (inclui `reasoning_effort_levels`, do menor ao maior, e `reasoning_effort_rejected`), `modalities`, `voices`, `build_info`, `is_sleeping`. Em router, `/props?model=<id>`.
- Modo router: lista todos os modelos conhecidos (`LLAMA_CACHE`, `--models-dir`, `--models-preset`) com `id`, `aliases`, `tags`, `status{value,args,preset,exit_code,failed}`, `architecture`, `source`, `can_remove`, `context_length` (= `n_ctx_train`), `meta` (só em execução; `meta.n_ctx` é o contexto real), `memory`. `status.value`: `downloading`, `incomplete`, `downloaded`, `unloaded`, `loading`, `loaded`, `sleeping`.
- Roteamento por `model` (POST) ou `?model=` (GET). Autoload ligado (`--no-models-autoload`; `?autoload=`). `--models-max` (padrão 4) com LRU; `--models-memory-margin`.
- Sleep ocioso: `--sleep-idle-seconds` (padrão -1). Desde b12340 (#32133) o servidor fica acordado enquanto uma requisição usa o estado.
- Parâmetros de carga: `-c/--ctx-size`, `-np/--parallel`, `-kvu`, `--cache-ram` (8192 MiB), `--context-shift` (desligado), `-a/--alias`, `--mmproj`; novos: tipo de KV `f8_e4m3`, `--shard`/`--ple`. Contexto não muda por requisição.

### Capacidades por família de modelo

- Template: `--jinja` ligado por padrão; sem template compatível, ChatML. Novos modelos desde o corte: qwen4, MiniCPM5 MoE, Apertus v1.5, clef-omni e vários TTS/ASR (`(não confirmado: lista completa)`).
- Tool calling: com `--jinja` (sem ele, `tools` ou `tool_choice` diferente de `auto` dá 500 `server_error` `tools param requires --jinja flag`). Com jinja e template sem suporte, o pedido volta 200: as ferramentas não entram no prompt e a resposta é texto comum, sem aviso ao cliente; `parallel_tool_calls` depende do template; `tool_choice` nomeado restringe a gramática à ferramenta escolhida e desliga chamadas paralelas (b12731).
- Raciocínio: `--reasoning-format` padrão `deepseek` no código (`common.h`; README diz `auto`) → `message.reasoning_content`; `none` deixa no `content`; `deepseek-legacy` mantém `<think>`. `-rea on|off|auto`, `--reasoning-effort`, `--reasoning-budget`, `--reasoning-preserve` (padrão ligado: o template recebe `preserve_reasoning=true` e mantém o raciocínio de todo o histórico quando suporta). O servidor lê `reasoning_content` em mensagens `assistant` de entrada (`common/chat.cpp`); precisa ser string (`null` dá 500 `Failed to parse messages`) e a mensagem precisa ter também `content` ou `tool_calls`, senão 400.
- Visão e áudio: `--mmproj`; sem ele, parte `image_url` dá **500** `server_error` `image input is not supported - hint: ... you may need to provide the mmproj` (não é 4xx); `/props.modalities`, `architecture.input_modalities`.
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
| Raciocínio | `message.reasoning_content` / `delta.reasoning_content` (com `reasoning_format` padrão; o campo só existe quando há raciocínio). `none`: tudo em `content`, com as marcas. Nunca usa `reasoning` nem `thinking`. Sem assinatura. Com `--reasoning-preserve` (padrão), devolver `reasoning_content` nas mensagens `assistant` mantém o raciocínio no prompt dos templates que suportam. | sdk llama.cpp@b13099 `common/chat.cpp`, `common/arg.cpp` | não verificado em produção |
| Erro | `{"error":{code, message, type}}`; tipos: `invalid_request_error` 400, `authentication_error` 401, `permission_error` 403, `not_found_error` 404, `server_error` 500, `not_supported_error` 501, `unavailable_error` 503, `exceed_context_size_error` 400 (com `n_prompt_tokens`, `n_ctx`; mensagem `request (N tokens) exceeds the available context size (M tokens), try increasing it`), também com `stream:true`, porque o primeiro erro sai antes do 200. Contexto esgotado durante a geração não é erro: `finish_reason:"length"` (com `--context-shift` desligado). Erros do cliente que voltam **500** `server_error`: `tools` sem jinja, mídia sem mmproj, `messages` malformada, `reasoning_format` desconhecido, `grammar` com `json_schema`, exceção do template. Erro após HTTP 200 no stream: `data: {"error":{...}}` e o stream fecha sem `[DONE]`. | sdk llama.cpp@b13099 `server-common.cpp` (`format_error_response`), `server-task.cpp`, `server-context.cpp` | não verificado em produção |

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
- `reasoning_effort` ajustado aos níveis lidos da sonda (ver "Servidores cadastrados" abaixo); sem dados do modelo, repassado como veio; `thinking` desligado vira `none` (`packages/backend/src/routing/proxy/provider-client-converters.ts:449-453`, `:508-515`, `:539-546`). Ver G8.
- Contexto ao vivo: `packages/backend/src/model-discovery/live-context.ts` lê `GET /props` → `default_generation_settings.n_ctx` (só isso; `:9`, `:184-186`).
- Descoberta (tile legado): `GET <base>/v1/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1691-1692`).
- **Servidores cadastrados, desde 2026-12-12** (linhas podem mudar):
  - Sonda (`routing/custom-provider/local-server-probe.ts:347-399`): só GET em `/health`, `/v1/models` e `/props`; no router, `/props?model=<id>&autoload=false` apenas para `loaded` e `sleeping`. Não carrega nem acorda modelo. Contexto: `n_ctx` em execução, depois `context_length`/`n_ctx_train` marcados como máximo. Não trata o 403 de Host/CORS (G7).
  - Fatos do template (`routing/custom-provider/local-model-facts.ts:111-145`), parâmetros (`routing/routing-core/local-runtime-params.ts`), ajuste do pedido (`routing/proxy/local-runtime-wire.ts`) e releitura periódica (`model-discovery/local-server-refresh.service.ts`).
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
- `packages/backend/src/routing/custom-provider/local-model-facts.ts`
- `packages/backend/src/routing/routing-core/local-runtime-params.ts`
- `packages/backend/src/routing/proxy/local-runtime-wire.ts`
- `packages/backend/src/model-discovery/local-server-refresh.service.ts`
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
| G4 | oportunidade | Sonda com `tools: false` e `reasoning: false` fixos. O código novo lê ferramentas, visão e raciocínio do template e guarda "desconhecido" quando o servidor não informa. Sem issue. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G5 | oportunidade | Router: `status.value`, `POST /models/load`/`unload`, `/models/sse` (progresso de download e carga, inclusive em modo único desde b12637) e `--sleep-idle-seconds` para mostrar e controlar o carregamento na UI. Sem issue. | `frontend-dev` | — | aberta |
| G6 | oportunidade | Servidor aceita `Authorization: Bearer` e `X-Api-Key`; Bearer basta. | `backend-dev` | — | descartada (Bearer cobre o caso) |
| G7 | degradação | Desde b12311, com `--cors-origins` diferente de `*` (automático com `--tools`, `--agent`, MCP ou `--ui-mcp-proxy`), conexão em loopback com `Host` não-loopback (ex.: `host.docker.internal:9931`) leva 403 `permission_error` "Cross-origin request not allowed". A sonda (`local-server-probe.ts:322-323`) e a dica (`providers.ts:662-677`) não reconhecem o caso. Sugestão: mapear o 403 para a dica `--cors-origins http://host.docker.internal:<porta>`. | `backend-dev` | [#747](https://github.com/patrickbrandao/thinker/issues/747) | aberta |
| G8 | degradação | Desde b12431, `reasoning_effort` num nível que o template rejeita volta 400. O código novo (sem commit) lê `levels`/`rejected` e ajusta o esforço, o que evita o 400 quando o modelo já foi sondado. Faltam três casos em `local-model-facts.ts:132-143`: builds b10434 a b11943 perdem o esforço; nível igual ao padrão do template é rebaixado (Solar `high` vira `low`); `none` de Cohere2MoE, Inkling-2-Small, Olala e Hy3 some ou vira raciocínio ligado. Ver "Níveis a oferecer". | `providers` | [#746](https://github.com/patrickbrandao/thinker/issues/746) | resolvida (2026-12-12, suporte completo a servidores locais) |
| G9 | degradação | Desde b12853, `response_format` (ou `json_schema`) junto com `tools` ativas volta 400 `Cannot use response_format or json_schema with tools.`. O Thinker repassa os dois (`sanitizeOpenAiBody`, `provider-client-converters.ts`). O código novo (`local-runtime-wire.ts`) ainda não trata. Sugestão: para `llamacpp`, omitir `response_format` (exceto `type:"text"`, que é aceito) quando houver `tools` e `tool_choice` diferente de `none`. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G10 | degradação | No router, `context_length` é o contexto de treino e era usado como janela. O código novo prefere `n_ctx` em execução e guarda `context_length` só como máximo (`local-server-probe.ts:382-385`). | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (tag `b12098`). Abertas G1 (#451) e G2 (#452); G3 a G5 oportunidades; G6 descartada.
- 2026-12-09: revisão periódica (tag `b13099`, diff do README e de `tools/server` desde `b12098`). Contrato atualizado (tabela de mudanças por build, CORS/Host, `reasoning_effort_rejected`, `tool_choice` nomeado). `### Formato na rede` preenchido a partir do código (`doc`, sem sonda nem captura). G1 confirmada resolvida; G2 reaberta (#452: comando da dica ainda em 8080); novas G7 (#747) e G8 (#746). G5 ampliada com `/models/sse`.
- 2026-12-09: complemento pontual para #768: `#### POST /v1/rerank` em `### Formato na rede` (caminhos, flag `--reranking`, formatos Jina/TEI, uso, erros), lido em `b13099` (`6668410`). Só fonte escrita (`sdk`), sem sonda nem captura.
- 2026-12-12: complemento dirigido (tag `b13171`) para parâmetros por modelo, esforço, detecção de capacidades e router. Novas seções "Parâmetros de `/v1/chat/completions`", "Esforço e raciocínio" e "Detecção por modelo"; erros que voltam 500 em vez de 4xx; releases semânticas. Novas G9 e G10 (sem issue, a pedido). Só fonte escrita: nenhum servidor em 127.0.0.1:8080.
- 2026-12-12: revisão do suporte novo do Thinker (sem commit) contra este contrato, com as funções do Thinker rodadas sobre os templates de `models/templates` (b13171). Corrigida a regra de níveis a oferecer e a de `none`, que estavam erradas aqui. G4 e G10 fechadas pelo código; G8 parcial; G9 segue aberta. Sem servidor: nada confirmado ao vivo.
