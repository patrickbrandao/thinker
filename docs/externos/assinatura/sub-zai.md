---
id: sub-zai
categoria: assinatura
entidade: GLM Coding Plan
agente: sub-zai
thinker_ids: [zai]
revisado_em: 2026-12-09
versao_observada: docs.z.ai 2026-12-09 (GLM-5.4 no plano; créditos desde 30/07/2026); zai-coding-plugins@0446d0b; @z_ai/coding-helper 0.2.1
---

# GLM Coding Plan (assinatura)

Especificação mantida pelo agente `sub-zai` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Assinatura da Z.ai (Zhipu) para agentes de código. Autenticação por **chave de API** do plano (sem OAuth). Chaves Standard não consomem o plano.
- Plano por **créditos** com janela de 5 h e janela semanal. Modelos: **`glm-5.4`** (novo), `glm-5.3` e `glm-5.3-flash`.
- Três protocolos, três base URLs; o Thinker usa só o OpenAI Chat Completions (`/api/coding/paas/v4`).
- Restrito às ferramentas suportadas; gateways não são citados; há risco de limitação (1313), congelamento e banimento.
- Cota legível sem gastar inferência por `GET /api/monitor/usage/quota/limit` com a mesma chave. É usado pelo plugin oficial `glm-plan-usage`, mas não aparece na documentação.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| GLM Coding Plan docs (visão geral, créditos, modelos) | <https://docs.z.ai/devpack/overview> | 2026-12-09 |
| Team Plan (assentos, excedente) | <https://docs.z.ai/devpack/teamplan> | 2026-12-09 |
| Quick Start / Tool Integration | <https://docs.z.ai/devpack/quick-start>, <https://docs.z.ai/devpack/tool/others> | 2026-12-09 |
| Usage Policy e FAQ | <https://docs.z.ai/devpack/usage-policy>, <https://docs.z.ai/devpack/faq> | 2026-12-09 |
| Gestão de chaves (16/10/2026) | <https://docs.z.ai/devpack/notice/api-key-management> | 2026-12-09 |
| Aviso de créditos (30/07/2026) e migração legada (21/04/2026) | <https://docs.z.ai/devpack/notice/usage-revision>, <https://docs.z.ai/devpack/transition> | 2026-12-09 |
| Como trocar de modelo (GLM-5.4, 1M, effort) | <https://docs.z.ai/devpack/latest-model> | 2026-12-09 |
| Chat Completion (referência) e Thinking Mode | <https://docs.z.ai/api-reference/llm/chat-completion>, <https://docs.z.ai/guides/capabilities/thinking-mode>, <https://docs.z.ai/guides/tools/stream-tool> | 2026-12-09 |
| Códigos de erro | <https://docs.z.ai/api-reference/api-code> | 2026-12-09 |
| Índice da documentação | <https://docs.z.ai/llms.txt> | 2026-12-09 |
| Plugins oficiais `zai-org/zai-coding-plugins` (`glm-plan-usage`: código do endpoint de cota) | <https://github.com/zai-org/zai-coding-plugins>, [mapa](../fontes/zai-coding-plugins.md) | commit `0446d0b` (2026-02-22; sem commits novos em 2026-12-09) |
| Helper oficial `@z_ai/coding-helper` | <https://www.npmjs.com/package/@z_ai/coding-helper>, [mapa](../fontes/zai-coding-plugins.md) | 0.2.1 (2026-11-23; inalterado em 2026-12-09) |
| Subscribe page | <https://z.ai/subscribe> | não lida (dinâmica; preços via `devpack/transition`) |
| Notas de lançamento de modelos | <https://docs.z.ai/release-notes/new-released> | 2026-12-09 (última entrada: GLM-5.3-Flash, 2026-08-26; GLM-5.4 ainda sem entrada) |
| Leitores de cota de terceiros (pistas): agent-deck, ClaudeBar, yapcap, opencode-mystatus, tingly-box | <https://github.com/asheshgoplani/agent-deck/blob/main/internal/quota/zai.go>, <https://github.com/tddworks/ClaudeBar/blob/main/docs/providers/zai/design.md>, <https://github.com/TopiCsarno/yapcap/tree/main/fixtures/zai> | 2026-12-07 (não oficiais) |
| SDK comunitário `zai-rs` | <https://docs.rs/zai-rs/latest/zai_rs/usage/index.html> | 2026-11-03 (substituído pelo plugin oficial como fonte) |

