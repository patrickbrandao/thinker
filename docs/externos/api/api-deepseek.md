---
id: api-deepseek
categoria: api
entidade: DeepSeek
agente: api-deepseek
thinker_ids: [deepseek]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (changelog até 2026-11-13; DeepSeek-V4.1-Flash-1017 e DeepSeek-V4-Pro-0813)
---

# DeepSeek (acesso por API)

Especificação mantida pelo agente `api-deepseek` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Dois modelos vigentes: `deepseek-flash` (V4.1 Flash, multimodal) e `deepseek-v4-pro` (só texto). Ambos com 1M de contexto, até 384K de saída, thinking ligado por padrão.
- Três superfícies na mesma chave: Chat Completions (`/chat/completions`), Anthropic Messages (`/anthropic/v1/messages`) e Responses (`/responses`, usada pelo Codex).
- Desde 2026-11-13: ferramentas server-side (`deepseek_web_search`, `deepseek_read_url`), entrada de arquivos, `safety_check`, e APIs avulsas de Search/Fetch, OCR, ASR e TTS.
- Preço com tarifa de pico e fora de pico (metade). O Thinker modela as duas tarifas e os dois cartões (Flash e Pro).
- Cobrança pré-paga: saldo em CNY ou USD (concedido + recarregado). Saldo consultável por `GET /user/balance` com a mesma chave de inferência; saldo zerado devolve 402 `Insufficient Balance`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| API docs (Quick Start) | <https://api-docs.deepseek.com/> | 2026-12-09 |
| Models and pricing | <https://api-docs.deepseek.com/quick_start/pricing> | 2026-12-09 (V4.1-Flash-1017, V4-Pro-0813; tarifas iguais às de 2026-11-04) |
| Anthropic-compatible API | <https://api-docs.deepseek.com/guides/anthropic_api> | 2026-12-07 |
| News / change log | <https://api-docs.deepseek.com/updates> | entrada de 2026-11-13 (sem entrada nova em 2026-12-09) |
| News 2026-11-13 (suíte de APIs de aplicação) | <https://api-docs.deepseek.com/news/news261113/> | 2026-12-07 |
| Chat Completions (referência) | <https://api-docs.deepseek.com/api/create-chat-completion> | 2026-12-07 |
| List Models (referência) | <https://api-docs.deepseek.com/api/list-models> | 2026-12-07 |
| Get User Balance (referência) | <https://api-docs.deepseek.com/api/get-user-balance> | 2026-12-07 |
| Thinking mode | <https://api-docs.deepseek.com/guides/thinking_mode> | 2026-12-09 |
| Error codes | <https://api-docs.deepseek.com/quick_start/error_codes> | 2026-12-07 |
| Rate limit & isolation | <https://api-docs.deepseek.com/quick_start/rate_limit> | 2026-12-07 |
| Integração Codex (Responses) | <https://api-docs.deepseek.com/quick_start/agent_integrations/codex/> | 2026-12-07 |
| Terceiro: `ai-usagebar` (barra de status que lê o saldo) | <https://docs.rs/crate/ai-usagebar/0.5.1/source/src/deepseek/fetch.rs> | 0.5.1 |

Leituras por resumo de página (WebFetch). Não há SDK oficial da DeepSeek (os exemplos usam os SDKs OpenAI e Anthropic). Sem agente próprio com fonte pública além do DeepSeek Harness, que pertence a `harness-deepseek-harness`.

## Contrato

### Endpoints e protocolos

