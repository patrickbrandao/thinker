---
id: api-minimax
categoria: api
entidade: MiniMax
agente: api-minimax
thinker_ids: [minimax]
revisado_em: 2026-12-09
versao_observada: docs platform.minimax.io 2026-12-09 (MiniMax-M4, M3.1-Flash, M3 legado); mmx-cli v1.0.31
---

# MiniMax (acesso por API)

Especificação mantida pelo agente `api-minimax` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md). A assinatura (M Plan / Token Plan, OAuth, chave de assinatura `sk-cp-`) é escopo de `sub-minimax`.

## Resumo

- Três modelos de texto: `MiniMax-M4` (novo carro-chefe, 2026-12-03), `MiniMax-M3.1-Flash` e `MiniMax-M3` (agora "legado"). Todos com 1M de contexto e entrada de imagem e vídeo. A família M2.x foi aposentada em 2026-11-18.
- Três protocolos com a mesma chave pay-as-you-go: Chat Completions (`/v1/chat/completions`), Anthropic Messages (`/anthropic/v1/messages`) e, novo, OpenAI Responses (`/v1/responses`). O Thinker usa só Chat Completions com chave de API.
- Cobrança pré-paga: saldo em conta (USD no host global), recarga manual ou automática. Limite de taxa único publicado: 200 RPM e 10M TPM por modelo de texto.
- Saldo consultável sem inferência por `GET /account/query_balance` com a própria chave `sk-api-` (endpoint não documentado, usado pela CLI oficial `mmx`). Nenhum cabeçalho de limite na resposta foi visto.
- Erros HTTP vêm num envelope próprio (`{type:"error", error:{type, message:"... (<código>)", http_code}, request_id}`, visto em sonda); o código MiniMax fica dentro de `message`. O Thinker já reconhece 1008/2053 nesse formato (G6 resolvida) e lê o saldo por `/account/query_balance` (G7 resolvida).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice da documentação (versão `.md` de cada página) | <https://platform.minimax.io/docs/llms.txt> | 2026-12-07 |
| Modelos | <https://platform.minimax.io/docs/guides/models-intro> e <https://platform.minimax.io/docs/faq/models.md> (lista e aposentadorias) | 2026-12-09 |
| Notas de versão de modelos | <https://platform.minimax.io/docs/release-notes/models.md> | 2026-12-09 (último: M4 em 2026-12-03) |
| Guia OpenAI SDK | <https://platform.minimax.io/docs/api-reference/text-openai-api.md> | 2026-12-09 |
| Referência Chat Completions (OpenAPI) | <https://platform.minimax.io/docs/api-reference/text-chat-openai.md> | 2026-12-09 |
| Guia e referência Anthropic | <https://platform.minimax.io/docs/api-reference/text-anthropic-api.md>, <https://platform.minimax.io/docs/api-reference/text-chat-anthropic.md> | 2026-12-09 |
| Referência Responses | <https://platform.minimax.io/docs/api-reference/responses-create.md> | 2026-12-09 |
| Listagem de modelos | <https://platform.minimax.io/docs/api-reference/models/openai/list-models.md> | 2026-12-09 |
| Prompt caching | <https://platform.minimax.io/docs/api-reference/text-prompt-caching.md> | 2026-12-09 |
| Tool use e interleaved thinking | <https://platform.minimax.io/docs/guides/text-m3-function-call.md> | 2026-12-09 |
| Limites de taxa | <https://platform.minimax.io/docs/guides/rate-limits.md> | 2026-12-09 |
| Códigos de erro | <https://platform.minimax.io/docs/api-reference/errorcode.md> | 2026-12-09 |
| Preços | <https://platform.minimax.io/docs/guides/pricing> e <https://platform.minimax.io/docs/pricing/overview.md> | 2026-12-09 |
| FAQ de conta (saldo, alerta, recarga automática) | <https://platform.minimax.io/docs/faq/about-account.md>, <https://platform.minimax.io/docs/faq/about-apis.md> | 2026-12-09 |
| CLI oficial `mmx` (código) | <https://github.com/MiniMax-AI/cli>, cópia local `tmp/fontes/mmx-cli` (mapa mantido por `sub-minimax`) | v1.0.31, commit 95de8fe, 2026-12-04 |

