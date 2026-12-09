---
id: sub-qwen
categoria: assinatura
entidade: Qwen Token Plan
agente: sub-qwen
thinker_ids: [qwen]
revisado_em: 2026-12-09
versao_observada: qwen-code v0.29.7 (2026-12-08); docs Model Studio Token Plan atualizadas em 2026-12-04/08/09; docs QwenCloud lidas em 2026-12-09
---

# Qwen Token Plan (assinatura)

Especificação mantida pelo agente `sub-qwen` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- "Token Plan" são **dois produtos paralelos** com a mesma mecânica (assinatura com cota mensal de Credits, endpoint dedicado, chave `sk-sp-` por assento): o **Alibaba Cloud Model Studio Token Plan** (`token-plan.<região>.maas.aliyuncs.com`) e o **QwenCloud Token Plan** (`token-plan.maas.qwencloudapi.com`, mais a variante China `token-plan.maas.qianwenaiapi.com`). Chaves e URLs não são intercambiáveis entre eles nem com pay-as-you-go ou Coding Plan.
- O Thinker só fala com o Model Studio Singapura (decisão do mantenedor, G1 fechada).
- Protocolos: OpenAI Chat Completions (`/compatible-mode/v1`), Anthropic Messages (`/apps/anthropic`, agora documentado também no Model Studio) e Responses (`/compatible-mode/v1/responses`, para as ferramentas Harness).
- Desde 2026-09-22 a edição Personal do Model Studio **não tem mais cota semanal**; só cota mensal por ciclo de assinatura. Preços e cotas Personal subiram em 2026-11-09.
- Nenhum endpoint de saldo aceita a chave `sk-sp-`. Saldo só via console (cookie) ou, no Team do Model Studio, pela OpenAPI `GetSubscriptionSeatDetails` com AccessKey RAM.
- Produto vizinho novo: **"Qwen Account with Subscription"** (Plus/Pro do chat.qwen.ai), OAuth device code em `auth.qwen.ai` e inferência em `api.qwen.ai`, suportado pelo Qwen Code desde 2026-11-05. O Thinker não o suporta (G8).
- Confiança: média. Sondas sem credencial feitas; nenhuma chamada autenticada (sem conta).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Token Plan keys (console QwenCloud, exige login) | <https://home.qwencloud.com/api-keys> | não legível sem login |
| Token Plan Model Studio: Personal overview | <https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-overview> | atualizado 2026-12-08 |
| Token Plan Model Studio: Team overview | <https://www.alibabacloud.com/help/en/model-studio/token-plan-team-overview> | atualizado 2026-12-09 |
| Token Plan Model Studio: FAQ / Personal FAQ | <https://www.alibabacloud.com/help/en/model-studio/token-plan-faq>, <https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-faq> | FAQ atualizada 2026-12-09; Personal FAQ 2026-12-04 |
| Token Plan Model Studio: Usage and quota | <https://www.alibabacloud.com/help/en/model-studio/token-plan-usage-quota> | atualizado 2026-12-04 |
| Token Plan Model Studio: Integration overview (imagem, vídeo, áudio, decisão) | <https://www.alibabacloud.com/help/en/model-studio/token-plan-integration-overview> | atualizado 2026-12-07 |
| Model Studio: Base URL overview | <https://www.alibabacloud.com/help/en/model-studio/base-url> | atualizado 2026-10-11 |
| OpenAPI `GetSubscriptionSeatDetails` (Team) | <https://help.aliyun.com/zh/model-studio/get-subscription-seat-details> | lido 2026-12-07 (sem data) |
| Token Plan QwenCloud: visão geral e FAQ | <https://docs.qwencloud.com/token-plan/overview>, <https://docs.qwencloud.com/token-plan/faq> | lido 2026-12-09 (sem data) |
| Qwen Code repository | <https://github.com/QwenLM/qwen-code> | v0.29.7 (2026-12-08); presets, cabeçalhos e erros idênticos aos da v0.29.6; `model-catalog.ts` em main `7eeb28f931b0` (2026-12-09) |
| Mapa do código-fonte do Qwen Code | [fontes/qwen-code.md](../fontes/qwen-code.md) | v0.29.6 (linhas ainda válidas na v0.29.7) |
| CodexBar (terceiro, lê cotas via console) | <https://github.com/steipete/CodexBar> `docs/alibaba-token-plan.md`, `docs/qwen-cloud.md` | main em 2026-12-07 (release v0.85.0) |