## Contrato

### Planos

- Individuais Lite, Pro e Max. Preço mensal de tabela: 18 / 72 / 160 USD; trimestral e anual com desconto (`devpack/transition`, 2026-04-21; a página subscribe não foi lida). Team: assentos Standard e Premium, com excedente opcional cobrado como API (10 % de desconto promocional) e limite de gasto por membro (`devpack/teamplan`).
- Todos os planos incluem **GLM-5.4**, GLM-5.3 e GLM-5.3-Flash e os MCPs Vision, Web Search, Web Reader e Zread (overview, FAQ, 2026-12-07).
- Planos legados (sem limite semanal) tiveram a renovação automática cancelada em 2026-04-30; V1/V2/Team antigos seguem o cálculo antigo até o fim do ciclo (`transition`, `usage-revision`).

| Plano | Créditos 5 h | Créditos semanais |
|---|---|---|
| Lite | 2.000 | 10.000 |
| Pro | 12.000 | 60.000 |
| Max | 28.000 | 140.000 |
| Team Standard (assento) | 15.000 | 66.000 |
| Team Premium (assento) | 35.000 | 155.000 |

- Fórmula: `(entrada × m_entrada + entrada em cache × m_cache + saída × m_saída) / 10.000`. Multiplicadores: GLM-5.4 = 4,6 / 1,1 / 16; GLM-5.3 = 6,9 / 1,7 / 24; GLM-5.3-Flash = 2,3 / 0,56 / 8, **cobrado pela metade de 24/11 a 24/12** (promoção). MCP Web Search, Web Reader e Zread = 1,2 crédito por chamada; Vision usa a tarifa do Flash.
- Horário de pico: seg-sex 14:00-18:00 UTC+8. Fora dele o modelo cobra 50 %.
- Janela de 5 h: dinâmica, cada consumo volta 5 h depois. Semanal: começa na assinatura e reinicia a cada 7 dias. "Quota Reset Card" (campanhas) zera a janela e **reinicia o ciclo** a partir do uso do cartão (FAQ).
- Esgotada a cota, não debita saldo no plano individual (FAQ). No Team, o excedente só existe se habilitado.

### Autenticação

- Chave de API colada; inferência com `Authorization: Bearer <chave>`. O helper oficial valida a chave com `GET {coding}/models` e Bearer (`@z_ai/coding-helper@0.2.1 dist/lib/api-validator.js:9-33`). Sem OAuth nem refresh.
- Tipos de chave desde 2026-10-16: Standard (saldo), Individual Plan, Team Plan; chaves antigas de contas com plano viram "Compatible". O tipo da chave decide a cobrança, não o endpoint (`api-key-management`).
- Região CN: `open.bigmodel.cn` (chaves não intercambiáveis com `z.ai`).

### Endpoints

| Protocolo | Base URL |
|---|---|
| OpenAI Chat Completions | `https://api.z.ai/api/coding/paas/v4` (`/chat/completions`, `/models`) |
| Anthropic Messages | `https://api.z.ai/api/anthropic` (Claude Code, Goose, Droid) |
| OpenAI Responses | `https://api.z.ai/api/v1` (Codex, `wire_api: responses`) |
| CN | mesmos caminhos em `https://open.bigmodel.cn` |
| MCPs do plano | `/api/mcp/web_search_prime/mcp`, `/api/mcp/web_reader/mcp`, `/api/mcp/zread/mcp` (Bearer) |

