---
id: local-lmstudio
categoria: local
entidade: LM Studio
agente: local-lmstudio
thinker_ids: [lmstudio]
revisado_em: 2026-12-12
versao_observada: LM Studio 0.4.31 (2026-12-09); docs lmstudio-ai/docs@8c7159b (2026-10-20); lms f2451dc (2026-12-03); lmstudio-js 71a0bf0 (2026-12-11)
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
- **`reasoning_effort` funciona em `/v1/chat/completions` desde 0.4.8** (2026-03-26), com os valores `none|minimal|low|medium|high|xhigh`; `off`, `on` e `max` dão 400. A página de doc do endpoint ainda não lista o campo. Ver "Raciocínio por pedido" e "Parâmetros de `/v1/chat/completions`".
- `reasoning_content` é o campo de saída padrão desde 0.4.7 (a opção de separar passou a vir ligada).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Developer docs (REST, OpenAI and Anthropic compatibility) | <https://lmstudio.ai/docs/developer> | lido em 2026-12-09 |
| Fonte da doc (Markdown) | <https://github.com/lmstudio-ai/docs> (`1_developer/`) | `main` @ `8c7159b` (2026-10-20); sem commits em `main` desde então |
| Changelog do app LM Studio | <https://lmstudio.ai/changelog/lmstudio> (notas por versão em `/changelog/lmstudio/lmstudio-v<versão>`; a lista mostra só as 10 últimas, as páginas antigas continuam no ar) | 0.4.31 build 1, 2026-12-09; lidas todas de 0.3.30 a 0.4.31 |
| Changelog Bionic (produto irmão) | <https://lmstudio.ai/changelog> | Bionic 1.2.5, 2026-12-05 (sem itens de API server) |
| API changelog (doc) | <https://lmstudio.ai/docs/developer/api-changelog> | última entrada 0.4.1 (`/v1/messages`) |
| Página de download | <https://lmstudio.ai/download> | 0.4.30 |
| Blog (release posts) | <https://lmstudio.ai/blog> | "Introducing Agent Remote Control" (2026-11-16, Bionic; sem mudança de API) |
| lms CLI repository | <https://github.com/lmstudio-ai/lms> | `package.json` 0.4.1; HEAD `f2451dc` (2026-12-03); sem GitHub Releases |
| lmstudio-js SDK repository | <https://github.com/lmstudio-ai/lmstudio-js> (faixas e padrões de amostragem em `packages/lms-kv-config/src/schema.ts`) | HEAD `71a0bf0` (2026-12-11): padrão de `repeatPenalty` passa de 1.1 para 1.0 |
| Bug tracker (relatos; respostas da equipe são raras) | <https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues> | #2750 (2026-12-12). `will-lms` é da LM Studio (perfil `@lmstudio-ai`, commits no `lms`) |
| Strings da UI (configurações do servidor) | <https://github.com/lmstudio-ai/localization> (`en/settings.json`, `en/config.json`) | `c6f5e3a` (2026-11-16) |

## Contrato

### Versões

- App: **0.4.31** (2026-12-09), cadência de 1 a 3 semanas (0.4.28 em 10-31, 0.4.29 em 11-25, 0.4.30 em 12-05, 0.4.31 em 12-09). Fonte: <https://lmstudio.ai/changelog/lmstudio> (2026-12-12).
- Raciocínio e saída na API, por versão (changelog por versão, lido em 2026-12-12; o "API changelog" da doc parou em 0.4.1 e não traz nada disto):
  - 0.4.7 (2026-03-18): separar `reasoning_content` de `content` passa a ser o **padrão**; `/v1/responses` deixa de falhar com esforço `none` e `xhigh`; parâmetro `presence_penalty`.
  - 0.4.8 (2026-03-26): `reasoning_effort` e `reasoning_tokens` em `/v1/chat/completions`; campo `reasoning` em `GET /api/v1/models`.
  - 0.4.16: contexto padrão de 8k tokens no load. 0.4.18: liga/desliga deixava de valer em modelos com opções próprias. 0.4.19: raciocínio do histórico era reenviado como texto comum em `/v1/responses`. 0.4.22: imagens em resultado de ferramenta.
- Itens com efeito na API desde 0.4.24:
  - 0.4.24 (2026-09-09): `/api/v1/chat` deixou de dividir texto e imagem em mensagens de usuário separadas; overrides de argumentos do llama.cpp no load.
  - 0.4.26 (2026-10-13): `/v1/decisions` (compatível OpenAI) e `/v1/systemone` (Jev/TypeSafe); coexistência com Bionic 1.1.8+; correção do `lms` com Bionic.
  - 0.4.29 (2026-11-25): parser de raciocínio e de tool calls do modelo Inkling; override de engine e versão por modelo.
  - 0.4.30 (2026-12-05): conserto ao desligar raciocínio em modelos cuja opção de esforço se chama `none`; budgets de raciocínio e texto de fim de pensamento no Splash (Mac).
  - 0.4.31 (2026-12-09): opções de raciocínio definidas pelo modelo deixam de ser sobrescritas pelos padrões do engine.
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

