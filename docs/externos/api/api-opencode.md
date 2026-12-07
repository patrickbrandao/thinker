---
id: api-opencode
categoria: api
entidade: OpenCode (API: paid and free models)
agente: api-opencode
thinker_ids: [opencode]
revisado_em: 2026-11-30
versao_observada: opencode v2.4.3 (4e517ca) e console legado v1.19.6 (f4e363c); catálogos vivos em 2026-11-30 (revisão parcial: modelos gratuitos)
---

# OpenCode (API: paid and free models) (acesso por API)

Especificação mantida pelo agente `api-opencode` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O OpenCode (antigo "Zen") serve inferência paga por uso e modelos gratuitos em `https://opencode.ai/inference/...`, uma base por protocolo (Chat Completions, Responses, Messages, Google). O catálogo público `GET /inference/v1/models` (sem autenticação) diz, por modelo, qual protocolo, base URL, preços, limites e capacidades.
- Os modelos gratuitos só atendem o próprio OpenCode. Os headers não bastam: o cliente oficial 2.4.3 não manda nada que o Thinker já não mande, e em 2026-11-30 o conjunto completo de headers e um curl sem header nenhum receberam o mesmo 429 `FreeUsageLimitError`. Relato da comunidade indica que o servidor reconhece o OpenCode pelo corpo (prompt de sistema e ferramentas). Pelo Thinker, com o corpo de outro harness, os gratuitos não são atendíveis (G7, [#573](https://github.com/patrickbrandao/thinker/issues/573)).
- A lista de ~54 gratuitos no Thinker vem do documento models.dev v2 do OpenCode, que mantém 44 gratuitos `deprecated`; o Thinker não os descarta, o cliente oficial sim (G8, [#574](https://github.com/patrickbrandao/thinker/issues/574)). Gratuitos vivos: 11.
- Bases e rota por protocolo seguem corretas. Versão do cliente no Thinker `2.2.5`, a última é `2.4.3` (G9).
- Nesta revisão o catálogo vivo trazia 110 modelos (pago); models.opencode.ai v2 trazia 147 de chat em `opencode` e 44 em `opencode-go`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| OpenCode Zen docs | <https://opencode.ai/docs/zen/> | lida em 2026-11-03 (redireciona 302; sem data de versão) |
| OpenCode repository | <https://github.com/anomalyco/opencode> | tag `v2.4.3` (4e517ca, 2026-11-29); backend legado do Console em `packages/console/*` só na linha `v1.19.6` (f4e363c, 2026-11-17); o backend novo de inferência não é público |
| Issue fixada dos gratuitos | <https://github.com/anomalyco/opencode/issues/59387> | lida em 2026-11-30 (comentários até 2026-11-29); fonte da comunidade, `(não confirmado)` |
| models.dev v2 do OpenCode (fonte do cliente e do Thinker) | <https://models.opencode.ai/experimental/v2.0/api.json?type=chat,decision,image> | 2026-11-30: `opencode` 155 modelos (147 chat), `opencode-go` 47 |
| Docs da Console (API, chaves, orçamentos) | <https://opencode.ai/docs/console/api>, <https://opencode.ai/docs/console/budgets>; fonte em `services/site/src/docs/content/console/` | lidas em 2026-11-18 (`v2.3.2`) |
| Catálogo pago (API) | <https://opencode.ai/inference/v1/models> | 2026-11-30, 110 modelos (11 gratuitos) |
| Catálogo Go (API) | <https://opencode.ai/inference/go/v1/models> | 2026-11-03, 28 modelos |
| ADR 0009 (internal) | [0009-opencode-catalogo-proprio-e-modelos-gratuitos.md](../../adr/0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) | 2026-11-02 |
| models.dev catalog | <https://models.dev> | `api.json` 2026-11-03: `opencode` (132 modelos) e `opencode-go` (37), base `https://opencode.ai/inference/openai/v1` |

Código do cliente lido: `packages/core/src/session/model-request.ts` (headers), `app.ts` (User-Agent), `plugin/provider/opencode.ts` (chave `public`), `models-dev.ts` (fonte e filtro de modelos), `session/to-session-error.ts` (erros) na tag `v2.4.3`; `packages/console/app/src/lib/inference-proxy.ts` e `routes/zen/util/handler.ts` na `v1.19.6`.

## Contrato

### Endpoints e protocolos

Base `https://opencode.ai/inference` (Go: `https://opencode.ai/inference/go`). Fonte: catálogo `api.<protocolo>.base_url` e docs Zen.

| Protocolo (chave `api` do catálogo) | URL | Modelos (2026-11-03) |
|---|---|---|
| `chat-completions` | `{base}/openai/v1/chat/completions` | GLM 5.x, DeepSeek V4.x, Kimi K2.5-K3, MiniMax M2.5-M3, Mistral Large 4, Qwen3.8 Max, e todos os gratuitos |
| `responses` | `{base}/openai/v1/responses` | GPT 5.x/6.x, Grok 4.5-4.7 e Build, Muse |
| `messages` | `{base}/anthropic/v1/messages` | Claude (Fable, Opus, Sonnet, Haiku), Qwen 3.5/3.6/3.8 Flash |
| `generate-content` | `{base}/google/v1beta/models/<id>` (`:generateContent` / `:streamGenerateContent`) | Gemini 3.x e 4 Argon |
| Jev (SystemOne) | `{base}/systemone/v1/systemone` | modelo de decisão tipado, fora de escopo (ADR 0009) |

- Cada modelo do catálogo declara exatamente um protocolo. No Go o mapeamento difere do pago: `minimax-m3` e `qwen3.8-max` são `messages` no Go, mas `chat-completions` no pago; `qwen3.8-flash` é `messages` nos dois. Por isso o catálogo de cada provedor é a fonte, não a família.
- Segundo os docs Zen, todo modelo de texto também funciona pelas outras APIs (o Console traduz); lista completa de bases em `/console/harnesses#base-urls` (não lida). (não confirmado em chamada real)
- Os caminhos antigos `/zen/v1/...` ainda respondem (testado só o erro de cota igual ao de `/inference`); os docs atuais não os citam. O catálogo e o medidor Go usam `opencode.ai/zen/go/v1/usage` (cliente v2.2.5, `core/src/usage-limits.ts`).
- Autenticação: chave do Console como `Authorization: Bearer <key>` (OpenAI/Responses); Anthropic aceita `x-api-key` e Bearer (Bearer é o que o cliente usa com token OAuth do Console); Google usa `x-goog-api-key` (não conferido na fonte). Sem chave, o cliente oficial usa `Bearer public` e só habilita modelos com preço zero (`plugin/provider/opencode.ts`).
- Login do Console: device code em `{server}/auth/device/code` e `/auth/device/token` (cliente v2.2.5).

### Modelos

- Listagem: `GET /inference/v1/models` e `/inference/go/v1/models`, públicos. Formato: `{"object":"list","data":[...]}`; cada item tem `id`, `name`, `type` (`chat` em todos hoje), `family`, `canonical_id` (Go), `modalities.{input,output}`, `capabilities`, `limit.{context,input,output}`, `cost`, `api`, `knowledge`, `release_date`.
- Ids são nus (`glm-5.3`), o Thinker prefixa com `opencode/` ou `opencode-go/`.
- Gratuitos vivos no pago (catálogo `/inference/v1/models`, 2026-11-30): `big-pickle`, `mimo-v2.6-flash-free`, `deepseek-v4.1-flash-free`, `iceman-free`, `beam-free`, `flint-40b-free`, `nemotron-3.5-super-vl-free`, `nemotron-3.5-lightning-free`, `hy4-flash-free`, `seaglass-alpha-free` (todos `chat-completions`) e `jev-1.13-free` (`systemone`, fora de escopo). O models.dev v2 ainda lista `tidepool-alpha-free` sem `status`, mas ele saiu do catálogo vivo; os docs da Console (`console/models.mdx` em `v2.4.3`) ainda o citam. Saíram desde 2026-11-03: `glm-5.3-flash-free`, `pulse-alpha-free`, `crouton-alpha-free`.
- Gratuitos vivos no Go (models.dev v2): `beam-free`, `hungerg-free`, `hy4-flash-free`, `iceman-contributor-free`.
- **Aposentados ficam no models.dev** com `status: "deprecated"` e preço 0: em `opencode`, 44 dos 55 gratuitos (p.ex. `kimi-k2.5-free`, `glm-5-free`, `minimax-m3-free`, `qwen3.6-plus-free`, `grok-code`, `longcat-2.5-free`, `ling-*-free`, `mimo-v2*-free` antigos, `nemotron-3-*-free`, `pulse-alpha-free`); no `opencode-go`, 6 de 10. O cliente oficial descarta todo modelo `deprecated` e todo sem `tools.supported` (`v2.4.3` `packages/core/src/models-dev.ts:253`). Chamá-los dá 400 "Model is unavailable" ou 410 (relato de usuário do Thinker, 2026-11-30; não sondado aqui). O catálogo `/inference/v1/models` só traz os vivos.
- Aposentadorias: a tabela "deprecated" dos docs lista datas (p.ex. família Codex em 2026-07-23, Claude Sonnet 4 em 2026-06-15, GLM 5 em 2026-05-14); o catálogo é a lista viva.
- `pulse-alpha-free` e `beam-free` têm restrição geográfica (docs).

### Capacidades

Do campo `capabilities` do catálogo (por modelo):

- `tools.supported`; por protocolo, `api.<p>.capabilities.tools` com `strict`, `choice` (`auto|none|required|tool`), `search`, `freeform`.
- `reasoning.supported` e `reasoning.effort` (ex.: Claude Opus 5 `low..max`, GPT 5.5 `none..xhigh`, DeepSeek V4.1 Flash `low|high|max`).
- Em chat-completions, o raciocínio vem em `reasoning_content` (`api.compatibility.reasoning_field`).
- `structured_output`, `temperature`/`top_p`/`top_k` (false em Claude Opus 5 e GPT 5.5: parâmetros não aceitos), `system_updates`, `effort_updates`.
- Cache explícito (Claude): `cache.explicit` com `ttl` `5m|1h`, `max_breakpoints: 4`, `min_tokens: 512`.
- Contexto/saída por modelo em `limit` (ex.: Claude Opus 5 1.000.000 / 128.000; GPT 5.5 1.050.000 / 128.000). Modalidades de entrada incluem imagens e, no Gemini, áudio/vídeo.

### Streaming e uso

- Cada protocolo se comporta como o upstream nativo (SSE de Chat Completions, Responses, Messages, Gemini). Campos de uso: `cached` / escrita de cache seguem o protocolo; preço de escrita de cache só existe onde o catálogo traz `cache.write`.
- Requisições levam sessão em `x-opencode-session` (pina a sessão a um upstream). O cliente oficial envia mais (ver "Headers do cliente").
- `usage.cost`, quando devolvido pelo gateway, vale no pago; no Go dentro da cota é $0 (ADR 0009 item 6).

### Preços

- Preços em USD por 1M tokens em `cost.text.input.price`, `output.price`, `input.cache.read/write`.
- **Faixas por contexto**: `cost.text.input.overrides` / `output.overrides` com `when.context.gt` (100K, 200K, 256K, 272K, 512K conforme modelo) e novos `price`/`cache`. Ex.: `gpt-5.5` 5 -> 10 acima de 272K; `claude-sonnet-4-5` 3 -> 6 acima de 200K.
- **Multiplicadores** `cost.multipliers[].{when, factor}`: horário de pico no Go (`deepseek-v4.1-flash`, `deepseek-v4-pro`: seg-sex, 01:00-04:00 e 06:00-10:00 UTC, fator 2) e por data (`gemini-4-argon`: a partir de 2026-12-01 fator 2; até lá o preço de 2/10 já inclui o desconto de 50%, docs).
- `cost.audio` existe nos Gemini (não usado pelo Thinker).
- Taxa de processamento de crédito: 4,6% + $0,31 (docs). Modelos baratos (Haiku, Nano, Flash) podem aparecer no uso por geração de título de sessão.

### Limites e erros

- Cota gratuita diária, reinicia 00:00 UTC, tamanho não publicado (por IP no legado, `ipRateLimiter.ts`; no backend novo, privado, não confirmado). Esgotada ou cliente não reconhecido: HTTP 429, `retry-after` em segundos até 00:00 UTC, corpo `{"type":"error","error":{"type":"FreeUsageLimitError","message":"Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go"}}` (sonda 2026-11-30). Ver "Modelos gratuitos: como o servidor reconhece o OpenCode".
- Outros tipos tratados pelo cliente oficial: `GoUsageLimitError` (`to-session-error.ts`). O Thinker ainda reconhece `BudgetLimitError`, `CreditLimitExceeded`, `insufficient_quota`.
- Modelos gratuitos de outro cliente: os docs dizem 403; o observado é o mesmo 429 `FreeUsageLimitError` da cota. Outras mensagens citadas na issue #59387: "OpenCode's free tier can only be used from within OpenCode", "OpenCode 1.18.0 or newer is required to use the free tier", "This version of OpenCode Desktop no longer supports free models" (status e corpo não confirmados). 401 para chave inválida.
- Orçamento de política atingido: 429 `BudgetLimitError` com `metadata.{coverage, resetsAt}` (ver "Chaves de API do Console").
- `Retry-After` / `retry-after-ms` são honrados pelo cliente oficial (`ai/src/route/executor.ts`).

### Headers do cliente oficial (v2.4.3)

`core/src/session/model-request.ts:320-332` (sem mudança desde a 2.2.5): `User-Agent: opencode/<channel>/<version>/<name>` (`app.ts:22`; release estável usa canal `latest`, nome do artefato `cli` por padrão ou `OPENCODE_CLIENT`), `x-opencode-client: <name>`, `x-opencode-session`, `x-opencode-session-id`, `x-session-affinity` e `X-Session-Id` (os quatro com o id de afinidade: o da sessão raiz, `ses_...`), `x-opencode-project`, e só em subagente `x-opencode-parent-session-id` e `x-parent-session-id`. Chave: `Authorization: Bearer public` sem conta (`plugin/provider/opencode.ts:481-486`). Fora de inferência: `x-opencode-org-id`. Sem assinatura, token de dispositivo, id de instalação ou campo extra de corpo para o OpenCode (rotas `openai-compatible`; `prompt_cache_key` não é enviado por essa rota).

### Modelos gratuitos: como o servidor reconhece o OpenCode

- **O código que decide não é público.** O legado (`v1.19.6` `packages/console/app/src/lib/inference-proxy.ts`) repassa pedidos sem chave (ou `public`) de modelos `allowAnonymous` direto ao backend novo, **removendo** `Authorization`/`x-api-key`/`x-goog-api-key` e acrescentando `x-zen-ip`; `public` não é chave lá. O backend novo (`Resource.ConsoleMigration.inferenceUrl`) é privado. O legado converte 404 do backend novo em 400.
- **Headers não decidem.** Sonda 2026-11-30, `POST /inference/openai/v1/chat/completions`, `big-pickle`, corpo trivial: (a) todos os headers do cliente 2.4.3 com `Bearer public`; (b) sem `Authorization`, UA `curl/8`, sem `x-opencode-*`. As duas: 429 `FreeUsageLimitError` idêntico, `retry-after: 45933` (00:00 UTC), `server-timing: gateway;dur=0`, `x-opencode-log-id`. O pedido do mantenedor no mesmo dia (UA 2.2.5 e 2.4.3, outro IP) teve o mesmo resultado.
- **O corpo provavelmente decide** (não confirmado). Na issue #59387 (2026-11-27), um teste A/B/A no CLI oficial 2.4.1, mesmos headers, sessões novas: o agente `build` padrão responde; o mesmo agente com todas as permissões negadas (outro prompt de sistema e nenhuma ferramenta) recebe 429 `FreeUsageLimitError` com zero tokens; restaurado, volta a responder. Outro relato: negar a ferramenta `read` causava o 429. Leitura: o servidor reconhece o OpenCode pelo prompt de sistema e pelo conjunto de ferramentas, e devolve o 429 de cota (não o 403 dos docs) a quem não reconhece.
- **Também há cota real e instável**: muitos relatos de 429 no primeiro pedido do dia com o cliente oficial 2.3.x/2.4.x, reset que avança 24 h, e sessão antiga presa enquanto uma nova funciona (issue #59387, 2026-11-17 a 2026-11-29). Ou seja, o 429 não distingue "cota" de "cliente recusado".
- **Consequência para gateways**: os docs (`console/api/inference.mdx`, `console/models.mdx` em `v2.4.3`) e a issue fixada dizem que outros clientes, proxies e chamadas diretas não usam os gratuitos. Pelo Thinker, com o corpo de outro harness, não há variante de header que funcione; só reproduzindo o prompt e as ferramentas do OpenCode, o que altera o pedido do usuário. Pode funcionar quando o próprio OpenCode é o harness e o corpo é repassado sem alteração (não confirmado; precisa de captura).

### Chaves de API do Console (propriedades)

Pesquisa para comparar com as chaves de harness do Thinker. O Console está no meio de uma migração: as chaves novas (`oc_sk_...`) vivem num backend novo que **não está no repositório público**; as chaves antigas (`sk-...`) vivem no backend legado `packages/console/*` (linha `v1.19.6`, f4e363c, 2026-11-17), que hoje só roteia para o novo quando o workspace foi migrado (`migrated_at`). Os docs da Console estão em `services/site/src/docs/content/console/` na tag `v2.3.2` (c0ad18b, 2026-11-18) e batem com <https://opencode.ai/docs/console/api> e `/docs/console/budgets` lidos em 2026-11-18.

Legenda da coluna "Base": **doc** = documentado; **fonte** = lido no código; **observado** = visto em sonda.

| Propriedade | Chave nova `oc_sk_` (Console atual) | Chave legada `sk-` | Base |
|---|---|---|---|
| Formato | prefixo `oc_sk_`, depois um identificador, `_` e o segredo (exemplo dos docs: `oc_sk_1a2b3c4d5e6f_...`; tamanho exato não documentado); mostrada inteira uma vez, depois só o prefixo | `sk-` + 64 alfanuméricos, guardada em texto puro (`key` varchar 255, índice único global); a UI mostra `key.slice(0,7)...key.slice(-4)` e só ao dono | doc `console/api/index.mdx`; fonte `console/core/src/key.ts` (`create`, `list`), `schema/key.sql.ts` |
| Tipos | **Pessoal** (age como o membro, qualquer membro cria para si) e **de conta de serviço** (membro não humano, criada por owner/admin) | só pessoal (`userID` obrigatório) | doc `console/api/index.mdx`; fonte `key.sql.ts` |
| Campos | nome, workspace (fixo na criação, sem header de workspace), expiração, permissões; conta de serviço tem nome próprio | `id` (`key_...`), `workspaceID`, `name` (1-255), `key`, `userID`, `timeCreated`, `timeUpdated`, `timeDeleted`, `timeUsed` (coluna existe, mas nada no código a atualiza) | doc; fonte `key.sql.ts`, `drizzle/types.ts`, `identifier.ts` |
| Escopo | uma chave = um workspace; se o workspace exige SSO, a chave pessoal só funciona com sessão SSO ativa (exceto owners) | um workspace | doc `console/api/index.mdx`, `console/sso.mdx` |
| Expiração | opcional: Never, 1 day, 7 days, 30 days ou Custom (1-365 dias); chave expirada não renova, cria-se outra | não existe | doc |
| Desativar / revogar | só **revogar** (não há "desativar" e reativar). Dono revoga em Account > Personal API keys; owner/admin pelo membro ou pela conta de serviço. Revogação automática ao sair/ser removido do workspace ou desprovisionado via SCIM (inclui as chaves de conta de serviço que a pessoa criou), ao remover a conta de serviço e ao apagar o workspace | soft delete (`timeDeleted`); só admin remove chave de outro usuário | doc `console/api/index.mdx`, `members.mdx`, `workspaces.mdx`; fonte `key.ts` (`remove`) |
| Rotação | sem rotação in-place: cria-se nova e revoga-se a antiga. Conta de serviço com permissão "This account's API keys" cria e revoga chaves da própria conta (novas sempre Restricted, sem esse recurso) | não | doc |
| Edição | owner/admin renomeia chave de conta de serviço e muda permissões ("Edit...") | não | doc |
| Permissões | **All**, **Restricted** (por recurso: Models Read/Request, Usage, Budgets, Members, Providers, Billing, Workspace settings, SSO, Service accounts, This account's API keys) e **Read only** (lista modelos, não chama). Membro comum só cria chave "lista e chama modelos". Teto: o papel atual de quem a chave representa (rebaixar o membro encolhe a chave). Chaves antigas "Inference only" aparecem como Restricted + Models Request | não | doc |
| Último uso | não documentado | `timeUsed` sem escrita no código lido | doc (ausente); fonte |
| Orçamento | **não há orçamento por chave.** Orçamento mensal em USD (até 2 casas) por política em Controls: workspace inteiro, todos os membros (cada um ou compartilhado), membros por tag, membros específicos, todas as contas de serviço ou contas específicas. Uso de chave pessoal conta no membro; de conta de serviço, na conta. Todas as políticas aplicáveis valem (a menor vence). Reset dia 1 às 00:00 UTC; `$0` bloqueia; mudar no meio do mês conta o gasto já feito. Cobertura "All spend" ou modelos escolhidos (um limite para o conjunto ou um por modelo). Não contam: modelos gratuitos e Go dentro do plano; contam BYOK com preço, web search e Go extra | `billing.monthlyLimit` (workspace) e `user.monthlyLimit` (membro), em dólares inteiros, mês calendário UTC | doc `console/budgets.mdx`; fonte `schema/billing.sql.ts`, `user.sql.ts`, `handler.ts` (`validateBilling`) |
| Leitura do orçamento | `GET {console}/api/policies/current-budgets` com Bearer + `x-org-id`: lista `{ruleID, limitDollars, spentDollars, scope: each\|combined, per: set\|model, coverage: all\|models, models[], vendors[], inputPriceAtLeast?, picked, shared, resetsAt}`; chave de conta de serviço recebe 403 | n/a | sdk `anomalyco/opencode@v2.3.2` `packages/core/src/usage-limits.ts`, `packages/schema/src/usage-limits.ts` |
| Rate limit | não documentado por chave; só limites por modelo (ex.: LongCat 2.5 Free, 100 req/dia) | por chave e modelo, por minuto: `rateLimit` do modelo ou 1000 req/min, contador em Redis com TTL 60 s; anônimo usa limite por IP | doc `console/models.mdx`; fonte `routes/zen/util/keyRateLimiter.ts`, `ipRateLimiter.ts` |
| Lista de IPs permitidos | **não existe** (nem por chave nem por workspace) | não existe; o IP (`x-real-ip`, IPv6 truncado em /64) só serve para cota gratuita, trial e rate limit anônimo | doc (ausente em `console/*`); fonte `handler.ts` |
| Modelos permitidos | por permissão da chave (Models Request ou não), regras de modelo do membro e políticas Providers/Tools do workspace (entregues ao cliente OpenCode como `policies`); não há lista de modelos por chave | por workspace: linha em `model` desliga o modelo (`ModelError` "Model is disabled", HTTP 401) | doc `console/api/index.mdx`, `console/index.mdx`, `policies.mdx`; fonte `schema/model.sql.ts`, `handler.ts` (`validateModelSettings`) |
| Retenção / privacidade | por workspace, não por chave: Settings > Privacy com regiões permitidas (padrão Europa e EUA; Global para DeepSeek e LongCat) e "Allow paid endpoints that train on request data" (padrão desligado). Retenção por modelo/upstream fixa (0 a 55 dias, tabela Privacy) | `workspace.region` (`us\|eu\|sg\|cn`), `allow_training`, `is_blocked`, flags por upstream | doc `console/go.mdx`, `console/models.mdx#privacy`; fonte `schema/workspace.sql.ts` |
| Logs | Activity > Logs por requisição (membro vê os seus; owner/admin vê todos), uso por dia/modelo/pessoa, export CSV de 7/30/90 dias; uso legado grava `keyID` e `sessionID` por requisição | `usage.keyID` | doc `console/budgets.mdx`, `members.mdx`; fonte `schema/billing.sql.ts` (`UsageTable`) |

Erros ligados à chave (corpo sempre `{"type":"error","error":{"type","message"}}`, mais `metadata` em 429):

| Situação | Status | Corpo | Base |
|---|---|---|---|
| Sem chave em modelo pago | 401 | `error.type: "AuthError"`, `"Missing API key."`; header `x-opencode-log-id` | observado (sonda 2026-11-18: `POST /inference/openai/v1/chat/completions`, `glm-5.3`, sem `Authorization`) |
| Chave inválida, revogada ou expirada | 401 | legado: `AuthError` "Invalid API key."; novo: só o status documentado | doc `console/api/index.mdx`; fonte `handler.ts` (`authenticate`) |
| Fora das permissões da chave | 403 | não documentado | doc |
| Modelo gratuito de cliente que não é OpenCode | 403 | não documentado | doc `console/api/inference.mdx` |
| Orçamento de política atingido | 429 | `error.type: "BudgetLimitError"`, mensagem "Policy budget exceeded" ou "A budget policy for this model has been reached.", `metadata: {coverage: "all"\|"models", resetsAt}`; no Gemini, envelope Google `RESOURCE_EXHAUSTED` com `ErrorInfo{reason: "BudgetLimitError", domain: "opencode.ai", metadata}`. Não diz qual política | doc `console/budgets.mdx`; sdk `@v2.3.2` `packages/core/test/session-error.test.ts`, `core/src/session/to-session-error.ts` |
| Limite mensal legado (workspace / membro), sem saldo | 401 | `MonthlyLimitError`, `UserLimitError`, `CreditsError` | fonte `handler.ts` (o legado devolve 401, não 429) |
| Crédito esgotado (novo) | 402 | `CreditLimitExceeded` "Credit limit exceeded." | sdk `@v2.3.2` `session-error.test.ts` |
| Região ou política de dados | 403 | `RegionError`, `DataPolicyError` | fonte `handler.ts` |

### Formato na rede

Revisão parcial (2026-11-30): só a superfície de Chat Completions, foco nos modelos gratuitos. Responses, Messages e Google continuam pendentes: use as seções canônicas do [índice](../README.md#formato-na-rede) e trate diferenças como não verificadas.

#### `POST /inference/openai/v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](api-openai.md#post-v1chatcompletions-openai-chat-completions))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo padrão. Modelo gratuito exige ser reconhecido como OpenCode: headers `User-Agent: opencode/<canal>/<versão>/<artefato>`, `x-opencode-client`, `x-opencode-session[-id]`, `x-session-affinity`, `X-Session-Id`, `x-opencode-project`, `Authorization: Bearer public` não bastam; o reconhecimento depende do corpo (prompt de sistema e ferramentas do OpenCode) (não confirmado). Nenhum campo extra de corpo é enviado pelo cliente | sdk `anomalyco/opencode@v2.4.3` `packages/core/src/session/model-request.ts:320-332`; issue #59387 (não confirmado) | sonda 2026-11-30: headers completos e curl sem headers recebem o mesmo 429 |
| Resposta | Raciocínio em `message.reasoning_content` (campo declarado em `api.chat-completions.compatibility.reasoning_field`) | catálogo `/inference/v1/models` (2026-11-30) | não verificado em produção |
| Uso | Sem diferenças conhecidas | doc <https://opencode.ai/docs/console/api/inference> (2026-11-30) | não verificado em produção |
| Stream | Raciocínio em `delta.reasoning_content`; demais sem diferenças conhecidas | catálogo (2026-11-30) | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | doc (2026-11-30) | não verificado em produção |
| Raciocínio | `reasoning_content`, sem assinatura | catálogo (2026-11-30) | não verificado em produção |
| Erro | Envelope próprio, não o da OpenAI: `{"type":"error","error":{"type","message"}}`. Header `x-opencode-log-id` (UUID v7) em toda resposta; `retry-after` em segundos no 429. Tipos: `AuthError` (401), `FreeUsageLimitError` (429, cota ou cliente não reconhecido; `retry-after` até 00:00 UTC), `BudgetLimitError` (429, com `metadata`), `CreditLimitExceeded` (402). Modelo aposentado: 400 "Model is unavailable" ou 410 (corpo não registrado) | sdk `@v2.4.3` `core/src/session/to-session-error.ts:38-60`; legado `@v1.19.6` `lib/inference-proxy.ts` (404 vira 400) | sonda 2026-11-18 (401 `AuthError`) e 2026-11-30 (429 `FreeUsageLimitError`, `retry-after: 45933`, `server-timing: gateway;dur=0`); 400/410 só por relato de usuário |

## Como o Thinker implementa hoje

- Bases `https://opencode.ai/inference` e `.../inference/go`, quatro endpoints por provedor: `opencode` (Chat), `-responses`, `-anthropic`, `-google` (`packages/backend/src/routing/proxy/provider-endpoints.ts:195`, `:610-611`, `:621-662`).
- Headers: `User-Agent: opencode/latest/2.2.5/cli` e `x-opencode-client: cli` em todo request (`subscription-clients.ts:25-27`, `provider-endpoints.ts:715-727`); `x-opencode-session`, `x-opencode-session-id`, `x-session-affinity`, `X-Session-Id` com um id `ses_...` estável por conversa (ou agente) e `x-opencode-project` (sha1 do agente ou `global`) (`packages/backend/src/routing/proxy/provider-hooks.ts:54-66`, `:79-`). Igual ao cliente 2.4.3, exceto a versão. Anthropic envia `x-api-key` e `Authorization: Bearer` (`provider-endpoints.ts:641-647`); Google `x-goog-api-key` e caminhos `:generateContent` / `:streamGenerateContent` (`:650-659`).
- Escolha do endpoint: `ProviderClient.resolveOpencodeEndpoint` consulta `OpencodeCatalogService.resolveFormat` e cai na heurística por família (`provider-client.ts:634-635`, `:654-671`, `:1069-1076`). A heurística erra para `qwen3.5/3.6/3.8-flash` no pago (catálogo diz Messages) e qualquer fora do catálogo; os docs dizem que a tradução do Console cobre, então o impacto é baixo (não confirmado).
- Catálogo: `OpencodeCatalogService` busca `opencode.ai/inference[/go]/v1/models`, cache de 1 h, backoff de 5 min com último bom, aquecimento só com provedor cadastrado e `THINKER_CATALOG_SYNC` (`model-discovery/opencode-catalog.service.ts:45`, `:52-57`, `:331-`). O parse usa uma única chave `api` na ordem chat > responses > messages > google (`:52`, `:338`), lê `limit`, `capabilities`, preços base e multiplicadores só de horário (`:381-`).
- Modo gratuito: variante "free" do assistente com chave `public` (`packages/frontend/src/components/ProviderWizard.tsx:57`, `packages/frontend/src/services/providers.ts:613`, `subscription-clients.ts:29`). O corpo enviado é o do harness chamador.
- Fonte do catálogo: o documento models.dev v2 do OpenCode (`OPENCODE_MODELS_URL`, `opencode-catalog.service.ts:54-55`), com os catálogos `/inference[/go]/v1/models` só quando `THINKER_CATALOG_SYNC=false` ou sem resposta (`:62-65`, `:319-330`). `parseModels` filtra só `type` e protocolo conhecido, **não descarta `status: "deprecated"`**, e marca `free` por preço 0 (`:584-618`). Com chave `public` a descoberta mostra todos os `free` (`provider-model-fetcher.service.ts:2041-2043`, `:2062-2064`); sem catálogo, o fallback do models.dev filtra preço 0 igual (`model-discovery.service.ts:247-253`, `:297-303`). Resultado em 2026-11-30: 55 "gratuitos", 44 deles aposentados.
- Modelos descobertos: `opencode/<id>` com preços, cache, reasoning, imagem; Go grava preço 0 (cota) (`provider-model-fetcher.service.ts:1516-1545`).
- Custo: `costInputs` usa preço de lista do catálogo, `ignoreReportedCost` só no Go (`opencode-catalog.service.ts:224`).
- Cota esgotada: regex `freeusagelimiterror|gousagelimiterror|budgetlimiterror|creditlimitexceeded|insufficient_quota|credit_balance_exhausted` (`routing/proxy/quota-reset.ts:19-20`); `Retry-After` explícito é respeitado, sem ele a rota esfria 1 h, teto 24 h (`routing/proxy/proxy-fallback.service.ts:194-205`). O 429 `FreeUsageLimitError` de cliente não reconhecido é tratado como cota com reset. `metadata.resetsAt` do `BudgetLimitError` não é lido.
- Alias `opencode-zen` / `opencodezen` (`packages/shared/src/providers.ts:443-454`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/model-discovery/opencode-catalog.service.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/frontend/src/components/ProviderWizard.tsx`

Arquivos que citam `opencode`:

- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/routing/oauth/opencode/opencode-oauth.controller.ts`
- `packages/backend/src/routing/oauth/opencode/opencode-oauth.service.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/components/VirtualModelsHint.tsx`
- `packages/frontend/src/pages/integrations/McpServer.tsx`
- `packages/frontend/src/services/api/oauth.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/shared/src/agent-type.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O catálogo traz faixas de preço por contexto (`input/output.overrides`, `when.context.gt`) que o parse ignora; contexto longo é cobrado a preço base (`opencode-catalog.service.ts:331-`). Sugestão: modelar a faixa no `PricingEntry`. | providers | [#317](https://github.com/patrickbrandao/thinker/issues/317) | resolvida (faixa por contexto e multiplicador por data lidos do catálogo) |
| G2 | degradação | `gemini-4-argon` tem multiplicador por data (`when.date.gte 2026-12-01`, fator 2) descartado por `parseMultipliers`; custo ficará 50% abaixo do real a partir de 2026-12-01. | providers | [#319](https://github.com/patrickbrandao/thinker/issues/319) | resolvida (faixa por contexto e multiplicador por data lidos do catálogo) |
| G3 | oportunidade | O cliente oficial envia também `x-opencode-session-id`, `x-session-affinity`, `X-Session-Id`, `x-opencode-project` (e pai de subagente). Se o servidor usar afinidade para cache, enviar esses headers pode melhorar acerto de cache. (não confirmado) Exige teste real. | backend-dev | — | aberta |
| G4 | oportunidade | Docs Zen: todo modelo de texto funciona por qualquer API (tradução do Console). A heurística de família (`provider-client.ts:1069`) poderia ser dispensada ou o fallback sem catálogo cair em Chat Completions. Confirmar com chamada real. | providers | — | aberta |
| G6 | oportunidade | O 429 `BudgetLimitError` do Console traz `metadata.resetsAt` (reset do orçamento, dia 1 00:00 UTC) e `coverage` (`all` pausa o workspace; `models` só aquele modelo). `parseQuotaSignal` só casa o regex genérico, então a rota volta a ser tentada a cada 1 h (`quota-reset.ts:19-20`, `proxy-fallback.service.ts:166`). Sugestão: ler `resetsAt` (também no `ErrorInfo.metadata` do envelope Google), respeitando o teto de 24 h. | backend-dev | — | aberta |
| G7 | quebra | Modelos gratuitos só atendem pedidos reconhecidos como do próprio OpenCode. Os headers do cliente não bastam (sonda 2026-11-30: headers completos e curl sem headers dão o mesmo 429 `FreeUsageLimitError`); relato da comunidade indica reconhecimento pelo prompt de sistema e ferramentas (não confirmado). Docs e issue fixada: outros clientes e proxies não usam gratuitos. O Thinker oferece a variante "free" com chave `public` e repassa o corpo de qualquer harness (`ProviderWizard.tsx:57`, `provider-endpoints.ts:715-727`), premissa do ADR 0009 que não vale mais. Sugestão (decisão de produto, revisa o ADR 0009): limitar a chave `public` a pedidos do harness OpenCode com corpo intacto (precisa de captura) ou retirar a variante; avisar na UI; com chave `public`, tratar o 429 como "cliente recusado" e não como cota. Forjar prompt e ferramentas do OpenCode está fora de questão. | providers | [#573](https://github.com/patrickbrandao/thinker/issues/573) | resolvida (ADR 0016: chave `public` só para pedidos do app OpenCode, com a identidade do chamador; outros harnesses pulam a rota) |
| G8 | quebra | O models.dev v2 do OpenCode mantém aposentados com `status: "deprecated"` (44 dos 55 gratuitos em `opencode`, 6 de 10 no Go); o cliente oficial os descarta (`models-dev.ts:253`), o `parseModels` do Thinker não (`opencode-catalog.service.ts:584-618`). Usuário vê ~54 gratuitos e 44 falham com 400 "Model is unavailable"/410. Sugestão: pular `status === 'deprecated'` (e `tools.supported === false`) no parse; tratar 400 "Model is unavailable" e 410 do OpenCode como modelo indisponível. | providers | [#574](https://github.com/patrickbrandao/thinker/issues/574) | resolvida (v0.47.6: `parseModels` pula `status: "deprecated"`) |
| G9 | oportunidade | `OPENCODE_CLIENT_VERSION` é `2.2.5`; a última release é `2.4.3` (2026-11-29). Há gate de versão citado ("OpenCode 1.18.0 or newer is required to use the free tier"), que a 2.2.5 já passa, e a versão não mudou o resultado na sonda. Atualizar é barato e mantém o UA igual ao cliente (`subscription-clients.ts:25`). | providers | — | aberta |
| G5 | oportunidade | Capacidades por modelo no catálogo (`reasoning.effort`, `cache.explicit` com ttl/breakpoints, parâmetros não aceitos como `temperature: false`) não são usadas no roteamento e na sanitização de parâmetros. | providers | — | aberta |

## Histórico

- 2026-11-30: revisão parcial, só modelos gratuitos (usuário sem nenhum gratuito atendendo: 41 com 400, 9 com 429, 3 com 410). Lidos: cliente `v2.4.3` (headers, chave `public`, filtro de modelos), legado `v1.19.6` (`inference-proxy.ts`, `handler.ts`), docs da Console em `v2.4.3`, catálogo vivo (110 modelos, 11 gratuitos), models.dev v2 do OpenCode, issue #59387. Sondas: `big-pickle` com os headers completos do cliente 2.4.3 e sem headers, as duas 429 `FreeUsageLimitError` idênticas. Abertas G7 ([#573](https://github.com/patrickbrandao/thinker/issues/573)), G8 ([#574](https://github.com/patrickbrandao/thinker/issues/574)) e G9. `### Formato na rede` passou a cobrir Chat Completions (diferenças).
- 2026-11-18: revisão parcial, só chaves de API do Console (pedido para planejar várias chaves por harness e listas de IP). Lidos: docs da Console `v2.3.2` (api, budgets, members, workspaces, go, models, policies), backend legado `packages/console/*` em `v1.19.6`, `usage-limits.ts` e `to-session-error.ts` do cliente `v2.3.2`. Nova subseção "Chaves de API do Console". Sonda sem credencial confirmou 401 `AuthError` "Missing API key." e o header `x-opencode-log-id`. Aberta G6 (oportunidade, sem issue). Catálogo, preços e protocolos não foram revistos nesta rodada.
- 2026-11-03: primeira revisão completa. Fontes lidas: catálogos vivos (80 + 28 modelos), docs Zen, cliente `v2.2.5`, models.dev. Contrato escrito; Thinker alinhado em bases, protocolo por modelo, UA 2.2.5 e erro de cota. Abertas G1, G2 (issues #317, #319); G3-G5 como oportunidade sem issue. Uma chamada com a chave pública a um modelo gratuito confirmou o 429 `FreeUsageLimitError` e que `/zen/v1` ainda responde.