- `https://api.z.ai/api/paas/v4` (API padrão) não consome o plano.
- Modelos chamáveis: `glm-5.4`, `glm-5.3`, `glm-5.3-flash` (FAQ). Ids antigos (`glm-5.2`, `glm-5.1`, `glm-4.7`) eram redirecionados na revisão anterior (não reconfirmado).
- Contexto: 1M para todos os ids conhecidos (helper `model-registry.js:22-32`). No Claude Code o sufixo `[1m]` ativa 1M; a doc `latest-model` (2026-12-09) manda `CLAUDE_CODE_AUTO_COMPACT_WINDOW=1000000`, enquanto o helper 0.2.1 usa 512K para `glm-5.4` (`model-registry.js:38-41`). GLM-5.4 e GLM-5.3-Flash aceitam imagens (`latest-model`). Saída máxima 128K (`max_tokens` ≤ 131072).
- Effort: só `low`/`high`/`max` em GLM-5.4/5.3/5.3-Flash; o backend converte minimal/light/low para low, medium/high para high, xhigh/max/ultra e desconhecidos para max; `thinking` desligado vira low (thinking não desliga nesses modelos). Padrão `max` (`latest-model`, referência de chat).
- **Preserved Thinking**: no endpoint do Coding Plan vem ligado por padrão para todos os modelos; a partir do GLM-5.4 em todos os endpoints (`thinking.clear_thinking` padrão `false`). Exige devolver o `reasoning_content` histórico completo e na ordem (`thinking-mode`).

### Identificação do cliente

- Nenhum cabeçalho, User-Agent ou versão mínima exigidos. O helper oficial não injeta cabeçalho próprio (só variáveis de ambiente das ferramentas; ver [mapa](../fontes/zai-coding-plugins.md)). A restrição por "ferramenta suportada" é aplicada pelo backend (1113, 1313); o mecanismo não é documentado (não confirmado).
- Ferramentas suportadas (tool/others, 2026-12-07): ZCode, Claude Code, Claude for IDE, Codex, OpenCode, Pi, Cursor, Cline, TRAE, Qoder, Droid, Kilo Code, Roo Code, Crush, Goose, Eigent; agentes gerais: AutoClaw, OpenClaw, Hermes Agent, SillyTavern.

### Clientes permitidos e termos

- "Estritamente limitado" às ferramentas suportadas; uso fora delas pode restringir os benefícios. Gateways/proxies não são mencionados.
- Sem compartilhamento de conta. Concorrência por plano (Max > Pro > Lite), dinâmica e maior fora do pico. Projetos simultâneos recomendados: Lite 1, Pro 1-2, Max 2+.
- Sanções: limitação, congelamento; mais de 3 violações podem levar a banimento; aviso e apelação na página do plano.
- Sem reembolso; renovação automática. Prazo de cancelamento divergente: 3 dias (usage-policy) vs. 24 h (FAQ).

### Erros

Corpo em Chat Completions: `{"error":{"code":"<string>","message":"..."}}`. Em SSE, a falha no meio da inferência vem em `finish_reason`, não nestes códigos.

| Código | HTTP | Significado |
|---|---|---|
| 1000 / 1001 / 1003 / 1005 | 401 | Autenticação falhou / sem credencial / token expirado / exige 2FA |
| 1113 | 429 | Sem saldo ou pacote; no plano indica ferramenta, URL ou modelo fora do plano (FAQ) |
| 1211 / 1261 | 400 | Modelo desconhecido / prompt longo demais |
| 1302 / 1305 | 429 | Limite de taxa (concorrência) / sobrecarga (transitórios) |
| 1308 | 429 | Limite de `{number}` `{unit}` atingido; reset em `{next_flush_time}` |
| 1309 | 429 | Pacote do Coding Plan expirado (só volta com renovação) |
| 1310 | 429 | Limite semanal/mensal esgotado; reset em `{next_flush_time}` |
| 1311 | 429 | Plano não inclui `${model_name}` |
| 1313 | 429 | Uso fora da Política de Uso Justo; frequência limitada até apelação |
| 1314 / 1315 | 429 | Pacote enterprise expirado / chave restrita a pacote enterprise |
| 1316 / 1317 | 429 | Janela de 5 h / 7 dias esgotada e sem saldo para excedente; reset em `{next_flush_time}` |
| 1318-1321 | 429 | Janela de 5 h / 7 dias esgotada e excedente bloqueado pelo limite mensal de gasto; reset em `{next_flush_time}` |