- Tool calling (`/v1/chat/completions`, `/v1/responses`, `/v1/messages`): o LM Studio injeta as ferramentas pelo template do modelo e parseia o texto de volta em `tool_calls`; se a chamada sair malformada, o texto fica em `content`. Suporte "nativo" (template + parser próprio) para Qwen, Llama 3.1/3.2 e Mistral/Ministral, mais famílias adicionadas por versão (Seed-OSS 0.3.24, Nemotron Nano v2 0.3.25, Inkling 0.4.29); os demais usam o modo "default" (prompt de sistema próprio, mensagens `tool` viram `user`). A doc garante que **todo modelo sem suporte nativo tem o modo default**: `trained_for_tool_use: false` significa "não treinado, qualidade menor", nunca "ferramentas recusadas". Na prática há falhas com modelos assim ([#2388](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2388), gemma-3-12b em plugins do app, não na API). Fonte `3_openai-compat/tools.mdx`.
- Raciocínio: `capabilities.reasoning{allowed_options, default}`, entrada e saída em "Raciocínio por pedido", abaixo.
- Visão: `capabilities.vision`; Chat Completions aceita `image_url`.
- Embeddings (`type:"embedding"`) e decisão (`type:"decision"`, com `decision_type`, `has_vision_adapter`) não são modelos de chat.

### Raciocínio por pedido

Como pedir (tabela publicada pela equipe da LM Studio em [#2057](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2057), 2026-06-18, testada na 0.4.17; changelog 0.4.7 e 0.4.8):

| Endpoint | Ligar | Desligar |
|---|---|---|
| `/v1/chat/completions` e `/api/v0/chat/completions` | `"reasoning_effort": "medium"` | `"reasoning_effort": "none"` |
| `/v1/responses` | `"reasoning": {"effort": "medium"}` | `"reasoning": {"effort": "none"}` |
| `/v1/messages` | `"thinking": {"type": "enabled"}` | `"thinking": {"type": "disabled"}` |
| `/api/v1/chat` | `"reasoning": "on"` | `"reasoning": "off"` |

O pedido vale sobre a configuração "Enable Thinking" do modelo na UI (mesma fonte).

**Dois vocabulários.** A listagem usa `off/on/low/...`; o campo `reasoning_effort` usa os nomes da OpenAI. Mandar o valor da listagem sem traduzir dá 400.

| `allowed_options` | `reasoning_effort` | Observação |
|---|---|---|
| `off` | `none` | `off` literal: 400 na 0.4.31 ([#2750](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2750)); relatos divergem nas anteriores: recusado na época da 0.4.16 ([openclaw#92002](https://github.com/openclaw/openclaw/pull/92002)), aceito e ignorado na 0.4.21 e 0.4.24 ([#2413](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2413)) |
| `on` | `medium` | `on` literal é recusado (fora da lista de valores aceitos). Em modelo só liga/desliga, qualquer nível aceso equivale a `on` |
| `low`, `medium`, `high` | iguais | gpt-oss-20b publica `["low","medium","high"]`, padrão `low`; `low` e `high` respondem 200 na 0.4.25 (relato com captura: [openclaw#164478](https://github.com/openclaw/openclaw/pull/164478)) |
| `xhigh` | `xhigh` | Fora do enum da doc, mas publicado na prática: `["off","low","high","xhigh","on"]`, padrão `high`, no `qwen/qwen4-35b-a3b` ([#2750](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2750)). Trate a lista como aberta |

- `on` junto de níveis graduados é redundante: ignore-o ao montar a lista de esforços.
- `reasoning` ausente em `capabilities`: nenhuma opção publicada; não ofereça esforço, mas **não conclua que o modelo não raciocina**. O campo só existe desde a 0.4.8 (na 0.4.6 o qwen3.5-9b vem sem ele, [#1659](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1659)) e, depois dela, a doc diz apenas que some quando nenhuma configuração é exposta (`2_rest/list.md`); há modelos que raciocinam sem opções mapeadas ([#2195](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2195), [#2047](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2047)). `["on"]` sozinho (exemplo da doc, DeepSeek R1): pensa sempre, sem como desligar.
- gpt-oss não publica `off`: não há como desligar.
- As opções vêm do `model.yaml` (`customFields`) do modelo no Hub ou são detectadas. GGUF importado à mão costuma publicar só `["off","on"]` mesmo quando o template tem níveis ([#2693](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2693), [#2284](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2284)).

**Valor que não serve** (só o vocabulário é validado com erro em `/v1/chat/completions`):

| Caso | Resultado | Fonte |
|---|---|---|
| Palavra fora do vocabulário (`off`, `max`) | 400 `{"error":{message:"Invalid 'reasoning_effort' value: 'max'. Supported values: none, minimal, low, medium, high, xhigh.", type:"invalid_request_error", param:"reasoning_effort", code:"invalid_value"}}` | [#2562](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2562) (0.4.28), [#2750](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2750) (0.4.31) |
| Palavra válida que o modelo não oferece (ex.: `high` em `["off","on"]`) | Segue com 200; o log do servidor avisa "Falling back to reasoning setting 'on'". O cliente não fica sabendo. Reproduzido em Chat Completions na 0.4.26 ([openclaw#186298](https://github.com/openclaw/openclaw/pull/186298)) | [#2284](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2284), [#2727](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2727) |
| Modelo sem opções de raciocínio mapeadas | Segue com 200; log "No valid custom reasoning fields found ... cannot be converted to any custom KVs"; o campo não tem efeito | [#2195](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2195), [#2047](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2047) |
| Palavra válida que o modelo não oferece, em `/api/v1/chat` | 400 `invalid_request`, `param: reasoning`, `code: invalid_value` (a doc também promete erro) | [#2693](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2693), docs `2_rest/chat.md` |

Os textos exatos acima vêm de relatos com log do servidor, não de sonda nossa `(não confirmado)`.

- `chat_template_kwargs`, `enable_thinking` e `enableThinking` no corpo são aceitos e **ignorados** ([#2413](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2413), [#2592](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2592), [#1990](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1990)).
- Defeitos abertos: com Qwen4 e `none`, prompt só em chinês ainda raciocina e o texto sai em `content` ([#2750](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2750)); pedido terminado em mensagem `assistant` com Qwen4 dá 500 "Conflicting thinking settings" salvo com `reasoning_effort:"none"` ([#2705](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2705)).

**Saída** (`/v1/chat/completions`): ver "Formato na rede". **Histórico**: a única orientação oficial é a do 0.3.9, de não reenviar o raciocínio (seguindo a DeepSeek). Mensagens `assistant` com `reasoning_content` são aceitas sem erro ([#1592](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1592), log de pedido); se o valor chega ao template `(não confirmado)`.

### Parâmetros de `/v1/chat/completions`

"Padrão" é o do app (`lmstudio-js@71a0bf0`, `packages/lms-kv-config/src/schema.ts`). O `model.yaml` e os padrões por modelo do usuário o substituem (o `qwen3-8b` do Hub embute `topK` 20 e `minP` 0), então **omitir o campo** é diferente de mandar o padrão. Faixas do SDK; a validação HTTP desses limites é `(não confirmado)`.

| Campo | Tipo e faixa | Padrão | Situação |
|---|---|---|---|
| `temperature` | número ≥ 0 (UI e doc da REST nativa: 0 a 1; sem teto no SDK) | 0.8 | documentado |
| `top_p` | 0 a 1 | 0.95 | documentado |
| `top_k` | inteiro, -1 a 500 | 40 | documentado; acima de 500 já causou erro de servidor em `/api/v1/chat` (corrigido na 0.4.0) |
| `min_p` | 0 a 1 | 0.05 | documentado só em `/api/v1/chat`; em Chat Completions `(não confirmado)` |
| `repeat_penalty` | número (SDK: ≥ -1); 1 = sem penalidade | 1.1 até a 0.4.31; 1.0 no SDK desde 2026-12-11, deve chegar na próxima versão | documentado; efeito medido em [#2733](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2733). `/v1/responses` o ignora |
| `presence_penalty`, `frequency_penalty` | número, sem faixa declarada (a doc remete à OpenAI: -2 a 2) | desligado (0) | documentado |
| `seed` | inteiro ≥ -1 | -1 (aleatória) | documentado |
| `stop` | string ou lista | vazio | documentado |
| `max_tokens` | inteiro; -1 = sem limite (exemplo da REST v0; SDK aceita ≥ -1) | sem limite | documentado |
| `max_completion_tokens` | inteiro | — | não documentado; um relato mostra o limite aplicado ([#1932](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1932)) `(não confirmado)`. Prefira `max_tokens` |
| `logit_bias` | `{"<id do token>": número}` | vazio | documentado; regressão relatada no engine CUDA 2.14.4 ([#1932](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1932)) |
| `logprobs`, `top_logprobs` | booleano; SDK 0 a 100 | desligado | não documentado em Chat Completions (`top_logprobs` só em `/v1/responses`, 0.3.39); relato de uso com 20 ([#2105](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2105)) `(não confirmado)` |
| `reasoning_effort` | `none\|minimal\|low\|medium\|high\|xhigh` | o `default` do modelo | changelog 0.4.8 |
| `response_format` | `json_schema` ou `text`; `json_object` dá 400 `'response_format.type' must be 'json_schema' or 'text'` ([#189](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/189), ainda na 0.4.21) | `text` | documentado |
| `tools` | formato OpenAI; `strict` é ignorado com aviso (log em [#2257](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2257), `/v1/responses`) | — | documentado |
| `tool_choice` | só string `none\|auto\|required`; objeto dá erro ([#670](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/670), reconfirmado na 0.4.20 em [#2224](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2224)). `required` pode voltar vazio ou sem chamada ([#1904](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1904)) | `auto` | documentado |
| `parallel_tool_calls` | booleano | — | aceito e sem efeito ([#1756](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1756)) `(não confirmado)` |
| `ttl` | segundos, só no pedido que dispara o JIT | 3600 | documentado |
| `draft_model` | id de modelo | — | documentado; não vale em MLX com batching ([#1519](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1519)) |
| `stream_options.include_usage` | booleano | falso | documentado |

Campos desconhecidos: nenhum relato de 400 em `/v1/chat/completions`; `enable_thinking`, `chat_template_kwargs`, `thinking`, `include_reasoning`, `ignore_eos` e `min_p_sampling` passaram sem erro. Já a REST nativa (`/api/v1/*`) é estrita: 400 `unrecognized_keys` ([#2024](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2024), [#1651](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1651)).

### Contexto e saída estruturada

- **Estouro de contexto.** Não há parâmetro HTTP para a política (`stopAtLimit`, `truncateMiddle`, `rollingWindow`); é configuração do modelo, com padrão `truncateMiddle` no SDK. O resultado relatado varia por engine e versão: HTTP **200** em stream com `event: error` e `data: {"error":{"message":"Input does not fit in context length. ..."}}` ([#2322](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2322), 0.4.21); 200 com stream vazio em GGUF ([#2339](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2339)); "Context size has been exceeded." com código 500 do engine ([#2201](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2201)); "The number of tokens to keep from the initial prompt is greater than the context length" ([#2256](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2256)). Nenhum usa `context_length_exceeded`.
- O que o cliente deve fazer: ler `loaded_instances[].config.context_length` (não `max_context_length`), reler após cada load ou JIT, contar os tokens antes de enviar, tratar `event: error` dentro de um 200 e tratar resposta vazia sem `content`, raciocínio nem `tool_calls` como falha. O contexto é dividido entre pedidos simultâneos quando o engine usa KV unificado: um pedido que estoura pode derrubar os outros ([#1757](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1757), [#2201](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2201)).
- Modelo não carregado: o contexto que o JIT vai usar não aparece na listagem. Sem AutoFit ou padrão do usuário, é 8k (0.4.16).
- **Saída estruturada** (docs `structured-output.md`): GGUF pela gramática do llama.cpp, MLX pelo Outlines; Splash e outros engines não documentados. A doc avisa que modelos abaixo de 7B podem não conseguir; a listagem não traz essa capacidade. Defeitos relatados: em modelos que raciocinam, o JSON pode sair em `reasoning_content` com `content` vazio ([#1773](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1773), [#1698](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1698)); gpt-oss gera JSON corrompido ([#1555](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1555), [#1105](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1105)); em MLX o primeiro pedido estruturado após um comum ignora o schema ([#2476](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2476), 0.4.25).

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
| Pedido | Parâmetros documentados: `model`, `messages`, `stream`, `stop`, `temperature`, `top_p`, `top_k`, `max_tokens`, `presence_penalty`, `frequency_penalty`, `logit_bias`, `repeat_penalty`, `seed`; mais `tools`, `tool_choice`, `stream_options.include_usage`, `response_format` (`json_schema`, `text`), `ttl` (s, só no JIT), `draft_model` (speculative decoding) e `reasoning_effort` (0.4.8). `top_k`, `repeat_penalty`, `ttl`, `draft_model` são extensões. Tipos, faixas e padrões em "Parâmetros de `/v1/chat/completions`". Template de chat aplicado pelo servidor. | docs `3_openai-compat/chat-completions.md`, `api-changelog.md` (0.3.9, 0.3.10, 0.3.15, 0.3.18); changelog 0.4.8 | não verificado em produção |
| Resposta | `{id:"chatcmpl-<rand>", object:"chat.completion", created, model, choices:[{index, logprobs:null, finish_reason, message:{role, content, tool_calls?, reasoning? \| reasoning_content?}}], usage, system_fingerprint:<id do modelo>}`. `stats` extra quando há `draft_model`. | docs `3_openai-compat/tools.mdx` (exemplo), `api-changelog.md` 0.3.10/0.3.23 | não verificado em produção |
| Uso | `usage{prompt_tokens, completion_tokens, total_tokens}`; mais `completion_tokens_details.reasoning_tokens` desde 0.4.8 (ausente nos exemplos da doc); sem `prompt_tokens_details` nos exemplos. Contagem inclui prompt de sistema e definições de ferramentas (0.3.17). No stream, só com `stream_options.include_usage: true` (0.3.18; valores corrigidos em 0.3.19). | docs `tools.mdx`, `api-changelog.md` | não verificado em produção |
| Stream | SSE `data:` com `chat.completion.chunk`, terminador `[DONE]` `(não confirmado)`. Argumentos de ferramenta chegam em fragmentos conforme gerados (0.3.17). `finish_reason:"tool_calls"` nos chunks (0.3.15). Erros de stream seguem o formato OpenAI (0.3.18). | docs `tools.mdx` "Streaming", `api-changelog.md` | não verificado em produção |
| Ferramentas | Definição OpenAI `{type:"function", function{name, description, parameters}}`; nomes normalizados (ex.: snake_case) antes de irem ao modelo (0.3.23). `tool_choice`: `"auto"`, `"none"`, `"required"` (este só no llama.cpp, não no MLX). **Id da chamada: string numérica gerada pelo servidor, sem prefixo** (ex.: `"365174485"`). Stream: primeiro fragmento `{index:0, id, type:"function", function{name, arguments:""}}`, os seguintes só `{index, function{arguments}}`. Paralelas: várias entradas com `index` distintos (chamadas divididas em vários chunks corrigidas em 0.3.18/0.3.19); sem chave documentada para desligar. Resultado: `{role:"tool", tool_call_id, content}`; no modo "default" o servidor converte `tool` em `user`. | docs `tools.mdx`, `api-changelog.md` 0.3.15–0.3.23 | não verificado em produção |
| Raciocínio | Modelos com `<think>` e equivalentes: `message.reasoning_content` / `delta.reasoning_content`, **padrão desde 0.4.7**; a chave vem como `""` quando não há raciocínio. Se o usuário desligar a opção "separate `reasoning_content`", o pensamento volta para `content` entre tags. gpt-oss: `message.reasoning` / `delta.reasoning` (0.3.23); se a 0.4.7 mudou isso para `reasoning_content` `(não confirmado)`, então leia os dois campos. Histórico: não é preciso reenviar (orientação do 0.3.9); `reasoning_content` em mensagem `assistant` é aceito sem erro ([#1592](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1592)) `(não confirmado)`. | changelog 0.4.7; docs `api-changelog.md` 0.3.9, 0.3.23; blog <https://lmstudio.ai/blog/lmstudio-v0.3.9>; `localization` `en/settings.json` | não verificado em produção |
| Erro | Não documentado. Relatos mostram duas formas: `{"error":{message, type:"invalid_request_error", param, code}}` ([#2562](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2562)) e, nas validações antigas, `{"error":"<texto>"}` com **string** ([#189](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/189), [#670](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/670)) `(não confirmado)`. Dentro do stream: linha `event: error` e `data: {"error":{message}, message}` após HTTP 200 ([#2322](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2322)). Sem cabeçalhos de request-id ou retry documentados. | docs `api-changelog.md` 0.3.18; relatos citados | não verificado em produção |

#### `POST /v1/responses` (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model`, `input`, `stream`, `reasoning{effort}` (`none` e `xhigh` aceitos desde 0.4.7; `none` desliga), `top_logprobs` (0.3.39), `previous_response_id` (estado guardado no servidor local), `tools` com funções e `{type:"mcp", server_label, server_url, allowed_tools}` (MCP remoto exige opt-in "Allow per-request MCPs"). Demais campos `(não confirmado)`. | docs `3_openai-compat/responses.md`, `0_core/0_server/settings.md` | não verificado em produção |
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
| Resposta | `{models:[{type:"llm"\|"embedding"\|"decision", publisher, key, display_name, architecture?, quantization{name, bits_per_weight}\|null, size_bytes, params_string\|null, loaded_instances[{id, config{context_length, eval_batch_size?, parallel?, flash_attention?, num_experts?, offload_kv_cache_to_gpu?}}], max_context_length\|null, format:"gguf"\|"mlx"\|null, capabilities?{vision, trained_for_tool_use, reasoning?{allowed_options[], default}}, decision_type?, has_vision_adapter?, description?, variants?, selected_variant?}]}`. `reasoning.allowed_options` documentado como `off\|on\|low\|medium\|high`, mas `xhigh` já aparece na prática. `capabilities` ausente em embedding e decision. **A lista fica em `models`, não em `data`.** | docs `2_rest/list.md` | não verificado em produção |

#### `GET /api/v0/models` (REST nativa v0)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{object:"list", data:[{id, object:"model", type:"llm"\|"vlm"\|"embeddings", publisher, arch, compatibility_type, quantization, state:"loaded"\|"not-loaded", max_context_length, capabilities?:["tool_use",...]}]}`. A doc não lista, mas respostas coladas em relatos trazem `loaded_context_length` nos modelos carregados (0.3.17: 12918 com `max_context_length` 131072, [#726](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/726); 0.3.20: [#816](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/816)). Leia-o antes de `max_context_length`. | docs `2_rest/endpoints.mdx`, `api-changelog.md` 0.3.16 | não verificado em produção |

#### `POST /api/v1/chat` (REST nativa; o Thinker não usa)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, input (string ou partes texto/imagem), system_prompt?, integrations?, stream?, temperature?, top_p?, top_k?, min_p?, repeat_penalty?, max_output_tokens?, reasoning?, context_length?, store?, previous_response_id?}`. Sem ferramentas do cliente. | docs `2_rest/chat.md` | não verificado em produção |
| Resposta | `{model_instance_id, output[{type:"message"\|"reasoning"\|"tool_call"\|"invalid_tool_call", ...}], stats{input_tokens, total_output_tokens, reasoning_output_tokens, tokens_per_second, time_to_first_token_seconds, model_load_time_seconds?}, response_id?}`. | docs `2_rest/chat.md`, `streaming-events.md` | não verificado em produção |
| Stream | SSE com `event:` + `data:`; eventos `chat.start`, `model_load.start/progress/end`, `prompt_processing.start/progress/end`, `reasoning.start/delta/end`, `tool_call.start/arguments/success/failure`, `message.start/delta/end`, `error`, `chat.end` (com o resultado agregado). | docs `2_rest/streaming-events.md` | não verificado em produção |
| Erro | Evento `{type:"error", error{type, message, code?, param?}}` (ex.: `invalid_request`, `missing_required_parameter`). | docs `streaming-events.md` | não verificado em produção |

## Como o Thinker implementa hoje

- Provedor canônico `lmstudio`: porta 1234 (`packages/backend/src/common/constants/local-servers.ts:9-13`), env `THINKER_LMSTUDIO_BASE_URL` (`local-servers.ts:18-21`), base `http://<alias do host>:1234` com `/v1` final removido (`getLocalServerBaseUrl`, `local-servers.ts:94`). `Authorization: Bearer` só quando há chave (`buildLocalServerHeaders`, `local-servers.ts:118-122`). Timeouts: request 600 000 ms, sonda 10 000 ms (`local-servers.ts:~207-208`).
- **Estado descrito:** árvore de trabalho de 2026-12-12 (código de servidores locais ainda não commitado), lido sem executar testes.
- Servidores locais configuráveis: `LOCAL_SERVER_TYPES = ['ollama','lmstudio','llamacpp']` (`local-servers.ts:131`); defaults do LM Studio `healthPath`/`modelsPath` `/api/v1/models` (`local-servers.ts:191-198`). O endpoint usa formato `openai` com `stream_options`, `nativeReasoningEffort` e `localType` para os três tipos (`packages/backend/src/routing/proxy/provider-endpoints.ts:802-815`).
- Chat: `lmstudio: localServerEndpoint('lmstudio')` (`provider-endpoints.ts:723`), formato `openai`, `/v1/chat/completions`, `streamUsageReporting: 'openai_stream_options'` (`provider-endpoints.ts:126`, `:145-154`). O Thinker não usa `/v1/messages`, `/v1/responses`, `/api/v1/chat`, `ttl` nem `/api/v1/models/load`.
- Servidor registrado: `applyLocalRuntimeWire` (`packages/backend/src/routing/proxy/local-runtime-wire.ts`) remove `thinking`/`reasoning`, só envia `reasoning_effort` quando a sonda publicou esforços, troca `repetition_penalty` por `repeat_penalty`, `json_object` por `json_schema` e o objeto `tool_choice` por `required` com a ferramenta filtrada. Parâmetros por modelo em `packages/backend/src/routing/routing-core/local-runtime-params.ts:107-125`. O endpoint canônico `lmstudio` (`provider-endpoints.ts:727`) não passa por isso: continua removendo `reasoning_effort`.
- Raciocínio na resposta: com `authType` `local`, lê `reasoning_content` e depois `reasoning`, em stream e fora dele, e entrega `reasoning_content` (`packages/backend/src/routing/proxy/reasoning-format.ts:32-35`, `:141`). `<think>` inicial em `content` vira raciocínio em `completion-repair.ts` e `completion-repair-stream.ts`.
- Id do modelo enviado como está (hub id `qwen/qwen3-8b`) (`packages/backend/src/routing/proxy/model-prefix.ts:44-47`).
- Descoberta do provedor canônico: `fetchLmStudioModels` lê `models[]` da v1 via `lmStudioV1AsList`, depois v0, depois `/v1/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:907-925`, `:2070-2094`). Contexto da instância carregada ou o máximo; `vision` e `reasoning` não são aproveitados.
- Sonda de servidor registrado: `probeLmStudio` (`packages/backend/src/routing/custom-provider/local-server-probe.ts:260-316`) lê v1, v0 e `/v1/models`; `lmStudioReasoning` (`local-model-facts.ts:54-73`) traduz `off` para `none` e `on` para `medium`. Releitura 15 s após o boot, a cada rodada de descoberta, por pedido do usuário e após erro de modelo (`packages/backend/src/model-discovery/local-server-refresh.service.ts`). Pendências: G7 a G12.
- Decisões: endpoint `lmstudio` com `/v1/systemone` (padrão, `typesafe_systemone`) ou `/v1/decisions` (`openai_decisions`), timeout 30 s (`provider-endpoints.ts:1080-1090`); capacidades `partial`, `nativeSupported` (`packages/shared/src/decision-capabilities.ts:~338-345`); perfil local com `noul/choice/score`, até 255 opções, 8 imagens, 504 retentável (`packages/backend/src/routing/decisions/local-decision-profiles.ts:329-347`); custo zero (`decision-proxy.service.ts:~1185`).
- Frontend: registro `id: 'lmstudio'`, aliases `lm-studio`, `lm studio`, `localOnly`, `tileOnly` (`packages/shared/src/providers.ts:403-415`); dica Docker `lms server start --bind 0.0.0.0 --port 1234 --cors` (`providers.ts:651-661`, G2).
- Egresso/custo: `LOCAL_PROVIDERS` (`packages/backend/src/proxy-servers/proxy-egress.service.ts:33`), preço zero (`packages/backend/src/model-prices/provider-price-seeds.ts:187-189`).

Pontos no código:

- `packages/backend/src/common/constants/local-servers.ts`
- `packages/shared/src/providers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/custom-provider/local-server-probe.ts`
- `packages/backend/src/routing/custom-provider/local-model-facts.ts`
- `packages/backend/src/routing/routing-core/local-runtime-params.ts`
- `packages/backend/src/routing/proxy/local-runtime-wire.ts`
- `packages/backend/src/model-discovery/local-server-refresh.service.ts`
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
| G4 | degradação | `capabilities.reasoning.allowed_options` não é exposto; a sonda reduz a um booleano (`local-server-probe.ts:264`) e `reasoning_effort` é removido do pedido (`provider-client-converters.ts:133`), embora `/v1/chat/completions` o aceite desde 0.4.8. Encaminhar o campo traduzindo os valores (`off` → `none`, `on` → `medium`, `max` → o maior nível publicado), limitar à lista do modelo e omitir quando não houver `capabilities.reasoning`. Nunca enviar `off`, `on` ou `max` (400). | `providers` | — (em implementação, 2026-12-12) | resolvida (2026-12-12, suporte completo a servidores locais) |
| G5 | degradação | `GET /api/v1/models` devolve `{models:[...]}` com `key`, `type` `llm\|embedding\|decision`, `loaded_instances[].config.context_length` e `capabilities{trained_for_tool_use, vision, reasoning}`. `fetchLmStudioModels` só aceita `data[]` (`provider-model-fetcher.service.ts:2045`), então a resposta v1 é sempre descartada e o catálogo vem da v0 (desaconselhada pela doc), que não traz o contexto da instância carregada: com AutoFit/JIT o contexto real pode ser menor que `max_context_length` e o roteador pode mandar prompts que não cabem. Parsear `models[]` da v1 como a sonda já faz (`local-server-probe.ts:241-270`), mantendo v0 e `/v1/models` como fallback. | `providers` | [#748](https://github.com/patrickbrandao/thinker/issues/748) | resolvida na árvore de trabalho de 2026-12-12 (a commitar); `vision` e `reasoning` ainda não são lidos na descoberta canônica |
| G6 | degradação | O LM Studio devolve o raciocínio do gpt-oss em `message.reasoning`/`delta.reasoning` (0.3.23). Para `lmstudio` (e custom providers locais) o Thinker só reconhece `reasoning_content` (`reasoning-format.ts:131-143`; `anthropic-messages-adapter.ts:~661`), então clientes Anthropic (Claude Code) perdem os blocos `thinking` e o registro de raciocínio fica vazio. Com a 0.4.7, `reasoning_content` é o padrão dos demais modelos e o `reasoning` do gpt-oss segue documentado: ler os dois. Dar ao `lmstudio` um formato com `outputStreamDeltaPaths: ['reasoning_content','reasoning']`, como o da Cerebras. | `providers` | [#749](https://github.com/patrickbrandao/thinker/issues/749) | resolvida (2026-12-12) para servidores cadastrados; o tile embutido `lmstudio` segue como estava |
| G7 | degradação | A sonda grava `reasoning` em `unsupported` quando `capabilities.reasoning` falta (`local-server-probe.ts:289`). Na 0.4.0 a 0.4.7 o campo não existe, e depois a ausência não prova nada: o modelo aparece como sem raciocínio e o modo `require` de um modelo virtual pula a rota (`route-capability-fit.ts:69`). Tratar a ausência como desconhecida, junto com a G9. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G8 | degradação | A sonda v0 ignora `loaded_context_length` (`local-server-probe.ts:305`) e publica o máximo do modelo mesmo carregado com janela menor (12918 contra 131072 na 0.3.17). A descoberta canônica já lê o campo. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G9 | degradação | `localRuntimeParams` devolve lista vazia quando o raciocínio é desconhecido (`local-runtime-params.ts:184`): em 0.3.x ou só com `/v1/models`, `temperature`, `top_p`, `top_k` e os demais não podem ser configurados. Para `lmstudio`, devolver os parâmetros base sem esforço. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G10 | degradação | "Input does not fit in context length" e "greater than the context length" não casam com `CONTEXT_ERROR_PATTERNS` (`upstream-error-classifier.ts:29-43`): o estouro vira 502 genérico em vez de 400 `context_length_exceeded`, e o cliente não compacta. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |
| G11 | degradação | Modelo descarregado é publicado com `max_context_length`; o JIT pode carregar com 8k e nada relê o servidor após o load ou um estouro de contexto (releitura na rodada de descoberta). A leitura ao vivo (`live-context.ts`) só cobre llama.cpp. | `providers` | — | parcial (2026-12-12): relida no arranque, a cada rodada de descoberta, após a primeira resposta e após um estouro; até lá vale o máximo |
| G12 | oportunidade | A releitura compara só `key` (`local-server-refresh.service.ts:77`, `:106`): modelo salvo pelo id da instância (`key:2`, `--identifier`) ou por variante (`key@q4_k_m`) é dado como removido. A v1 traz `loaded_instances[].id` e `variants[]`. | `providers` | — | resolvida (2026-12-12, suporte completo a servidores locais) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (docs lidas em resumo; lms commit `43d4b26`). Contrato preenchido, G1 (issue #316) e oportunidades G2 a G4.
- 2026-12-09: revisão periódica. Fonte da doc lida no repositório `lmstudio-ai/docs@8c7159b` (sem mudanças desde 2026-10-20); app 0.4.30 (changelog em `/changelog/lmstudio`; `/changelog` é do Bionic, atribuição corrigida); lms `f2451dc`. Sem quebras. `### Formato na rede` preenchido (nível `doc`; sem servidor local para sonda). G1 marcada resolvida em `8d123a89`; novas G5 (descoberta descarta a resposta v1, #748) e G6 (campo `reasoning` não reconhecido, #749).
- 2026-12-12: revisão dirigida (parâmetros por modelo e raciocínio). Changelog por versão (0.3.30 a 0.4.31), SDK `71a0bf0` e bug tracker lidos; sem servidor em `127.0.0.1:1234` para sonda. Corrigido: `reasoning_effort` em `/v1/chat/completions` existe desde 0.4.8 e `reasoning_content` é padrão desde 0.4.7 (as revisões anteriores usaram o "API changelog" da doc, parado em 0.4.1). Novas seções "Raciocínio por pedido", "Parâmetros" e "Contexto e saída estruturada". G4 passa de oportunidade a degradação. "Como o Thinker implementa hoje" não foi revisto.
- 2026-12-12: revisão do código novo de servidores locais contra o contrato (só leitura, sem sonda nem testes). G4 a G6 resolvidas na árvore de trabalho; novas G7 a G12. Corrigido: `loaded_context_length` aparece na v0 e a ausência de `capabilities.reasoning` não significa "não raciocina".