| Superfície | Base / caminho | Observações |
|---|---|---|
| Chat Completions | `POST https://api.deepseek.com/chat/completions` | `Authorization: Bearer <key>`. Prefixo beta (chat prefix completion) em `https://api.deepseek.com/beta`. Fonte: Quick Start e referência, 2026-12-07. |
| Anthropic Messages | `POST https://api.deepseek.com/anthropic/v1/messages` | `x-api-key` ou `Authorization: Bearer`. `anthropic-version` ignorado; `anthropic-beta` ignorado salvo `files-api-2025-04-14` (imagens por `file` e Files API). O sufixo `/v1/messages` é confirmado pela sonda (envelope de erro Anthropic, ver "Formato na rede"). |
| Responses | `POST https://api.deepseek.com/responses` | A integração Codex usa `base_url = "https://api.deepseek.com/"` e `wire_api = "responses"`; o caminho é inferido do Codex anexar `responses` à base. A sonda sem chave devolve 401, o que não prova a rota (autenticação vem antes do roteamento). |
| Listagem de modelos | `GET https://api.deepseek.com/models` | Formato OpenAI (`object:"list"`, `data[]`) com metadados extras por modelo (ver "Modelos"). |
| Saldo | `GET https://api.deepseek.com/user/balance` | Mesma chave Bearer. Ver "Cotas, créditos e saldo". |
| APIs avulsas | Search, Fetch, OCR/parse de arquivo, ASR, TTS | Fora do escopo do proxy; preços em "Preços". |

Mapeamento de nomes na API Anthropic: `claude-opus*` vira `deepseek-v4-pro` (cobrado como Pro); `claude-sonnet*`, `claude-haiku*` e outros `claude*` viram `deepseek-flash`. Nomes que não começam com `claude` retornam 400.

### Modelos

| Id | Versão | Contexto | Saída máx. | Visão | Concorrência |
|---|---|---|---|---|---|
| `deepseek-flash` | DeepSeek-V4.1-Flash-1017 | 1.048.576 | 393.216 | sim | 2.500 |
| `deepseek-v4-pro` | DeepSeek-V4-Pro-0813 | 1.048.576 | 393.216 | não (imagens viram `[Unsupported Image]` na API Anthropic) | 500 |

- `GET /models` devolve por modelo `id`, `object:"model"`, `owned_by:"deepseek"`, `name`, `context_window`, `max_output_tokens`, `input_modalities`/`output_modalities`, `effort{supported_levels, default_level}` e `api_capabilities.anthropic_messages{system_prompt_update, tool_update}` (referência List Models, 2026-12-07). Os valores acima vêm do exemplo dessa página.
- `deepseek-v4-flash` e `deepseek-v4-flash-vision-exp`: aposentados, ainda aceitos, servidos pelo V4.1 Flash e cobrados como Flash. Sem data de corte publicada.
- `deepseek-chat` e `deepseek-reasoner`: descontinuação anunciada para 2026-07-24 (changelog de 2026-04-24); nenhuma página atual os lista. Tratar como removidos (não confirmado ao vivo).
- Histórico: V4 (2026-04-24), V4-Flash beta (2026-07-31), V4-Pro GA e Responses (2026-08-13), V4-Flash-Vision-Exp (2026-08-21), V4.1 Flash (2026-09-10), V4.1-Flash-1017 (2026-10-17), suíte de APIs de aplicação (2026-11-13).

### Capacidades

| Recurso | Flash | Pro |
|---|---|---|
| JSON Output (`json_object`), Tool Calls, Responses, Anthropic API | sim | sim |
| Chat Prefix Completion (beta) | sim | sim |
| FIM Completion (beta) | só sem thinking | só sem thinking |
| Visão | sim | não |
| Ferramentas server-side `deepseek_web_search`, `deepseek_read_url`; entrada de arquivo; `defer_loading` (Anthropic) | sim | não documentado para o Pro (a notícia de 2026-11-13 cita só o V4.1 Flash) |

Thinking:

- Ligado por padrão, esforço `high`. Chat Completions: `thinking: {"type": "enabled"|"disabled"}` (tem precedência) ou `reasoning_effort` `none`, `low`, `high`, `max`. Mapeamento: `minimal`→`low`; `medium` e `xhigh`→`high`; `ultra`→`max`.
- API Anthropic: `thinking` `enabled`/`disabled` (`adaptive` vira `enabled`, `budget_tokens` ignorado) e `output_config.effort`. A página thinking_mode (2026-12-09) cita também `reasoning: {effort: none|low|high|max}` no formato Anthropic, com `none` desligando o thinking; a página anthropic_api não lista esse campo (não confirmado; preferir `thinking` + `output_config.effort`).
- Saída em `message.reasoning_content` (`delta.reasoning_content` em stream), no mesmo nível de `content`. Na entrada, a mensagem `assistant` aceita `reasoning_content` (marcado beta na referência).
- Com `tools` na requisição, o `reasoning_content` de **todos** os turnos anteriores (inclusive turnos sem chamada) deve voltar, senão 400. Sem `tools`, é ignorado e não entra no contexto.
- Em thinking: `temperature`, `presence_penalty`, `frequency_penalty` sem efeito (sem erro; as penalidades estão deprecadas em qualquer modo). `top_p`: Flash aplica só em thinking, piso 0,95; Pro ignora em thinking. `tool_choice` `required` ou nomeado retorna 400.
- `max_tokens`: 1 a 393216; padrão 8K sem thinking, 64K com thinking, 128K com `max`.
- Cache de contexto automático. `cache_control` da API Anthropic é ignorado; `cache_creation_input_tokens` vem sempre 0.

Campos novos de pedido (referência, 2026-12-07): papel `latest_reminder`; `user_id`; `safety_check{level: low|high}`; `title{enabled}`; `assistant.server_tool_calls`; partes `file` (`file_id` ou `file_data`).

### Streaming e uso

- Chat Completions: `stream_options` só é válido com `stream: true` (senão 400). `include_usage: true` coloca `usage` no último chunk de conteúdo (o que leva `finish_reason`).
- Uso: `prompt_tokens` = `prompt_cache_hit_tokens` + `prompt_cache_miss_tokens`; `prompt_tokens_details.cached_tokens` repete o hit; `completion_tokens_details.reasoning_tokens` e `safety_tokens`; `server_tool_use` (contagens de busca/fetch, omitido se zero). Não há cache write cobrado à parte.
- Keep-alive: requisição não stream recebe linhas vazias antes do JSON; stream recebe comentários SSE `: keep-alive`. A conexão fecha se a inferência não começar em 10 minutos.
- API Anthropic: SSE sem `data: [DONE]`; `ping` pode aparecer; conexão fechada antes de `message_stop` significa resposta incompleta; timeout de início pode chegar como frame `data` sem nome com objeto `error`. Uso total = `message_delta.usage` final (não somar com `message_start`).

### Preços

USD por 1M tokens (pricing, 2026-12-07; sem mudança desde 2026-11-04). Fora de pico é metade do pico.

| Tipo | Flash fora de pico | Flash pico | Pro fora de pico | Pro pico |
|---|---|---|---|---|
| Entrada, cache hit | 0,003 | 0,006 | 0,022 | 0,044 |
| Entrada, cache miss | 0,15 | 0,30 | 0,66 | 1,32 |
| Saída | 0,60 | 1,20 | 1,98 | 3,96 |

- Pico: 01:00-04:00 e 06:00-10:00 UTC, segunda a sexta, exceto feriados públicos chineses (inteiros fora de pico). Vigência desde 2026-08-16 16:00 UTC. A página não publica o calendário de feriados.
- Desde 2026-11-18 12:00 (Pequim), buscas/fetch server-side disparadas pelo modelo não são cobradas à parte: o resultado entra como tokens de entrada.
- APIs avulsas: Search e Fetch US$ 0,75 por 1.000 requisições com sucesso; parse de arquivo/OCR US$ 0,225 por 1.000 páginas; TTS US$ 0,45 por 10.000 caracteres (0,225 em promoção); ASR US$ 0,116 por hora (0,058 em promoção).
- Débito do saldo concedido primeiro, depois do recarregado.