Páginas sem data de versão; "última versão vista" é a data da leitura. O agente oficial MiniMax Code (`github.com/MiniMax-AI/minimax-code`) e a CLI `mmx` são clientes da assinatura; o mapa de fontes é do `sub-minimax`.

## Contrato

### Endpoints e protocolos

| Protocolo | Endpoint | Auth | Fonte |
|---|---|---|---|
| Chat Completions | `POST https://api.minimax.io/v1/chat/completions` | `Authorization: Bearer <key>` | text-chat-openai |
| Responses | `POST https://api.minimax.io/v1/responses`; contagem `POST /v1/responses/input_tokens` | Bearer | responses-create, responses-input-tokens |
| Anthropic Messages | `POST https://api.minimax.io/anthropic/v1/messages`; contagem `POST /anthropic/v1/messages/count_tokens` | Bearer (curl) ou `x-api-key` (SDK) | text-chat-anthropic |
| Modelos | `GET /v1/models` (OpenAI) e `GET /anthropic/v1/models` (Anthropic) | Bearer | list-models |

- Chaves: a chave pay-as-you-go é criada em Account > API Keys; a chave de assinatura (M Plan e créditos comprados) é outra e não se troca por ela (about-apis). A `mmx` v1.0.31 reconhece a pay-as-you-go pelo prefixo `sk-api-` (`src/client/endpoints.ts:65`).
- Região China: a `mmx` v1.0.31 usa `https://api.minimax.cn` (`src/config/schema.ts:3`); o Thinker usa `https://api.minimaxi.com`. Os dois hosts respondem a `GET /v1/models` sem chave com o mesmo 401 do host global (sonda 2026-12-07), então ambos estão ativos.
- Corpo máximo 128 MB (era 64 MB); até 200 imagens e 20 vídeos por requisição (text-openai-api).

### Modelos

| Id | Contexto | Saída máx. (`max_completion_tokens`) | Observações |
|---|---|---|---|
| `MiniMax-M4` | 1M | recomendado 131072, máximo 262144 | lançado 2026-12-03; pensa sempre; `reasoning_effort` |
| `MiniMax-M3.1-Flash` | 1M | recomendado 131072, máximo 524288 | pensa sempre; `reasoning_effort` |
| `MiniMax-M3` | 1M | recomendado 131072, máximo 524288 | "Legacy" em models-intro; pensamento ligado por padrão no OpenAI, desligado no Anthropic |

- `GET /v1/models` devolve `{object:"list", data:[{id, object:"model", created, owned_by:"minimax"}]}`, sem contexto nem preço (list-models).
- Aposentados (faq/models): M2.7, M2.7-highspeed, M2.5, M2.5-highspeed, M2.1, M2.1-highspeed, M2, M2-her. M2.5/M2.7 saíram em 2026-11-18 para pay-as-you-go; no M Plan os nomes antigos são redirecionados para M3.1 Flash. Código 2069 = modelo não mais disponível.
- Ids sensíveis a caixa.

### Capacidades

| Recurso | M4 | M3.1-Flash | M3 |
|---|---|---|---|
| Tools (`function`) | sim | sim | sim |
| Imagem (JPEG, PNG, GIF, WEBP; 10 MB; URL, base64) | sim | sim | sim |
| Vídeo (`video_url`; MP4, AVI, MOV, MKV; 50 MB inline, 512 MB via `mm_file://{id}`) | sim | sim | sim |
| Áudio de entrada | não | não | não |
| `thinking` | só `adaptive`; `disabled` dá 400 (2013) | idem | `disabled` desliga |
| `reasoning_effort` (OpenAI) / `output_config.effort` (Anthropic) | `low`..`max`, padrão `max`; `none` dá 400 | idem | ignorado |
| `reasoning_split` | só `true` | só `true` | `false` deixa o raciocínio em `<think>` no `content` |
| `service_tier: priority` | não documentado | não documentado | sim (1,5x) |

