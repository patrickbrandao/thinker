---
id: api-zai
categoria: api
entidade: Z.ai
agente: api-zai
thinker_ids: [zai]
revisado_em: 2026-12-09
versao_observada: docs.z.ai 2026-12-09 (GLM-5.4 como modelo padrão; sem mudanças desde 2026-12-07)
---

# Z.ai (acesso por API)

Especificação mantida pelo agente `api-zai` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Z.ai (Zhipu) serve os modelos GLM por chave "Standard", cobrada por token contra saldo pré-pago ou pacotes de uso, em `https://api.z.ai/api/paas/v4/` (Chat Completions compatível com OpenAI). O Coding Plan (assinatura) usa outra base e outro dossiê: `sub-zai`.
- Novo desde a última revisão: `glm-5.4` (Loop Transformer, contexto 1M, saída 128K, entrada texto/imagem/vídeo/arquivo) virou o modelo padrão da API, com o mesmo preço do `glm-5.3`. Raciocínio forçado, effort só `low|high|max`, e `clear_thinking` passa a ser `false` por padrão (raciocínio preservado).
- Lacuna nova G6 (#624): a política de parâmetros do Thinker trata só `glm-5.3`; `glm-5.4` recebe `reasoning_effort: none` quando o cliente desliga o raciocínio.
- Cotas: a API Standard é pré-paga; não há endpoint documentado de saldo nem cabeçalhos de rate limit documentados. O único sinal confiável é o corpo do 429 (`1113` saldo, `1302` taxa, `1305` sobrecarga), que o Thinker já lê.
- Sem chamada real: docs, OpenAPI e sondas sem chave (2026-12-07). Revisão de 2026-12-09: nenhuma mudança na fonte (mesmo `openapi.json`, mesmo enum, mesmos preços e códigos de erro).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice da documentação | <https://docs.z.ai/llms.txt> | lida em 2026-12-09 |
| OpenAPI oficial | <https://docs.z.ai/openapi.json> | lida em 2026-12-09 (14 caminhos, nenhum de saldo/uso) |
| Docs (quick start) | <https://docs.z.ai/guides/overview/quick-start> | lida em 2026-12-09 |
| HTTP API | <https://docs.z.ai/guides/develop/http/introduction> | lida em 2026-12-09 |
| Preços | <https://docs.z.ai/guides/overview/pricing> | lida em 2026-12-09 |
| API Chat Completion | <https://docs.z.ai/api-reference/llm/chat-completion> | lida em 2026-12-09 |
| Códigos de erro | <https://docs.z.ai/api-reference/api-code> | lida em 2026-12-09 |
| Rate limits | <https://docs.z.ai/api-reference/rate-limit> | 2026-12-09: redireciona (307) para o console logado `https://z.ai/manage-apikey/rate-limits`; sem números públicos |
| FAQ geral (saldo, rate limit, recarga) | <https://docs.z.ai/help/faq> | lida em 2026-12-09 |
| GLM-5.4 | <https://docs.z.ai/guides/llm/glm-5.4> | lida em 2026-12-09 |
| GLM-5.3 | <https://docs.z.ai/guides/llm/glm-5.3> | lida em 2026-12-09 |
| GLM-5.3-Flash/FlashX | <https://docs.z.ai/guides/vlm/glm-5.3-flash> | lida em 2026-12-09 |
| Migração (agora para GLM-5.4) | <https://docs.z.ai/guides/overview/migrate-to-glm-new> | lida em 2026-12-09 |
| Thinking | <https://docs.z.ai/guides/capabilities/thinking-mode> | lida em 2026-12-09 |
| Streaming | <https://docs.z.ai/guides/capabilities/streaming> | lida em 2026-12-09 |
| Tool streaming | <https://docs.z.ai/guides/capabilities/stream-tool> | lida em 2026-12-09 |
| Cache de contexto | <https://docs.z.ai/guides/capabilities/cache> | lida em 2026-12-09 |
| Parâmetros (max_tokens, concorrência) | <https://docs.z.ai/guides/overview/concept-param> | lida em 2026-12-09 |
| Gestão de chaves (Standard vs Coding Plan) | <https://docs.z.ai/devpack/notice/api-key-management> | lida em 2026-12-09 (publicada 2026-10-16) |
| Release notes de modelos | <https://docs.z.ai/release-notes/new-released> | lida em 2026-12-09 (última entrada listada: GLM-5.3-Flash, 2026-08-26; GLM-5.4 ainda não listado) |
| CodexBar (terceiro, leitor de cota/saldo) | <https://github.com/steipete/CodexBar> | `main` @ `fb5adb1` (release `v0.85.0`), `docs/zai.md`, `Sources/CodexBarCore/Resources/Plugins/zai.js` |

Docs sem versão numerada; a data é a da leitura. Sem agente/CLI oficial próprio da API Standard (só SDKs `zai-sdk` Python/Java): sem mapa de fontes.

## Contrato

### Endpoints e protocolos

| Uso | URL | Fonte |
|---|---|---|
| Chat Completions (Standard) | `POST https://api.z.ai/api/paas/v4/chat/completions` | quick-start, http/introduction |
| Listagem de modelos | `GET https://api.z.ai/api/paas/v4/models` (existe: 401 código `1001` sem chave; formato da resposta não confirmado) | sonda 2026-12-07 |
| Anthropic Messages | `https://api.z.ai/api/anthropic` (`/v1/messages` responde 401 sem chave) | glm-5.3, api-key-management; sonda 2026-12-07 |
| Responses | `https://api.z.ai/api/v1` | glm-5.3, api-key-management |
| Chat do Coding Plan | `https://api.z.ai/api/coding/paas/v4` (outro dossiê: `sub-zai`) | api-key-management |
| Outros (fora do escopo do Thinker) | `/paas/v4/{images,videos,audio,tokenizer,layout_parsing,web_search,reader,files}`, `/v1/agents*` | openapi.json |

- Autenticação: `Authorization: Bearer <key>`; o exemplo oficial envia também `Content-Type: application/json` e `Accept-Language: en-US,en` (http/introduction). A doc ainda descreve a alternativa de JWT assinado com a chave `id.secret`, opcional.
- Chave Standard: cobrada pela tarifa padrão em **qualquer** endpoint suportado (Chat, Anthropic, Responses), contra saldo ou pacotes de uso; nunca consome cota do Coding Plan. Chaves "Compatible" (anteriores a 2026-10-16, em contas que já tiveram Coding Plan) mudam de cobrança conforme o endpoint (api-key-management).
- A página do GLM-5.3 diz que contas que já assinaram o Coding Plan (inclusive expirado) só acessam o modelo pelo protocolo Chat Completions (não confirmado se isso ainda vale para chaves Standard criadas depois de 2026-10-16).
- Host chinês `open.bigmodel.cn`/`bigmodel.cn` é a plataforma BigModel, com contas e saldo separados (CNY).
- SDKs oficiais: `zai-sdk` (Python) e `ai.z.openapi:zai-sdk` (Java); SDKs OpenAI funcionam trocando a base.

### Modelos

- Enum oficial de `model` no Chat Completion (2026-12-07): `glm-5.4` (padrão), `glm-5.3-flashx`, `glm-5.3-flash`, `glm-5.3-flashx-legal`, `glm-5.3`, `glm-5.2`, `glm-5.1`, `glm-5`, `glm-4.7`, `glm-4.6` (openapi/chat-completion). Fora do enum, mas com preço publicado: `glm-4.7-flashx`, `glm-4.5`, `glm-4.5-x`, `glm-4.5-air`, `glm-4.5-airx`, `glm-4-32b-0414-128k`, `glm-4.7-flash`, `glm-4.5-flash` (grafias em minúsculas inferidas da tabela de preços; (não confirmado)). O `llms.txt` também cita `GLM-5-Turbo` sem página própria (não confirmado).
- Gratuitos: `glm-4.7-flash`, `glm-4.5-flash` (e `glm-4.6v-flash`, visão).
- Aposentadorias: nenhuma data publicada. O guia de migração só manda trocar o id para `glm-5.4`.
- Modelos de visão, imagem, vídeo, áudio e agentes têm outras linhas de preço; fora do escopo do Thinker.

### Capacidades

| Item | Valor | Fonte |
|---|---|---|
| `glm-5.4` | contexto 1M, saída 128K; entrada vídeo/imagem/texto/arquivo (`image_url` em `messages[].content[]`); parâmetros de texto iguais ao 5.3 | glm-5.4 |
| `glm-5.3`, `glm-5.3-flash` | 1M / 128K; `glm-5.3` só texto, `glm-5.3-flash` multimodal | glm-5.3, glm-5.3-flash |
| `max_tokens` | máximo 131072 em todos os modelos (schema) | chat-completion |
| Tools | até 128 funções; `tool_choice` só `auto`; tipos `function`, `retrieval`, `web_search` | chat-completion |
| `tool_stream` | `true` transmite argumentos de tool call; GLM-5.4, 5.3, 5.2, 5.1, 5, 4.7, 4.6; padrão `false` | chat-completion |
| Saída estruturada | `response_format: {type: json_object}` só em `glm-5.4`, `glm-5.3-flash` e série `glm-5.3` | chat-completion |
| `stop` | lista, mas só **uma** palavra de parada é suportada | chat-completion |
| Amostragem | `temperature` [0,1] padrão 1.0; `top_p` [0.01,1] padrão 0.95; `do_sample: false` ignora ambos | chat-completion |
| Extras | `request_id` (6-64), `user_id` (6-128) opcionais | chat-completion |

**Raciocínio**

- `thinking: {type: enabled|disabled, clear_thinking: bool}`; padrão `enabled`.
- `glm-5.4`, `glm-5.3`, `glm-5.3-flash`: raciocínio forçado; `type: disabled` gera erro. `reasoning_effort` só `low|high|max`, padrão `max` (chat-completion, migrate).
- `glm-5.2`: `none`/`minimal` pulam o raciocínio; `low`/`medium` viram `high`; `xhigh` vira `max`. `glm-5.1`, `5`, `4.6`: decidem sozinhos quando ligado; `glm-4.7`: sempre pensa.
- `clear_thinking`: padrão `false` no `glm-5.4` e posteriores (raciocínio preservado: o `reasoning_content` dos turnos anteriores deve voltar intacto e na ordem), `true` nos anteriores (chat-completion).
- O raciocínio vem em `message.reasoning_content` / `delta.reasoning_content`.

### Streaming e uso

- `stream: true` entrega SSE só com `data:` e termina com `data: [DONE]`.
- `usage` só no último chunk (junto do `finish_reason`), sem precisar de `stream_options` (streaming guide).
- `finish_reason`: `stop`, `tool_calls`, `length`, `sensitive`, `model_context_window_exceeded`, `network_error`. Em streaming, falha anormal aparece em `finish_reason`, não como código de erro.
- `usage`: `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`. Tokens de raciocínio separados: não documentados.
- Cache de contexto implícito, em beta; acerto cobra cerca de 1/5 do preço de entrada; armazenamento grátis por tempo limitado (FAQ, cache).

### Preços

USD por 1M tokens (pricing, 2026-12-07). Sem faixas por contexto nem tiers. Web Search embutido: 0,01 USD por uso.

| Modelo | Entrada | Entrada em cache | Saída |
|---|---|---|---|
| glm-5.4 | 1,40 | 0,26 | 4,40 |
| glm-5.3 | 1,40 | 0,26 | 4,40 |
| glm-5.3-flash | 0,15 | 0,03 | 0,50 |
| glm-5.3-flashx / glm-5.3-flashx-legal | 0,37 | 0,075 | 1,25 |
| glm-5.2 / glm-5.1 | 1,40 | 0,26 | 4,40 |
| glm-5 | 1,00 | 0,20 | 3,20 |
| glm-4.7 / glm-4.6 / glm-4.5 | 0,60 | 0,11 | 2,20 |
| glm-4.7-flashx | 0,07 | 0,01 | 0,40 |
| glm-4.5-x | 2,20 | 0,45 | 8,90 |
| glm-4.5-air | 0,20 | 0,03 | 1,10 |
| glm-4.5-airx | 1,10 | 0,22 | 4,50 |
| glm-4-32b-0414-128k | 0,10 | n/d | 0,10 |
| glm-4.7-flash, glm-4.5-flash | grátis | grátis | grátis |

### Limites e erros

HTTP: 400 parâmetro/modelo, 401 autenticação, 403 sem permissão, 429 limite/saldo/plano, 500 interno. Corpo no Chat: `{"error":{"code":"<string>","message":"..."}}` (o schema declara `code` inteiro, mas o exemplo e a sonda mostram string).

| Código | HTTP | Significado | Tratamento |
|---|---|---|---|
| 1000, 1001, 1003, 1005 | 401 | autenticação, header ausente, token expirado, 2FA | chave inválida |
| 1113 | 429 | saldo insuficiente ou sem pacote de uso | saldo zerado (não retentar até recarga) |
| 1302 | 429 | taxa de requisições | retentável |
| 1305 | 429 | serviço sobrecarregado | retentável |
| 1308, 1310 | 429 | limite de uso / semanal / mensal, com `{next_flush_time}` | cota até o reset (planos) |
| 1309, 1311, 1313-1315 | 429 | plano expirado, modelo fora do plano, uso abusivo, pacote enterprise | específicos de plano (`sub-zai`) |
| 1316-1321 | 429 | janelas de 5 h e 7 dias sem saldo extra, com `{next_flush_time}` | cota até o reset (planos) |
| 1210-1215 | 400 | parâmetro inválido, modelo desconhecido (1211), método não suportado (1212), campos incompatíveis (1215) | erro do cliente |
| 1220-1222 | 403/400 | sem permissão, API offline ou inexistente | |
| 1261 | 400 | prompt longo demais | |
| 1301 | 400 | conteúdo sensível | |
| 1200, 1230, 1234 | 500 | erro interno/rede | retentável |

- Limites numéricos de taxa: não públicos; ficam no console logado (`z.ai/manage-apikey/rate-limits`). A concorrência depende da conta (concept-param). Relato de terceiro: a Z.ai subiu a concorrência padrão da API em 2026-07 (não confirmado).
- Parâmetros: `tool_choice` diferente de `auto` não suportado; `thinking: disabled` proibido em `glm-5.4`/`5.3`/`5.3-flash`; só um `stop`.

### Cotas, créditos e saldo

**Modelo de cobrança.** Chave Standard = pré-pago: consome o saldo da conta (USD, recarga em `z.ai/manage-apikey/billing`) ou pacotes de uso ("resource package"/"usage bundles") comprados antes (api-key-management, FAQ). Sem fatura pós-paga documentada, sem janelas de tempo e sem tier gratuito além dos modelos grátis. Limites de taxa e concorrência por conta, sem números públicos. O saldo no console é atualizado com atraso: o histórico de cobrança mostra o consumo do dia anterior (n-1) (FAQ).

**Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Situação |
|---|---|---|---|
| Nenhum documentado para a API Standard global | n/a | n/a | `openapi.json` (2026-12-07) não tem caminho de saldo, uso ou limites |
| `GET https://www.bigmodel.cn/api/biz/account/query-customer-account-report` (só BigModel CN) | a mesma chave de API, `Authorization: Bearer <key>` ou chave crua | `{code:200, success, data:{balance, availableBalance, frozenBalance, ...}}` em CNY | **não documentado**; usado pelo CodexBar `zai.js` (`fb5adb1`, `Sources/CodexBarCore/Resources/Plugins/zai.js:229-260`), que diz ter verificado em 2026-08 e só o chama para contas CN sem Coding Plan (não confirmado) |
| `GET https://api.z.ai/api/biz/account/query-customer-account-report` (global) | ? | sem chave: HTTP 200 com `{"code":1001,...,"success":false}` | sonda 2026-12-07; o prefixo `/api/biz/` autentica antes de rotear (um caminho inventado no mesmo prefixo dá a mesma resposta), então **a existência não está provada**. O CodexBar declara o saldo internacional "não suportado até verificar um endpoint" (`docs/zai.md`) |
| `GET https://api.z.ai/api/monitor/usage/quota/limit` | chave do Coding Plan | janelas do plano (`data.limits[]`: `type`, `unit`, `number`, `percentage`, `nextResetTime` em epoch ms) | não documentado; é cota do **Coding Plan**, não da API Standard (dossiê `sub-zai`). Para conta sem plano o BigModel CN responde `{code:500,msg:"当前用户不存在coding plan"}` (CodexBar) |

**Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou rate limit documentado. Sonda sem chave (2026-12-07) em `/api/paas/v4/chat/completions` e `/api/anthropic/v1/messages`: só `x-request-id`, `x-log-id`, `ga-traceid`, sem `x-ratelimit-*` nem `retry-after`. Se aparecem em 200 ou em 429 é (não confirmado); precisa de captura.

**Erros de cota/saldo.** Sempre HTTP 429 com código de negócio no corpo:
- `1113`: saldo zerado ou sem pacote. Sem horário de reset; só volta após recarga.
- `1302`: rate limit comum; `1305`: sobrecarga. Retentáveis, sem reset no corpo.
- `1308`/`1310`/`1316-1321` (com "reset at `{next_flush_time}`" na mensagem, `YYYY-MM-DD HH:MM:SS`, presumidamente UTC+8) são de plano; com chave Standard não deveriam aparecer.
- Em stream iniciado com 200, falha aparece só em `finish_reason` (`network_error`), sem código.

**Leitores de terceiros.** CodexBar (`v0.85.0`/`fb5adb1`): cota do Coding Plan global e CN, saldo pré-pago só CN. `ai-usagebar` (crate Rust, `0.5.1`): só cota do Coding Plan, chave crua no `Authorization` (diz que `Bearer` dá 401; o CodexBar usa `Bearer`; divergência (não confirmado)). Nenhum leitor de saldo da API Standard global encontrado.

**Recomendação para o Thinker.**
- Monitoramento de saldo por polling: **não implementar agora**. Não existe endpoint documentado para `api.z.ai`, o candidato global não foi provado, e mesmo o saldo do console tem atraso de um dia.
- O que dá: (1) inferência por erro, já feita: `1113` marca a rota como esgotada (cooldown de 1 h) e `1302`/`1305` como rate limit curto; (2) contagem local de gasto por chave com os preços da tabela acima, exibida como "gasto estimado" (não saldo); (3) leitura passiva de `x-ratelimit-*`/`retry-after` caso uma captura mostre que vêm.
- Riscos: endpoints `/api/biz/*` são do console web, sem contrato; a sonda global pode mudar; chamadas de saldo não custam inferência, mas não há termo que as autorize.

**O que o Thinker já faz.**
- `quota-reset.ts:673-685` (`ZAI_EXHAUSTED_CODES` inclui `1113` e os códigos de plano), `:687-691` (`zaiRule` lê `error.code` e o horário da mensagem em UTC+8, escopo `connection`), `:732` (regra do provedor `zai`). `1302`/`1305` caem no tratamento genérico de 429.
- `proxy-fallback.service.ts:1173-1180`: 429 ou sinal de cota vira cooldown; esgotado sem reset usa `QUOTA_COOLDOWN_DEFAULT_MS` (1 h, `:213`); `retry-after` tem prioridade.
- `quota/quota-header-reader.ts:342-369`: leitura passiva genérica de `x-ratelimit-*` em qualquer provedor (inclui `zai`), gravada no snapshot de cota da conexão (v0.49+).
- `quota/poll/client-adapters.ts:815-860`: o poller de cota só cobre `zai` com `authType === 'subscription'` (Coding Plan, `sub-zai`); chave Standard não tem adaptador, coerente com a recomendação acima.
- `playground-response-headers.ts:1-18`: o playground repassa `x-ratelimit-*`/`ratelimit-*` se vierem.
- O painel de cota da conexão existe, mas para chave Standard só mostra algo se a Z.ai mandar `x-ratelimit-*` (não confirmado).

### Formato na rede

Protocolo base: OpenAI Chat Completions ([seção canônica](api-openai.md#formato-na-rede)). Só diferenças abaixo. Os endpoints Anthropic (`/api/anthropic`) e Responses (`/api/v1`) não são usados pelo Thinker para `zai`; ver G5.

#### `POST /api/paas/v4/chat/completions` (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Extras: `thinking:{type, clear_thinking}`, `tool_stream`, `do_sample`, `request_id`, `user_id`; `reasoning_effort` com valores próprios por modelo (ver Raciocínio); `stop` aceita uma só string; `response_format` só `text`/`json_object`; conteúdo multimodal com `image_url`, `video_url`, `file` (`file_url`) em modelos de visão e `glm-5.4`. Sem `stream_options` no schema (ignorado ou aceito: não confirmado) | doc <https://docs.z.ai/api-reference/llm/chat-completion> (2026-12-07) | não verificado em produção |
| Resposta | `{id, request_id, created, model, choices[{index, message{role, content, reasoning_content?, tool_calls?}, finish_reason}], usage, web_search?}`; sem `object`/`system_fingerprint` no schema; `finish_reason` extras `sensitive`, `model_context_window_exceeded`, `network_error` | doc chat-completion (2026-12-07) | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`; sem `completion_tokens_details.reasoning_tokens`; sem campo de escrita de cache | doc chat-completion, cache (2026-12-07) | não verificado em produção |
| Stream | SSE `data:`-only, `[DONE]` no fim; o exemplo oficial repete `id` e omite `object`; o último chunk traz `finish_reason` e `usage` juntos, com `delta:{role:"assistant", content:""}`; raciocínio em `delta.reasoning_content` antes do `content` | doc <https://docs.z.ai/guides/capabilities/streaming> (2026-12-07) | não verificado em produção |
| Ferramentas | Tipos `function`, `retrieval`, `web_search`; `tool_choice` só `auto`; argumentos só chegam incrementais com `tool_stream: true` (sem ele, a chamada vem inteira num chunk) e o cliente concatena `delta.tool_calls[*].function.arguments` por `index`; resultado com `role:"tool"` + `tool_call_id`. O schema não streaming declara `arguments` como objeto, não string (não confirmado; tratar como string JSON até captura). Formato do id e chamadas paralelas: não documentados | doc chat-completion, stream-tool, function-calling (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` (string, sem assinatura). Com `clear_thinking:false` (padrão no `glm-5.4`), devolver o `reasoning_content` dos turnos anteriores intacto e na ordem | doc chat-completion, thinking-mode (2026-12-07) | não verificado em produção |
| Erro | `{"error":{"code":"<string numérica>","message"}}`; códigos na tabela de Limites; cabeçalhos `x-request-id`, `x-log-id`, `ga-traceid`; sem `retry-after` observado no 401; erro dentro do stream: só `finish_reason` | doc api-code (2026-12-07) | sonda 2026-12-07: POST sem chave, corpo `{"model":"glm-5.4",...,"max_tokens":1}` → 401 `{"error":{"code":"1001","message":"Authentication parameter not received in Header, unable to authenticate"}}` |

#### Notas de outros endpoints (sonda 2026-12-07, sem chave)

- `POST /api/anthropic/v1/messages` → 401 `{"error":{"message":"...","type":"1001"}}`: o código de negócio vem em `error.type`, sem o envelope Anthropic `{type:"error", error:{type:"authentication_error"}}`. Quem usar esse endpoint precisa ler `error.type` (o `zaiSignal` lê só `error.code`).
- `POST /api/v1/responses` → HTTP 200 com envelope de console `{"code":1001,"msg":...,"success":false}`; o caminho exato do Responses sob `/api/v1` não foi confirmado.

## Como o Thinker implementa hoje

- Provedor `zai`, nome "Z.ai", alias `z.ai`, prefixos OpenRouter `z-ai` e `zhipuai`, exige chave, tamanho mínimo 30 (`packages/shared/src/providers.ts:538-549`). Ids `glm-*` inferem o provedor `zai` (`packages/shared/src/provider-inference.ts:23`).
- Inferência: base `https://api.z.ai`, caminho `/api/paas/v4/chat/completions`, formato `openai`, cabeçalhos `Authorization: Bearer` + `Content-Type` (sem `Accept-Language`), uso em stream via `stream_options` (`packages/backend/src/routing/proxy/provider-endpoints.ts:126-131`, `:594-600`). Não usa os endpoints Anthropic/Responses da Z.ai.
- Coding Plan (`zai-subscription`): bases `https://api.z.ai/api/coding/paas/v4` e região `cn` em `open.bigmodel.cn` (`packages/backend/src/routing/zai-region.ts:1-4`, `provider-endpoints.ts:601-607`, `forward-endpoint-resolver.ts:116-121`, `:193-194`).
- Descoberta de modelos: `GET https://api.z.ai/api/paas/v4/models`, Bearer, parse OpenAI (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1626-1631`).
- Preços: vêm da sincronização de catálogos (`models-dev-sync.service.ts:44`, `zai: 'zai'`) e de `model-capabilities.ts:41`; nenhum `glm` em `known-model-prices.ts`.
- Raciocínio: `glm-*` é família de raciocínio (`reasoning-format.ts:61`); `thinking: disabled` de entrada Anthropic vira `reasoning_effort: none` (`provider-client.ts:360-379`). A política `glm-5.3-reasoning` remove `thinking: disabled` e mapeia effort para `low|high|max`, mas só para `^glm-5\.3` (`param-policy.ts:137-138`, `:403-405`); `glm-5.4` fica de fora (G6).
- Histórico: blocos `thinking` Anthropic viram `reasoning_content` na mensagem do assistente (`anthropic-messages-adapter.ts:145`), o que atende o raciocínio preservado. `clear_thinking` e `tool_stream` não são enviados.
- Erros de cota: ver "Cotas, créditos e saldo" acima (`quota-reset.ts`, `proxy-fallback.service.ts`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/zai-region.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`

Arquivos que citam `zai`:

- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/playground/playground.service.ts`
- `packages/backend/src/routing/subscription-region.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | A descoberta de modelos de `zai` consultava `open.bigmodel.cn`; trocada para `https://api.z.ai/api/paas/v4/models`. | providers | [#438](https://github.com/patrickbrandao/thinker/issues/438) | resolvida (descoberta em api.z.ai) |
| G2 | degradação | `glm-5.3*` não aceita raciocínio desligado nem `reasoning_effort: none`. | providers | [#439](https://github.com/patrickbrandao/thinker/issues/439) | resolvida (política de parâmetros: param-policy.ts) |
| G3 | degradação | 429 de saldo/limite sem tratamento por código. | backend-dev | [#346](https://github.com/patrickbrandao/thinker/issues/346) (sub-zai) | resolvida (cooldown até o reset lido do corpo do erro) |
| G4 | oportunidade | Parâmetros específicos não expostos: `clear_thinking`, `tool_stream`, `do_sample`. O raciocínio preservado já funciona via `reasoning_content` no histórico; `tool_stream: true` daria argumentos de ferramenta incrementais no stream (sem ele chegam num só chunk). | providers | — | aberta |
| G5 | oportunidade | Z.ai serve Anthropic Messages (`/api/anthropic`) e Responses (`/api/v1`) com cobrança padrão para chave Standard (api-key-management, 2026-10-16); o Thinker só usa Chat Completions. Ao implementar, ler o código de erro em `error.type` no endpoint Anthropic. | providers | — | aberta |
| G6 | degradação | `glm-5.4` (modelo padrão desde esta revisão) tem raciocínio forçado e effort só `low|high|max`, mas a regra `glm-5.3-reasoning` só casa `^glm-5\.3` (`param-policy.ts:138`); `thinking: disabled` vira `reasoning_effort: none` (`provider-client.ts:360-379`). Ampliar a regex para `glm-5.4`+ . (não confirmado com chamada real) | providers | [#624](https://github.com/patrickbrandao/thinker/issues/624) | aberta |
| G7 | oportunidade | Sem endpoint de saldo para a API Standard global; o Thinker poderia mostrar "gasto estimado por chave" com os preços locais e, se uma captura confirmar `x-ratelimit-*` nas respostas, ler esses cabeçalhos. Polling de `/api/biz/account/query-customer-account-report` só depois de verificação com conta real. Parte passiva feita na v0.49 (`quota-header-reader.ts` lê `x-ratelimit-*` de qualquer provedor); falta o gasto estimado e a captura que diga se os cabeçalhos vêm. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs.z.ai, sondagens sem chave). Contrato escrito; G1 e G2 abertas como issues #438 e #439; G3 ligada a #346.
- 2026-12-07: revisão completa + rodada de cotas. Novo `glm-5.4` (padrão, mesmo preço do 5.3, `clear_thinking:false` por padrão); enum oficial de modelos; `stop` único; `response_format` restrito; chave Standard cobrada pela tarifa padrão em todos os endpoints. G1-G3 confirmadas resolvidas. Novas: G6 degradação (#624, glm-5.4 fora da política de raciocínio) e G7 oportunidade (saldo). Nova subseção "Cotas, créditos e saldo" (sem endpoint documentado; candidato CN via CodexBar; sonda global inconclusiva). `### Formato na rede` preenchido (doc+sonda).
- 2026-12-09: revisão periódica. Fonte sem mudanças desde 2026-12-07 (llms.txt, openapi.json, preços, release notes, códigos de erro, GLM-5.4). Referências de código atualizadas após a refatoração de cota (v0.49-0.50: `zaiRule`, leitor genérico de `x-ratelimit-*`, poller só para o Coding Plan). G6 (#624) segue aberta; G7 parcialmente atendida.