### Limites e erros

- Concorrência por conta e por modelo (não por chave): 2.500 (Flash) e 500 (Pro). Uma requisição ocupa um slot do envio até o fim da resposta. Excedente retorna 429. Aumento por formulário, sem custo. Contas com cota ampliada têm também limite por `user_id` (vazio conta como um id).
- `user_id` (corpo OpenAI ou `metadata.user_id` na Anthropic): ASCII, dígitos, `_` e `-`, até 512 bytes; isola cache, segurança e agendamento.
- Não há RPM/TPM publicados nem cabeçalhos `x-ratelimit-*` documentados.

| Código | Nome oficial | Tentar de novo? |
|---|---|---|
| 400 | `Invalid Format` | não |
| 401 | `Authentication Fails` | não (chave) |
| 402 | `Insufficient Balance` | só após recarga |
| 408 | `Request Timeout` (upload lento em OCR/ASR) | sim |
| 413 | `Request Too Large` | não |
| 422 | `Invalid Parameters` (ex.: `type: "custom"` em tool Anthropic) | não |
| 429 | `Rate Limit Reached` (concorrência ou QPS) | sim, com espera |
| 500 | `Server Error` | sim |
| 503 | `Server Overloaded` | sim |
| 504 | `Gateway Timeout` | sim |

`finish_reason` além do padrão: `insufficient_system_resource` (falta de recurso no servidor) e `aborted`. Campos ignorados na API Anthropic: `container`, `mcp_servers`, `service_tier`, `top_k`, `cache_control`, `citations`. Não suportados: `redacted_thinking`, `search_result`, code execution, MCP, `container_upload`.

### Cotas, créditos e saldo

1. **Modelo de cobrança**: pré-pago, saldo em moeda (CNY ou USD por conta), com duas parcelas: concedido (`granted`, com expiração) e recarregado (`topped_up`); o concedido é debitado primeiro (pricing, 2026-12-07). Não há plano com janelas, nem tier gratuito publicado, nem RPM/TPM/RPD: o único limite de uso é a concorrência por modelo (2.500/500).
2. **Endpoint de consulta**: `GET https://api.deepseek.com/user/balance`, `Authorization: Bearer <a mesma chave de inferência>` (sem escopo extra). Resposta: `{is_available: bool, balance_infos: [{currency: "CNY"|"USD", total_balance, granted_balance, topped_up_balance}]}`, valores como **string decimal** (`"110.00"`). `is_available` diz se o saldo basta para chamar a API. Sem campo de reset (não há janela). A doc não cita custo nem limite de frequência; não é inferência, então não deve debitar (não confirmado). O saldo é da conta, não da chave. Fonte: referência Get User Balance (2026-12-07); sonda 2026-12-07 confirma que a rota existe e exige a mesma autenticação (401 `authentication_error` idêntico ao de `/models`).
3. **Cabeçalhos da inferência**: nenhum de cota/limite documentado; a sonda só mostra `x-ds-trace-id`. `retry-after` não documentado em 429/503 (não confirmado ao vivo).
4. **Erros**: saldo zerado = HTTP 402, mensagem `Insufficient Balance`; relatos de terceiros mostram o corpo `{"error":{"message":"Insufficient Balance","type":"unknown_error","param":null,"code":"invalid_request_error"}}` (não confirmado). Concorrência = 429 `Rate Limit Reached`, sem horário de reset (libera quando uma requisição termina). Não existe "janela esgotada".
5. **Terceiros**: `ai-usagebar` 0.5.1 (`src/deepseek/fetch.rs`) chama `GET /user/balance` com Bearer e `Accept: application/json`, timeout de 10 s, cache com TTL configurável, e exibe `total_balance`/`currency`/`is_available`; crates `just-deepseek` e `clauth` modelam o mesmo corpo. Um projeto no Hugging Face usa `/v1/user/balance` (variante não documentada, não confirmado).
6. **Recomendação para o Thinker**: polling de `GET /user/balance` com a chave já guardada (por exemplo a cada 5-15 min e logo após um 402), mostrando `total_balance` + moeda e um alerta quando `is_available` for `false`; usar `is_available: true` depois de um 402 para encerrar o cooldown de saldo antes de 1 h. Somar mais de uma moeda não faz sentido: exibir por moeda. Riscos: baixo (endpoint documentado, mesma chave, sem custo aparente); saldo é por conta, então várias chaves da mesma conta mostram o mesmo número.
7. **O que o Thinker faz hoje**: 402 do `deepseek` vira `payment_required` com escopo de **conexão** (Flash e Pro da mesma chave esfriam juntos; `quota-reset.ts:736-745`, `:832-836`), 1 h por padrão ou até o `retry-after`. O saldo é consultado por `deepseekAdapter` (`quota/poll/documented-adapters.ts:260-282`) e aparece no painel Quota da conexão. Ver "Como o Thinker implementa hoje".