### Cotas, créditos e saldo

**Modelo.** Plano pré-pago com créditos em duas janelas (5 h dinâmica, 7 dias fixa desde a assinatura), tabela em "Planos". Os MCPs entram nos mesmos créditos. Sem RPM/TPM publicados: a concorrência é dinâmica por plano. Sem saldo consumido no individual; no Team, excedente opcional com limite de gasto.

**Endpoint de consulta (não documentado; usado pelo plugin oficial).**

| Item | Valor | Fonte |
|---|---|---|
| Método/URL | `GET https://api.z.ai/api/monitor/usage/quota/limit` (CN: `https://open.bigmodel.cn/...`), sem query | `zai-coding-plugins@0446d0b plugins/glm-plan-usage/skills/usage-query-skill/scripts/query-usage.mjs:44-53,169` |
| Irmãos | `GET /api/monitor/usage/model-usage` e `/tool-usage` com `?startTime=yyyy-MM-dd HH:mm:ss&endTime=...` (horário local, janela de 24 h) | `query-usage.mjs:65-85,167-168` |
| Autenticação | Mesma chave do plano. O plugin manda `Authorization: <chave crua>` sem `Bearer`; terceiros relatam que Bearer também é aceito (não confirmado) | `query-usage.mjs:119-123`; agent-deck `internal/quota/zai.go` |
| Resposta | `{code:200, success:true, data:{level:"lite"|"pro"|"max", limits:[{type, unit, number, usage, currentValue, remaining, percentage, nextResetTime}]}}` | plugin (só `data.limits`, `type`, `percentage`, `currentValue`, `usage`, `usageDetails`); demais campos de fixtures de terceiros (não confirmado) |
| Semântica | `usage` = teto, `currentValue` = consumo, `percentage` = % **consumido**, `nextResetTime` = epoch **ms** (pode faltar com janela ociosa). Janela por `unit`+`number`: `3`+`5` = 5 h, `6`+`1` = semana, `5`+`1` = MCP mensal (legado). `type` é `CREDIT_LIMIT` nos planos por crédito; `TOKENS_LIMIT`/`TIME_LIMIT` nos legados. Não usar `type` nem a ordem do array para distinguir janelas | plugin `:87-109` (mapeia só `TOKENS_LIMIT` = 5 h e `TIME_LIMIT` = MCP mensal, anterior aos créditos); agent-deck (evidência ao vivo de 2026-09-07), ClaudeBar e yapcap (não confirmado) |
| Erro de autenticação | **HTTP 200** com `{"code":1001,"msg":"Authentication parameter not received in Header, unable to authenticate","success":false}`: checar `success`/`code`, não o status | sonda 2026-12-07 (sem credencial) |
| Custo e frequência | Não consome créditos (consulta de monitor; nenhuma fonte diz o contrário, não confirmado). Sem limite publicado; leitores de terceiros consultam em minutos ou sob demanda | — |
| Painel oficial | Personal: `z.ai/manage-apikey/subscription` e "My plan"; Team: `.../coding-plan/team/usage-stats` | FAQ, teamplan |

**Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou limite documentado. As sondas sem credencial (2026-12-07) devolveram só `x-request-id`, `x-log-id`, `ga-traceid` e cookie `acw_tc`; sem `x-ratelimit-*` nem `retry-after`. Se um 429 de cota traz `retry-after`, só uma captura dirá.

**Erros de cota.** Janela esgotada: 1308 (5 h), 1310 (semana/mês), 1316-1321 (com excedente); horário de reset só no texto de `message` (`{next_flush_time}`, formato e fuso não documentados; terceiros citam UTC+8, não confirmado). Plano expirado: 1309 (sem reset). Bloqueio de política: 1313 (sem reset; exige apelação). Rate limit comum: 1302/1305 (transitórios). "Saldo zerado" (402) não existe no plano individual; 1113 cobre saldo/pacote ausente e também ferramenta ou modelo fora do plano.