## Contrato

### Planos

Model Studio Personal (Personal overview, 2026-12-08; cotas aumentadas em 2026-11-09, semanal removida em 2026-09-22). USD/mês:

| Plano | Preço | Preço novo usuário | Credits/mês | Agentes simultâneos recomendados |
|---|---|---|---|---|
| Lite | 6 | 3 | 20.000 | 1-2 |
| Essential | 10 | 5 | 45.000 | 2-3 |
| Standard | 18 | n/a | 80.000 | 3-4 |
| Pro | 43 | n/a | 200.000 | 6-8 |
| Extra Bundle | 15/pacote | n/a | 20.000/pacote, até 5, validade 1 mês | n/a |

Model Studio Team (Team overview, 2026-12-08), por assento/mês: Standard USD 20 (25.000), Advanced USD 75 (100.000), Premium USD 180 (250.000). Pacote compartilhado USD 700 (625.000 Credits, 1 mês).

QwenCloud: edições Individual (Lite, Essential, Standard, Pro) e Team (Standard, Pro, Max); a visão geral não traz mais preços nem cotas, só aponta para <https://home.qwencloud.com/pricing/token-plan> (2026-12-07). Os números de 2026-11-03 (Lite 11.500 ... Pro 180.000) devem estar desatualizados `(não confirmado)`.

Semântica (Usage and quota, 2026-12-04): um pool de Credits por ciclo para todos os modelos e ferramentas Harness; ciclo segue a data da assinatura, não o mês civil; não acumula; dedução: cota do ciclo, depois pacote (no Team, o pacote que vence primeiro); sem saldo, chamadas que consomem Credits são bloqueadas, sem cobrança pay-as-you-go. Consumo por tokens de entrada, cache e saída ponderados pelo preço do modelo (exemplo: `qwen3.6-plus` com 8.349 entrada, 40.794 cache, 573 saída custa cerca de 3,18 Credits). Desconto noturno de 50% (22:00-08:00 UTC+8) em `deepseek-v4-pro-0813`, `deepseek-v4-flash-0731`, `deepseek-v4.1-flash`, `deepseek-v4.1-flash-1017`. Tarefas assíncronas (vídeo) são liquidadas ao fim. Uma assinatura por edição por identidade; sem downgrade; renovação não soma cota ao ciclo atual.

### Modelos

Model Studio (Team overview, 2026-12-09; Personal overview 2026-12-08 lista um subconjunto):