### Formato na rede

Legenda de `Fonte` e `Ao vivo`: [índice](../README.md#formato-na-rede). Docs lidos em 2026-12-07.

#### `POST /chat/completions` (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Caminho sem `/v1`. `model` ∈ `deepseek-flash`, `deepseek-v4-pro` (+ aliases Flash). Extras: `thinking{type: enabled\|disabled}`, `reasoning_effort` (`none\|low\|high\|max`, outros mapeados), `user_id`, `safety_check{level}`, `title{enabled}`. Papel extra `latest_reminder`. `assistant` aceita `reasoning_content`, `prefix` (beta) e `server_tool_calls`. Partes de `user`/`tool`: `text`, `image_url{url, detail: low\|high\|original\|auto}` (só Flash), `file{file_id \| file_data}`. Sem `developer`, `input_audio`, `json_schema`, `parallel_tool_calls`, `n`, `seed`, `logit_bias`, `max_completion_tokens` documentados; `frequency_penalty`/`presence_penalty` ignorados | doc [create-chat-completion](https://api-docs.deepseek.com/api/create-chat-completion) (2026-12-07) | não verificado em produção |
| Resposta | `message.reasoning_content` (thinking) ao lado de `content`; extras `annotations`, `server_tool_calls`, `title`. `finish_reason` extra: `insufficient_system_resource`, `aborted`. Antes do JSON podem vir linhas vazias de keep-alive | doc create-chat-completion; doc [rate_limit](https://api-docs.deepseek.com/quick_start/rate_limit) (2026-12-07) | não verificado em produção |
| Uso | Extras `prompt_cache_hit_tokens`, `prompt_cache_miss_tokens` (soma = `prompt_tokens`), `completion_tokens_details.safety_tokens`, `server_tool_use` (omitido se zero). Sem `cache_write_tokens`. No stream com `include_usage`, o `usage` vem no chunk que traz `finish_reason` (não num chunk extra com `choices: []`) | doc create-chat-completion (2026-12-07) | não verificado em produção |
| Stream | SSE `data:`-only, termina em `data: [DONE]`. Comentários `: keep-alive` enquanto espera. `delta.reasoning_content` chega antes de `delta.content`. Sem `obfuscation` | doc create-chat-completion; doc rate_limit; doc [thinking_mode](https://api-docs.deepseek.com/guides/thinking_mode) (2026-12-07) | não verificado em produção |
| Ferramentas | `tools[].type` ∈ `function`, `deepseek_web_search`, `deepseek_read_url` (server-side; o cliente não devolve resultado). Sem `custom`. `tool_choice` `required`/nomeado → 400 em thinking. Chamadas em `tool_calls[]` com `id`, `type:"function"`; primeiro delta traz `id`/`type`/`function`, os seguintes só fragmentos. Formato do `id` e paralelismo não documentados | doc create-chat-completion (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` (string, sem assinatura). Com `tools`, reenviar o `reasoning_content` de todos os turnos `assistant` anteriores; faltando → 400. Sem `tools`, ignorado | doc thinking_mode (2026-12-07) | não verificado em produção |
| Erro | Corpo OpenAI `{"error":{message, type, param, code}}`; a mensagem termina com `(request_id: <uuid>)`. Cabeçalho `x-ds-trace-id` (hex de 32). Sem `x-request-id` nem `x-ratelimit-*`. 402 de terceiros: `type:"unknown_error"`, `code:"invalid_request_error"` (não confirmado) | doc [error_codes](https://api-docs.deepseek.com/quick_start/error_codes) (2026-12-07) | sonda 2026-12-07: POST sem credencial, `max_tokens: 1` → 401, `{"error":{"message":"Authentication Fails (governor) (request_id: …)","type":"authentication_error","param":null,"code":"authentication_error"}}`, cabeçalhos `x-ds-trace-id`, `server: elb`, CloudFront |

#### `POST /anthropic/v1/messages` (diferenças em relação a [Anthropic Messages](api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` precisa começar com `claude` (mapeado, ver "Endpoints"). `metadata` só `user_id`; `output_config` só `effort`; extras `safety_check`, `title`. Ignorados: `top_k`, `container`, `mcp_servers`, `service_tier`, `cache_control`, `citations`. Blocos aceitos: `text`, `image` (só Flash), `document` (`file`/`text`), `thinking`, `tool_use`, `tool_result`, `tool_addition` (só em system), `server_tool_use`, `web_search_tool_result` | doc [anthropic_api](https://api-docs.deepseek.com/guides/anthropic_api) (2026-12-07) | não verificado em produção |
| Resposta | `stop_reason` extra `refusal` (recusa de segurança). Bloco `thinking` sem `signature` documentado | doc anthropic_api | não verificado em produção |
| Uso | `input_tokens` exclui cache; `cache_read_input_tokens` = hits; `cache_creation_input_tokens` sempre 0. `usage.server_tool_use{web_search_requests, tool_search}`. Total = `message_delta.usage` final | doc anthropic_api | não verificado em produção |
| Stream | Eventos padrão + `ping`; sem `[DONE]`. Timeout de início: frame `data` sem `event:` com objeto `error`, depois fecha | doc anthropic_api | não verificado em produção |
| Ferramentas | Ferramentas de cliente sem `type` (`type:"custom"` → 422). `tool_choice` `any`/`tool` → 400 em thinking. `tool_result` no user seguinte, antes de texto. Server tools só `deepseek_web_search`/`deepseek_read_url` | doc anthropic_api | não verificado em produção |
| Raciocínio | Reenviar o `content` inteiro do assistant (thinking + tool_use) ao continuar chamadas; se faltar, o serviço tenta recuperar pelo id da chamada, senão 400 | doc anthropic_api | não verificado em produção |
| Erro | Envelope Anthropic `{"type":"error","error":{type, message}}`; mensagem com `(request_id: …)`; cabeçalho `x-ds-trace-id`; sem `request-id`/`anthropic-ratelimit-*` | doc anthropic_api | sonda 2026-12-07: POST sem credencial, `model: claude-sonnet-4`, `max_tokens: 1` → 401 `{"type":"error","error":{"type":"authentication_error","message":"Authentication Fails (governor) (request_id: …)"}}` |

#### `POST /responses` (diferenças em relação a [OpenAI Responses](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Todos | Pendente: não há página de referência da Responses na doc; só a integração Codex (`wire_api = "responses"`) e a notícia de 2026-11-13 (ferramentas server-side também na Responses). Caminho inferido | doc [codex](https://api-docs.deepseek.com/quick_start/agent_integrations/codex/) (2026-12-07) | sonda 2026-12-07: POST sem credencial → 401 com o envelope OpenAI de `/chat/completions` (não prova a rota) |

#### `GET /user/balance` (próprio)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem corpo; `Authorization: Bearer <key>` | doc [get-user-balance](https://api-docs.deepseek.com/api/get-user-balance) (2026-12-07) | sonda 2026-12-07: GET sem credencial → 401 `authentication_error` (mesmo corpo de `/models`), rota existe |
| Resposta | `{is_available: bool, balance_infos: [{currency: "CNY"\|"USD", total_balance: string, granted_balance: string, topped_up_balance: string}]}` | doc get-user-balance | não verificado em produção |
| Erro | Não documentado; presumivelmente o envelope OpenAI acima | (não confirmado) | sonda 2026-12-07 (401) |

## Como o Thinker implementa hoje

- Endpoint `deepseek`: base `https://api.deepseek.com`, headers OpenAI (Bearer), caminho OpenAI (`/chat/completions`), formato `openai`, `openaiStreamUsage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:367-373`). Só Chat Completions; `/anthropic` e `/responses` não são usados.
- Listagem: `https://api.deepseek.com/models`, Bearer, parser OpenAI genérico (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1494-1498`); os metadados extras (`context_window`, `max_output_tokens`, `input_modalities`, `effort`) não são lidos.
- Cadastro: id `deepseek`, prefixo `sk-`, mínimo 30 caracteres (`packages/shared/src/providers.ts:179-188`). Inferência de provedor por `^deepseek-` (`packages/shared/src/provider-inference.ts:12`).
- `reasoning_effort` repassado (`packages/backend/src/routing/proxy/provider-client-converters.ts:142-147`); o endpoint `deepseek` é sempre dialeto `reasoning_content` (`packages/backend/src/routing/proxy/reasoning-format.ts:105`); cache de `reasoning_content` para replay em turnos com ferramentas (`packages/backend/src/routing/proxy/reasoning-content-cache.ts:40-76`).
- Preço: seed pico/fora de pico com janelas `01:00-04:00`, `06:00-10:00` UTC, dias 1-5 (`packages/backend/src/database/models-dev-sync.service.ts:178-180`); cartões Flash (l.190-195) e Pro (l.198-203) iguais à tabela oficial de 2026-12-09; ids Flash (l.206-210); stub de catálogo `deepseek-flash` (l.213, l.364-367); aplicação do seed (l.767-782). Feriados chineses não são modelados (cobram como pico; diferença pequena e previsível).
- Keep-alive: comentários SSE (`:`) são descartados (`packages/backend/src/routing/proxy/stream-writer.ts:300`, `packages/backend/src/routing/proxy/upstream-error-classifier.ts:232`); linhas vazias antes de JSON não stream são toleradas por `JSON.parse`.
- Erros: 401 marca a credencial como rejeitada (`packages/backend/src/routing/proxy/proxy-fallback.service.ts`); 402 é classificado como `payment_required` com escopo **conexão** para `deepseek` (`packages/backend/src/routing/proxy/quota-reset.ts:736-745`, `:832-836`), cooldown de 1 h por padrão; 429 sem `retry-after` resfria 15 s.
- Saldo: adaptador `deepseekAdapter` (`packages/backend/src/quota/poll/documented-adapters.ts:260-282`) chama `GET <origem>/user/balance` com Bearer, lê `total_balance`, `granted_balance` (granted), `topped_up_balance` (prepaid) por moeda e `is_available`; intervalo mínimo 1 min, autoritativo. Sob demanda, a cada 10 min para conexões em uso e após erro de cota ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)); `THINKER_QUOTA_POLLING=false` desliga.
- Setup do DeepSeek Harness com config detalhada (limites, modalidades, esforço) desde 0.50.7 (`packages/frontend/src/components/DeepSeekHarnessSetup.tsx`); escopo de `harness-deepseek-harness`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/reasoning-content-cache.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/upstream-error-classifier.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/components/DeepSeekHarnessSetup.tsx`
- `packages/frontend/src/pages/Welcome.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O seed cobrava `deepseek-v4-pro` com a tarifa Flash desde 2026-09-14; a tabela oficial segue com tarifa Pro. | providers | [#396](https://github.com/patrickbrandao/thinker/issues/396) | resolvida (corte removido; cartão Pro em `models-dev-sync.service.ts:198-203`) |
| G2 | oportunidade | `/anthropic/v1/messages` e `/responses` existem; o Thinker só usa Chat Completions. Rotear Claude Code por `/anthropic` evitaria tradução e preservaria blocos thinking. Ganho incerto. | providers | — | aberta |
| G3 | oportunidade | Confirmar que comentários `: keep-alive` e linhas vazias são tolerados e que 402 é tratado como saldo, não chave. | backend-dev | — | resolvida (código: `stream-writer.ts:300` ignora `:`; 402 vira cooldown de cota desde 325e47e0). Falta só captura ao vivo |
| G4 | oportunidade | Saldo consultável por `GET /user/balance` com a mesma chave (`is_available`, `balance_infos[]` em CNY/USD); o Thinker não consulta nem exibe saldo, e após um 402 espera 1 h fixa mesmo se o usuário recarregar. Sugestão: polling leve do saldo por conexão `deepseek`, alerta com `is_available:false` e liberação antecipada do cooldown. | backend-dev, frontend-dev | — | resolvida em 8f032632 (#670: `deepseekAdapter` em `documented-adapters.ts:260-282`) |
| G5 | oportunidade | O cooldown de 402 é por modelo (`proxy-fallback.service.ts:1138-1152`), mas o saldo é da conta: Flash e Pro na mesma chave descobrem o 402 cada um (uma requisição perdida por modelo/agente por hora, sem custo). Poderia resfriar a conexão toda em 402. | backend-dev | — | resolvida em e6e5667a (#668: `BALANCE_ACCOUNT_SCOPE` em `quota-reset.ts:736-745`) |
| G6 | oportunidade | `GET /models` traz `context_window`, `max_output_tokens`, `input_modalities` e `effort.supported_levels`; o parser genérico os ignora (`provider-model-fetcher.service.ts:1493-1497`). Poderia alimentar capacidades sem depender do models.dev (o Groq já tem parser próprio, `parseGroq` em `provider-model-fetcher.service.ts:666-678`, que serve de modelo). Sem issue. | providers | — | aberta |

Relacionados fora do escopo: `harness-deepseek-harness` (issues #381 e #382).

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs até o changelog de 2026-10-17). Contrato preenchido; G1 aberta como #396; G2 e G3 registradas.
- 2026-12-07: revisão completa (changelog até 2026-11-13). Novos: suíte de APIs de aplicação (ferramentas server-side, arquivos, `safety_check`, OCR/ASR/TTS), busca server-side sem cobrança à parte desde 2026-11-18, erros 408/413/504, `finish_reason` `insufficient_system_resource`/`aborted`, `/models` com metadados, caminhos `/anthropic/v1/messages` e `/responses`. Preços inalterados. Nova subseção "Cotas, créditos e saldo" (`GET /user/balance`, 402). `### Formato na rede` preenchido com sondas sem credencial em `/chat/completions`, `/anthropic/v1/messages`, `/responses`, `/models` e `/user/balance`. G1 e G3 marcadas resolvidas; G4-G6 abertas (oportunidade, sem issue).
- 2026-12-09: revisão periódica (corte 2026-12-07). Fonte sem mudanças: changelog ainda em 2026-11-13, modelos, tarifas pico/fora de pico e regras de `reasoning_content` iguais. Registrada a menção a `reasoning.effort` no formato Anthropic (thinking_mode, não confirmado). Código: G4 resolvida (consulta de saldo, #670) e G5 resolvida (402 com escopo de conexão, #668); "Como o Thinker implementa hoje" e linhas atualizadas. Abertas: G2, G6.
