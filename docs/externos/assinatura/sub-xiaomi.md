---
id: sub-xiaomi
categoria: assinatura
entidade: Xiaomi MiMo Token Plan
agente: sub-xiaomi
thinker_ids: [xiaomi]
revisado_em: 2026-12-09
versao_observada: docs mimo.mi.com 2026-12-09 (V2.6; Token Plan Individual e Team; API "Query Token Plan Credits" de 2026-11-03); MiMo Code v0.1.18
---

# Xiaomi MiMo Token Plan (assinatura)

Especificação mantida pelo agente `sub-xiaomi` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Assinatura em **Credits** com quatro níveis (Lite, Standard, Pro, Max), edição **Individual** (chave `tp-...`) e **Team** (chave `ttp-...`, cota por assento). A chave só vale com a base URL do plano (`token-plan-<cn|sgp|ams>.xiaomimimo.com`) e não se mistura com a chave pay-as-you-go (`sk-...`).
- Protocolos no plano: Chat Completions (`/v1`), Anthropic Messages (`/anthropic`) e Responses (`/v1/responses`, agora documentado no acesso rápido do plano). O Thinker usa só Chat Completions.
- **Novo:** `mimo-v2.6-pro-ultraspeed` entrou nos planos Pro e Max (10x os Credits do Pro); o filtro exato do Thinker o esconde (G9, [#627](https://github.com/patrickbrandao/thinker/issues/627)).
- Cotas: endpoint oficial com a chave `tp-` (`GET <base>/v1/platform/token_plan`) devolve Credits totais, usados, restantes e o fim do período em UTC; o Thinker já o consulta (G8 resolvida).
- Erro: cota esgotada vem como 429 `{"error":{"code":"429","type":"limitation","message":"quota exhausted"}}`; o Thinker já a reconhece como cota da conexão (G7 resolvida).
- Termos: uso só em ferramentas de programação; scripts e backends de aplicativo podem levar a bloqueio da chave (aviso já exibido pelo Thinker).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Plataforma MiMo (SPA; console do plano em `/#/console/plan-manage`) | <https://platform.xiaomimimo.com> | 2026-12-09 |
| Token Plan Individual (planos, Credits, termos, base URLs) | <https://mimo.mi.com/docs/en-US/tokenplan/Token%20Plan/subscription> | doc lida 2026-12-09 (sem data na página; sem mudanças) |
| Token Plan: acesso rápido (chaves `tp-`/`ttp-`, curl de Chat, Responses e Anthropic) | <https://mimo.mi.com/docs/en-US/tokenplan/Token%20Plan/quick-access> | doc lida 2026-12-07 |
| API "Query Token Plan Credits" | <https://mimo.mi.com/docs/en-US/api/asset/credits-get> (e `zh-CN`) | Update Time 2026-11-03 (relida 2026-12-09, sem mudanças) |
| API de finanças pay-as-you-go (`balance-get`, `consumption-get`, `daily-bill-get`; exigem chave `sk-`, escopo de `api-xiaomi`) | <https://mimo.mi.com/docs/en-US/api/asset/balance-get> | Update Time 2026-11-03 |
| FAQ do Token Plan: uso e cota, validade, Team | <https://mimo.mi.com/docs/en-US/quick-start/faq/token-plan/Usage&Quota> (e `Validity&Expiry`, `Team-Benefits`) | doc lida 2026-12-07 |
| Visão geral de ferramentas e guia do Claude Code | <https://mimo.mi.com/docs/en-US/tokenplan/integration/tools-overview>, `.../claudecode` | 2026-09-21 |
| Modelos e limites de taxa | <https://mimo.mi.com/docs/en-US/quick-start/summary/model>, <https://mimo.mi.com/docs/en-US/api/guidance/rate-limit> | doc lida 2026-12-09 |
| Depreciação de modelos | <https://mimo.mi.com/docs/en-US/updates/deprecate> | última entrada 2026-10-21 (conferido 2026-12-09) |
| Notas de modelos | <https://mimo.mi.com/docs/en-US/updates/model> | última entrada 2026-09-22 (V2.6; conferido 2026-12-09) |
| Referência Chat Completions e Anthropic Messages | <https://mimo.mi.com/docs/en-US/api/chat/openai-api-post>, `.../anthropic-api-post` | Update Time 2026-10-20 |
| Códigos de erro | <https://mimo.mi.com/docs/en-US/api/guidance/error-codes> | doc lida 2026-12-07 |
| Cliente oficial MiMo Code (TypeScript, MIT; derivado do OpenCode) | <https://github.com/XiaomiMiMo/MiMo-Code>; mapa: [fontes/mimo-code.md](../fontes/mimo-code.md) | v0.1.18 (`c76be68`, 2026-11-27; ainda a última em 2026-12-09) |
| Termos de serviço (`/docs/terms/user-agreement`) | <https://mimo.mi.com/docs/terms/user-agreement> | não lido |

Obs.: a documentação não tem versão; a referência é o "Update Time" de cada página, quando existe.

## Contrato

### Planos

Fonte: página de assinatura Individual, lida em 2026-12-07.

| Nível | Mensal | Cota mensal | Anual | Cota anual |
|---|---|---|---|---|
| Lite | US$ 6 / ¥39 | 4,1 bi Credits | US$ 63,36 / ¥408 | 49,2 bi |
| Standard | US$ 16 / ¥99 | 11 bi | US$ 168,96 / ¥1044 | 132 bi |
| Pro | US$ 50 / ¥329 | 38 bi | US$ 528 / ¥3468 | 456 bi |
| Max | US$ 100 / ¥659 | 82 bi | US$ 1056 / ¥6948 | 984 bi |

- Todos os níveis: `mimo-v2.6-pro`, `mimo-v2.6-flash`, `mimo-v2.5-asr`, `mimo-v2.5-tts`, `mimo-v2.5-tts-voiceclone`, `mimo-v2.5-tts-voicedesign`.
- **Pro e Max** também liberam `mimo-v2.6-pro-ultraspeed` (mudança desde 2026-11-03).
- Descontos de 12% na primeira compra mensal e no anual com renovação automática. Sem reembolso. Upgrade pagando a diferença (o valor não usado abate o preço); sem downgrade; um plano por vez.
- **Team**: mesmo preço, por assento (Standard, Pro, Max). A cota de cada assento reseta todo mês, inclusive no anual, e não acumula; esgotado um assento, só ele para. Um recurso de "pacote compartilhado" está em desenvolvimento (FAQ).
- Validade: mês ou ano de calendário em UTC a partir da compra. A chave morre com a expiração, a remoção do assento ou o cancelamento da conta.
- Contas chinesa e internacional são separadas (chaves e base URLs não intercambiáveis).

### Autenticação

- **Chave colada.** Formatos: Individual `tp-`, Team `ttp-`, pay-as-you-go `sk-`. Fonte: acesso rápido, 2026-12-07.
- Cabeçalho: `api-key: <chave>` ou `Authorization: Bearer <chave>` (as duas formas aparecem nas páginas da API).
- **Login pelo navegador do cliente oficial** (MiMo Code v0.1.18, `packages/cli/src/plugin/mimo.ts:77-85`, `:112-195`): abre `https://platform.xiaomimimo.com/authorize?pk=<x25519 pública>&redirect_uri=http://localhost:<porta>/&kn=mimocode&key_name=mimo-code-cli-key-<hex>`; a plataforma cria uma chave e devolve no parâmetro `u` um JSON cifrado (x25519 + AES-256-GCM) com `{sk, uid, url}`. O `url` indica o cluster (token plan ou API) e o cliente escolhe o provedor por ele (`provider/xiaomi-family.ts:10-13`, `:18`). Há também o modo manual (colar o código, callback `.../authorize/code/callback`). Se a chave criada para um assinante do plano é `tp-` não foi confirmado.
- Conta Xiaomi obrigatória; compra na China exige verificação de nome real.

### Endpoints

| Protocolo | Base | Caminho | Fonte |
|---|---|---|---|
| OpenAI Chat Completions | `https://token-plan-<cn\|sgp\|ams>.xiaomimimo.com/v1` | `/chat/completions` | acesso rápido, 2026-12-07 |
| OpenAI Responses | mesma base `/v1` | `/responses` (`max_output_tokens`, `reasoning.effort`) | acesso rápido, 2026-12-07 |
| Anthropic Messages | `https://token-plan-<cluster>.xiaomimimo.com/anthropic` | `/v1/messages` | acesso rápido, 2026-12-07 |
| Listagem de modelos | base `/v1` | `GET /models` | referência "List Models" |
| Saldo do plano | base `/v1` | `GET /platform/token_plan` | credits-get, 2026-11-03 |

- Clusters: China (`cn`), Singapura (`sgp`), Europa (`ams`), conforme a região da conta. A doc manda usar a base exibida na página do Token Plan.
- Sondas sem credencial em 2026-12-07: `chat/completions`, `responses`, `anthropic/v1/messages`, `models` e `platform/token_plan` responderam 401 no `sgp`; `platform/token_plan` também no `cn` e no `ams`. Um caminho inexistente responde 404, portanto as rotas existem.

### Modelos

Fonte: página de modelos e limites de taxa, lidas em 2026-12-07.

| Modelo | Contexto | Saída máx. | RPM / TPM | Observações |
|---|---|---|---|---|
| `mimo-v2.6-pro` | 1M | 128K | 100 / 10M | Multimodal, thinking, function call, saída estruturada, busca na web |
| `mimo-v2.6-flash` | 1M | 128K | 100 / 10M | Mesmas capacidades; custo menor |
| `mimo-v2.6-pro-ultraspeed` | 1M | 128K | cota reservada | Só Pro e Max no plano; "até 20x mais rápido" |
| `mimo-v2.5-asr` | 8K | 2K | 100 / 10K | Fala para texto |
| `mimo-v2.5-tts`, `-voiceclone`, `-voicedesign` | 8K | 8K | 100 / 10M | Grátis por tempo limitado |

- Aposentados: `mimo-v2.5-pro` e `mimo-v2.5` em 2026-10-21 10:00 (UTC+8); `mimo-v2-*` em 2026-06-30. Nenhuma depreciação nova até 2026-12-09.

### Parâmetros e capacidades (V2.6)

Fonte: referências Chat Completions e Anthropic (Update Time 2026-10-20).

- `thinking.type` (`enabled` | `disabled`), padrão `enabled`. No modo thinking, `temperature` e `top_p` são ignorados.
- `max_completion_tokens` (OpenAI), `max_tokens` (Anthropic), `max_output_tokens` (Responses): teto 131072.
- `tool_choice` só `auto`; outros valores são removidos pelo backend. Ferramentas: função e `web_search` (Chat Completions, com `force_search`).
- `reasoning_content` (OpenAI) ou bloco `thinking` (Anthropic) deve voltar no histórico em multi-turno com ferramentas.
- `finish_reason` / `stop_reason` incluem `content_filter` e `repetition_truncation`.

### Identificação do cliente

- Nenhuma exigência documentada (sem User-Agent, cabeçalho ou versão obrigatórios).
- O MiMo Code v0.1.18 envia `User-Agent: mimocode/<versão>` (`packages/cli/src/session/llm.ts:764`) e, para provedores da família Xiaomi, `X-Mimo-Source: mimocode-cli` (`plugin/mimo.ts:199-202`). Ferramentas de terceiros documentadas (Claude Code, OpenCode, Codex, Cline etc.) não enviam nada disso, então o backend não depende desses cabeçalhos.

### Clientes permitidos e termos

Fonte: assinatura Individual, "Package Usage", 2026-12-07.

- Cota só para **ferramentas de programação**; proibido usar a chave em scripts automatizados ou backends de aplicativos próprios. Violação pode suspender a assinatura e bloquear a chave.
- Gateway repassando tráfego de agentes de código é plausível; servir automações genéricas não é. O endpoint de saldo é documentado oficialmente, logo consultá-lo não é uso indevido.

### Cotas e uso (Credits)

| Modelo | Entrada (cache hit) | Entrada (cache miss) | Saída |
|---|---|---|---|
| `mimo-v2.6-pro` | 2,5 | 300 | 600 |
| `mimo-v2.6-flash` | 2 | 100 | 200 |
| `mimo-v2.6-pro-ultraspeed` | 25 | 3000 | 6000 |

- Coeficientes por token. ASR: 30 M Credits por hora de áudio. TTS não consome.
- Fator **0,8x** entre 00:00 e 08:00 de Pequim (16:00 a 24:00 UTC).
- Esgotada a cota do período, o serviço é suspenso: não consome bônus nem saldo da conta; segue com upgrade ou com a API pay-as-you-go.
- RPM e TPM por conta e por modelo, somando todas as chaves; há também limite de concorrência por conta (sem valor publicado).

### Erros

Fontes: códigos de erro (2026-12-07); MiMo Code v0.1.18.

| HTTP | Corpo / código | Significado | Ação no gateway |
|---|---|---|---|
| 400 | `error.code` `"421"` ou `"441"` | Moderação (421) e controle de risco (441) chegam como HTTP 400; o motivo real vem em `error.param` (`provider/error.ts:246-264` do MiMo Code) | Não repetir |
| 400 | — | Formato inválido, modelo inexistente, `reasoning_content` faltando | Não repetir |
| 401 | `{"error":{"message":"Invalid API Key","param":"Please provide valid API Key","code":"401","type":"invalid_key"}}` na inferência; `{"error":{"message":"Invalid API key.","type":"invalid_request_error","param":null,"code":"invalid_api_key"}}` em `platform/token_plan` (sondas 2026-12-07) | Chave ausente ou inválida, mistura `tp-`/`sk-`, base URL errada | Reconectar |
| 402 | — | Saldo insuficiente (pay-as-you-go) | Cooldown longo |
| 403 | — | Região sem serviço ou chave bloqueada por controle de risco | Não repetir |
| 421 | — | Moderação (segundo a doc; o cliente oficial vê 400 + code 421) | Não repetir |
| 429 | `{"error":{"code":"429","type":"limitation","message":"quota exhausted"}}` | **Cota do Token Plan esgotada** (o MiMo Code trata como terminal: `session/retry.ts:405-408`, teste em `test/session/retry.test.ts:29`) | Cooldown até `period.end_at` |
| 429 | outro corpo | Limite de taxa ou sobrecarga | Backoff curto |
| 500, 503 | — | Erro do servidor, sobrecarga | Repetível |

### Cotas, créditos e saldo

1. **Modelo de cobrança.** Pré-pago por período (mês ou ano de calendário UTC a partir da compra; Team sempre mensal por assento) com uma única cota em Credits; não há janela de 5 h, diária nem semanal, nem cota por modelo (cada modelo consome a mesma cota com coeficientes próprios, 0,8x na madrugada de Pequim). Esgotou, para até renovar ou fazer upgrade. Limites de taxa à parte: 100 RPM e 10M TPM por modelo e por conta. Planos e cotas na tabela acima.
2. **Endpoint oficial com a chave do plano** (credits-get, Update Time 2026-11-03):
   - `GET https://token-plan-<cluster>.xiaomimimo.com/v1/platform/token_plan`, com `Authorization: Bearer <tp-...>` ou `api-key`. A doc mostra só o host `cn`; a rota existe nos três clusters (sonda 401 em `cn`, `sgp` e `ams`, 404 em caminho inexistente).
   - Resposta: `{object:"token_plan", plan_code, period:{start_at, end_at}, quota:{total_credits, used_credits, remaining_credits}, auto_renew, claw_enabled}`. Datas em UTC no formato `YYYY-MM-DD HH:mm:ss` (sem fuso explícito); Credits inteiros; `total_credits` inclui créditos de compensação; `remaining_credits = max(0, total - used)`. O exemplo da doc tem `plan_code:"pro"` e período de um ano (plano anual: a cota é anual, não mensal).
   - A doc diz "pacote da edição pessoal": se uma chave Team `ttp-` é aceita e se devolve a cota do assento não está documentado (não confirmado).
   - Custo, limite de frequência e erros do endpoint não estão documentados; por ser rota de plataforma, não deve consumir Credits (não confirmado). Frequência sugerida: no máximo a cada poucos minutos, e logo após um 429.
   - Os endpoints irmãos `GET https://api.xiaomimimo.com/v1/platform/balance`, `/platform/usage/daily` e `/platform/billing/daily` exigem chave `sk-` (pay-as-you-go); são do escopo de `api-xiaomi`.
   - **Console (não documentado, sessão web):** `GET https://platform.xiaomimimo.com/api/v1/tokenPlan/usage` (`monthUsage` e `usage` com itens `used`, `limit`, `percent`) e `GET .../api/v1/tokenPlan/detail` (`planCode`, `currentPeriodEnd`, `expired`, `enableAutoRenew`). Exigem cookie da conta Xiaomi (`sid=api-platform`); chave dá 401 com `loginUrl`. Fonte: [akitaonrails/ai-usagebar#146](https://github.com/akitaonrails/ai-usagebar/issues/146) (não confirmado; o Thinker não guarda cookie, então não serve).
3. **Cabeçalhos da inferência.** Nenhum cabeçalho de cota ou limite documentado. As sondas 401 trouxeram só `x-model-request-id`, `x-mife-upstream-status` e `server: MiFE/...`; um relato diz que um 200 real de `/anthropic/v1/messages` não traz `anthropic-ratelimit-*` nem `x-ratelimit-*` (ai-usagebar#146, não confirmado). `Retry-After` no 429 não é documentado (não confirmado). O `usage` do corpo é por requisição, em tokens, não em Credits.
4. **Erros de cota.** Cota esgotada: 429 com `error.type:"limitation"` e `error.message:"quota exhausted"` (tabela acima). Rate limit: 429 com outro corpo (formato não documentado). O 429 de cota não traz o horário de reset; ele é `period.end_at` do endpoint `token_plan`. 402 só no pay-as-you-go. Avisos por SMS e e-mail em 50%, 90% e 100%.
5. **Terceiros.** OmniRoute contava tokens locais contra um teto fixo de 4,1 bi (unidade errada, sem leitura real; [OmniRoute#15753](https://github.com/diegosouzapw/OmniRoute/issues/15753)); outro pedido usava o cookie do console ([OmniRoute#14834](https://github.com/diegosouzapw/OmniRoute/issues/14834)); pedido aberto no repositório oficial por um endpoint com chave ([MiMo-Code#2495](https://github.com/XiaomiMiMo/MiMo-Code/issues/2495), de 2026-09-22, ainda aberto, anterior à doc de 2026-11-03). O próprio MiMo Code v0.1.18 não lê nem exibe a cota.
6. **Recomendação para o Thinker.**
   - Polling de `GET <base do cluster>/v1/platform/token_plan` com a chave `tp-` já guardada: Credits usados e restantes, % e `period.end_at` como reset (G8, feito). Mesmo host da inferência; não é phone-home.
   - Leitura passiva de erro: 429 `quota exhausted` como cota esgotada (G7, feito); usar `period.end_at` da última leitura como fim do cooldown.
   - Contagem local em Credits (coeficientes por modelo, 0,8x na madrugada) só como estimativa entre leituras (G6); não substitui o endpoint.
   - Riscos: endpoint novo, documentado com um único host e sem erros; chave Team não confirmada; a fórmula de `total_credits` muda com compensações.
7. **O que o Thinker faz hoje.** `xiaomiRule` (`packages/backend/src/routing/proxy/quota-reset.ts:401-407`) classifica o 429 `quota exhausted`/`limitation` como `mimo_quota_exhausted` com escopo de conexão; `mimoTokenPlanAdapter` (`packages/backend/src/quota/poll/documented-adapters.ts:197-234`) lê `/v1/platform/token_plan` no host regional da inferência e mostra uma janela `period` em Credits com `resetsAt` = `period.end_at` (datas sem fuso lidas como UTC em `quota-poll.types.ts:89-100`). Custo da assinatura continua zero.

### Formato na rede

O plano serve três protocolos base. Diferenças abaixo; o resto segue as seções canônicas ([Chat Completions](../api/api-openai.md#post-v1chatcompletions-openai-chat-completions), [Responses](../api/api-openai.md#post-v1responses-openai-responses), [Anthropic Messages](../api/api-anthropic.md#post-v1messages-anthropic-messages)). Nenhuma captura do Token Plan existe ainda.

#### `POST /v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Extras: `thinking:{type:"enabled"\|"disabled"}` (padrão enabled), `max_completion_tokens` até 131072; mensagem `developer` aceita; ferramenta `{type:"web_search", force_search?}` além de `function` | doc https://mimo.mi.com/docs/en-US/api/chat/openai-api-post (2026-12-07) | não verificado em produção |
| Resposta | `message.reasoning_content` ao lado de `content`/`tool_calls`; `message.annotations` com URLs da busca; `finish_reason` também `repetition_truncation` e `content_filter` | idem | não verificado em produção |
| Uso | `prompt_tokens_details.cached_tokens` (também `audio_tokens`, `image_tokens`), `completion_tokens_details.reasoning_tokens`; sem campo de Credits | idem | não verificado em produção |
| Stream | Sem diferenças documentadas além do delta `reasoning_content`; aceitação de `stream_options.include_usage` não confirmada | idem | não verificado em produção |
| Ferramentas | `tool_choice` só `auto` (outros valores descartados); só `function` (e `web_search`); paralelas sem documentação própria | idem | não verificado em produção |
| Raciocínio | `reasoning_content` deve voltar no histórico em multi-turno com ferramentas, senão 400 | idem; erros | não verificado em produção |
| Erro | `{error:{message, param, code:"<status como string>", type}}`; 401 `type:"invalid_key"`; moderação/risco como 400 com `code` `"421"`/`"441"`; cota esgotada 429 `type:"limitation"`, `message:"quota exhausted"`; cabeçalho `x-model-request-id`, sem `retry-after` visto | sdk XiaomiMiMo/MiMo-Code@v0.1.18 `packages/cli/src/session/retry.ts`, `provider/error.ts` | sonda 2026-12-07 (401 sem chave em `token-plan-sgp`: corpo acima, `x-model-request-id`, `x-mife-upstream-status: 401`) |

#### `POST /anthropic/v1/messages` (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `thinking.type` padrão enabled; `max_tokens` até 131072; `tools` tipo `custom` | doc https://mimo.mi.com/docs/en-US/api/chat/anthropic-api-post (2026-12-07) | não verificado em produção |
| Resposta | `stop_reason` também `content_filter` e `repetition_truncation` | idem | não verificado em produção |
| Uso | `input_tokens`, `output_tokens`, `cache_read_input_tokens` (pode ser null); sem `cache_creation_input_tokens` | idem | não verificado em produção |
| Stream | O MiMo Code corta a leitura em `message_stop` porque o stream pode não fechar logo depois (`plugin/mimo.ts:206-240`); remove `anthropic-beta` ao usar base própria | sdk XiaomiMiMo/MiMo-Code@v0.1.18 `packages/cli/src/plugin/mimo.ts` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas além de `tool_choice` só `auto` | doc idem | não verificado em produção |
| Raciocínio | Bloco `thinking` deve voltar integralmente no histórico | doc idem | não verificado em produção |
| Erro | O 401 sem chave vem no formato **OpenAI** (`{error:{message, param, code:"401", type:"invalid_key"}}`), não `{type:"error", error:{type, message}}` | — | sonda 2026-12-07 (401 sem chave em `token-plan-sgp/anthropic/v1/messages`) |

#### `POST /v1/responses` (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model`, `input`, `max_output_tokens`, `stream`, `reasoning.effort` nos exemplos; demais campos não documentados para o plano | doc acesso rápido (2026-12-07) | sonda 2026-12-07 (401 sem chave, mesmo corpo da Chat Completions) |
| Resposta, Uso, Stream, Ferramentas, Raciocínio | Pendente: não pesquisado nesta revisão | — | não verificado em produção |

#### `GET /v1/platform/token_plan` (sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, sem corpo nem parâmetros; `Authorization: Bearer <tp-...>` ou `api-key` | doc https://mimo.mi.com/docs/en-US/api/asset/credits-get (2026-11-03) | não verificado em produção |
| Resposta | `{object:"token_plan", plan_code, period:{start_at, end_at}, quota:{total_credits, used_credits, remaining_credits}, auto_renew, claw_enabled}`; datas UTC `YYYY-MM-DD HH:mm:ss` | idem | não verificado em produção |
| Erro | 401 sem chave: `{error:{message:"Invalid API key.", type:"invalid_request_error", param:null, code:"invalid_api_key"}}`, `content-type: application/json;charset=UTF-8`, cabeçalho `_trace_id_` | — | sonda 2026-12-07 (cn, sgp, ams) |

## Como o Thinker implementa hoje

Conferido em `main` (`ee8669e6`) em 2026-12-09.

- **Autenticação:** chave colada (`subscriptionAuthMode: 'token'`, `subscriptionTokenPrefix: 'tp-'`) em `packages/shared/src/subscription/configs.ts:145-157`; o dashboard aceita também `ttp-` e exige no mínimo 10 caracteres (`packages/frontend/src/services/provider-utils.ts:44`, `:47-49`, `:54`).
- **Envio:** `Authorization: Bearer <chave>` (`packages/backend/src/routing/proxy/provider-endpoints.ts:128`), formato OpenAI, caminho Chat Completions, `stream_options` de uso (`:126`); entrada `xiaomi-subscription` em `:546-552`, base padrão `cn` (`:233`). Nunca usa `/anthropic` nem `/responses` do plano.
- **Base URL por região:** `packages/backend/src/routing/xiaomi-region.ts:3-8` (`cn`, `sgp`, `ams`, padrão `cn` em `:11`); aplicada como endpoint em `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts:197-202` e na descoberta em `packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1783-1784`, `:1821-1824`; validação em `packages/backend/src/routing/subscription-region.ts:18-22`; seletor no dashboard em `packages/frontend/src/services/providers.ts:475-477`.
- **Prefixos de modelo** `xiaomi/`, `mimo/`, `xiaomi-mimo/` removidos (`forward-endpoint-resolver.ts:40`, `:124-126`).
- **Descoberta:** `GET <base>/v1/models` (`provider-model-fetcher.service.ts:88`, `:1611-1614`), só ids `mimo-v*` (`:435`), descarta `asr`/`tts` (`:528-529`); contexto de 1M para os V2.6, incluindo ultraspeed (`:422-430`).
- **Lista curada:** `knownModels: ['mimo-v2.6-pro', 'mimo-v2.6-flash']`, match exato (`configs.ts:151-152`), contexto 1048576; subtítulo "MiMo V2.6 Pro, V2.6 Flash" (`packages/frontend/src/services/providers.ts:465`). O ultraspeed fica de fora (G9).
- **Termos:** aviso fixo no modal de conexão (`providers.ts:460-462`, texto em `packages/frontend/src/i18n/locales/pt-BR/providerSetup.ts:396`); decisões vetadas para a assinatura (`packages/shared/src/decision-capabilities.ts:575-581`).
- **Raciocínio:** família `mimo` tratada como modelo com `reasoning_content` (`packages/backend/src/routing/proxy/reasoning-format.ts:61`).
- **Cota:** 429 `quota exhausted` ou `type:"limitation"` vira sinal `mimo_quota_exhausted`, escopo conexão (`packages/backend/src/routing/proxy/quota-reset.ts:401-407`, registrado em `:715`). Polling de `GET <origem da inferência>/v1/platform/token_plan` com Bearer (`packages/backend/src/quota/poll/documented-adapters.ts:197-234`, intervalo mínimo 1 min, `authoritative`), janela `Plan credits` em `credits` com `resetsAt` de `period.end_at` e `plan` de `plan_code`; painel de cota na página da conexão. Chaves Team `ttp-` passam pelo mesmo adaptador (aceitação pelo endpoint não confirmada).
- **Links:** `https://platform.xiaomimimo.com/token-plan` e `/console/api-keys` (`packages/frontend/src/services/provider-api-key-urls.ts:30`, `:54`).
- **Preço:** custo da assinatura tratado como zero; sem contabilidade em Credits.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/shared/src/providers.ts` (provedor pay-as-you-go `xiaomi`, linha 331)
- `packages/shared/src/provider-inference.ts` (linha 22, prefixo `mimo-v`)
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts` (linha 22)
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/subscription-region.ts`
- `packages/backend/src/routing/xiaomi-region.ts`
- `packages/backend/src/routing/provider.controller.ts` (linha 199)
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-utils.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/i18n/locales/*/providerSetup.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/backend/src/quota/poll/documented-adapters.ts` (`mimoTokenPlanAdapter`; [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md): sob demanda, periódico e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga)
- `packages/backend/src/quota/poll/quota-poll.types.ts` (`instantOf`, datas UTC sem fuso)


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | `knownModels` listava só modelos aposentados. | providers | [#361](https://github.com/patrickbrandao/thinker/issues/361) | resolvida (knownModels mimo-v2.6-pro/flash) |
| G2 | degradação | Contexto dos V2.6 não mapeado. | providers | [#362](https://github.com/patrickbrandao/thinker/issues/362) | resolvida (contexto 1M dos V2.6) |
| G3 | degradação | Chaves Team `ttp-` recusadas pelo dashboard. | frontend-dev | [#363](https://github.com/patrickbrandao/thinker/issues/363) | resolvida (prefixo ttp- aceito) |
| G4 | degradação | Sem aviso dos termos (uso só em ferramentas de programação). | frontend-dev | [#364](https://github.com/patrickbrandao/thinker/issues/364) | resolvida (aviso de termos fixo no modal de conexão e na doc) |
| G5 | oportunidade | O plano serve Anthropic Messages (`/anthropic/v1/messages`) e Responses (`/v1/responses`, agora documentado no acesso rápido e com rota confirmada por sonda); o Thinker só usa Chat Completions. Messages preservaria `thinking` e `cache_read_input_tokens` nativos para clientes Anthropic. Atenção: o erro do `/anthropic` vem no formato OpenAI. | providers | — | aberta |
| G6 | oportunidade | Uso em Credits (coeficientes por modelo, 0,8x na madrugada de Pequim) não é estimado; útil só como estimativa entre leituras de G8. | backend-dev | — | aberta |
| G7 | degradação | 429 de cota esgotada (`{"error":{"code":"429","type":"limitation","message":"quota exhausted"}}`, MiMo Code v0.1.18 `session/retry.ts:405-408`) não é reconhecido por `parseQuotaSignal` (`quota-reset.ts:23-24`, `:117`); a rota recebe cooldown de rate limit de 15 s (`proxy-fallback.service.ts:205`, `:1062-1080`) e é tentada de novo por dias. Ajuste: sinal por `type:"limitation"` + `quota exhausted`. | backend-dev | [#625](https://github.com/patrickbrandao/thinker/issues/625) | resolvida em e6e5667a (#668) |
| G8 | oportunidade | Endpoint oficial `GET <base>/v1/platform/token_plan` com a chave `tp-` devolve Credits totais, usados, restantes e `period.end_at`. O Thinker não lê; poderia mostrar saldo e % do plano e usar `period.end_at` como fim do cooldown de G7. | backend-dev, frontend-dev | — | resolvida em 8f032632 (#670) |
| G9 | degradação | `mimo-v2.6-pro-ultraspeed` agora faz parte de Pro e Max, mas `knownModels` com match exato (`configs.ts:151-152`) o esconde; subtítulo em `providers.ts:465`. | providers | [#627](https://github.com/patrickbrandao/thinker/issues/627) | aberta |
| G10 | oportunidade | Login pelo navegador como o do MiMo Code (`platform.xiaomimimo.com/authorize` com troca x25519, devolve chave e cluster) evitaria colar chave e escolher região. Cliente `kn=mimocode`: usar por um gateway pode não ser aceito (não confirmado). | providers | — | aberta |

## Histórico

- 2026-12-09: revisão periódica. Fontes sem mudanças desde 2026-12-07 (planos, coeficientes, modelos, depreciação, `credits-get`, MiMo Code v0.1.18 segue a última). No código: G7 resolvida (`xiaomiRule`, e6e5667a) e G8 resolvida (`mimoTokenPlanAdapter`, 8f032632); G9 (#627) continua aberta.
- 2026-12-07: revisão completa com foco em cotas. Novos: endpoint oficial `GET /v1/platform/token_plan` (doc 2026-11-03; sondas nos três clusters), corpo do 429 `quota exhausted` (MiMo Code v0.1.18), `mimo-v2.6-pro-ultraspeed` nos planos Pro e Max com coeficientes 25/3000/6000, Responses API documentada no plano, erros 421/441 como HTTP 400, erro do `/anthropic` em formato OpenAI. Cliente oficial MiMo Code adicionado às fontes, com mapa em `docs/externos/fontes/mimo-code.md`. `### Formato na rede` preenchido (doc+sonda). Novas lacunas G7 (#625), G8, G9 (#627), G10.
- 2026-11-03: primeira revisão completa. Documentação lida em `mimo.mi.com` (planos Individual e Team, FAQ, modelos, depreciação, referências OpenAI e Anthropic, erros). Descobertas: aposentadoria de V2.5 em 2026-10-21 e modelos V2.6 (G1, G2), chave Team `ttp-` (G3), cláusula de uso apenas em ferramentas de programação (G4).