- Texto/raciocínio: `auto`, `qwen4-max`, `qwen3.8-max`, `qwen3.8-flash`, `qwen3.7-max`, `qwen3.7-plus`, `qwen3.6-plus`, `qwen3.6-flash`, `deepseek-v4.1-flash`, `deepseek-v4.1-flash-1017`, `deepseek-v4-pro`, `deepseek-v4-pro-0813`, `deepseek-v4-flash-0731`, `kimi-k3.1-pro` (novo, só Team, 2026-12-09), `kimi-k2.7-code`, `kimi-k2.6`, `kimi-k2.5`, `glm-5.4`, `glm-5.3`, `glm-5.2`, `glm-5.1`, `glm-5`, `MiniMax-M2.5`.
- A lista Personal não traz `qwen3.6-plus`, `kimi-*` (inclusive `kimi-k3.1-pro`), `glm-5.1`, `glm-5`, `MiniMax-M2.5` nem `qwen-image-2.0*`; chamá-los com chave Personal deve dar 403 `AccessDenied.Unpurchased` (só Team) `(não confirmado)`.
- `qwen4-max-preview` aposentado; chamadas são roteadas para `qwen4-max`.
- Não chat (endpoints próprios, ver Endpoints): `qwen-image-2.0`, `qwen-image-2.0-pro`, `qwen-image-3.0-pro`, `wan2.7-image`, `wan2.7-image-pro`, `wan3.0-video`, `happyhorse-1.1-{i2v,t2v,r2v}`, `happywan` (vídeo, novo), `qwen-audio-3.0-{tts-plus,realtime-plus,asr-flash}`, `decision-model` (novo, `/systemone`).
- Ids sensíveis a maiúsculas (`MiniMax-M2.5`).
- Contexto (preset `alibaba-token-plan.ts` do Qwen Code v0.29.6): 1.000.000 para `qwen4-max`, Qwen 3.6/3.7/3.8, DeepSeek V4.x, `glm-5.3`, `glm-5.2`; 262.144 para `kimi-*`; 202.752 para `glm-5.1`, `glm-5`; 196.608 para `MiniMax-M2.5`. `glm-5.4` e `kimi-k3.1-pro` ainda não estão no preset; o catálogo geral do Qwen Code (main 2026-12-09, `model-catalog.ts`, `CATALOG_CONTEXT_GENERATION_CORRECTIONS`) fixa 1.000.000 para toda a geração Kimi K3, e a v0.29.7 trata o raciocínio do K3 como obrigatório (PR QwenLM/qwen-code#18139) `(não confirmado para o Token Plan)`.
- Raciocínio (preset e FAQ QwenCloud): `qwen4-max` usa `reasoning_effort` (`low`, `high`, `xhigh`) e não aceita `reasoning_effort` junto com `thinking_budget`; `qwen3.8-*` usam `reasoning_effort` (`low` a `max`); DeepSeek V4 usam esforço com `enable_thinking`; os demais `enable_thinking`; `kimi-k2.7-code`, `glm-5.3`, `MiniMax-M2.5` têm thinking obrigatório; `thinking_budget` vai de 1 a 262.144. `auto` não aceita `tool_choice` nem orçamento de thinking.
- Visão (preset): `qwen4-max`, `qwen3.8-*`, `qwen3.7-plus`, `qwen3.6-plus`, `deepseek-v4.1-flash*`, `kimi-k2.7-code`, `kimi-k2.5`.
- QwenCloud: a doc não lista ids; o Qwen Code descobre por `GET <base>/models` e usa o catálogo pay-as-you-go menos `kimi-k3`.

### Autenticação

- Chave colada, `Authorization: Bearer <chave>`. Sem OAuth.
- Prefixo `sk-sp-` documentado agora nas FAQs do Model Studio (2026-12-04) e do QwenCloud. A doc do Qwen Code v0.29.6 (`auth.md`, Option 4) ainda diz que chaves do Model Studio Token Plan não exigem prefixo; a doc oficial prevalece.
- Chave pay-as-you-go (`sk-`, `sk-ws-`) ou de Coding Plan no host Token Plan dá 401. Reset de chave invalida a antiga na hora.

### Endpoints

| Plataforma | OpenAI-compatível | Anthropic-compatível |
|---|---|---|
| Model Studio Singapura | `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` | `https://token-plan.ap-southeast-1.maas.aliyuncs.com/apps/anthropic` |
| Model Studio Pequim | `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` | (não confirmado) |
| QwenCloud internacional | `https://token-plan.maas.qwencloudapi.com/compatible-mode/v1` | `https://token-plan.maas.qwencloudapi.com/apps/anthropic` |
| QwenCloud China (千问AI) | `https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1` | (não confirmado) |

- Fontes: Base URL overview (2026-10-11) para Singapura; presets do Qwen Code v0.29.6 para os demais.
- Responses: o Qwen Code monta `<base sem /v1>/v1/responses` (`responses-pipeline.ts:728`), isto é `/compatible-mode/v1/responses`. A sonda sem chave devolve 401 (não 404) nesse caminho. As ferramentas Harness (`web_search`, `web_search_image`, `image_search`, `web_extractor`, `code_interpreter`) são disparadas pela Responses e cobradas em Credits; uso aparece em `usage.x_tools`. O Qwen Code usa Chat Completions como protocolo padrão do Token Plan.
- Endpoints não chat em Singapura (Integration overview, 2026-12-07): decisão `/compatible-mode/v1/systemone`; imagem e ASR `/api/v1/services/aigc/multimodal-generation/generation`; vídeo `/api/v1/services/aigc/video-generation/video-synthesis` + `/api/v1/tasks/{task_id}`; TTS `/api/v1/services/audio/tts/SpeechSynthesizer`; voz em tempo real `wss://.../api-ws/v1/realtime?model=qwen-audio-3.0-realtime-plus`.
- `GET <base>/models` em formato OpenAI; o Qwen Code o usa para filtrar o que o plano serve (`model-discovery.ts:120`).

### Identificação do cliente

- Nenhum portão por versão ou user agent documentado; qualquer ferramenta com base URL e chave customizáveis é aceita.
- Qwen Code v0.29.6 envia `User-Agent: QwenCode/<versão> (<plataforma>; <arch>)` (`provider/default.ts:106-111`). Para hosts `*.maas.aliyuncs.com` (inclui o Token Plan do Model Studio) usa o provider DashScope, que acrescenta `X-DashScope-CacheControl: enable`, `X-DashScope-UserAgent` e `X-DashScope-AuthType` (`provider/dashscope.ts:222-241`, `dashscope-detection.ts:77`).
- `X-DashScope-Source-Config` (atribuição `{"channel":"qwencloud-inner-agents"|"qianwenai-inner-agents","source":"model","tags":{"t1":"qwen-code-cli"}}`) só vai para hosts QwenCloud/千问AI, não para `aliyuncs.com` (`dashscope-source-config.ts:37`).
- Cache: `cache_control: {type:"ephemeral"}` por mensagem; em `qwen4*`, `ttl:"1h"` opcional (escrita 2x) (`provider/dashscope.ts:787`).

### Clientes permitidos e termos

- Uso interativo em ferramentas de código/agente (Personal overview cita Claude Code, Grok Build, Qwen Code, Qoder, OpenClaw). Proibido: scripts de automação, backends de aplicação, chamadas batch não interativas, tarefas agendadas; compartilhar chave entre pessoas. Violação pode suspender a assinatura ou banir a chave.
- Gateways e proxies não são mencionados em nenhuma das FAQs (2026-12-04/07). Tráfego de gateway que pareça automação é arriscado `(não confirmado)`.
- Dados: Team não treina modelos; Personal segue o acordo de serviço. Região só Singapura; prompts cruzam fronteira.

### Erros

| Resposta | Significado | Fonte |
|---|---|---|
| 401 `No API-key provided.` | sem chave (corpo varia por superfície, ver Formato na rede) | FAQ; sonda 2026-12-07 |
| 401 `InvalidApiKey: Invalid API-key provided.` | chave pay-as-you-go, assinatura expirada, chave incompleta | FAQ QwenCloud |
| 401 `Incorrect API key provided` | base URL geral (`dashscope-intl.aliyuncs.com`) em vez da Token Plan | FAQs Model Studio e QwenCloud |
| 403 `AccessDenied.Unpurchased: Access to model denied.` | modelo só Team | FAQ QwenCloud |
| 404 `model_not_found: Model not exist.` ou `model 'xxx' not found or not supported` | id errado ou fora do plano | FAQ Model Studio (2026-12-09), FAQ QwenCloud |
| 401 `invalid access token or token expired` | base URL do Coding Plan ou de outro modo de cobrança | FAQ Model Studio (2026-12-09) |
| 400 `Range of input length should be [1, N]` | contexto excedido | FAQ |
| 400 `invalid_parameter_error: Unexpected item type in content.` | conteúdo não texto para modelo de texto | FAQ QwenCloud |
| 429 `insufficient_quota: Your token-plan quota has been exhausted.` | cota do ciclo e pacotes esgotados; volta no próximo ciclo | FAQs Model Studio e QwenCloud |
| 429 `Requests rate limit exceeded` | limite de taxa/concorrência; esperar cerca de 1 min | FAQs |
| 429 `Throttling.AllocationQuota` | cota alocada (DashScope); o Qwen Code trata como permanente (`retryErrorClassification.ts:519`) | Qwen Code v0.29.6 |
| 502 `Bad Gateway` | intermitente, repetir | FAQ QwenCloud |
| `data_inspection_failed` | filtro de conteúdo | Qwen Code |

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago por assinatura: cota mensal de Credits por ciclo (data da assinatura), mais pacotes avulsos. Sem janela de 5 h; a semanal do Personal Model Studio foi removida em 2026-09-22 (antes, o erro era "429 Your token-plan 1-week quota has been exhausted. The quota will reset at MM-DD HH:MM:SS UTC", citado em `quotaErrorDetection.ts:161-163`, PR QwenLM/qwen-code#7842 de 2026-07-28). O CodexBar ainda lê janelas de 5 h e semanal nas APIs de console (Personal Model Studio e Individual QwenCloud), possivelmente vazias hoje `(não confirmado)`. Limites de taxa: sem RPM/TPM publicados; dinâmicos com a carga, por conta, sem aumento; só recomendação de agentes simultâneos por plano.

**Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Status |
|---|---|---|---|
| `GET https://modelstudio.cn-beijing.aliyuncs.com/tokenplan/subscription/seat-detail` (OpenAPI `GetSubscriptionSeatDetails`, `x-acs-version: 2026-02-10`) | AccessKey RAM (assinatura `ACS3-HMAC-SHA256`), não aceita `Bearer` de API key; política `AliyunTokenPlanReadOnlyAccess` / ação `modelstudio:GetSubscriptionSeatDetails` (CodexBar) | `Data.Items[]` por assento com `EquityList[]`: `EquityType` (`CREDITS`), `CycleStartTime`/`CycleEndTime` (epoch ms), `CycleTotalValue`, `CycleSurplusValue` (restante); `Status` (`NORMAL`, `LIMIT`, ...) | documentado, só Team; host só Pequim na doc, Singapura não confirmado |
| Console Personal Model Studio: `zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage` (+ `subscription`, `quota-config`) via `bailian-singapore-cs.alibabacloud.com` / `bailian-cs.console.aliyun.com` | cookie de console + `sec_token` | razões consumidas e reset por janela (5 h, 7 d, mensal), tier e limites | não documentado (CodexBar, não confirmado) |
| Console QwenCloud Individual: `personal/api/v2/usage`, `subscription`, `quota-config` pelo gateway `sfm_bailian` (`action=IntlBroadScopeAspnGateway`, `region=ap-southeast-1`) | cookie `home.qwencloud.com` + `sec_token` | idem | não documentado (CodexBar, não confirmado) |
| Console QwenCloud Team: `BssOpenAPI-V3 / GetSeatSubscriptionSummary` (`sfm_tokenplanteams_dp_intl`), reset em `NextCycleFlushTime` | cookie de console | pool de Credits, assentos | não documentado (CodexBar, não confirmado) |

Nenhum endpoint de saldo aceita a chave `sk-sp-` que o Thinker guarda. O Qwen Code não consulta saldo do Token Plan (mapa: [fontes/qwen-code.md](../fontes/qwen-code.md)).

**Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou `x-ratelimit-*` documentado. Na sonda (401) vieram só `x-request-id`, `req-cost-time`, `req-arrive-time`, `resp-start-time`, `x-envoy-upstream-service-time`, `server: istio-envoy`. O Qwen Code lê apenas `retry-after`/`retry-after-ms` (`retryPolicy.ts`). Se 429 traz `Retry-After`: não verificado em produção.

**Erros de cota.** Cota esgotada: 429 com código `insufficient_quota` e texto "Your token-plan quota has been exhausted." sem horário de reset no texto atual; o reset é o fim do ciclo (visível só no console ou em `CycleEndTime`). Rate limit: 429 "Requests rate limit exceeded". `Throttling.AllocationQuota`: ambíguo. Não há 402 no Token Plan.

**Terceiros.** CodexBar (provedores "Alibaba Token Plan" e "Qwen Cloud") lê por cookie de console ou pelo CLI `bl` (Bailian) com AK/SK; não usa API key de modelo. Nenhum plugin de OpenCode, LiteLLM ou OmniRoute encontrado para o Token Plan.

**Recomendação para o Thinker.**
- Com a chave `sk-sp-` não dá para ler saldo. O que dá: (a) reação a erro: 429 `insufficient_quota` já vira cooldown longo; (b) contagem local estimada de Credits é inviável com precisão porque o preço por modelo em Credits não é publicado de forma tabular.
- Monitoramento real exigiria uma credencial nova: AccessKey RAM só-leitura (Team, `GetSubscriptionSeatDetails`) ou cookie de console (Personal, endpoint interno e instável). AK/SK é aceitável para Team; cookie de console não é recomendado (sessão expira, endpoint não documentado, ToS).
- Risco de ToS: consultar saldo não conta como uso; o risco é o mesmo do tráfego de gateway.

**O que o Thinker já faz.** Desde a v0.48.5 (`e6e5667a`) a classificação é por provedor: `qwenRule` no ramo de assinatura transforma `insufficient_quota` ou o texto "token-plan quota has been exhausted" em `qwen_token_plan_exhausted` com escopo `connection` (`packages/backend/src/routing/proxy/quota-reset.ts:626-632`), sem horário de reset, logo cooldown padrão de 1 h (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:213`, `:1180`). Outros 429 do Token Plan ("Requests rate limit exceeded", `Throttling.AllocationQuota`) devolvem `null` e caem no cooldown padrão de 15 s (`proxy-fallback.service.ts:207`, `:1203`); o ramo pay-as-you-go já usa 60 s (`quota-reset.ts:639-640`). O sondador de cota (`packages/backend/src/quota/poll/documented-adapters.ts`, `8f032632`) não tem adaptador Qwen, o que é coerente com a falta de endpoint para `sk-sp-`.

### Formato na rede

Sondas sem credencial em 2026-12-07 contra `token-plan.ap-southeast-1.maas.aliyuncs.com` (um POST por superfície com corpo trivial e um GET em `/models`). Nenhuma captura.

#### `POST /compatible-mode/v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | campos extras: `enable_thinking` (bool), `thinking_budget` (1-262.144), `reasoning_effort` (Qwen 3.8/4, DeepSeek); `cache_control: {type:"ephemeral", ttl?:"1h"}` em blocos de conteúdo de mensagem (não em ferramentas); `auto` rejeita `tool_choice` e orçamento de thinking | sdk QwenLM/qwen-code@v0.29.6 `provider/dashscope.ts`, `presets/alibaba-token-plan.ts`; doc FAQ QwenCloud (2026-12-07) | não verificado em produção |
| Resposta | raciocínio em `message.reasoning_content`; deve ser devolvido em turnos seguintes como `reasoning_content` do assistente | sdk qwen-code@v0.29.6 `converter.ts:85-100`, `:754` | não verificado em produção |
| Uso | `prompt_tokens_details.cached_tokens` (alguns modelos põem `cached_tokens` no topo); `usage.x_tools` com contagem de ferramentas Harness | sdk qwen-code@v0.29.6 `converter.ts:60-76`, `web-search-dashscope.ts:100` | não verificado em produção |
| Stream | `data:`-only SSE com `[DONE]`; delta de raciocínio em `delta.reasoning_content`; uso no último chunk com `stream_options.include_usage` | sdk qwen-code@v0.29.6 `converter.ts` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | sdk qwen-code@v0.29.6 | não verificado em produção |
| Raciocínio | ver Resposta | idem | não verificado em produção |
| Erro | 401 sem chave: `{error:{message:"No API-key provided.", id:"<uuid>", type:"invalid_request_error"}}`, sem `code`; cabeçalho `x-request-id` igual ao `id`; nenhum `x-ratelimit-*`. Erros documentados trazem `code` (`insufficient_quota`, `model_not_found`) | doc FAQs (2026-12-04/07) | sonda 2026-12-07 (POST sem chave, `max_tokens:1`: 401, corpo acima) |

#### `GET /compatible-mode/v1/models`

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | lista OpenAI `{data:[{id,...}]}` | sdk qwen-code@v0.29.6 `model-discovery.ts:36-84` | não verificado em produção |
| Erro | 401 sem chave em formato DashScope nativo: `{request_id, code:"InvalidApiKey", message:"No API-key provided."}` | n/a | sonda 2026-12-07 (GET sem chave: 401) |

#### `POST /apps/anthropic/v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `thinking.budget_tokens` não aceito por `auto` | doc Personal quick start (2026-12-08) | não verificado em produção |
| Erro | 401 sem chave em formato DashScope nativo `{request_id, code:"InvalidApiKey", message}`, não `{type:"error", error:{type,message}}` | n/a | sonda 2026-12-07 (POST sem chave, `anthropic-version: 2023-06-01`: 401) |
| Demais itens | Pendente: sem captura | n/a | não verificado em produção |

#### `POST /compatible-mode/v1/responses` (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | ferramentas Harness disparadas automaticamente pelo servidor; quais modelos aceitam não está documentado | doc Personal overview (2026-12-08) | não verificado em produção |
| Erro | 401 sem chave em formato DashScope nativo `{request_id, code:"InvalidApiKey", message}` (caminho existe: 401, não 404) | n/a | sonda 2026-12-07 (POST sem chave: 401) |
| Demais itens | Pendente: sem captura | n/a | não verificado em produção |

## Como o Thinker implementa hoje

Conferido em `main` (`ee8669e6`) em 2026-12-09.

- Registro: provedor `qwen` com modo assinatura "Qwen Token Plan", `subscriptionAuthMode: 'token'`, `subscriptionTokenPrefix: 'sk-sp-'`, `maxContextWindow: 1000000` e `modelContextWindows` por id exato (`kimi-k2.5/2.6/2.7-code` 262.144, `glm-5.1`/`glm-5` 202.752, `glm-5.2`/`glm-5.3` 1.000.000, `MiniMax-M2.5` 196.608) (`packages/shared/src/subscription/configs.ts:159-182`). Sem `knownModels`.
- Validação de chave no dashboard: prefixo `sk-sp-` e tamanho mínimo 30 (`packages/frontend/src/services/provider-utils.ts:43`, `:53`). Aviso de termos no cadastro (`packages/frontend/src/services/providers.ts:159-161`, texto em `packages/frontend/src/i18n/locales/en/providerSetup.ts:386`).
- Roteamento: `qwen` + assinatura vira `qwen-subscription` (`packages/backend/src/routing/proxy/provider-hooks.ts:24`). Base fixa `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode` (`packages/backend/src/routing/proxy/provider-endpoints.ts:234`).
- Protocolo: `qwen-subscription` usa Chat Completions `/v1/chat/completions` com `stream_options` (`provider-endpoints.ts:581-587`); `qwen-subscription-responses` usa `/v1/responses` formato `chatgpt` (`provider-endpoints.ts:588-593`), escolhido quando `apiMode === 'responses'` ou o modelo é exatamente `qwen3.7-max` (`packages/backend/src/routing/proxy/provider-client.ts:182`, `:747-751`). `/apps/anthropic` não é usado.
- Cache: `injectOpenAiMessageCacheControl` para `qwen` e `qwen-subscription` (`provider-client.ts:1111-1113`).
- Cabeçalhos: só `Authorization` e `Content-Type` (`provider-endpoints.ts:128-131`); sem `User-Agent` próprio nem `X-DashScope-*`.
- Descoberta: `GET https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models` com Bearer (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:90`, `:1621-1625`; override em `:1813-1816`); parser aceita todo `id`, contexto padrão 991000 e preço 0 (`:91`, `:412-420`). Filtro de não-chat `/(?:^qwen-image-|^wan.*(?:image|video)|^happyhorse-|^qwen-audio-)/i` (`:531`): não cobre `happywan` nem `decision-model`.
- Cota: ver "O que o Thinker já faz" em "Cotas, créditos e saldo".

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/shared/src/subscription/types.ts`
- `packages/frontend/src/services/provider-utils.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/qwen-region.ts` (só pay-as-you-go)
- `packages/backend/src/quota/poll/documented-adapters.ts` (sem adaptador Qwen)


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | Só o Token Plan do Model Studio Singapura é alcançável; QwenCloud, Pequim e 千问AI não. | providers | #357 | fechada: documentado que só o Model Studio Singapura funciona (decisão do mantenedor) |
| G2 | degradação | Contexto fixo em 991000 para todo modelo descoberto. | providers | #358 | resolvida (janela de contexto por modelo) |
| G3 | degradação | Filtro de não-chat do `qwen-subscription` não cobre os ids novos `happywan` (vídeo) e `decision-model` (`/systemone`), listados nas overviews de 2026-12-08; se `/models` os listar (não confirmado), aparecem como chat. Sugestão: acrescentar `^happywan` e `^decision-model` em `provider-model-fetcher.service.ts:531`. Ainda aberta em `ee8669e6`. | providers | #359 | reaberta em 2026-12-07 (antes resolvida para vídeo/happyhorse/áudio) |
| G4 | degradação | Termos proíbem automação; sem aviso no cadastro. | frontend-dev | #360 | resolvida (aviso de termos no modal de conexão e na doc) |
| G5 | oportunidade | Responses só para `qwen3.7-max` (regex), e `/apps/anthropic` (agora documentado no Model Studio Singapura, Base URL overview 2026-10-11) não é usado; usá-lo evitaria conversão Messages→Chat para Claude Code. Verificar com conta quais modelos aceitam Responses (`qwen4-max`, `qwen3.8-*`). | providers | — | aberta |
| G6 | oportunidade | `Throttling.AllocationQuota` e "Requests rate limit exceeded" no Token Plan ficam no cooldown de 15 s (`qwenRule` devolve `null` no ramo `c.sub`, `quota-reset.ts:626-632`); a doc manda esperar cerca de 1 min e o Qwen Code trata `AllocationQuota` como permanente. Sugestão: `brief(..., 60_000)` para 429 de rate limit no ramo de assinatura, como já faz o ramo pay-as-you-go. Cota esgotada continua 1 h sem reset (fim do ciclo não vem no corpo). | backend-dev | #735 | aberta |
| G7 | oportunidade | Sem `User-Agent` próprio e sem `X-DashScope-CacheControl: enable` (que o Qwen Code manda para `*.maas.aliyuncs.com`); `X-DashScope-Source-Config` não se aplica ao host aliyuncs. `qwen4-max` aceita `cache_control.ttl:"1h"`. Nada indica que sejam exigidos; verificar com captura se o cache explícito funciona sem o cabeçalho. Modelo `auto` não usado. | providers | — | aberta |
| G8 | oportunidade | "Qwen Account with Subscription" (Plus/Pro do chat.qwen.ai; OAuth device code em `https://auth.qwen.ai/api/oauth/*`, `client_id` `qwen-code-cli`, escopo `model:invoke profile:read`; inferência em `https://api.qwen.ai/compatible-mode/v1/chat/completions`; catálogo `/models` e `/models/scenes`; cota semanal de créditos com 402 `insufficient_quota` + `quota.member_type`/`quota.reset_at`) não é suportada. Exige decisão de produto e checagem de termos. | providers | — | aberta |
| G9 | oportunidade | Monitorar saldo do Token Plan: impossível com a chave `sk-sp-`; Team do Model Studio expõe `GetSubscriptionSeatDetails` (`CycleSurplusValue`, `CycleEndTime`) com AccessKey RAM só-leitura. Exigiria campo de credencial extra opcional e assinatura ACS3; o sondador de cota novo (`packages/backend/src/quota/poll/`) seria o lugar do adaptador. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: primeira revisão completa. Descoberto que "Qwen Token Plan" são dois produtos (QwenCloud e Model Studio); Thinker cobre só o Model Studio Singapura. Lacunas G1 a G7 abertas.
- 2026-12-07: revisão contra qwen-code v0.29.6 e docs de 2026-12-04/08. Cota semanal removida (2026-09-22), novos preços/cotas Personal (2026-11-09), modelos `qwen4-max`, `glm-5.4`, `happywan`, `decision-model`; `qwen4-max-preview` aposentado; Anthropic documentado no Model Studio; prefixo `sk-sp-` documentado no Model Studio. Nova seção "Cotas, créditos e saldo" e "Formato na rede" (doc+sonda). Mapa de fontes `qwen-code` criado. G3 reaberta (#359); G8 (Qwen Account with Subscription) e G9 (saldo via OpenAPI Team) abertas.
- 2026-12-09: revisão curta (qwen-code v0.29.7, sem mudança em presets, cabeçalhos ou erros; FAQ e Team overview de 2026-12-09). Novo modelo `kimi-k3.1-pro` (só Team); dois textos de erro novos na FAQ. Thinker passou a classificar cota por provedor (v0.48.5): `insufficient_quota` do Token Plan com escopo de conexão; rate limit continua 15 s. Issue #735 aberta para G6.