- Tokens de raciocínio contam para o limite de saída: valor baixo termina em `finish_reason: "length"` com `content` vazio.
- Multi-turno com tools: reenviar a mensagem do assistente inteira, com `tool_calls` e `reasoning_content` (OpenAI) ou todos os blocos `thinking` (Anthropic). A doc chama de "essencial para o desempenho", não de obrigatório (text-m3-function-call).
- Ignorados: `temperature` (fixo 1), `top_p` (fixo 0,95; se enviado deve estar em (0,1]), `presence_penalty`, `frequency_penalty`, `logit_bias`; `n` só 1; `function_call` não suportado. Anthropic: `top_k`, `stop_sequences`, `mcp_servers`, `context_management`, `container` ignorados; `tool_choice` só `auto`; `cache_control` não suportado pelos três modelos.
- Saída estruturada (`response_format`): ausente do schema OpenAI (não suportado, não confirmado).

### Streaming, uso e cache

- Prompt caching automático por prefixo (system, tools, mensagens), sem marcador e sem preço de escrita. Uso: OpenAI `usage.prompt_tokens` = total de entrada, `usage.prompt_tokens_details.cached_tokens` = acertos; Anthropic `usage.input_tokens` = só entrada nova, `cache_read_input_tokens` = acertos, `cache_creation_input_tokens` sempre 0 nos exemplos (text-prompt-caching).
- Nenhum campo de tokens de raciocínio documentado no uso (sem `completion_tokens_details.reasoning_tokens`); o raciocínio entra em `completion_tokens` (não confirmado).
- `stream_options.include_usage: true` traz o uso só no último chunk.

### Preços

USD por 1M tokens, pay-as-you-go (pricing/overview, 2026-12-07):

| Modelo | Tier | Entrada | Saída | Cache read |
|---|---|---|---|---|
| M4 | Standard | 0,80 | 3,10 | 0,05 |
| M3.1-Flash | Standard | 0,15 | 0,60 | 0,015 |
| M3 (entrada ≤512k) | Standard | 0,30 | 1,20 | 0,06 |
| M3 (entrada >512k) | Standard | 0,60 | 2,40 | 0,12 |
| M3 (≤512k) | Priority | 0,45 | 1,80 | 0,09 |
| M3 (>512k) | Priority | 0,90 | 3,60 | 0,18 |

- Custo por requisição = (entrada nova × entrada + acertos de cache × cache read + saída × saída) / 1M, com entrada nova = total menos acertos (text-prompt-caching).
- M3 com "permanent 50% off". Priority só no M3. Sem tier gratuito para texto.

### Limites e erros

- Limite de taxa publicado (rate-limits): 200 RPM e 10.000.000 TPM (entrada + saída) para M4, M3.1-Flash e M3, por conta. Aumento via `api@minimax.io`. Há ainda limites de "crescimento" (2045, 2046, 2047) contra picos bruscos.

