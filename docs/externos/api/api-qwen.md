---
id: api-qwen
categoria: api
entidade: Alibaba Cloud (Qwen / Model Studio)
agente: api-qwen
thinker_ids: [qwen]
revisado_em: 2026-12-07
versao_observada: docs Model Studio 2026-12-07 + bailian-cli v2.19.0
---

# Alibaba Cloud (Qwen / Model Studio) (acesso por API)

Especificação mantida pelo agente `api-qwen` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Model Studio (DashScope) serve Qwen e modelos de terceiros (DeepSeek, Kimi, GLM, MiniMax) com chave de API (`Authorization: Bearer`), por três protocolos: Chat Completions (`/compatible-mode/v1`), Responses (`/compatible-mode/v1/responses`) e Anthropic Messages (`/apps/anthropic/v1/messages`).
- A chave é presa à região: usar a chave de uma região em outro host devolve 401. Há hosts legados (`dashscope*.aliyuncs.com`, inclusive `cn-hongkong.dashscope.aliyuncs.com`) e hosts por workspace (`{WorkspaceId}.<região>.maas.aliyuncs.com`, recomendados).
- Cobrança pós-paga por token (sem saldo pré-pago obrigatório); cota gratuita de 1M tokens por modelo, 90 dias, só em Singapura. Limites RPM/TPM por conta e modelo, consultáveis com a própria API key em `GET /api/v1/models/limits`. Cota gratuita restante e saldo só por console/AK-SK, não pela API key.
- Thinker fala só Chat Completions. Lacunas novas: `insufficient_quota` do Model Studio é TPM, mas o Thinker o trata como cota esgotada por 1 h (G7, #654); `Arrearage`/`FreeTierOnly` não esfriam a rota (G8, #655).
- Planos Token Plan / Coding Plan (chaves `sk-sp-`) são outra entidade: ver `sub-qwen`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Model Studio docs | <https://www.alibabacloud.com/help/en/model-studio/> | 2026-12-07 |
| Models | <https://www.alibabacloud.com/help/en/model-studio/models> | atualizada 2026-12-08 |
| OpenAI-compatible (Chat) | <https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope> | atualizada 2026-12-07 |
| Responses API | <https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-responses> | 2026-11-04 (não relida) |
| Anthropic-compatible | <https://www.alibabacloud.com/help/en/model-studio/anthropic-api-messages> | 2026-11-04 (não relida) |
| Deep thinking | <https://www.alibabacloud.com/help/en/model-studio/deep-thinking> | 2026-11-04 (não relida) |
| Context cache | <https://www.alibabacloud.com/help/en/model-studio/context-cache> | 2026-11-04 (não relida) |
| Pricing | <https://www.alibabacloud.com/help/en/model-studio/model-pricing> | 2026-11-04 (não relida) |
| Rate limit | <https://www.alibabacloud.com/help/en/model-studio/rate-limit> | atualizada 2026-12-08 |
| Error codes | <https://www.alibabacloud.com/help/en/model-studio/error-code> | atualizada 2026-12-07 (lida inteira) |
| Free quota | <https://www.alibabacloud.com/help/en/model-studio/new-free-quota> | atualizada 2026-12-07 |
| List model quotas (`/api/v1/models/limits`) | <https://www.alibabacloud.com/help/en/model-studio/list-quotas> | atualizada 2026-11-06 |
| Bailian CLI: usage & quota | <https://www.alibabacloud.com/help/en/model-studio/cli/usage-quota> | atualizada 2026-11-05 (bl 2.8.0) |
| Bailian CLI (código) | <https://github.com/modelstudioai/cli>, mapa em [`fontes/bailian-cli.md`](../fontes/bailian-cli.md) | v2.19.0 (`41b27e19`) |
| BSS QueryAccountBalance | <https://www.alibabacloud.com/help/en/boa/latest/api-bssopenapi-2017-12-14-queryaccountbalance> | atualizada 2026-12-07 |

Páginas lidas por resumo automático: números devem ser conferidos no console antes de virarem preço ou limite no código.

## Contrato

### Endpoints e protocolos

Hosts por região (Chat Completions, base `.../compatible-mode/v1`, rota `POST {base}/chat/completions`):

| Região | Host de workspace (recomendado) | Host legado |
|---|---|---|
| Singapura | `{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` | `dashscope-intl.aliyuncs.com` |
| EUA (Virgínia) | `{WorkspaceId}.us-east-1.maas.aliyuncs.com` | `dashscope-us.aliyuncs.com` |
| Pequim | `{WorkspaceId}.cn-beijing.maas.aliyuncs.com` | `dashscope.aliyuncs.com` |
| Hong Kong | `{WorkspaceId}.cn-hongkong.maas.aliyuncs.com` | `cn-hongkong.dashscope.aliyuncs.com` |
| Tóquio | `{WorkspaceId}.ap-northeast-1.maas.aliyuncs.com` | (não confirmado) |
| Frankfurt | `{WorkspaceId}.eu-central-1.maas.aliyuncs.com` | (não confirmado) |

Fontes: página de Chat (2026-12-07), que pede migrar para o host de workspace ("melhor desempenho e estabilidade") sem data de desativação dos legados; CLI oficial `bailian-cli@v2.19.0` `core/src/config/model-endpoints.ts:12-45` (seis regiões de workspace e quatro hosts legados, incluindo Hong Kong). A página de Chat ainda mostra o host `ap-southeast-1` na linha de Pequim (erro da documentação; a nota de migração da mesma página diz `cn-beijing`).

- Autenticação: `Authorization: Bearer <chave>`. A chave deve ser da mesma região do host, senão 401 (`invalid_api_key`).
- **Responses**: `POST {base}/responses` (`/compatible-mode/v1/responses`). Campos aceitos: `input`, `instructions`, `previous_response_id`, `conversation`, `tools`, `tool_choice`, `parallel_tool_calls`, `reasoning.effort`, `max_output_tokens` (mínimo 16), `text.format`. `background` não suportado; ids de resposta valem 7 dias; entrada útil cerca de 80% da janela, o excesso é truncado sem erro (doc 2026-11-04).
- **Anthropic Messages**: base `https://{WorkspaceId}.<região>.maas.aliyuncs.com/apps/anthropic`, rota `/v1/messages`; aceita `x-api-key` ou `Authorization: Bearer`. Sem `/v1/models`. `signature` de thinking vazia; uso de cache só em `message_delta`; `temperature` em `[0, 2)`; `effort` em `output_config` substitui `budget_tokens` (doc 2026-11-04).
- Nativo DashScope (`/api/v1/services/aigc/...`): fora do escopo do Thinker. `/compatible-mode/v1/systemone` existe (usado pelas "decisions" do Thinker, fora do escopo desta entidade).
- Erro 400 "current user api does not support http call": o modelo não aceita esta interface.

### Modelos

- Listagem: `GET {base}/compatible-mode/v1/models` (padrão OpenAI) funciona nos hosts `*.maas`; nos hosts legados a CLI oficial usa `GET /api/v1/models?page_no&page_size` (nativo) para validar a chave (`bailian-cli` `commands/src/commands/auth/login-api-key.ts:61-69`). O Thinker usa `/compatible-mode/v1/models` também nos legados e funciona hoje (detecção de região em produção), mas a documentação não descreve esse caminho como contrato.
- Página de modelos (atualizada 2026-12-08): carros-chefe **`qwen4-max`** (novo), `qwen3.7-plus`, `qwen3.8-flash`. Continuam válidos de 2026-11-04: `qwen3.8-max`, `qwen3.8-27b`, `qwen3.8-2.4t-a95b`, `qwen3.8-omni-flash`, `qwen3.7-max`, `qwen3.6-*`, `qwen3.5-*`, `qwen-plus`, `qwen-flash`, `qwen3-coder-flash`, `qwen3-vl-plus` (não relidos um a um). Terceiros: `deepseek-v4-pro-0813`, `deepseek-v4.1-flash`, `glm-5.3`, `kimi-k3`, `MiniMax-M2.5`.
- Outras modalidades (não chat): áudio `qwen-audio-3.1-*`, imagem `qwen-image-3.0-pro`, embeddings `text-embedding-v4`, `qwen3.7-text-embedding`, rerank `qwen3-rerank`.
- Snapshots datados contam como modelos separados (inclusive para cota gratuita). Aposentadorias: nenhuma na página de modelos.
- Disponibilidade varia por região e modo de implantação (US vs Global); `model_not_found` (404) cobre modelo inexistente, não ativado ou fora da região.

### Capacidades

Sem mudança desde 2026-11-04 (páginas de raciocínio e cache não relidas nesta rodada).

| Tema | Contrato |
|---|---|
| Tools | `tools`, `tool_choice`, `parallel_tool_calls` em Chat e Responses. |
| Visão / áudio / vídeo | `qwen3.8-omni-flash`, `qwen3-vl-plus`; áudio/vídeo só em mensagens de usuário nos omni. |
| Raciocínio | `enable_thinking` (bool, fora do padrão OpenAI) e `thinking_budget`. Saída em `reasoning_content` (`delta.reasoning_content` antes de `delta.content`). Tokens de raciocínio cobram como saída. |
| Modos | Híbridos ligados por padrão: qwen3.8-max/flash/27b, qwen3.7-*, qwen3.6-*, qwen3.5-*. Desligados por padrão: `qwen-plus`, `qwen-flash`, kimi-k2.5/k2.6. Só raciocínio: `qwen3.8-2.4t-a95b`, `qwen3.7-max-preview`, `qwen3.7-max-2026-05-17`, `glm-5.3`, `kimi-k2.7-code`. `qwen4-max`: modo não confirmado. |
| `preserve_thinking` | Devolve o `reasoning_content` histórico no turno seguinte (Qwen3.8 Max, 3.7, 3.6, Kimi); conta como entrada. |
| Restrições | Alguns modelos abertos com raciocínio exigem `stream=true` (`parameter.enable_thinking only support stream call`). `stream_options` só com `stream=true`. |
| Structured output | `response_format` / `text.format` json_schema; `json_object` exige a palavra JSON no prompt. |
| Parâmetros | `n` 1 a 4 (só qwen-plus, 1 com `tools`); `presence_penalty` só em Qwen comercial. |

Cache de contexto (mutuamente exclusivos):

| | Explícito | Implícito |
|---|---|---|
| Ativação | `cache_control: {"type":"ephemeral"}` | automático |
| Criação | cerca de 125% do preço de entrada | 100% |
| Acerto | cerca de 10% | cerca de 20% |
| TTL | 5 min, renovado a cada acerto | indeterminado |

Mínimo 1.024 tokens; até 4 marcadores (valem os 4 últimos); marcadores em `tools` ignorados. Modelos com cache explícito: Max, Plus, Flash, `qwen3-coder-flash`, `qwen3-vl-plus`, `kimi-k2.5`, `glm-5.1` (varia por região).

### Streaming e uso

- Chat: `stream_options.include_usage=true` devolve `usage` no último chunk.
- `usage.prompt_tokens_details.cached_tokens` (acertos) e `usage.prompt_tokens_details.cache_creation_input_tokens` (escritas), ambos incluídos em `prompt_tokens`. Em Anthropic: `cache_creation_input_tokens` e `cache_read_input_tokens` separados de `input_tokens`.
- Tokens de raciocínio vêm em `completion_tokens`; campo separado não confirmado.

### Preços

USD por 1M tokens, lista padrão de 2026-11-04 (não relida nesta rodada; conferir no console):

| Modelo | Singapura | EUA (implantação US) | Pequim / Global |
|---|---|---|---|
| `qwen3.8-max` | 2 / 6 | 2 / 6 | 1,65 / 4,951 |
| `qwen3.7-max` | 2,5 / 7,5 | 2,5 / 7,5 | 1,65 / 4,951 |
| `qwen3.7-plus` (0-256K) | 0,4 / 1,6 | 0,4 / 1,6 | 0,276 / 1,101 |
| `qwen3.7-plus` (256K-1M) | 1,2 / 4,8 | 1,2 / 4,8 | 0,826 / 3,301 |
| `qwen3.8-flash` | 0,15 / 0,47 | 0,15 / 0,47 | 0,113 / 0,382 |
| `qwen-plus` (0-256K) | 0,4 / 1,2 sem raciocínio, 4 com | idem | faixas 0-128K: 0,115 / 0,287 e 1,147 |
| `qwen-flash` (0-256K) | 0,05 / 0,4 | idem | faixas 0-128K: 0,022 / 0,216 |

- Preço por faixa do tamanho de entrada; depende da região e do modo de implantação (o host define). `qwen4-max`: preço não lido.
- Lote (Batch) com 50% quando suportado; não acumula com desconto de cache.

### Limites e erros

- Limites por conta Alibaba primária (somando RAMs, workspaces e chaves), por modelo, em RPM e TPM (entrada mais saída), aplicados também por segundo (RPS = RPM/60). Três modos: dinâmico síncrono (TPM por faixa de gasto mensal, pode passar do limite quando há folga), dinâmico assíncrono (fila) e estático. Recarga não aumenta limite estático (rate-limit, 2026-12-08).
- Exemplos (RPM / TPM): `qwen3.7-plus` Singapura 15.000 / 5M, EUA e Pequim 30.000 / 5M; `qwen-plus` Singapura 600 / 1M, Pequim 30.000 / 5M; `qwen-flash` Singapura 600 / 5M; `qwen3.8-max` dinâmico 2M/5M/10M TPM por faixa (Singapura), EUA 30.000 / 5M. Faixa 1 = gasto mensal até US$ 8.000.
- Erros (error-code, 2026-12-07, lida inteira):

| HTTP | Código (nativo / compatível) | Mensagem | Significado | Retentável |
|---|---|---|---|---|
| 401 | `InvalidApiKey` / `invalid_api_key` | "No API-key provided." / "Invalid API-key provided." | chave errada ou de outra região | não |
| 403 | `Arrearage` | "Access denied, please make sure your account is in good standing." | conta em atraso; volta minutos após recarga | não |
| (n/d) | `isv.OUT_OF_SERVICE` | | saldo insuficiente, serviço suspenso | não |
| 403 | `AllocationQuota.FreeTierOnly` | "The free tier of the model has been exhausted." | cota gratuita esgotada com "Free Quota Only" ligado | não |
| 403 | `AccessDenied` / `access_denied` | "Access denied." | sem permissão no modelo, cota gratuita esgotada em modelo sem pagamento por uso, ou modelo descontinuado | não |
| 403 | | "Access denied by API-Key restrictions." | escopo de modelos da chave exclui o modelo | não |
| 404 | `ModelNotFound` / `model_not_found` | | modelo inexistente, não ativado ou fora da região | não |
| 429 | `Throttling.RateQuota` / `limit_requests` (também `LimitRequests`, `ResourceExhausted`) | "Requests rate limit exceeded" / "You have exceeded your request limit." | RPM/RPS | sim, cerca de 1 min |
| 429 | `Throttling.BurstRate` / `limit_burst_rate` | "Request rate increased too quickly." | pico | sim, backoff |
| 429 | `Throttling.AllocationQuota` / `insufficient_quota` | "Allocated quota exceeded, please increase your quota limit." ou "You exceeded your current quota, please check your plan and billing details." | **TPM/TPS** (não é saldo) | sim, cerca de 1 min |
| 429 | `Throttling.AllocationQuota` | "Free allocated quota exceeded." | cota gratuita acabou e o modelo não tem pagamento por uso | não |
| 429 | `Throttling.Concurrency` | "Too many concurrent requests." | concorrência | sim |
| 429 | `Throttling.ResourceExhausted` / `Throttling.ServiceOverloaded` | "Too many requests." | throttling dinâmico da plataforma (não cobrado) | sim, sem prazo |
| 429 | `PrepaidBillOverdue` / `PostpaidBillOverdue` / `CommodityNotPurchased` | "The prepaid bill is overdue." etc. | fatura/serviço do workspace inválido | não |
| 400 | `DataInspectionFailed` | | moderação | não |
| 500 / 503 | | | servidor / sobrecarga | sim |

- A CLI oficial distingue `AllocationQuota.FreeTierOnly` de `insufficient_quota` (TPS/TPM) e casa também a frase "use free tier only" quando o corpo compatível remapeia o código (`bailian-cli` `runtime/src/error-handler.ts:80-108`).
- Request id: cabeçalho `x-request-id` (UUID) e `error.id`/`request_id` no corpo (sonda 2026-12-07).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pós-pago por token, debitado do saldo da conta Alibaba Cloud ou faturado; a conta em atraso recebe `Arrearage` (403) e o serviço volta minutos após a recarga. Não há janelas de uso (5 h, semanal) na API key comum: só limites RPM/TPM por minuto (dinâmicos por faixa de gasto mensal em alguns modelos). Cota gratuita: em geral 1M tokens (entrada mais saída somadas) **por modelo**, independentes, snapshots contam à parte; validade de 90 dias a partir da ativação, do lançamento do modelo ou da aprovação; **só Singapura**; só inferência em tempo real (não Batch, fine-tuning, implantação). Com "Free Quota Only" ligado (padrão desligado, por modelo, no console ou `bl usage freetier`), a cota acabada devolve 403 `AllocationQuota.FreeTierOnly`; desligado, a cobrança por uso começa sem aviso (new-free-quota, 2026-12-07). Janelas do Token Plan/Coding Plan: ver `sub-qwen`.

| Mecanismo | Endpoint | Credencial | Resposta | Documentado? | Fonte |
|---|---|---|---|---|---|
| Limites RPM/TPM por modelo | `GET {host}/api/v1/models/limits?model=&name=&page_no=&page_size=` (hosts de workspace; nos EUA `dashscope-us.aliyuncs.com`) | a própria API key (`Bearer`) | `output.quotas[]{model, workspace_id, model_limit, workspace_limit}`, cada limite `{request_limit, request_limit_period (s), usage_limit, usage_limit_field ("total_tokens"), usage_limit_period (s), async_user_*}`; `null` = sem limite. Só o teto, não o consumo | sim | doc list-quotas (2026-11-06); `bailian-cli` `commands/src/commands/quota/list.ts:7-35,104,185` |
| Cota gratuita restante por modelo | `POST https://bailian-singapore-cs.alibabacloud.com/cli/api.json?action=IntlBroadScopeAspnGateway&product=sfm_bailian&api=zeldaEasy.bailian-commerce.freeTrial.queryFreeTierQuota` (form `params={"Api":...,"V":"1.0","Data":{"queryFreeTierQuotaRequest":{"models":[...]},"cornerstoneParam":{...}}}&region=ap-southeast-1`) | token de console (`Bearer`), obtido por OAuth Alibaba Cloud ou por `GenerateCLIAccessToken` (AK/SK, `POST modelstudio.ap-southeast-1.aliyuncs.com/modelstudio/cli/generateAccessToken`, versão `2026-02-10`). **Não aceita a API key** | `data.data.freeTierQuotas[]{model, quotaInitTotal, quotaTotal (restante, tokens), quotaValidityPeriod (epoch ms), quotaStatus ("VALID"/"UNKNOWN"/...)}` | não (API interna do console usada pela CLI oficial) | `bailian-cli` `commands/src/commands/usage/free.ts:24,121`, `shared.ts:102-147`, `core/src/console/gateway.ts:20-41,197`, `core/src/auth/refresh-token.ts:17-24` |
| "Free Quota Only" ligado? | mesmo gateway, `api=zeldaEasy.bailian-commerce.freeTrial.queryFreeTierOnlyStatus` | token de console | `freeTierOnlyStatuses[]{model, freeTierOnly}` | não | `shared.ts:103,139` |
| Uso por modelo / uso corrente x limite | gateway, `bailian-telemetry.model.getModelUsageStatistic`, `bailian-telemetry.monitor.getMonitorData` | token de console | séries por minuto (só referência, não base de cobrança) | não | `shared.ts:231-232`, `quota/check.ts:12,197` |
| Saldo da conta | BSS OpenAPI `QueryAccountBalance` (versão `2017-12-14`, RPC) em `business.ap-southeast-1.aliyuncs.com` (internacional) ou `business.aliyuncs.com` (China) | AccessKey ID/Secret com assinatura Alibaba Cloud; permissão RAM `bss:DescribeAcccount`. Não aceita a API key | `Data{AvailableAmount, AvailableCashAmount, CreditAmount, MybankCreditAmount, Currency (CNY/USD/JPY), QuotaLimit}` (strings) | sim | doc BSS (2026-12-07); sonda 2026-12-07 |

- Nenhum dos endpoints acima custa inferência. Frequência: os dados do console atualizam por minuto; consultar a cada poucos minutos basta. Limites do próprio endpoint não publicados.
- **Cabeçalhos de cota na inferência**: a documentação de rate limit não menciona `x-ratelimit-*` nem `retry-after`; a CLI oficial não lê nenhum (sem ocorrência no código). Na sonda sem credencial vieram só `x-request-id`, `req-cost-time`, `req-arrive-time`, `resp-start-time`, `x-envoy-upstream-service-time` (sem cota). Presença em respostas autenticadas: não verificado em produção.
- **Distinguir erros**: rate limit comum = 429 `Throttling.RateQuota`/`BurstRate`/`Concurrency` e também `insufficient_quota` com "Allocated quota exceeded"/"You exceeded your current quota" (TPM; recupera em cerca de 1 min). Esgotado de verdade = 403 `AllocationQuota.FreeTierOnly`, 429 "Free allocated quota exceeded.", 403 `AccessDenied` por cota gratuita. Saldo/fatura = 403 `Arrearage`, `isv.OUT_OF_SERVICE`, 429 `PrepaidBillOverdue`/`PostpaidBillOverdue`/`CommodityNotPurchased`. Nenhum erro traz horário de reset; a validade da cota gratuita só vem do endpoint do console.
- **Terceiros**: nenhum leitor de saldo/cota do Model Studio encontrado além da CLI oficial (CodexBar e plugins de quota do OpenCode cobrem o Qwen Code/Token Plan, escopo `sub-qwen`) (não confirmado).
- **Recomendação para o Thinker**:
  1. Corrigir a leitura passiva de erros (G7, G8): é o ganho imediato e não exige credencial nova.
  2. Opcional: mostrar os tetos RPM/TPM por modelo com `GET /api/v1/models/limits` usando a API key já guardada (sem custo; só funciona nos hosts de workspace e no host dos EUA, não confirmado nos legados de Pequim/Singapura) e cruzar com a contagem local de tokens por minuto (G9).
  3. Cota gratuita e saldo exigem credencial que o Thinker não guarda (token de console por OAuth Alibaba Cloud ou AK/SK com permissão de cobrança). O endpoint da cota gratuita é interno do console, instável e sem contrato; o BSS é oficial, mas AK/SK de conta tem poder amplo (risco de segurança). Não recomendado agora; se for feito, só AK/SK de um usuário RAM com `bss:DescribeAcccount` apenas.
- **O que o Thinker já faz**: só inferência a partir de erros. `parseQuotaSignal` (`packages/backend/src/routing/proxy/quota-reset.ts:23-24,117-134`) casa `insufficient_quota` como esgotado (errado para o Qwen, G7); `recordRateLimitCooldown` (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:1063-1101`) aplica 1 h para esgotado sem `retry-after` (linha 213), 15 s para 429 comum (linha 205), e nada para 403 (`Arrearage`, `FreeTierOnly`: G8). 401/403/429 também giram o pool de chaves (linha 216). Não há leitura de cabeçalhos nem polling de cota/saldo para `qwen`; a única contagem é a local (uso por requisição gravado pelo proxy).

### Formato na rede

Base: [OpenAI Chat Completions](api-openai.md#formato-na-rede) (seção canônica em `api-openai`; ver o [índice](../README.md#formato-na-rede)). Só diferenças.

#### POST /compatible-mode/v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Extras fora do padrão no nível superior: `enable_thinking` (bool), `thinking_budget` (int), `preserve_thinking`; `cache_control: {type:"ephemeral"}` dentro de blocos de conteúdo de mensagens (até 4). `n` só em qwen-plus. | doc compatibility-of-openai-with-dashscope (2026-12-07); deep-thinking, context-cache (2026-11-04) | não verificado em produção |
| Resposta | `choices[].message.reasoning_content` ao lado de `content` em modelos com raciocínio. | doc deep-thinking (2026-11-04) | não verificado em produção |
| Uso | `prompt_tokens_details.cached_tokens` e `prompt_tokens_details.cache_creation_input_tokens` (incluídos em `prompt_tokens`); raciocínio dentro de `completion_tokens`. Uso só no último chunk com `stream_options.include_usage`. | doc context-cache (2026-11-04) | não verificado em produção |
| Stream | SSE `data:`-only com `[DONE]`; `delta.reasoning_content` chega antes de `delta.content`. Erro após HTTP 200: não documentado. | doc deep-thinking (2026-11-04) | não verificado em produção |
| Ferramentas | `tools`, `tool_choice`, `parallel_tool_calls` aceitos; formato de id da chamada e chamadas paralelas no stream: sem diferenças documentadas (não confirmado). | doc compatibility (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` em texto puro, sem assinatura; reenvio só com `preserve_thinking`. | doc deep-thinking (2026-11-04) | não verificado em produção |
| Erro | Corpo `{error:{message, id, type}}` (sem `code` no 401 sem chave); cabeçalho `x-request-id` (UUID, igual a `error.id`). Erros de cota: `error.code`/`type` = `insufficient_quota` etc. (forma exata não confirmada). Sem `retry-after`/`x-ratelimit-*` documentados. | doc error-code (2026-12-07) | sonda 2026-12-07: `POST https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions` sem chave, `{model:"qwen-flash", max_tokens:1}` → 401, `{"error":{"message":"No API-key provided.","id":"<uuid>","type":"invalid_request_error"}}`, cabeçalhos `x-request-id`, `req-cost-time`, `server: istio-envoy`, sem cabeçalhos de cota |

#### GET /api/v1/models/limits (nativo DashScope, sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, `Authorization: Bearer <api key>`, query opcional `model`, `name`, `page_no`, `page_size`. | doc list-quotas (2026-11-06); `bailian-cli@v2.19.0` `commands/src/commands/quota/list.ts` | não verificado em produção |
| Resposta | `{code, message, success, request_id, output:{total, page_no, page_size, quotas:[{model, workspace_id, model_limit, workspace_limit}]}}`; limite `{request_limit, request_limit_period, usage_limit, usage_limit_field, usage_limit_period, async_user_queue_limit, async_user_concurrency_limit}`. | idem | não verificado em produção |
| Erro | Corpo nativo `{code, message, request_id}`. | — | sonda 2026-12-07: `GET` sem chave em `dashscope-intl`, `dashscope` e `dashscope-us` → 401 `{"code":"InvalidApiKey","message":"No API-key provided.","request_id":"<uuid>"}` (o 401 vem antes do roteamento, então não prova que o caminho exista nos legados) |

#### POST /compatible-mode/v1/responses e POST /apps/anthropic/v1/messages

Diferenças conhecidas estão em "Endpoints e protocolos" (Responses: sem `background`, `max_output_tokens` mínimo 16, truncamento silencioso; Anthropic: `signature` vazia, uso de cache só em `message_delta`, `effort` em `output_config`). Doc 2026-11-04; não verificado em produção. O Thinker não usa essas superfícies na chave de API.

## Como o Thinker implementa hoje

Lido do código em 2026-12-07 (commit `b357e722`).

- **Entidade**: id `qwen`, alias `alibaba`, nome "Alibaba Cloud", prefixo de chave `sk-`, tamanho mínimo 30 (`packages/shared/src/providers.ts:81-92`). Inferência por nome de modelo `^qwen[23]|^qwq-` (`packages/shared/src/provider-inference.ts:24`): não casa `qwen4-max`, `qwen-plus`, `qwen-flash` (G10).
- **Regiões** (`packages/backend/src/routing/qwen-region.ts:4-8`): `singapore` = `dashscope-intl`, `us` = `dashscope-us`, `beijing` = `dashscope` (`.../compatible-mode`; padrão quando desconhecida, linhas 44-49). Workspace `https://<id>.<região>.maas.aliyuncs.com/compatible-mode` aceito para `cn-beijing`, `ap-southeast-1`, `ap-northeast-1`, `cn-hongkong`, `eu-central-1`, `us-east-1` (linhas 11-18). O host legado `cn-hongkong.dashscope.aliyuncs.com` é recusado (linhas 51-92).
- **Auto detecção** (`qwen-region.ts:96-122`, chamada em `routing/routing-core/provider.service.ts:898,916`): `GET <base>/v1/models` com `Bearer`, ordem Singapura, EUA, Pequim, timeout 3 s.
- **Endpoint de inferência** (`routing/proxy/provider-endpoints.ts:574-580`): Pequim por padrão, `openaiHeaders`, `/v1/chat/completions`, formato `openai`, uso no stream. A região salva sobrescreve a base (`routing/proxy/forward-endpoint-resolver.ts:170-173`). Decisões SystemOne (`provider-endpoints.ts:943-950`) usam `/compatible-mode/v1/systemone`, fora do escopo.
- **Descoberta de modelos** (`model-discovery/provider-model-fetcher.service.ts:1616-1620`, override 1774 e 1813-1815): `GET <base>/v1/models`, parser OpenAI. Ids só da descoberta nativa (`routing/routing-core/provider-key.service.ts:390,447`).
- **Cache**: injeta `cache_control` na última mensagem system/developer/user para `qwen` e `qwen-subscription` (`routing/proxy/provider-client.ts:1111-1113`, `routing/proxy/cache-injection.ts:69`). Uso lido de `prompt_tokens_details.cached_tokens` e `.cache_creation_input_tokens` (`routing/proxy/stream-writer.ts:162-195`).
- **Raciocínio**: `reasoning_content` reconhecido pela família (`routing/proxy/reasoning-format.ts:61`); `enable_thinking`/`thinking_budget` não são enviados.
- **Preços**: sem tabela local; custo vem do catálogo público (models.dev/OpenRouter).
- **Cotas e erros**: ver "O que o Thinker já faz" em "Cotas, créditos e saldo" (`quota-reset.ts:23-24`, `proxy-fallback.service.ts:205,213,216,1063-1101`).
- **Capacidades**: `model-discovery/model-capabilities.ts:37`. **Virtual models**: `qwen`/`alibaba` indisponíveis (`routing/virtual-models/virtual-model-chain.ts:279`).
- **UI**: seletor de região com auto, Pequim, Singapura, EUA e workspaces de Hong Kong, Frankfurt, Tóquio, mais personalizado (`packages/frontend/src/services/providers.ts:158-199`); não oferece workspace `us-east-1` como item próprio (aceito via personalizado). Link de chave: `packages/frontend/src/services/provider-api-key-urls.ts:29`.

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/qwen-region.ts`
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
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/routing/virtual-models/virtual-model-chain.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): Na API, `insufficient_quota` e `Throttling.*` em 429 são limite de ~1 min (cooldown de 60 s); `Arrearage`, faturas vencidas e `FreeTierOnly` são cota esgotada (G7 e G8 resolvidas).


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Workspace dos EUA (`us-east-1`) era recusado. | providers | [#444](https://github.com/patrickbrandao/thinker/issues/444) | resolvida (us-east-1 aceito em `qwen-region.ts:17`) |
| G2 | oportunidade | `enable_thinking`/`thinking_budget`/`preserve_thinking` não são enviados; `qwen-plus`/`qwen-flash` ficam sem raciocínio. Mapear `reasoning_effort` na rota `qwen`. | providers | — | aberta |
| G3 | oportunidade | `cache_control` injetado em toda requisição `qwen` ativa o modo explícito (criação a cerca de 125%) e desliga o implícito, inclusive em modelos sem suporte. Injetar só nos modelos com suporte. | providers | — | aberta |
| G4 | oportunidade | Sem tabela de preços local por região/faixa/modo US-Global. | providers | — | aberta |
| G5 | oportunidade | Responses e Anthropic Messages não usados com a chave de API (ferramentas embutidas, `reasoning.effort`, `thinking`). | providers | — | aberta |
| G6 | oportunidade | Auto detecção não sonda Hong Kong, Frankfurt, Tóquio; fallback é Pequim. Hong Kong tem host legado sem WorkspaceId (`cn-hongkong.dashscope.aliyuncs.com`, doc 2026-12-07 e `bailian-cli` `model-endpoints.ts:34-40`), então dá para sondá-lo e aceitá-lo na allowlist (`qwen-region.ts:4-10`). Frankfurt e Tóquio continuam exigindo workspace. | providers | — | aberta |
| G7 | degradação | `insufficient_quota` no Model Studio é TPM (recupera em cerca de 1 min), mas `QUOTA_EXHAUSTED_RE` (`quota-reset.ts:23-24`) o marca como esgotado e o proxy esfria a rota por 1 h (`proxy-fallback.service.ts:213`). Tratar como rate limit para `qwen`, salvo "Free allocated quota exceeded". | backend-dev | [#654](https://github.com/patrickbrandao/thinker/issues/654) | aberta |
| G8 | degradação | 403 `Arrearage`, 403 `AllocationQuota.FreeTierOnly`, `isv.OUT_OF_SERVICE` e 429 `PrepaidBillOverdue`/`PostpaidBillOverdue`/`CommodityNotPurchased` não geram cooldown de cota (`proxy-fallback.service.ts:1063-1079`): cada requisição bate na chave e cai no fallback. Reconhecer esses códigos em `parseQuotaSignal`. | backend-dev | [#655](https://github.com/patrickbrandao/thinker/issues/655) | aberta |
| G9 | oportunidade | Tetos RPM/TPM por modelo legíveis com a API key em `GET /api/v1/models/limits` (sem custo); o Thinker não os lê. Cota gratuita e saldo exigem token de console ou AK/SK (não recomendado agora). | backend-dev / frontend-dev | — | aberta |
| G10 | oportunidade | `provider-inference.ts:24` (`^qwen[23]`) não reconhece `qwen4-max` (novo carro-chefe) nem `qwen-plus`/`qwen-flash`/`qwen-max`: afeta passthrough sem prefixo (`passthrough.ts:39`) e rótulos no frontend. Ampliar para `^qwen(?:\d|-)`, cuidando de ids `qwen/...` do OpenRouter. | providers | — | aberta |

Sem issue para G2-G6, G9, G10 (oportunidade). Gaps do Token Plan (`sk-sp-`) ficam com `sub-qwen`.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (Chat, Responses, Anthropic, raciocínio, cache, preços, limites, erros); G1 a G6; issue #444.
- 2026-12-07: G1 marcada resolvida. Host legado de Hong Kong, `qwen4-max`, limites e erros relidos (error-code inteira). Nova seção "Cotas, créditos e saldo" (cota gratuita por modelo via console, `GET /api/v1/models/limits`, BSS `QueryAccountBalance`) e `### Formato na rede` (doc+sonda). Mapa de fontes da CLI oficial em `fontes/bailian-cli.md` (v2.19.0). Gaps G7 (#654), G8 (#655), G9, G10.
