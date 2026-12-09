---
id: api-qwen
categoria: api
entidade: Alibaba Cloud (Qwen / Model Studio)
agente: api-qwen
thinker_ids: [qwen]
revisado_em: 2026-12-09
versao_observada: docs Model Studio 2026-12-09 + bailian-cli v2.21.0
---

# Alibaba Cloud (Qwen / Model Studio) (acesso por API)

Especificação mantida pelo agente `api-qwen` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Model Studio (DashScope) serve Qwen e modelos de terceiros (DeepSeek, Kimi, GLM, MiniMax) com chave de API (`Authorization: Bearer`), por três protocolos: Chat Completions (`/compatible-mode/v1`), Responses (`/compatible-mode/v1/responses`) e Anthropic Messages (`/apps/anthropic/v1/messages`).
- Seis regiões, cada uma com chave, host e lista de modelos próprios (401 se misturar). Três tipos de host: **workspace** (`{WorkspaceId}.<região>.maas.aliyuncs.com`, recomendado, existe nas seis), **DashScope legado** (`dashscope*.aliyuncs.com`, só Pequim, Singapura, Hong Kong e, conforme a página, EUA) e **trial** (`trial.<região>.maas.aliyuncs.com`, Pequim, Singapura, Hong Kong, limites menores).
- Novo em 2026-12-09: o domínio DashScope legado **não recebe recursos novos desde 2026-09-30**. O Thinker ainda usa hosts legados por padrão (auto detecção, Pequim, Singapura, EUA): G11 ([#717](https://github.com/patrickbrandao/thinker/issues/717)).
- Cobrança pós-paga por token; cota gratuita de 1M tokens por modelo, 90 dias, só em Singapura (modo International). Limites RPM/TPM por conta, região, modo de implantação e modelo, legíveis com a API key em `GET /api/v1/models/limits`.
- G7 e G8 (classificação de erros de cota) foram resolvidas em `e6e5667a` (#668).
- Planos Token Plan / Coding Plan (chaves `sk-sp-`) são outra entidade: ver `sub-qwen`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Model Studio docs | <https://www.alibabacloud.com/help/en/model-studio/> | 2026-12-09 |
| Regions and service deployment scopes | <https://www.alibabacloud.com/help/en/model-studio/regions> (`regions.md`) | atualizada 2026-12-09 (lida em Markdown) |
| Base URL overview | <https://www.alibabacloud.com/help/en/model-studio/base-url> | atualizada 2026-10-11 |
| US (Virginia) region | <https://www.alibabacloud.com/help/en/model-studio/usa-virginia-global> | atualizada 2026-12-07 |
| Aviso: modo de implantação dos EUA | <https://www.alibabacloud.com/en/notice/product_change_change_announcement_for_model_studio_us_virginia_workspace_deployment_mode_876> | 2026-09-16 (vigência 2026-10-15) |
| Models | <https://www.alibabacloud.com/help/en/model-studio/models> | atualizada 2026-12-09 |
| OpenAI-compatible (Chat) | <https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope> | atualizada 2026-12-09 |
| Responses API | <https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-responses> | 2026-11-04 (não relida) |
| Anthropic-compatible | <https://www.alibabacloud.com/help/en/model-studio/anthropic-api-messages> | 2026-11-04 (não relida) |
| Deep thinking | <https://www.alibabacloud.com/help/en/model-studio/deep-thinking> | atualizada 2026-12-07 (relida 2026-12-09) |
| Text rerank API | <https://www.alibabacloud.com/help/en/model-studio/text-rerank-api> (`.md`) | 2026-12-09 (lida no original) |
| Rerank (guia) | <https://www.alibabacloud.com/help/en/model-studio/rerank> (`.md`) | 2026-12-09 (lida no original) |
| qwen3-rerank (modelo) | <https://www.alibabacloud.com/help/en/model-studio/qwen3-rerank> (`.md`) | 2026-12-09 (lida no original) |
| Context cache | <https://www.alibabacloud.com/help/en/model-studio/context-cache> | 2026-11-04 (não relida) |
| Pricing | <https://www.alibabacloud.com/help/en/model-studio/model-pricing> | atualizada 2026-12-09 (lida até ~60% da página) |
| Rate limit | <https://www.alibabacloud.com/help/en/model-studio/rate-limit> | atualizada 2026-12-09 |
| Error codes | <https://www.alibabacloud.com/help/en/model-studio/error-code> | atualizada 2026-12-09 (lida até ~70%) |
| Free quota | <https://www.alibabacloud.com/help/en/model-studio/new-free-quota> | atualizada 2026-12-07 |
| List model quotas (`/api/v1/models/limits`) | <https://www.alibabacloud.com/help/en/model-studio/list-quotas> | atualizada 2026-11-06 |
| Bailian CLI: usage & quota | <https://www.alibabacloud.com/help/en/model-studio/cli/usage-quota> | atualizada 2026-11-05 (bl 2.8.0) |
| Bailian CLI (código) | <https://github.com/modelstudioai/cli>, mapa em [`fontes/bailian-cli.md`](../fontes/bailian-cli.md) | v2.21.0 (`2dbad6dc`, 2026-12-09) |
| BSS QueryAccountBalance | <https://www.alibabacloud.com/help/en/boa/latest/api-bssopenapi-2017-12-14-queryaccountbalance> | atualizada 2026-12-07 |

Páginas lidas por resumo automático (exceto `regions.md`, lida no original): números devem ser conferidos no console antes de virarem preço ou limite no código.

## Contrato

### Endpoints e regiões

Rota de chat: `POST {base}/chat/completions`, com `base = https://<host>/compatible-mode/v1`. Anthropic: `https://<host>/apps/anthropic` (`/v1/messages`). Nativo: `https://<host>/api/v1`.

| Região (id) | Modos de implantação do workspace | Host de workspace (recomendado) | Host DashScope legado | Host trial |
|---|---|---|---|---|
| Pequim (`cn-beijing`) | China continental | `{WorkspaceId}.cn-beijing.maas.aliyuncs.com` | `dashscope.aliyuncs.com` | `trial.cn-beijing.maas.aliyuncs.com` |
| Singapura (`ap-southeast-1`) | International / Global | `{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` | `dashscope-intl.aliyuncs.com` | `trial.ap-southeast-1.maas.aliyuncs.com` |
| Hong Kong (`cn-hongkong`) | Global / Hong Kong (China) | `{WorkspaceId}.cn-hongkong.maas.aliyuncs.com` | `cn-hongkong.dashscope.aliyuncs.com` | `trial.cn-hongkong.maas.aliyuncs.com` |
| EUA, Virgínia (`us-east-1`) | Global / United States | `{WorkspaceId}.us-east-1.maas.aliyuncs.com` | `dashscope-us.aliyuncs.com` (contraditório, ver abaixo) | ainda não |
| Frankfurt (`eu-central-1`) | Global / European Union | `{WorkspaceId}.eu-central-1.maas.aliyuncs.com` | não suportado | ainda não |
| Tóquio (`ap-northeast-1`) | Global / Japan | `{WorkspaceId}.ap-northeast-1.maas.aliyuncs.com` | não suportado | ainda não |

Fontes: `regions.md` (2026-12-09, lido no original); base-url (2026-10-11); `bailian-cli@v2.21.0` `packages/core/src/config/model-endpoints.ts:12-45` (seis regiões de workspace e quatro hosts legados, inclusive `dashscope-us`, sem mudança desde v2.19.0).

- **Domínio legado congelado**: "no longer supports new features as of September 30, 2026" (`regions.md` linha 317). Continua atendendo cargas existentes; sem data de desligamento. A CLI v2.21.0 já recusa o modelo de vídeo novo (HappyWan) no host compartilhado e exige o de workspace (CHANGELOG 2.21.0). Se modelos de chat novos (ex.: `qwen4-max`) faltam nos legados: não confirmado.
- **Host legado dos EUA**: `regions.md` (2026-12-09) marca "Not supported", mas usa-virginia-global (2026-12-07) e base-url (2026-10-11) ainda listam `dashscope-us.aliyuncs.com`, e a CLI o mantém. Sonda 2026-12-09: o host responde (401 normal sem chave). Tratar como legado em extinção nos EUA.
- **Workspace ID**: formato `llm-xxx` no exemplo oficial; a CLI aceita `[a-zA-Z0-9_-]+` (`packages/core/src/client/endpoints.ts`, v2.21.0).
- **Trial**: aceita chave de qualquer workspace da região, limites menores, "não recomendado para produção". Corpo de erro diferente do legado (ver Formato na rede).
- **Modos de implantação** são do workspace, não do host nem do nome do modelo. Desde 2026-10-15 os modelos com sufixo `-us` (`qwen3.7-max-us`, `qwen-plus-us`, `qwen-flash-us`, `deepseek-v4-pro-us`, `glm-5.2-us` etc.) só existem em workspaces de modo "US (Virginia)", **sem** o sufixo; workspaces Global não os veem e workspaces novos não chamam ids `-us` (aviso 2026-09-16).
- **Recursos por região** (`regions.md`): Batch e fine-tuning só em Singapura (International) e Pequim; tempo real em todas.
- Autenticação: `Authorization: Bearer <chave>`. Chave de outra região ou plano: 401 `invalid_api_key`; host de workspace com chave fora do workspace: 401 `NOT AUTHORIZED` ("Access denied: Either you are not authorized to access this workspace, or the workspace does not exist.") (error-code 2026-12-09).
- **Responses**: `POST {base}/responses`. Campos: `input`, `instructions`, `previous_response_id`, `conversation`, `tools`, `tool_choice`, `parallel_tool_calls`, `reasoning.effort`, `max_output_tokens` (mínimo 16), `text.format`. Sem `background`; ids valem 7 dias; entrada acima de ~80% da janela é truncada sem erro (doc 2026-11-04).
- **Anthropic Messages**: aceita `x-api-key` ou `Bearer`; sem `/v1/models`; `signature` de thinking vazia; uso de cache só em `message_delta`; `temperature` em `[0, 2)`; `effort` em `output_config` (doc 2026-11-04).
- Nativo DashScope e `/compatible-mode/v1/systemone`: fora do escopo.
- Erros de rota: 400 "current user api does not support http call" (modelo não aceita a interface); 400 `url error, please check url！` (modelo no endpoint errado).

### Modelos

- Listagem: `GET {base}/models` (padrão OpenAI) nos hosts `*.maas`; nos legados a CLI usa `GET /api/v1/models?page_no&page_size` para validar a chave. O Thinker usa `/compatible-mode/v1/models` também nos legados e funciona (detecção de região em produção), sem contrato documentado. A página base-url não documenta endpoint de listagem.
- Página de modelos (2026-12-09): texto `qwen4-max`, `qwen3.7-plus`, `qwen3.8-flash`; visão `qwen3.8-omni-flash`. Terceiros: `deepseek-v4-pro-0813`, `deepseek-v4.1-flash-1017` (novo snapshot), **`glm-5.4`** (novo), `ZHIPU/GLM-5.3`, **`kimi-k3.1-pro`** (novo), `MiniMax-M2.5`. Continuam válidos (deep-thinking 2026-12-07): `qwen3.8-max`, `qwen3.8-27b`, `qwen3.8-2.4t-a95b`, `qwen3.7-max`, `qwen3.7-flash`, `qwen3.6-*`, `qwen3.5-*`, `qwen-plus`, `qwen-flash`.
- Outras modalidades (não chat): áudio `qwen-audio-3.1-*`, imagem `qwen-image-3.0-pro`, vídeo `happywan` (só host de workspace), embeddings `text-embedding-v4`, `qwen3.7-text-embedding`, rerank `qwen3-rerank`, `qwen3.7-text-rerank` (compatível e nativo), `gte-rerank-v2` e `qwen3-vl-rerank` (só nativo, Pequim); ver Formato na rede.
- Snapshots datados contam como modelos separados (inclusive na cota gratuita). Aposentadorias: só os ids `-us` (acima).
- Disponibilidade varia por região e modo de implantação; `model_not_found` (404) cobre modelo inexistente, não ativado ou fora da região.

### Capacidades

| Tema | Contrato |
|---|---|
| Tools | `tools`, `tool_choice`, `parallel_tool_calls` em Chat e Responses. |
| Visão / áudio / vídeo | `qwen4-max` (visão), `qwen3.8-omni-flash`; áudio/vídeo só em mensagens de usuário nos omni. |
| Raciocínio | `enable_thinking` (bool, fora do padrão OpenAI; no SDK Python via `extra_body`) e `thinking_budget`. `reasoning_effort` aceito em alguns modelos (`qwen3.8-omni-flash`; `"none"` combinável com `enable_thinking=false`). Saída em `reasoning_content`. Raciocínio cobra como saída (deep-thinking 2026-12-07). |
| Modos | Híbridos **ligados** por padrão: `qwen4-max`, qwen3.8-max/flash/27b/omni-flash, qwen3.7-max/plus/flash, `kimi-k3.1-pro` (desligar degrada muito; sem `thinking_budget`). Desligados por padrão: `qwen-plus`, `qwen-flash`. Só raciocínio: `qwen3.8-2.4t-a95b`, `qwen3.7-max-preview`, `qwen3.7-max-2026-05-17`, `glm-5.3`, `kimi-k2.7-code`. `glm-5.4`: não listado. |
| `preserve_thinking` | Devolve o `reasoning_content` histórico (Qwen3.8 Max, 3.7, 3.6, Kimi); conta como entrada. |
| Restrições | Alguns modelos abertos com raciocínio exigem `stream=true`. `stream_options` só com `stream=true`. |
| Structured output | `response_format` / `text.format` json_schema; `json_object` exige a palavra JSON no prompt. |
| Parâmetros | `n` 1 a 4 (só qwen-plus, 1 com `tools`); `presence_penalty` só em Qwen comercial e abertos desde qwen1.5. |

Cache de contexto (mutuamente exclusivos; doc 2026-11-04, preços confirmados na página de preços 2026-12-09):

| | Explícito | Implícito |
|---|---|---|
| Ativação | `cache_control: {"type":"ephemeral"}` | automático |
| Criação | 125% do preço de entrada | 100% |
| Acerto | 10% | cerca de 20% |
| TTL | 5 min, renovado a cada acerto | indeterminado |

Mínimo 1.024 tokens; até 4 marcadores; marcadores em `tools` ignorados. Modelos com cache explícito: Max, Plus, Flash, `qwen3-coder-flash`, `qwen3-vl-plus`, `kimi-k2.5`, `glm-5.1` (varia por região).

### Streaming e uso

- Chat: `stream_options.include_usage=true` devolve `usage` no último chunk.
- `usage.prompt_tokens_details.cached_tokens` (acertos) e `.cache_creation_input_tokens` (escritas), ambos dentro de `prompt_tokens`. Em Anthropic: `cache_creation_input_tokens` e `cache_read_input_tokens` separados de `input_tokens`.
- Raciocínio: `usage.completion_tokens_details.reasoning_tokens` (compatível), dentro de `completion_tokens`; nativo `output_tokens_details.reasoning_tokens` (deep-thinking 2026-12-07).

### Preços

USD por 1M tokens, preço de lista (pricing 2026-12-09; conferir no console). O modo de implantação do workspace define a coluna; o host não.

| Modelo | Singapura International | EUA (modo United States) | Global (Singapura, Pequim, HK, Frankfurt, Tóquio, EUA) |
|---|---|---|---|
| `qwen4-max` (0-1M) | 1,5 / 4,5 | 1,5 / 4,5 | 1,413 / 4,24 |
| `qwen3.8-max` | 2 / 6 | 2 / 6 | 1,65 / 4,951 |
| `qwen3.7-plus` (0-256K / 256K-1M) | 0,4 / 1,6 e 1,2 / 4,8 | idem (também Japão) | 0,276 / 1,101 e 0,826 / 3,301 |
| `qwen3.8-flash` | 0,15 / 0,47 (também HK, EU) | 0,15 / 0,47 | 0,113 / 0,382 |
| `qwen-plus` (0-256K / 256K-1M) | 0,4 / 1,2 (4 com raciocínio) e 1,2 / 3,6 (12) | idem (também EU) | faixas 0-128K/128-256K/256K-1M: 0,115/0,345/0,689 entrada |
| `qwen-flash` (0-256K / 256K-1M) | 0,05 / 0,4 e 0,25 / 2 | idem | 0,022 / 0,216 (0-128K) |
| `kimi-k3.1-pro` | 2 / 10 (acerto 0,2) | idem | 1,837 / 9,611 (acerto 0,184) |
| `deepseek-v4.1-flash` | pico 0,3 / 1,2, fora de pico 0,15 / 0,6 | n/d | pico 0,283 / 1,131 |

- Faixa pelo tamanho da entrada; todos os tokens da requisição pagam a taxa da faixa. DeepSeek tem horário fora de pico 22:00-08:00 UTC+8.
- Batch 50% (Pequim; não acumula com cache). `glm-5.4`: preço não publicado.

### Limites e erros

- Limites por conta primária, por região e modo de implantação, por modelo, em RPM e TPM (entrada mais saída), também por segundo. Dinâmico síncrono (TPM por faixa de gasto), dinâmico assíncrono e estático (rate-limit 2026-12-09). Ex.: `qwen3.7-plus` 15.000 RPM em Singapura International e 30.000 em Global. A página não diz se o tipo de host muda o limite (o trial tem limites menores, base-url).
- Erros (error-code 2026-12-09):

| HTTP | Código (nativo / compatível) | Mensagem | Significado | Retentável |
|---|---|---|---|---|
| 401 | `InvalidApiKey` / `invalid_api_key` | "No API-key provided." / "Invalid API-key provided." | chave errada, de outra região ou plano | não |
| 401 | `NOT AUTHORIZED` | "Access denied: Either you are not authorized to access this workspace..." | chave fora do workspace do host | não |
| 403 | `Arrearage` | "Access denied, please make sure your account is in good standing." | conta em atraso | não |
| (n/d) | `isv.OUT_OF_SERVICE` | | saldo insuficiente | não |
| 403 | `AllocationQuota.FreeTierOnly` | "The free tier of the model has been exhausted." | cota gratuita esgotada com "Free Quota Only" | não |
| 403 | `AccessDenied` / `Model.AccessDenied` / `Workspace.AccessDenied` / `App.AccessDenied` | "Access denied." etc. | permissão de modelo, workspace ou subconta | não |
| 403 | | "Access denied by API-Key restrictions." | escopo da chave exclui o modelo | não |
| 404 | `ModelNotFound` / `model_not_found` | | modelo inexistente, não ativado ou fora da região/modo | não |
| 429 | `Throttling.RateQuota` / `limit_requests` | "Requests rate limit exceeded" | RPM/RPS | sim, ~1 min |
| 429 | `Throttling.BurstRate` / `limit_burst_rate` | "Request rate increased too quickly." | pico | sim |
| 429 | `Throttling.AllocationQuota` / `insufficient_quota` | "Allocated quota exceeded..." / "You exceeded your current quota..." | **TPM/TPS** (não é saldo) | sim, ~1 min |
| 429 | `Throttling.AllocationQuota` | "Free allocated quota exceeded." | cota gratuita acabou, modelo sem pagamento por uso | não |
| 429 | `Throttling.Concurrency` / `Throttling.ResourceExhausted` / `Throttling.ServiceOverloaded` | | concorrência / sobrecarga da plataforma | sim |
| 429 | `PrepaidBillOverdue` / `PostpaidBillOverdue` / `CommodityNotPurchased` | | fatura/serviço inválido | não |
| 400 | `DataInspectionFailed` | | moderação | não |
| 500 / 503 | | | servidor / sobrecarga | sim |

- Request id: `x-request-id` (UUID) e `error.id`/`request_id` no corpo. Sem cabeçalhos de rate limit documentados.

### Cotas, créditos e saldo

**Modelo de cobrança.** Pós-pago por token, debitado do saldo ou faturado; conta em atraso recebe 403 `Arrearage`. Sem janelas de uso na API key comum, só RPM/TPM. Cota gratuita: 1M tokens por modelo (snapshots à parte), 90 dias, **só Singapura** (modo International), só tempo real. "Free Quota Only" (padrão desligado) faz a cota acabada devolver 403 `AllocationQuota.FreeTierOnly`; desligado, a cobrança começa sem aviso (new-free-quota 2026-12-07). Token Plan/Coding Plan: `sub-qwen`.

| Mecanismo | Endpoint | Credencial | Resposta | Documentado? | Fonte |
|---|---|---|---|---|---|
| Limites RPM/TPM por modelo | `GET {host}/api/v1/models/limits?model=&name=&page_no=&page_size=` (hosts de workspace; nos EUA `dashscope-us`) | a própria API key | `output.quotas[]{model, workspace_id, model_limit, workspace_limit}`; limite `{request_limit, request_limit_period, usage_limit, usage_limit_field, usage_limit_period, async_user_*}`. Só o teto | sim | list-quotas (2026-11-06); `bailian-cli` `commands/src/commands/quota/list.ts` |
| Cota gratuita restante | gateway do console `bailian-singapore-cs.alibabacloud.com/cli/api.json` (`freeTrial.queryFreeTierQuota`) | token de console (OAuth ou AK/SK). Não aceita a API key | `freeTierQuotas[]{model, quotaInitTotal, quotaTotal, quotaValidityPeriod, quotaStatus}` | não (interno) | `bailian-cli` `commands/src/commands/usage/free.ts`, `shared.ts` |
| "Free Quota Only" ligado? | mesmo gateway, `queryFreeTierOnlyStatus` | token de console | `freeTierOnlyStatuses[]{model, freeTierOnly}` | não | `shared.ts` |
| Uso por modelo | gateway, `bailian-telemetry.*` | token de console | séries por minuto | não | `shared.ts`, `quota/check.ts` |
| Saldo | BSS `QueryAccountBalance` (`2017-12-14`) em `business.ap-southeast-1.aliyuncs.com` / `business.aliyuncs.com` | AK/SK com `bss:DescribeAcccount`. Não aceita a API key | `Data{AvailableAmount, AvailableCashAmount, CreditAmount, Currency, ...}` | sim | doc BSS (2026-12-07) |

- Nenhum custa inferência. Recomendação: G9 (tetos por `GET /api/v1/models/limits`) é o único viável com a credencial já guardada; cota gratuita e saldo exigem credencial que o Thinker não guarda (não recomendado).
- **O que o Thinker já faz**: `qwenRule` em `packages/backend/src/routing/proxy/quota-reset.ts:623-643` separa API e Token Plan: na API, `Arrearage`/`isv.OUT_OF_SERVICE`/faturas vencidas esfriam a conexão, `FreeTierOnly`/"Free allocated quota exceeded" esfriam o modelo, e `insufficient_quota`/`Throttling.*` em 429 viram cooldown de 60 s; o texto genérico de cota não é aplicado ao `qwen` API (linhas 817-821). Sem polling de cota nem leitura de cabeçalhos para `qwen`.

### Formato na rede

Base: [OpenAI Chat Completions](api-openai.md#formato-na-rede) (seção canônica em `api-openai`; ver o [índice](../README.md#formato-na-rede)). Só diferenças.

#### POST /compatible-mode/v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Extras no nível superior: `enable_thinking` (bool), `thinking_budget` (int), `preserve_thinking`; `reasoning_effort` só em alguns modelos; `cache_control: {type:"ephemeral"}` dentro de blocos de conteúdo (até 4). `n` só em qwen-plus. | doc compatibility (2026-12-09); deep-thinking (2026-12-07); context-cache (2026-11-04) | não verificado em produção |
| Resposta | `choices[].message.reasoning_content` ao lado de `content` em modelos com raciocínio. | doc deep-thinking (2026-12-07) | não verificado em produção |
| Uso | `prompt_tokens_details.cached_tokens` e `.cache_creation_input_tokens` (dentro de `prompt_tokens`); `completion_tokens_details.reasoning_tokens` (dentro de `completion_tokens`). Uso só no último chunk com `stream_options.include_usage`. | doc deep-thinking (2026-12-07); context-cache (2026-11-04) | não verificado em produção |
| Stream | SSE `data:`-only com `[DONE]`; `delta.reasoning_content` antes de `delta.content`. Erro após HTTP 200: não documentado. | doc deep-thinking (2026-12-07) | não verificado em produção |
| Ferramentas | `tools`, `tool_choice`, `parallel_tool_calls`; formato de id e chamadas paralelas no stream: sem diferenças documentadas (não confirmado). | doc compatibility (2026-12-09) | não verificado em produção |
| Raciocínio | `reasoning_content` em texto puro, sem assinatura; reenvio só com `preserve_thinking`. | doc deep-thinking (2026-12-07) | não verificado em produção |
| Erro | Hosts DashScope: `{error:{message, id, type}}` (sem `code` no 401 sem chave), `x-request-id` = `error.id`. Host trial: formato OpenAI `{error:{message, type, param, code}, request_id}`. Erros de cota: `error.code`/`type` = `insufficient_quota` etc. (forma exata não confirmada). Sem `retry-after`/`x-ratelimit-*`. | doc error-code (2026-12-09) | sonda 2026-12-07 (`dashscope-intl`) e 2026-12-09: `POST https://dashscope-us.aliyuncs.com/compatible-mode/v1/chat/completions` sem chave (`qwen-flash`, `max_tokens:1`) → 401 `{"error":{"message":"No API-key provided.","id":"<uuid>","type":"invalid_request_error"}}`, cabeçalhos `x-request-id`, `req-cost-time`, `req-arrive-time`, `resp-start-time`, `server: istio-envoy`, sem cabeçalhos de cota (host ativo). `GET https://trial.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models` sem chave → 401 `{"error":{"message":"You didn't provide an API key...","type":"invalid_request_error","param":null,"code":null},"request_id":"<uuid>"}` |

#### GET /api/v1/models/limits (nativo DashScope, sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, `Authorization: Bearer <api key>`, query opcional `model`, `name`, `page_no`, `page_size`. | doc list-quotas (2026-11-06); `bailian-cli@v2.21.0` `commands/src/commands/quota/list.ts` | não verificado em produção |
| Resposta | `{code, message, success, request_id, output:{total, page_no, page_size, quotas:[{model, workspace_id, model_limit, workspace_limit}]}}`. | idem | não verificado em produção |
| Erro | Corpo nativo `{code, message, request_id}`. | — | sonda 2026-12-07: 401 `{"code":"InvalidApiKey","message":"No API-key provided.","request_id":"<uuid>"}` em `dashscope-intl`, `dashscope`, `dashscope-us` |

#### Rerank: POST /compatible-api/v1/reranks (compatível) e POST /api/v1/services/rerank/text-rerank/text-rerank (nativo)

Dois caminhos, ambos a partir da **raiz do host**, não do `.../compatible-mode` que o Thinker guarda como base (`qwen-region.ts:4-8`: `https://<host>/compatible-mode`). Não há rerank documentado em `/compatible-mode/v1`. O caminho compatível é `/compatible-api/v1` (prefixo diferente de `/compatible-mode/v1`), e o SDK OpenAI é usado com `base_url = https://<host>/compatible-api/v1`. Forma do compatível: estilo Cohere/Jina (`query`, `documents`, `top_n`, `results[].relevance_score`), não há endpoint de rerank na OpenAI.

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Caminho e host | Compatível: `POST https://<host>/compatible-api/v1/reranks`. Nativo: `POST https://<host>/api/v1/services/rerank/text-rerank/text-rerank`. Exemplos oficiais só com host de workspace (`{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com`, `{WorkspaceId}.cn-beijing.maas.aliyuncs.com`); hosts DashScope legados não aparecem nas páginas de rerank. `Authorization: Bearer <api key>`, `Content-Type: application/json`. | doc text-rerank-api (2026-12-09); doc rerank (2026-12-09) | sonda 2026-12-09: os dois caminhos existem no legado `dashscope-intl.aliyuncs.com` (401 sem chave, abaixo). Se o legado aceita `qwen3-rerank` com chave: não verificado |
| Modelos por caminho | Compatível: só `qwen3-rerank` e `qwen3.7-text-rerank`; `gte-rerank-v2` e `qwen3-vl-rerank` dão erro `model_not_supported`. Nativo: `qwen3-rerank`, `gte-rerank-v2`, `qwen3-vl-rerank` (multimodal só no nativo). `gte-rerank` (v1) descontinuado em 2026-05-30. | doc text-rerank-api (2026-12-09) | não verificado em produção |
| Pedido (compatível) | Plano: `{model, query: string, documents: string[], top_n?: int, return_documents?: bool (padrão false), instruct?: string}`. `top_n` ausente = todos; maior que o total = todos. `instruct` (inglês) só em `qwen3-rerank`/`qwen3-vl-rerank`; padrão "Given a web search query, retrieve relevant passages that answer the query." Sem `max_chunks_per_doc`, `rank_fields` ou documentos-objeto documentados. | doc text-rerank-api (2026-12-09) | não verificado em produção |
| Pedido (nativo) | `{model, input:{query, documents}, parameters:{top_n?, return_documents?, instruct?, fps?}}`. `qwen3-vl-rerank` aceita `query`/`documents` como `{text}`, `{image}` (URL ou data URI) ou `{video}` (URL); `fps` em (0, 5], padrão 1.0. | doc text-rerank-api (2026-12-09) | não verificado em produção |
| Resposta (compatível) | `{object:"list", id:"<uuid>", model, results:[{index, relevance_score, document?:{text}}], usage:{total_tokens}}`. `results` em ordem decrescente de `relevance_score` (double 0.0-1.0, comparável só dentro do pedido); `document` só com `return_documents:true`. Sem `meta` (Cohere) nem `request_id` no corpo do exemplo. | doc text-rerank-api (2026-12-09), exemplo de resposta | não verificado em produção |
| Resposta (nativo) | `{request_id, output:{results:[{index, relevance_score, document?:{text}}]}, usage:{total_tokens}}`. | doc text-rerank-api (2026-12-09) | não verificado em produção |
| Uso | Só `usage.total_tokens` nos dois caminhos; sem `input_tokens`/`prompt_tokens`. Cobrança só de entrada, logo `total_tokens` = tokens cobrados (inferência pela tabela de preços, não dito no texto). | doc text-rerank-api (2026-12-09); doc model-pricing (2026-12-09) | não verificado em produção |
| Preço | Por 1M tokens de entrada (sem saída). `qwen3-rerank`: US$ 0,10 em Singapura (International, cota gratuita de 1M tokens por 90 dias), US$ 0,069 em Pequim. `gte-rerank-v2`: US$ 0,115 (só Pequim). `qwen3-vl-rerank`: texto US$ 0,10, imagem US$ 0,258 (só Pequim). `qwen3.7-text-rerank`: sem preço publicado. | doc model-pricing, seção "Reranking Model" (2026-12-09); doc qwen3-rerank (2026-12-09) | não verificado em produção |
| Regiões | `qwen3-rerank`: Singapura (International) e Pequim (preço, limites e exemplo compatível em `cn-beijing`; a tabela de modelos de text-rerank-api lista em Pequim só `qwen3-vl-rerank` e `gte-rerank-v2`, contradição). Hong Kong, EUA, Frankfurt e Tóquio: nenhum rerank documentado. | doc text-rerank-api, rerank, qwen3-rerank, model-pricing (2026-12-09) | não verificado em produção |
| Limites | `qwen3-rerank`: até 500 documentos, 120.000 tokens por pedido (`tokens da query × nº de documentos + tokens dos documentos`); por item 4.000 (text-rerank-api) ou 32.768 (rerank), contradição; página do modelo diz entrada máxima 30.000. `gte-rerank-v2`: 500 docs, 4.000 por item, 30.000 por pedido. Item acima do limite: HTTP 400, sem truncar. RPM 5.400, TPM 5.000.000.000 (Singapura e Pequim). | doc text-rerank-api, rerank, qwen3-rerank (2026-12-09) | não verificado em produção |
| Erro | Compatível: formato OpenAI `{error:{message, type, param, code}, request_id}` (o mesmo do host trial, diferente do `{error:{message,id,type}}` de `/compatible-mode`). Nativo: `{code, message, request_id}` (ex.: `InvalidApiKey`). Sem cabeçalhos de cota. | doc text-rerank-api (2026-12-09) | sonda 2026-12-09, sem chave, um pedido cada: `POST https://dashscope-intl.aliyuncs.com/compatible-api/v1/reranks` `{"model":"qwen3-rerank","query":"x","documents":["x"]}` → 401 `{"error":{"message":"You didn't provide an API key. ...","type":"invalid_request_error","param":null,"code":null},"request_id":"<uuid>"}`, cabeçalhos `x-request-id` (= `request_id`), `req-cost-time`, `req-arrive-time`, `resp-start-time`, `x-envoy-upstream-service-time`, `server: istio-envoy`. `POST https://dashscope-intl.aliyuncs.com/api/v1/services/rerank/text-rerank/text-rerank` `{"model":"qwen3-rerank","input":{...}}` → 401 `{"code":"InvalidApiKey","message":"No API-key provided.","request_id":"<uuid>"}`, mesmos cabeçalhos |

#### POST /compatible-mode/v1/responses e POST /apps/anthropic/v1/messages

Diferenças em "Endpoints e regiões" (Responses: sem `background`, `max_output_tokens` mínimo 16, truncamento silencioso; Anthropic: `signature` vazia, uso de cache só em `message_delta`, `effort` em `output_config`). Doc 2026-11-04; não verificado em produção. O Thinker não usa essas superfícies na chave de API.

## Como o Thinker implementa hoje

Lido do código em 2026-12-09 (commit `ee8669e6`).

- **Entidade**: id `qwen`, alias `alibaba`, nome "Alibaba Cloud", prefixo `sk-`, mínimo 30 (`packages/shared/src/providers.ts:81-92`). Inferência por nome `^qwen[23]|^qwq-` (`packages/shared/src/provider-inference.ts:24`): não casa `qwen4-max`, `qwen-plus`, `qwen-flash` (G10).
- **Regiões** (`packages/backend/src/routing/qwen-region.ts:4-8`): `singapore` = `dashscope-intl`, `us` = `dashscope-us`, `beijing` = `dashscope` (todos legados; Pequim é o padrão, linhas 44-49). Workspace `https://<id>.<região>.maas.aliyuncs.com/compatible-mode` aceito nas seis regiões (linhas 11-18, 51-92; `<id>` casa `^[a-z0-9][a-z0-9-]{0,62}$`, linha 21). O host trial `trial.<região>.maas.aliyuncs.com` passa na mesma regra (id `trial`), então funciona como personalizado. O legado `cn-hongkong.dashscope.aliyuncs.com` é recusado (4 rótulos).
- **Auto detecção** (`qwen-region.ts:98-122`, chamada em `routing/routing-core/provider.service.ts:909-968`): `GET <base>/v1/models` com `Bearer` em Singapura, EUA, Pequim (só legados), timeout 3 s; URL sobrescrevível por `region_probe_<região>` (`routing/provider-urls/provider-url-defaults.ts:130-131`).
- **Endpoint de inferência** (`routing/proxy/provider-endpoints.ts:574-580`): Pequim legado por padrão, `openaiHeaders`, formato `openai`, uso no stream. A região salva sobrescreve a base (`routing/proxy/forward-endpoint-resolver.ts:170-173`). Validação do `baseUrl`/região no cadastro: `routing/provider.controller.ts:160-181`.
- **Descoberta de modelos** (`model-discovery/provider-model-fetcher.service.ts:1617-1620`, override 1775-1776 e 1814-1817): `GET <base>/v1/models`, parser OpenAI. Ids só da descoberta nativa (`routing/routing-core/provider-key.service.ts:389-390,447`); sync do catálogo exclui `qwen` (`model-discovery/model-discovery.service.ts:54-56,310-314`).
- **Cache**: injeta `cache_control` para `qwen` e `qwen-subscription` (`routing/proxy/provider-client.ts:1111`); uso lido de `prompt_tokens_details.cached_tokens` e `.cache_creation_input_tokens` (`routing/proxy/stream-writer.ts:183-195`).
- **Raciocínio**: `reasoning_content` reconhecido pela família (`routing/proxy/reasoning-format.ts:61`); `enable_thinking`/`thinking_budget`/`reasoning_effort` não são enviados nem mapeados.
- **Preços**: sem tabela local para modelos de chat; só sementes de modelos de decisão (`model-prices/provider-price-seeds.ts:147-150`). Custo vem do catálogo público (models.dev/OpenRouter).
- **Cotas e erros**: `quota-reset.ts:623-643,817-821` (ver "Cotas, créditos e saldo").
- **Capacidades**: `model-discovery/model-capabilities.ts:37`. **Virtual models**: `qwen`/`alibaba` indisponíveis (`routing/virtual-models/virtual-model-chain.ts:279`).
- **UI** (`packages/frontend/src/services/providers.ts:173-204`): seletor com auto, Pequim, Singapura, EUA (legados) e workspaces de Hong Kong, Frankfurt, Tóquio, mais personalizado; sem item de workspace para `us-east-1`, `cn-beijing` ou `ap-southeast-1`, e sem campo de Workspace ID (o usuário edita a URL). Link de chave: `packages/frontend/src/services/provider-api-key-urls.ts:29`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/qwen-region.ts`
- `packages/backend/src/routing/provider.controller.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/routing/routing-core/provider.service.ts`
- `packages/backend/src/routing/routing-core/provider-key.service.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/cache-injection.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/passthrough.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/routing/virtual-models/virtual-model-chain.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Workspace dos EUA (`us-east-1`) era recusado. | providers | [#444](https://github.com/patrickbrandao/thinker/issues/444) | resolvida (us-east-1 aceito em `qwen-region.ts:17`) |
| G2 | oportunidade | `enable_thinking`/`thinking_budget`/`preserve_thinking`/`reasoning_effort` não são enviados: `qwen-plus`/`qwen-flash` ficam sem raciocínio e os híbridos novos (`qwen4-max`, 3.8, 3.7, `kimi-k3.1-pro`) não podem desligá-lo. Mapear `reasoning_effort` do cliente para esses campos na rota `qwen`. | providers | — | aberta |
| G3 | oportunidade | `cache_control` injetado em toda requisição `qwen` ativa o modo explícito (criação a 125%) e desliga o implícito, inclusive em modelos sem suporte. Injetar só nos modelos com suporte. | providers | — | aberta |
| G4 | oportunidade | Sem tabela de preços local por região/faixa/modo de implantação (International, Global, US, EU, Japão, HK); o mesmo modelo custa até ~45% menos em Global. | providers | — | aberta |
| G5 | oportunidade | Responses e Anthropic Messages não usados com a chave de API. | providers | — | aberta |
| G6 | oportunidade | Auto detecção não sonda Hong Kong (legado `cn-hongkong.dashscope.aliyuncs.com`, recusado em `qwen-region.ts:51-92`). Frankfurt, Tóquio e EUA só têm host de workspace, que exige o Workspace ID (não detectável só pela chave). Ver G11. | providers | — | aberta |
| G7 | degradação | `insufficient_quota` do Model Studio (TPM) virava cooldown de 1 h. | backend-dev | [#654](https://github.com/patrickbrandao/thinker/issues/654) | resolvida em `e6e5667a` (#668): `quota-reset.ts:639-640` |
| G8 | degradação | `Arrearage`, `FreeTierOnly`, faturas vencidas não esfriavam a rota. | backend-dev | [#655](https://github.com/patrickbrandao/thinker/issues/655) | resolvida em `e6e5667a` (#668): `quota-reset.ts:623-637` |
| G9 | oportunidade | Tetos RPM/TPM por modelo legíveis com a API key em `GET /api/v1/models/limits` (sem custo); o Thinker não os lê (o poller de cota de `#670` não cobre `qwen`). | backend-dev / frontend-dev | — | aberta |
| G10 | oportunidade | `provider-inference.ts:24` (`^qwen[23]`) não reconhece `qwen4-max` nem `qwen-plus`/`qwen-flash`/`qwen-max`. Ampliar para `^qwen(?:\d|-)`, cuidando de ids `qwen/...` do OpenRouter. | providers | — | aberta |
| G11 | degradação | O domínio DashScope legado não recebe recursos novos desde 2026-09-30 e não existe em Frankfurt/Tóquio (nem nos EUA, segundo `regions.md`), mas o Thinker usa legado por padrão: auto detecção e itens Pequim/Singapura/EUA (`qwen-region.ts:4-8,19`, `provider-endpoints.ts:574-580`, `providers.ts:179-183`). Oferecer campo Workspace ID + região montando o host `*.maas` como opção recomendada, com item `us-east-1`; marcar legados como legado. | providers / frontend-dev | [#717](https://github.com/patrickbrandao/thinker/issues/717) | aberta |

Sem issue para G2-G6, G9, G10 (oportunidade). Gaps do Token Plan (`sk-sp-`) ficam com `sub-qwen`.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (Chat, Responses, Anthropic, raciocínio, cache, preços, limites, erros); G1 a G6; issue #444.
- 2026-12-07: G1 resolvida. Host legado de Hong Kong, `qwen4-max`, limites e erros relidos. Seção "Cotas, créditos e saldo" e `### Formato na rede` (doc+sonda). Mapa `fontes/bailian-cli.md` (v2.19.0). G7 (#654), G8 (#655), G9, G10.
- 2026-12-09: foco em regiões. Tabela de três tipos de host (workspace, legado, trial) por `regions.md`; domínio legado congelado desde 2026-09-30; contradição sobre `dashscope-us` (sonda: ativo); aviso dos modelos `-us` (2026-10-15); 401 `NOT AUTHORIZED` de workspace. Modelos novos `glm-5.4`, `kimi-k3.1-pro`, `deepseek-v4.1-flash-1017`; preços de `qwen4-max`; `reasoning_tokens` documentado. G7 e G8 resolvidas em `e6e5667a`. Nova G11 (#717). bailian-cli v2.21.0 (sem mudança de regiões).
- 2026-12-09 (tarde): rerank para #768. Subseção de rerank em `### Formato na rede`: compatível `/compatible-api/v1/reranks` (fora de `/compatible-mode`) e nativo `/api/v1/services/rerank/text-rerank/text-rerank`, campos, `usage.total_tokens`, preços por 1M tokens, regiões; sonda sem chave nos dois caminhos em `dashscope-intl` (401).