**Recomendação para o Thinker.**
- Monitorar as duas janelas por **polling** de `/api/monitor/usage/quota/limit` com a chave já guardada (host conforme a região da conexão), a cada 5-10 min e após um 429 de cota; mostrar % consumido e `nextResetTime` por janela, e `level` como nome do plano. Decodificar por `unit`/`number`, aceitar `type` desconhecido, tratar `success:false` como erro e não registrar o corpo de erro.
- Usar `nextResetTime` da janela esgotada para o cooldown (mais preciso que o texto de 1308/1310).
- Riscos: endpoint não documentado (pode mudar sem aviso; o próprio `type` já mudou); tráfego de monitor vindo de um gateway pode pesar na detecção de "ferramenta não suportada" (não confirmado); não há evidência de que a consulta gaste créditos.

**O que o Thinker já faz.** Cooldown da conexão até o reset lido do corpo dos erros 1113, 1308-1310, 1313, 1316-1321 (`packages/backend/src/routing/proxy/quota-reset.ts:673-690,732`; horário UTC+8 em `:175-179`). Consulta `GET /api/monitor/usage/quota/limit` (adaptador `zai:subscription`, `packages/backend/src/quota/poll/client-adapters.ts:768-861`), mostra as janelas no painel de cota e, por ser `authoritative`, libera cedo um cooldown da conexão quando a leitura mostra cota (`packages/backend/src/quota/poll/quota-poller.service.ts:284`). Assinaturas aparecem com custo US$ 0 na tabela de mensagens.

### Formato na rede