| Código | Significado | Tratamento |
|---|---|---|
| 1002 | rate limit | retentável |
| 1000, 1001, 1024, 1033, 1039 | erro desconhecido, timeout, interno, sistema, limite de tokens | retentável |
| 1041 | limite de conexões | retentável |
| 1004, 2049 | não autorizado / chave inválida | chave ruim |
| 1008 | saldo insuficiente (pay-as-you-go) | cota: parar até recarga |
| 2053 | crédito insuficiente (créditos comprados) | cota |
| 2013 | parâmetros inválidos (inclui `thinking.disabled` no M4/Flash) | erro do cliente |
| 2022 | modelo inexistente ou sem acesso | modelo não suportado |
| 2069 | modelo aposentado | modelo não suportado |
| 1026, 1027 | entrada/saída sensível | não retentar |
| 1042 | proporção de caracteres invisíveis acima do limite | erro do cliente, não retentar |
| 2045, 2046, 2047 | crescimento de taxa, tokens, conexões | retentável com carga estável |
| 2064, 2066 | cluster sob carga, timeout | retentável |
| 2056, 2057, 2061, 2062, 2067, 2068 | M Plan | escopo `sub-minimax` (#341) |

- Mapeamento código→HTTP só parcialmente documentado: a referência Anthropic lista 400 `invalid_request_error`, 401 `authentication_error`, 403 `permission_error`, 404 `not_found_error`, 413 `request_too_large`, 429 `rate_limit_error` (RPM, TPM, conexões), 500 `api_error`, 529 `overloaded_error`. O status de 1008 não está documentado; a `mmx` trata 402 e `error.type: insufficient_balance_error` como saldo esgotado (`src/errors/api.ts:93`), o que sugere 402 (não confirmado).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago: a conta tem saldo (USD no host global, CNY no chinês, inferido por terceiros), abastecido por pagamento online ou transferência; o uso é debitado do saldo (pricing/overview "Pay-as-you-go Billing"). Há alerta de saldo por e-mail com limiar e recarga automática ("Autobilling") ao cair abaixo de um limiar (faq/about-account). Sem fatura pós-paga, sem janelas, sem tier gratuito de texto. Limites de taxa fixos: 200 RPM / 10M TPM por modelo de texto. Créditos comprados e janelas de 5 h/semana pertencem à chave de assinatura (`sub-minimax`).

**Endpoint de saldo (não documentado, usado pelo cliente oficial).**

| Item | Valor |
|---|---|
| Método e URL | `GET {base}/account/query_balance` (`https://api.minimax.io` ou host CN) |
| Origem | mmx-cli v1.0.31 `src/client/endpoints.ts:61` (URL), `:83-90` (escolhido quando a credencial é chave de API com prefixo `sk-api-`), `src/commands/quota/show.ts` (`mmx quota show`), exibição em `src/output/balance.ts:8` |
| Autenticação | a mesma chave pay-as-you-go da inferência, `Authorization: Bearer` (a `mmx` também tenta `x-api-key` ao detectar região, `src/config/detect-region.ts:18`) |
| Resposta | `{available_amount, cash_balance, voucher_balance, credit_balance, owed_amount, balance_alert_switch, balance_alert_threshold, base_resp{status_code, status_msg}}`, valores monetários como **string** (`src/types/api.ts:404`). Sem campo de moeda; terceiros assumem USD no global e CNY na China (não confirmado). |
| Erro | HTTP 200 com `base_resp.status_code != 0` também é falha (a `mmx` checa em `src/client/http.ts:188`). Sem chave: HTTP 400 `{"base_resp":{"status_code":1004,"status_msg":"not authorized"}}` (sonda 2026-12-07). |
| Custo e frequência | não consome inferência; nenhuma regra de frequência publicada. A `mmx` o usa até para detectar região. Algo como 1 consulta a cada 5-15 min por chave é razoável (inferência minha). |
| Reset | não se aplica (saldo, não janela) |

Terceiros que já leem esse endpoint com chave `sk-api-`: token-monitor ([PR #1024](https://github.com/Javis603/token-monitor/pull/1024), testado com chave real da China: HTTP 200 e `base_resp.status_code = 0`), quorb ([PR #172](https://github.com/egdev6/quorb/pull/172)), ai-router ([PR #35](https://github.com/xdev-asia/ai-router/pull/35)). Todos citam a `mmx` como fonte.

**Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou limite documentado. Na sonda sem chave (401) vieram só `trace-id`, `minimax-request-id`, `alb_request_id`, `alb_receive_time`, `x-from`; nada de `x-ratelimit-*` nem `retry-after`. Se aparecem em 200 ou 429 é desconhecido (precisa de captura).

**Erros de cota e saldo.**
- Saldo zerado: código 1008 "insufficient balance" (errorcode). No envelope de erro HTTP o código vem no fim de `error.message` entre parênteses (padrão visto na sonda com 1004); a `mmx` também aceita `error.type: "insufficient_balance_error"`. Status provável 402 (não confirmado).
- Limite de taxa: 1002 ou HTTP 429 `rate_limit_error`; sem horário de reset no corpo (é janela de 1 minuto).
- Picos: 2045/2046/2047, também sem reset.
- Não há janela com horário de reset na API pay-as-you-go.

**Recomendação para o Thinker.**
1. Mostrar o saldo por polling de `GET /account/query_balance` com a chave já guardada, só quando a chave começar com `sk-api-` (a de assinatura usa `/v1/token_plan/remains`, escopo `sub-minimax`). Exibir `available_amount` (e `owed_amount` se > 0), na moeda da região. Tratar `base_resp.status_code != 0` como erro mesmo com HTTP 200. Riscos: endpoint não documentado pode mudar sem aviso; o tráfego é para o provedor configurado, então não fere a regra de no-phone-home.
2. Reconhecer 1008/2053 (código no `message` ou `base_resp`, ou `insufficient_balance_error`) como saldo esgotado e aplicar o cooldown longo de cota (G6).
3. Limite de taxa: só inferência a partir de 429/1002 com o cooldown curto que já existe; não há cabeçalhos para leitura passiva. Contagem local de RPM contra 200 é possível, mas pouco útil.

**O que o Thinker já faz.** `minimaxRule` trata 1008, 2053, 2056 e 2067 (em `base_resp.status_code` ou no sufixo `(NNNN)` da mensagem) e `insufficient_balance_error` como cota esgotada por conexão (2056 por modelo, com reset lido do texto) (`packages/backend/src/routing/proxy/quota-reset.ts:379-398`). O saldo é lido por `minimaxBalanceAdapter` (`packages/backend/src/quota/poll/client-adapters.ts:967-1000`): só chaves `sk-api-`, intervalo mínimo de 5 min, `available_amount` como total e `cash_balance`/`voucher_balance`/`credit_balance` quando ≠ 0; moeda inferida pelo host (CNY para `minimaxi.com`/`.cn`, USD no global).

### Formato na rede

Diferenças em relação aos protocolos base; o resto segue as seções canônicas ([Chat Completions e Responses](api-openai.md#formato-na-rede), [Anthropic Messages](api-anthropic.md#formato-na-rede)). Fontes lidas em 2026-12-07 na versão `.md`: **oa** = referência OpenAPI `text-chat-openai.md`; **an** = `text-chat-anthropic.md`; **guia** = `text-openai-api.md`.

#### `POST /v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `thinking{type: adaptive\|disabled}`, `reasoning_split` (bool), parte de conteúdo `video_url{url, detail, fps, max_long_side_pixel}`; `image_url` aceita `detail: low\|default\|high` e `max_long_side_pixel`; URLs `mm_file://{id}`. `reasoning_effort` aceita `low..max` (sem `none`, `minimal`). Ignorados: `temperature`, `top_p`, penalidades, `logit_bias`; `n` só 1. Ausentes do schema: `tool_choice`, `parallel_tool_calls`, `response_format`, `service_tier` (este só citado no preço do M3). | doc oa, guia (2026-12-07) | não verificado em produção |
| Resposta | Extras no topo: `input_sensitive`, `input_sensitive_type`, `output_sensitive`, `output_sensitive_type`, `output_sensitive_int`, `base_resp{status_code, status_msg}`; na mensagem `name:"MiniMax AI"`, `audio_content:""` e `reasoning_content` (ausente quando o modelo não pensou). `id` sem prefixo (32 hex). `finish_reason`: `stop`, `length`, `content_filter`, `tool_calls`. | doc oa | não verificado em produção |
| Uso | `{total_tokens, total_characters, prompt_tokens, completion_tokens, prompt_tokens_details{cached_tokens}}`; `prompt_tokens` inclui os acertos de cache; sem `completion_tokens_details` nem escrita de cache. | doc oa, text-prompt-caching | não verificado em produção |
| Stream | SSE `data:`; cada chunk `chat.completion.chunk` repete os extras de sensibilidade; raciocínio em `delta.reasoning_content` antes de `delta.content`; `usage: null` até o último chunk, que traz o uso quando `include_usage`. Terminador `[DONE]` não documentado (não confirmado). Erro depois do 200 não documentado. | doc oa, guia | não verificado em produção |
| Ferramentas | Só `type:"function"`. `id` gerado pelo modelo no formato `call_function_<12 alfanum>_<n>` (ex.: `call_function_a1nrtksph4pi_1`); `tool_calls[]` traz também `index`. Paralelas: não documentadas. Resultado: `{role:"tool", tool_call_id, content}` como no base. | doc oa, text-m3-function-call | não verificado em produção |
| Raciocínio | Texto em `message.reasoning_content` (ou `<think>...</think>` no `content` só no M3 com `reasoning_split:false`); sem assinatura. Deve voltar no histórico com os `tool_calls` para manter o encadeamento. | doc guia, text-m3-function-call | não verificado em produção |
| Erro | Envelope não-OpenAI: `{"type":"error","error":{"type":"authorized_error","message":"login fail: ... (1004)","http_code":"401"},"request_id":"<32 hex>"}`; código MiniMax no fim de `message`, `http_code` como string. Cabeçalhos `trace-id` (= `request_id`) e `minimax-request-id`; sem `retry-after` no 401. O schema oa também prevê `base_resp` com código != 0 dentro do corpo (possível erro com HTTP 200, não confirmado para este endpoint). | doc oa; sonda | sonda 2026-12-07: `POST /v1/chat/completions` sem credencial, corpo trivial → 401 com o envelope acima; `GET /v1/models` sem chave → mesmo 401 nos hosts `api.minimax.io`, `api.minimaxi.com` e `api.minimax.cn` |

#### `POST /anthropic/v1/messages` (diferenças em relação a Anthropic Messages)

Servido também à chave pay-as-you-go; o Thinker só o usa na assinatura (`sub-minimax`).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Blocos extras `video` (e `detail`, `fps`, `max_long_side_pixel` em `image`/`video`); `thinking.type` só `adaptive\|disabled` (sem `budget_tokens`); `output_config.effort`; `tool_choice` só `auto`; `cache_control` não suportado; `top_k`, `stop_sequences`, `mcp_servers`, `context_management`, `container` ignorados. | doc an, text-anthropic-api | não verificado em produção |
| Resposta | `stop_reason`: `end_turn`, `max_tokens`, `tool_use`, `pause_turn`. Blocos `thinking` com `signature`. | doc an | não verificado em produção |
| Uso | `input_tokens` (só entrada nova), `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` (0). | doc an | não verificado em produção |
| Stream | Eventos `message_start`, `ping`, `content_block_start`, `content_block_delta`, `content_block_stop`, `message_delta`, `message_stop`; deltas listados: `text_delta`, `thinking_delta`, `signature_delta` (`input_json_delta` não aparece no enum; não confirmado). | doc an | não verificado em produção |
| Erro | `{type:"error", request_id:"req_...", error{type, message}}`; tipos `invalid_request_error`, `authentication_error`, `permission_error`, `not_found_error`, `request_too_large` (413), `rate_limit_error` (429), `api_error` (500), `overloaded_error` (529). | doc an | não verificado em produção |

#### `POST /v1/responses` (diferenças em relação a OpenAI Responses)

Servido à chave pay-as-you-go; o Thinker não o usa. Fonte **rs** = `responses-create.md` (2026-12-09).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem estado: `store`, `previous_response_id`, `conversation`, `truncation`, `safety_identifier` e `parallel_tool_calls` são aceitos mas ignorados (a resposta devolve `store:false`, `previous_response_id:null`, `truncation:"disabled"`, `parallel_tool_calls:true`). O histórico inteiro vai em `input`, inclusive itens `reasoning` e `function_call`/`function_call_output`. | doc rs | não verificado em produção |
| Resposta | `id` sem prefixo (32 hex); itens de saída com id derivado (`<id>_rs` para `reasoning`, `<id>_msg` para `message`). `reasoning` traz `summary: []` e `content[{type:"reasoning_text", text}]` em texto claro, sem `encrypted_content`. `service_tier` no corpo: `standard`/`priority` no M3, `null` no M4 e no Flash. | doc rs | não verificado em produção |
| Uso | `{input_tokens, output_tokens, total_tokens, input_tokens_details{cached_tokens}, output_tokens_details{reasoning_tokens}}`; aqui, ao contrário do Chat Completions, há contagem de raciocínio. | doc rs | não verificado em produção |
| Stream | Eventos `response.reasoning_text.delta`/`.done` antes de `response.output_text.delta`/`.done`, terminando em `response.completed`. | doc rs | não verificado em produção |
| Ferramentas | `tool_choice: auto` nos exemplos; paralelas sempre ligadas (o campo é ignorado). Ligação chamada/resultado por `call_id`. | doc rs | não verificado em produção |
| Erro | Status `failed` com `error{code, message}`; `incomplete_details{reason}` quando `incomplete`. Envelope HTTP presumivelmente igual ao do Chat Completions (não confirmado). | doc rs | não verificado em produção |

## Como o Thinker implementa hoje

Conferido no código em 2026-12-09:

- Registro: `id: 'minimax'`, prefixos OpenRouter `['minimax']` (`packages/shared/src/providers.ts:307`); URL de criação de chave `platform.minimax.io/user-center/basic-information/interface-key` (`packages/frontend/src/services/provider-api-key-urls.ts:17`).
- Encaminhamento com chave de API: formato `openai`, base `https://api.minimax.io`, Bearer, caminho `/v1/chat/completions`, `stream_options.include_usage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:519-525`). A assinatura usa o template `minimax-subscription` (Anthropic, `provider-endpoints.ts:231`, `:533`).
- Região `cn` com chave de API: base `https://api.minimaxi.com` (`packages/backend/src/routing/proxy/forward-endpoint-resolver.ts:174-175`; `MINIMAX_BASE_URLS` em `packages/backend/src/routing/oauth/minimax/minimax-oauth-helpers.ts:7-10`). Prefixo `minimax/` removido do id (`forward-endpoint-resolver.ts:110-114`).
- Descoberta: `GET {base}/v1/models` com Bearer e parser OpenAI (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1588-1592`, região CN em `:1771`, `:1800-1803`).
- Normalização de ids do OpenRouter só para `MiniMax-M3.1-Flash` e `MiniMax-M3` (`packages/backend/src/model-discovery/model-fallback.ts:32-35`); `MiniMax-M4` não aparece em nenhum lugar de `packages/`. Aliases M1/M2.x (aposentados) em `packages/backend/src/model-prices/model-name-normalizer.ts:33-40`.
- Modalidades: só `minimax/minimax-m3.1-flash` declarado (`packages/backend/src/model-discovery/known-model-modalities.ts:37`).
- Parâmetros: `reasoning_effort` repassado para `minimax` (`packages/backend/src/routing/proxy/provider-client-converters.ts:142-148`); `service_tier`, `store`, `metadata` etc. removidos como "OpenAI-only" (`provider-client-converters.ts:125-135`); `thinking` passa sem alteração. `reasoning_split` não é enviado, mas o reparo de respostas (ligado por padrão, `THINKER_COMPLETION_REPAIR`) move um bloco `<think>` inicial do `content` para `reasoning_content`, com e sem stream (`packages/backend/src/routing/proxy/completion-repair.ts:40`, `:82`; `completion-repair-stream.ts`; aplicado em `proxy-fallback.service.ts:867`, `:742`).
- `reasoning_content`: `minimax` não está em `REASONING_CONTENT_AWARE_ENDPOINTS` (`packages/backend/src/routing/proxy/reasoning-format.ts:54-59`; a família `minimax` só conta em gateways, `:61`), então `supportsReasoningContent` é falso e o cache que reinjeta `reasoning_content` em turnos de tool (`packages/backend/src/routing/proxy/reasoning-content-cache.ts:148`) não atua; o campo enviado pelo cliente segue intacto (`provider-client-converters.ts:406`).
- Erros e cota: ver "Cotas, créditos e saldo" acima (`quota-reset.ts:379-398`, `:714`; `client-adapters.ts:967`).
- Preços: sem entrada MiniMax em `known-model-prices.ts`; vêm do sync com OpenRouter/models.dev (`packages/backend/src/database/models-dev-sync.service.ts:40`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/reasoning-content-cache.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/upstream-error-classifier.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/known-model-modalities.ts`
- `packages/backend/src/model-prices/model-name-normalizer.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/routing/provider-base-url.ts`
- `packages/backend/src/routing/subscription-region.ts`
- `packages/backend/src/routing/proxy/completion-repair.ts`, `completion-repair-stream.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 1008 e 2053 (em `base_resp` ou no sufixo `(NNNN)`) esfriam a conexão; um 200 só com `base_resp.status_code` ≠ 0 vira 402/429 (G6 resolvida).
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /account/query_balance`, só para chaves `sk-api-`. Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | `service_tier: priority` (só M3, agora legado, 1,5x) é removido como campo só-OpenAI; cliente não pede priority e o custo não reflete o multiplicador. `provider-client-converters.ts:125-135`. | providers | — | aberta |
| G2 | oportunidade | Preço do M3 dobra com entrada >512k e muda no priority; o Thinker usa um preço único por modelo. Impacto menor agora que o M3 é legado. | backend-dev | — | aberta |
| G3 | degradação (não confirmado) | `reasoning_split` não é enviado. A doc agora diz que `false` deixa `<think>` no `content` e que M4/Flash não aceitam `false`, mas não diz o padrão quando omitido; no M3 o raciocínio pode vir dentro do `content`. Verificar com chave real. | providers | — | descartada (2026-12-09: o reparo de respostas, ligado por padrão, move `<think>` inicial para `reasoning_content`; e M4/Flash só aceitam `true`) |
| G4 | oportunidade | `reasoning_effort` repassado ao M3. | providers | — | descartada (a doc de 2026-12-07 diz que o M3 ignora o campo; não há erro) |
| G5 | degradação | `MiniMax-M4` (2026-12-03) não está na normalização de ids do OpenRouter (`model-fallback.ts:32-35`) nem em `known-model-modalities.ts:37`. Quando a descoberta cai no fallback de catálogo, o id chega minúsculo (`minimax-m4`) e a MiniMax recusa (ids sensíveis a caixa, 2022). Sugestão: normalizar qualquer `minimax-m<versão>[-flash]` para a grafia oficial e declarar M4/M3 como texto+imagem+tools. Relacionado a #616 (assinatura). | providers | #653 | aberta |
| G6 | degradação (não confirmado) | Saldo zerado (1008) e crédito insuficiente (2053) não são reconhecidos: `parseQuotaSignal` só lê `base_resp.status_code` 2056/2067, mas o envelope de erro HTTP visto em sonda põe o código em `error.message` (`"... (1004)"`), e "insufficient balance" não casa a regex genérica (`quota-reset.ts:23-24`, `:107-111`). Se a MiniMax devolver 1008 como 429 ou 200, a rota é retentada a cada 15 s ou a falha passa como sucesso (`upstream-error-classifier.ts:141` ignora corpo só com `base_resp`). Sugestão: extrair o código de `base_resp.status_code` ou do sufixo `(\d{4})` de `error.message`, tratar 1008/2053 e `insufficient_balance_error` como cota esgotada, e reconhecer 200 com `base_resp.status_code != 0` como erro embutido. Confirmar status com captura. | backend-dev | #656 | resolvida em e6e5667a (#668) |
| G7 | oportunidade | Saldo pay-as-you-go consultável por `GET /account/query_balance` com a chave `sk-api-` já guardada (não documentado; `mmx` v1.0.31). O Thinker não mostra saldo. Ver "Cotas, créditos e saldo". | backend-dev, frontend-dev | — | resolvida em 8f032632/b58f9364 (#670, #671) |
| G8 | oportunidade (não confirmado) | `minimax` fora de `REASONING_CONTENT_AWARE_ENDPOINTS` (`reasoning-format.ts:54-59`): o cache que reinjeta `reasoning_content` em turnos de tool não atua, e a doc pede reenviar o raciocínio para manter a qualidade em interleaved thinking. Avaliar incluir `minimax`. | providers | — | aberta |

Lacunas de catálogo e erros do M Plan estão nas issues de `sub-minimax` (#339, #341, #616).

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Contrato preenchido a partir das páginas de docs (modelos M3.1-Flash e M3, preços, erros, parâmetros); estado do código conferido; 4 lacunas registradas, nenhuma issue aberta.
- 2026-12-07: revisão completa e rodada de cotas. Novo `MiniMax-M4` (0,80/3,10), M3 virou legado, M2.x aposentados em 2026-11-18, novo endpoint Responses, limite 200 RPM / 10M TPM publicado, corpo máximo 128 MB, cache automático documentado. Nova subseção "Cotas, créditos e saldo" (endpoint `/account/query_balance` da `mmx` v1.0.31). "Formato na rede" preenchido (doc+sonda). G4 descartada; G5-G8 novas; issues #653 (G5) e #656 (G6).
- 2026-12-09: revisão periódica. Nenhuma mudança nas fontes desde 2026-12-07 (sem modelo novo, preços, limites e parâmetros iguais; `mmx` ainda v1.0.31); só o código 1042 acrescentado aos erros. "Formato na rede" ganhou o bloco do Responses. G6 e G7 resolvidas no código (#668, #670/#671), G3 descartada (reparo de `<think>`). Abertas: G1, G2, G5 (#653), G8.