#### POST /api/coding/paas/v4/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `thinking:{type:"enabled"|"disabled", clear_thinking:bool}`, `reasoning_effort` (low/high/max nos modelos 5.x atuais), `tool_stream:bool`, `do_sample`, `request_id` (6-64), `user_id`. `temperature` em [0,1], `top_p` em [0.01,1]; `stop` aceita uma palavra; `response_format` só `text`/`json_object`; mensagens `assistant` podem levar `reasoning_content` | doc <https://docs.z.ai/api-reference/llm/chat-completion> (2026-12-07) | não verificado em produção |
| Resposta | `choices[].message.{content, reasoning_content, tool_calls}`; campos extras `request_id` e `web_search[]`. `finish_reason` inclui `sensitive`, `model_context_window_exceeded`, `network_error` | doc chat-completion (2026-12-07) | não verificado em produção |
| Uso | `usage.{prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details.cached_tokens}`; sem campo de tokens de raciocínio nem de escrita de cache documentados | doc chat-completion (2026-12-07) | não verificado em produção |
| Stream | `data:`-only SSE terminado por `data: [DONE]`; `delta.reasoning_content` antes de `delta.content`; argumentos de ferramenta só chegam em pedaços com `tool_stream:true` | doc chat-completion e stream-tool (2026-12-07) | não verificado em produção |
| Ferramentas | `tools` aceita `function` (máx. 128), `retrieval` e `web_search`; `tool_choice` só `auto`. Chamadas paralelas por `delta.tool_calls[].index`; resultado com `role:"tool"` + `tool_call_id`. Sem chave para desligar paralelismo documentada | doc chat-completion, thinking-mode (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` em texto puro, sem assinatura. Preserved Thinking ligado por padrão no Coding Plan: o histórico deve trazer o `reasoning_content` completo, sem alteração, junto dos resultados de ferramenta | doc thinking-mode (2026-12-07) | não verificado em produção |
| Erro | `{"error":{"code":"<string>","message"}}` (a referência OpenAPI tipa `code` como inteiro; a doc de erros e a sonda mostram string). Cabeçalhos `x-request-id`, `x-log-id`, `ga-traceid`; sem `retry-after` no 401 | doc api-code (2026-12-07) | sonda 2026-12-07: POST sem credencial com `max_tokens:1` devolveu 401 `{"error":{"code":"1001",...}}` |

#### GET /api/monitor/usage/quota/limit (cota; sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET` sem corpo nem query; `Authorization: <chave>` (crua) | `zai-coding-plugins@0446d0b .../query-usage.mjs:111-124` | não verificado em produção |
| Resposta | `{code, success, data:{level, limits:[{type, unit, number, usage, currentValue, remaining, percentage, nextResetTime}]}}` (ver "Cotas, créditos e saldo") | plugin `:87-109`; terceiros (não confirmado) | não verificado em produção |
| Erro | HTTP 200 com `{code:<int>, msg, success:false}` | sonda | sonda 2026-12-07 e 2026-12-09: GET sem credencial devolveu 200 `{"code":1001,"msg":"Authentication parameter not received...","success":false}`; cabeçalhos `x-log-id`, `ga-traceid`, cookie `acw_tc`, sem `retry-after` |

Superfícies não usadas pelo Thinker, registradas pela sonda de 2026-12-07 (POST sem credencial): `/api/anthropic/v1/messages` devolve 401 `{"error":{"message":"...","type":"1001"}}` (código em `type`, sem `type:"error"` no topo, diferente do Anthropic Messages); `/api/v1/responses` devolve HTTP 200 com `{"code":1001,"msg":...,"success":false}`.

## Como o Thinker implementa hoje

- Token colado (`subscriptionAuthMode: 'token'`), rótulo "GLM Coding Plan", placeholder "Paste your GLM Coding Plan API key": `packages/shared/src/subscription/configs.ts:269-283`.
- `knownModels`: `glm-5.3`, `glm-5.3-flash` (sem `glm-5.4`): `configs.ts:276`; `maxContextWindow` 1000000, cache sim, batch não: `configs.ts:277-282`. A lista só é usada quando `GET /models` falha: `packages/backend/src/model-discovery/model-discovery.service.ts:285-292`.
- Base URLs: global `https://api.z.ai/api/coding/paas/v4`, cn `https://open.bigmodel.cn/api/coding/paas/v4`: `packages/backend/src/routing/zai-region.ts:1-4`; normalização do override: `zai-region.ts:27-31`; região da assinatura: `packages/backend/src/routing/subscription-region.ts:24-25`.
- Encaminhamento: perfil `zai-subscription` com Bearer (`openaiHeaders`), caminho `/chat/completions`, formato `openai`, uso no stream: `packages/backend/src/routing/proxy/provider-endpoints.ts:235,601-607`; `zai` (API padrão) em `provider-endpoints.ts:594-600`. Mapeamento `zai` -> `zai-subscription`: `packages/backend/src/routing/proxy/provider-hooks.ts:25`. Região cn: `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts:193-194`; prefixos `z-ai/` e `zai/` removidos: `forward-endpoint-resolver.ts:116-121`.
- Descoberta: `zai-subscription` -> `GET {base}/models`: `packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1632`, override cn em `:1780` e `:1817-1819`.
- Raciocínio: regra `glm-5.3-reasoning` mapeia effort para low/high/max e remove `thinking: disabled`, só para `glm-5.3*`: `packages/backend/src/routing/proxy/param-policy.ts:137-138,403-418`. `zai`/`zai-subscription` ficam fora do cache de reposição de `reasoning_content`: `packages/backend/src/routing/proxy/reasoning-format.ts:54-59,98-129`, `reasoning-content-cache.ts:148-150`.
- Cota: cooldown da conexão até o reset lido de `message` (`YYYY-MM-DD HH:MM:SS` assumido em UTC+8) para 1113, 1308-1310, 1313, 1316-1321: `packages/backend/src/routing/proxy/quota-reset.ts:175-179,673-690,732`; classificação aplicada em `proxy-fallback.service.ts:195,210`. 1311 não está na lista (cooldown curto).
- Medidor de cota: adaptador `zai:subscription` (`packages/backend/src/quota/poll/client-adapters.ts:768-861`, `documented: false`, intervalo mínimo 5 min): chave crua e, se recusada, `Bearer`; janelas por `unit`/`number` (3 = horas, 6 = semanas, 5 = meses/MCP legado), fallback por `type`; `success:false` com HTTP 200 vira erro (códigos 1000-1004 = indisponível), sem guardar a mensagem; `level` vira o nome do plano.
- Aviso de termos e de chave Standard no formulário: `packages/frontend/src/i18n/locales/en/providerSetup.ts:389` (pt-BR `:398`).
- Inferência de provedor: `glm-*` -> `zai`: `packages/shared/src/provider-inference.ts:23`. Registro: `packages/shared/src/providers.ts:539`.
- Sem cabeçalhos de identificação, sem Anthropic Messages nem Responses.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/routing/zai-region.ts`, `packages/backend/src/routing/subscription-region.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`, `provider-hooks.ts`, `forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`, `proxy-fallback.service.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`, `quota-poller.service.ts` ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md))
- `packages/backend/src/routing/proxy/param-policy.ts`, `reasoning-format.ts`, `reasoning-content-cache.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`, `model-discovery.service.ts`
- `packages/frontend/src/i18n/locales/*/providerSetup.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Lista de modelos e janela de contexto desatualizadas. | providers | [#345](https://github.com/patrickbrandao/thinker/issues/345) | resolvida (lista de modelos atualizada) |
| G2 | degradação | 429 de cota caía no cooldown de 15 s. | backend-dev | [#346](https://github.com/patrickbrandao/thinker/issues/346) | resolvida (cooldown até o reset lido do corpo do erro) |
| G3 | degradação | Sem aviso de chave Standard e de termos. | frontend-dev | [#347](https://github.com/patrickbrandao/thinker/issues/347) | resolvida (aviso de termos fixo no modal de conexão e na doc) |
| G4 | oportunidade | Medidor de cota do plano: polling de `GET /api/monitor/usage/quota/limit` com a chave da conexão (`Authorization` crua, host por região), janelas por `unit`/`number`, `percentage` consumido e `nextResetTime` em ms; `success:false` com HTTP 200 é erro. Usar `nextResetTime` também no cooldown. | backend-dev | — | resolvida em b58f9364 (adaptador `zai:subscription`; forma da resposta ainda sem captura) |
| G5 | oportunidade | Usar `https://api.z.ai/api/anthropic` (Messages) para clientes Anthropic, preservando thinking e cache nativos. Atenção: o corpo de erro desse endpoint traz o código em `error.type`, que `quota-reset.ts` não lê. Sem issue. | providers | — | aberta |
| G6 | degradação | O plano inclui `glm-5.4`, ausente de `knownModels` (fallback quando `/models` falha); a regra de effort só casa `glm-5.3`. | providers | [#606](https://github.com/patrickbrandao/thinker/issues/606) | aberta |
| G7 | degradação | Preserved Thinking vem ligado por padrão no Coding Plan e exige o `reasoning_content` histórico; `zai-subscription` fica fora do cache de reposição de raciocínio, então clientes que descartam o campo perdem o efeito. | backend-dev | [#614](https://github.com/patrickbrandao/thinker/issues/614) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa. Lacunas G1-G3 com issues #345-#347; G4 e G5 como oportunidades.
- 2026-12-07: revisão completa e rodada de cotas. Novos: GLM-5.4 no plano (multiplicadores 4,6/1,1/16), promoção do Flash, assentos Team, Quota Reset Card, preços via aviso de migração, Preserved Thinking por padrão no Coding Plan. Endpoint de cota confirmado no código do plugin oficial `glm-plan-usage` (antes só fontes comunitárias), com forma por `unit`/`number` e `CREDIT_LIMIT`; sonda mostra erro com HTTP 200. Nova subseção "Cotas, créditos e saldo" e `### Formato na rede` preenchido (doc+sonda). Mapa de fontes em `docs/externos/fontes/zai-coding-plugins.md`. G1-G3 marcadas resolvidas (já fechadas); G6 (#606) e G7 (#614) abertas.
- 2026-12-09: revisão periódica. Nenhuma mudança na fonte desde 2026-12-07 (docs, plugin `0446d0b`, helper 0.2.1); sonda do endpoint de cota repetida, mesmo resultado. `latest-model` agora indica janela de autocompactação de 1M no Claude Code. G4 marcada resolvida (medidor `zai:subscription`, b58f9364); G5-G7 seguem abertas.
