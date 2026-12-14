---
id: sub-moonshot
categoria: assinatura
entidade: Kimi Coding Plan
agente: sub-moonshot
thinker_ids: [moonshot]
revisado_em: 2026-12-09
versao_observada: kimi-code 2.9.1 (estável; main @ da26a29), docs Kimi Code 2026-12-09
---

# Kimi Coding Plan (assinatura)

Especificação mantida pelo agente `sub-moonshot` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Cliente oficial: **Kimi Code CLI** (`MoonshotAI/kimi-code`, TypeScript), estável `@moonshot-ai/kimi-code@2.9.1` (2026-12-07). O `kimi-cli` Python está arquivado desde 2026-09-22 (v1.52.0). Mapa do código: [fontes/kimi-cli.md](../fontes/kimi-cli.md).
- O Thinker usa a chave de API do Kimi Code Console (colada) contra `https://api.kimi.com/coding/v1/messages` (Anthropic). A doc lista Claude Code, OpenCode, Codex e Hermes Agent como ferramentas de terceiros com chave.
- **`k3` e `k3-256k` saem do plano em 2026-12-18 20:00 UTC+8 (12:00 UTC)**; a doc manda migrar para `k3.1-pro` (G7, #715).
- Cota: janela de 5 h (todos), semanal de 7 dias (só planos legados), total mensal compartilhado com o app Kimi, e "Extra Usage" pré-pago em RMB como reserva. `GET /coding/v1/usages` devolve `used_ratio` e `reset_time` por janela e o saldo extra.
- Esgotar a cota responde **429** (`exceeded_current_quota_error`); o Thinker reconhece o `type`/`code` e esfria a conexão (G5 resolvida) e lê `GET /coding/v1/usages` (G3 resolvida).
- Identificação: nenhuma fonte oficial exige cabeçalho de cliente na superfície Anthropic; relatos da comunidade indicam filtro de User-Agent no gateway `/coding` (UA `Anthropic*` bloqueado em `/messages`, lista de permissão em `/chat/completions`). O Thinker não envia UA próprio (padrão do `fetch` do Node), o que não cai nesses filtros (não confirmado ao vivo).
- Diretrizes da comunidade: uso interativo pessoal, não alterar a identidade do cliente (User-Agent), e compartilhar a conta por **proxy reverso** é violação. Um gateway pessoal de um único usuário não é compartilhamento, mas o risco existe (G4).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Kimi Code console | <https://www.kimi.com/code/console> | não aberto (exige login); a doc diz que mostra cota restante, status de rate limit e saldo Extra Usage |
| Docs Kimi Code: modelos | <https://www.kimi.com/code/docs/en/kimi-code/models> | 2026-12-09 (aviso de retirada de `k3`/`k3-256k`) |
| Docs Kimi Code: referência de erros | <https://www.kimi.com/code/docs/en/kimi-code/error-reference.html> | 2026-12-09 |
| Docs Kimi Code: planos e benefícios | <https://www.kimi.com/code/docs/en/kimi-code/membership.html> | 2026-12-07 |
| Docs Kimi Code: diretrizes da comunidade | <https://www.kimi.com/code/docs/en/kimi-code/community-guidelines.html> | 2026-12-07 |
| Docs Kimi Code: Claude Code (terceiros) | <https://www.kimi.com/code/docs/en/third-party-tools/claude-code.html> | 2026-12-07 |
| Kimi Code CLI (cliente oficial) | <https://github.com/MoonshotAI/kimi-code> | `@moonshot-ai/kimi-code@2.9.1` (estável), commit 7216a4c; `main` @ da26a29 (2026-12-09) e canary `2.10.0-canary.20261209020254` sem mudança em `packages/oauth/src/{identity,managed-usage,managed-kimi-code,region,constants}.ts` nem em `provider/kimi/`; mapa em [fontes/kimi-cli.md](../fontes/kimi-cli.md) |
| Kimi CLI (arquivado) | <https://github.com/MoonshotAI/kimi-cli> | v1.52.0 (2026-09-22), só referência histórica |
| gsd-2 issue #4640 (terceiro) | <https://github.com/gsd-build/gsd-2/issues/4640> | 2026-04-21, fechada; pista sobre filtro de UA `Anthropic*` em `/coding/v1/messages` |
| kodus-ai issue #1257 (terceiro) | <https://github.com/kodustech/kodus-ai/issues/1257> | 2026-06-03, fechada; pista sobre lista de permissão de UA em `/coding/v1/chat/completions` |
| CodexBar (terceiro, lê cota do Kimi) | <https://github.com/steipete/CodexBar> (`docs/kimi.md`, `Sources/CodexBarCore/Providers/Kimi/`) | `main` @ fb5adb1 (2026-12-07); pista, não fonte primária |

A página `third-party-tools/other-coding-agents.html` citada em buscas responde 404 (reconferido 2026-12-09). A página de ajuda `https://www.kimi.com/en/help/kimi-code/third-party-agents` responde 200, mas o conteúdo é renderizado no cliente e não foi lido.

## Contrato

### Planos

Fonte: docs `membership.html` (2026-12-07) e `models` (2026-12-09). Preços não constam na doc (remete a <https://www.kimi.ai/code/#pricing>).

- Planos novos: Go (sem cota de código), Plus, Pro. Legados: Andante, Moderato, Allegretto (e acima). Kimi Code exige Plus+ ou Andante+.
- Acesso por modelo (novo / legado):

| Model id | Nome | Contexto | Thinking / esforço | Planos |
|---|---|---|---|---|
| `k3.1-pro` | K3.1 Pro | 256K; 1M em Pro+ / Allegretto+ | sempre ligado; low/high/max, padrão high | Plus+ / Moderato+ |
| `k3.1-pro-highspeed` | K3.1 Pro Highspeed | até 1M | igual ao K3.1 Pro | Pro+ / Allegretto+ (~2x cota) |
| `k3` | K3 (**retirado em 2026-12-18 12:00 UTC**) | 256K; 1M em Pro+ / Allegretto+ | low/high/max, padrão high | Plus+ / Moderato+ |
| `k3-256k` | K3 (256K) (**retirado em 2026-12-18 12:00 UTC**) | 256K | low/high/max, padrão high | Plus+ / Moderato+ (só imagem) |
| `kimi-for-coding` | K2.8 Preview | até 1M | low/high/max, padrão max | Plus+ / Andante+ |
| `kimi-for-coding-highspeed` | K2.7 Code Highspeed | 256K | sempre ligado, sem ajuste | Pro+ / Allegretto+ (~3x cota) |

- Retirada: a doc de modelos (2026-12-09) avisa que `k3` e `k3-256k` deixam o Kimi Code Plan em 2026-12-18 às 20:00 (UTC+8) e recomenda migrar sessões e configuração para `k3.1-pro`. O que o servidor responde depois (400 "Your model id does not exist" ou queda para outro modelo) não está documentado (não confirmado).
- `k3` com 1M consome ~2x a cota de `k3-256k`. Id errado cai em K2.8 Preview sem thinking.
- O guia do Claude Code usa também o alias `k3.1-pro[1m]` para pedir 1M (doc `claude-code.html`).

### Autenticação

- Chave de API do Console (o que o Thinker usa, `subscriptionAuthMode: 'token'`). Todas as chaves e dispositivos da conta compartilham a mesma cota (doc `membership.html`).
- Cliente oficial: OAuth device flow em `https://auth.kimi.com` (overseas `https://auth.kimi.ai`): `POST /api/oauth/device_authorization`, `POST /api/oauth/token` (device_code, depois `refresh_token`). `client_id` `17e5f671-d194-4dfb-9706-5516cb48c098`. Refresh preventivo a 50% da vida do token (mínimo 300 s); o refresh token é rotacionado. Fonte: `kimi-code@2.9.1` `packages/oauth/src/constants.ts:3,16`, `oauth.ts:100-291`, `oauth-manager.ts:30-38`. O Thinker não implementa.
- Chave vai como `Authorization: Bearer` (OpenAI e endpoints auxiliares) ou `x-api-key` (Anthropic).

### Endpoints

Fonte: docs `models`, 2026-12-07; `kimi-code@2.9.1` `packages/oauth/src/managed-usage.ts:8-23`, `region.ts:29-45`.

| Protocolo | China (.com) | Overseas (.ai) |
|---|---|---|
| OpenAI (Chat Completions / Responses) | `https://api.kimi.com/coding/v1` | `https://api.kimi.ai/coding/v1` |
| Anthropic Messages | `https://api.kimi.com/coding/` (`/v1/messages`) | `https://api.kimi.ai/coding/` |

- Auxiliares (mesma base, `Authorization: Bearer`): `GET /models`, `GET /usages`, `GET /me`, `GET /workspaces` (`managed-kimi-code.ts:506`, `managed-usage.ts:21`, `managed-userinfo.ts:8`, `managed-workspaces.ts:9`).
- `/models` devolve `{ data: [{ id, display_name, limit.context, modalities.input, reasoning{type: only|both|none, effort{valid, default}}, tools.dynamic_load, supports_tool_use, protocol: anthropic|response }] }` (`managed-kimi-code.ts:400-475`).
- A doc recomenda o formato nativo (Responses / Chat / Messages) para K3.1 Pro; tradução por proxy pode mudar o comportamento. Trocar de modelo ou esforço invalida o cache de contexto.

### Identificação do cliente

- Kimi Code CLI envia `User-Agent: kimi-code-cli/<versão>` e `X-Msh-Platform: kimi_code_cli`, `X-Msh-Version`, `X-Msh-Device-Name`, `X-Msh-Device-Model`, `X-Msh-Os-Version`, `X-Msh-Device-Id` (UUID em `~/.kimi-code/device_id`). Extensão VS Code usa produto `kimi-code-vscode`. `KIMI_CODE_CUSTOM_HEADERS` acrescenta cabeçalhos. Fonte: `packages/oauth/src/identity.ts:56-118`, `apps/kimi-code/src/constant/app.ts:9-10`.
- Nenhuma fonte primária exige esses cabeçalhos para chaves de API em ferramentas de terceiros; a doc de modelos (2026-12-09) só pede chave, base URL e model id. A sonda sem credencial de 2026-12-07 com UA do curl recebeu 401 de autenticação, não de cliente rejeitado.
- Filtro de User-Agent no gateway `/coding` (não confirmado; relatos de terceiros com chave real):
  - `POST /coding/v1/messages`: UA que começa com `Anthropic` (o padrão `Anthropic/JS <versão>` do `@anthropic-ai/sdk`) recebe **429** `rate_limit_error` "The engine is currently overloaded" falso, independente da cota; `curl/*`, `opencode/*`, `kimi-cli/*` e UAs genéricos passam (gsd-2 #4640, 2026-04-21). Kodus (#1257, 2026-06-03) confirma `/messages` sem lista de permissão.
  - `POST /coding/v1/chat/completions`: lista de permissão de agentes; UA genérico (openai-node, LangChain, curl) recebe **403** `access_terminated_error` ("only available for Coding Agents such as Kimi CLI, Claude Code, Roo Code, Kilo Code..."). `GET /coding/v1/models` não é filtrado (kodus #1257).
  - Imitar o UA de um agente da lista viola as diretrizes ("não alterar a identidade do cliente"). Não imitar.
- Consequência para o Thinker: ficar na superfície Anthropic e nunca enviar UA `Anthropic*`. Hoje ele não define UA (padrão do `fetch` do Node), compatível com os relatos.

### Clientes permitidos e termos

Fonte: `community-guidelines.html`, 2026-12-07.

- Assinatura para **uso interativo**; scripts em lote e pipelines não interativos excedem o uso normal.
- Não falsificar nem alterar a identidade do cliente.
- Compartilhar conta ou API por **proxy reverso** é violação; proxy de saída ou VPN é permitido. Revender como serviço é proibido.
- Vários dispositivos e ferramentas são permitidos, sem alterar a identidade do cliente.
- Sanções graduais, por exemplo limitar a concorrência (erro "You've reached your concurrent request limit").

### Cotas, créditos e saldo

**Modelo de cobrança** (doc `membership.html`, 2026-12-07):

- Assinatura mensal com janelas: **5 h** rolante (todos os planos; reseta ao fim da janela); **7 dias** a partir da data da assinatura (só planos legados; removida para membros novos); **total mensal** compartilhado com o resto da assinatura Kimi (web/app); ao esgotar, a cota de código congela até o próximo ciclo. A unidade (requisições ou tokens) não é publicada; a API expõe só proporção usada.
- **Extra Usage**: carteira pré-paga em RMB, cobrada por uso (entrada, saída, cache, preços próximos aos da Open Platform), usada só depois da cota da assinatura; limite mensal opcional; recarga mínima ¥25, saldo máximo ¥10.000; compartilhada com o Kimi web. Sem limites RPM/TPM publicados; existe limite de concorrência por conta (gestão de risco).

**Endpoint de consulta** (não documentado na doc pública; usado pelo cliente oficial):

- `GET {base}/usages` com `base` = `https://api.kimi.com/coding/v1` (ou `.ai`), `Authorization: Bearer <token>`, `Accept: application/json`. Fonte: `kimi-code@2.9.1` `packages/oauth/src/managed-usage.ts:21-23,220-231`, `managed-fetch.ts:17-65` (timeout 8 s). O CLI oficial só chama com o token OAuth do provedor `managed:kimi-code` (`toolkit.ts:458-473`, `apps/kimi-code/src/tui/constant/kimi-tui.ts:31-35`), mandando também UA e `X-Msh-*`.
- Com **chave de API do Console**: o CodexBar chama o mesmo endpoint com a chave e o recomenda como método principal (`docs/kimi.md`, `KimiUsageFetcher.swift:30-60`) (não confirmado na fonte oficial).
- Resposta atual (campos lidos em `managed-usage.ts:109-186`):
  - `usages.limit_5h`, `usages.limit_7d`, `usages.limit_month_total`, `usages.limit_month_code`: `{ used_ratio: number 0..1 (pode vir string), reset_time?: string }`. `limit_month_code` é a parte de código dentro do total mensal. `reset_time` é string de data (o CLI calcula "reseta em"); fuso não documentado (não confirmado).
  - `boosterWallet`: `{ balance: { type: "BOOSTER", amount, amountLeft }, monthlyChargeLimitEnabled, monthlyChargeLimit: { priceInCents, currency }, monthlyUsed: { priceInCents, currency } }`. `amount`/`amountLeft` em ponto fixo: centavos × 1.000.000. Moeda padrão `USD` se ausente (na prática RMB, segundo a doc).
  - Formato antigo (kimi-cli ≤ 1.52.0 e ainda aceito pelo CodexBar): `usage{limit, used|remaining, resetTime}`, `limits[{ window{duration, timeUnit: TIME_UNIT_MINUTE|HOUR|DAY}, detail{limit, used, remaining, resetTime} }]`, `user.membership.level` (`LEVEL_TRIAL`, `LEVEL_BASIC`, `LEVEL_INTERMEDIATE`, `LEVEL_ADVANCED`). Números podem vir como string.
- Erros do endpoint: 401 "Authorization failed", 404 "Usage endpoint not available" (`managed-fetch.ts:40-45`, `managed-usage.ts:227`).
- Custo e frequência: chamada de leitura, não consome inferência (inferido; nada indica cobrança). O CLI só consulta sob demanda (`/usage`); o CodexBar faz polling periódico. Sugestão: no máximo a cada 5 min e depois de um 429 de cota.
- Endpoints web (cookie `kimi-auth` de sessão do navegador, não usável pelo Thinker): `POST https://www.kimi.com/apiv2/kimi.gateway.billing.v1.BillingService/GetUsages` (`{"scope":["FEATURE_CODING"]}`) e `.../membership.v2.MembershipService/GetSubscription[Stats]` (CodexBar `KimiUsageFetcher.swift:147,233,328`) (não confirmado).

**Cabeçalhos de resposta da inferência:** nenhum cabeçalho de cota (`x-ratelimit-*` ou similar) é lido pelo cliente oficial nem citado na doc. O cliente lê só `retry-after` (`packages/core/src/llm/protocol/kit/http.ts:30`) e `x-trace-id` (request id). A sonda sem credencial de 2026-12-07 não trouxe cabeçalhos de cota (401 só com `x-trace-id`, `x-internal-adhoc-canary`, Cloudflare). Se 200 traz algo: não verificado.

**Erros de cota** (doc `error-reference.html` 2026-12-07; `kimi-code@2.9.1` `packages/core/src/llm/builtin/provider/kimi/errors.ts:4-56`, `anthropic/decode.ts:260-273`):

| Situação | HTTP | Sinal | Retentar? |
|---|---|---|---|
| Janela de 5 h esgotada | 429 | `exceeded_current_quota_error`; "You've reached your 5-hour usage limit" | não, até o fim da janela |
| Semanal (legado) esgotada | 429 | idem; "You've reached your weekly (7-day) usage limit" | não |
| Mensal esgotada | 429 | idem; "You've reached your monthly usage limit for this billing cycle" | não, até o próximo ciclo |
| Saldo Extra Usage insuficiente / limite da org | 429 | "Your credit balance is insufficient", "Your organization's Extra Usage balance has run out", "...Extra Usage limit set for your account..." | não |
| Rate limit comum | 429 | `rate_limit_reached_error`; "We're receiving too many requests" | sim, com `Retry-After` ou backoff |
| UA `Anthropic*` filtrado (não confirmado) | 429 | `rate_limit_error`, "The engine is currently overloaded", com chave e cota válidas | não; trocar o UA (gsd-2 #4640) |
| Concorrência (risco) | 429 | "You've reached your concurrent request limit" | sim, reduzindo paralelismo |
| Sobrecarga | 429 | `engine_overloaded_error`; "The engine is currently overloaded" | sim |
| Plano sem o modelo / sem 1M | 403 | "Your current subscription does not have access to <modelo>", "...supports only <modelo> up to 256K context" | não |
| Assinatura não verificada | 403 | "unable to verify your membership benefits" | não |
| Cliente fora da lista em `/chat/completions` (não confirmado) | 403 | `access_terminated_error`, "only available for Coding Agents..." | não; usar `/messages` (kodus #1257) |

- Não há 402. O corpo de cota não traz horário de reset; o `type`/`code` exato no corpo e a presença de `Retry-After` só foram vistos no código do cliente, não ao vivo. Para obter o reset: `reset_time` de `/usages`.

**Terceiros:** CodexBar (`steipete/CodexBar` @ fb5adb1) lê `/coding/v1/usages` com chave de API, token do CLI ou cookie web, e soma os pools `limit_*` e o formato antigo. Pista para o uso por chave (não confirmado).

**Recomendação para o Thinker:**

1. Feito: reconhecer o 429 de cota (G5, #636).
2. Feito (G3, #671): monitorar por polling de `GET https://api.kimi.com/coding/v1/usages` com a mesma chave colada: mostrar % usado e `reset_time` de 5 h, semanal e mensal, e o saldo Extra Usage. Usar `reset_time` como fim do cooldown após 429 de cota. Tolerar os dois formatos e campos ausentes. Riscos: endpoint não documentado e já mudou de formato uma vez; uso por chave de API não confirmado em fonte oficial; polling frequente pode chamar atenção do controle de risco (manter intervalo longo).
3. Não usar endpoints web com cookie (credencial que o Thinker não guarda; mais frágil).

**O que o Thinker já faz:** `moonshotRule` (`packages/backend/src/routing/proxy/quota-reset.ts:372-377`) reconhece `type`/`code` `exceeded_current_quota_error` e esfria a conexão (1 h padrão). `kimiCodingAdapter` (`packages/backend/src/quota/poll/client-adapters.ts:673-760`) lê `GET {origem}/coding/v1/usages` com `Authorization: Bearer`, sem identidade de cliente, intervalo mínimo 5 min, aceitando os dois formatos e o `boosterWallet`.

### Erros

- Tabela de erros de cota acima. Demais (doc `error-reference.html`, 2026-12-09): 400 id de modelo inexistente ("Your model id does not exist, recognized as ..."), contexto acima do limite ("exceeded model token limit"), corpo acima de 2 MB, "thinking is enabled but reasoning_content is missing", "K3.1 Pro does not support disabled thinking mode", nome de ferramenta duplicado; 401 "Invalid Authentication" (muitas vezes chave da Open Platform na base do Kimi Code), "The API Key appears to be invalid or may have expired" e "The account associated with these credentials was not found or is no longer active"; 404 "method not found"; 500/502 transitórios.
- O CLI oficial trata 401/402/403 em `/models` como erro de auth/plano (`managed-kimi-code.ts:524`).

### Formato na rede

#### POST /coding/v1/messages (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Mesmos campos. O cliente oficial chama a variante beta (`?beta=true`) com `anthropic-beta: context-management-2025-06-27`, e `thinking: {type:"enabled"}` ou `{type:"adaptive", display:"summarized"}` com `output_config: {effort}`; `{type:"disabled"}` dá 400 em K3.1 Pro. Esforço: `max`/`high`/`low` (`ultra`, `xhigh` → `max`; `medium` → `high`; `minimum`, `light` → `low`); valor desconhecido dá 400. | sdk MoonshotAI/kimi-code@2.9.1 `packages/core/src/llm/builtin/provider/kimi/protocol.ts:178-192`, `.../anthropic/lower.ts:330-380`; doc models (2026-12-07) | não verificado em produção |
| Resposta | Sem diferenças conhecidas. | sdk kimi-code@2.9.1 (usa o decoder Anthropic padrão) | não verificado em produção |
| Uso | Sem diferenças conhecidas. | sdk kimi-code@2.9.1 | não verificado em produção |
| Stream | Sem diferenças conhecidas. | sdk kimi-code@2.9.1 | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas. Nome de ferramenta duplicado em `tools` dá 400. | doc error-reference (2026-12-07) | não verificado em produção |
| Raciocínio | Blocos `thinking` padrão; o cliente reenvia os blocos quando `keep` está ligado (variante beta). | sdk kimi-code@2.9.1 `.../anthropic/lower.ts:370-380` | não verificado em produção |
| Erro | Corpo `{error:{message, type}}` **sem** o `type:"error"` de topo; 401 `type: "invalid_authentication_error"`, `message: "Invalid Authentication"`. Request id em `x-trace-id` (não `request-id`). Cota: 429 com `type`/`code` `exceeded_current_quota_error`; rate limit `rate_limit_reached_error`; sobrecarga `engine_overloaded_error`. O 429 do filtro de UA `Anthropic*` veio como `{error:{type:"rate_limit_error", message}, type:"error"}`, com `type` de topo (não confirmado, gsd-2 #4640). | doc error-reference (2026-12-07); sdk kimi-code@2.9.1 `.../kimi/errors.ts`, `.../anthropic/decode.ts:243-273` | sonda 2026-12-07: POST sem credencial, corpo `{model:"k3", max_tokens:1, messages:[x]}` → 401, `content-type: application/json`, `x-trace-id`, corpo acima; corpos de 429 não verificados |

#### POST /coding/v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Superfície restrita por User-Agent a agentes de uma lista (403 `access_terminated_error` para UA genérico; não confirmado, kodus #1257). `thinking: {type: "enabled"|"disabled", effort?, keep?}` no corpo; `max_completion_tokens`. Mensagem de assistente com `tool_calls` precisa de `reasoning_content` quando thinking está ligado (senão 400). | sdk kimi-code@2.9.1 `.../kimi/protocol.ts:77-88,140-176`; doc error-reference (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content` no delta e na mensagem. | doc error-reference (2026-12-07) | não verificado em produção |
| Erro | Mesmos `type`/`code` de cota da superfície Anthropic; `x-trace-id`. | sdk kimi-code@2.9.1 `.../openai/decode.ts:440-500` | não verificado em produção |

O Thinker usa só a superfície Anthropic.

## Como o Thinker implementa hoje

- Config da assinatura: label "Kimi Coding Plan" (inclui `k3` e `k3-256k`, retirados em 2026-12-18; G7), auth por token colado, `knownModels` = `k3.1-pro`, `k3.1-pro-highspeed`, `k3`, `k3-256k`, `kimi-for-coding`, `kimi-for-coding-highspeed`, `knownModelsMatch: 'exact'`; janelas: padrão 262144; `k3.1-pro`, `k3`, `kimi-for-coding` 1048576; `k3-256k`, `kimi-for-coding-highspeed` 262144; cache de prompt sim (`packages/shared/src/subscription/configs.ts:183-214`). `k3.1-pro-highspeed` cai no padrão 262144 (a doc diz até 1M em Pro+).
- Endpoint `moonshot-subscription`: base `https://api.kimi.com/coding` (`packages/backend/src/routing/proxy/provider-endpoints.ts:230`), formato Anthropic, `POST /v1/messages`, cabeçalhos `x-api-key`, `Content-Type`, `anthropic-version: 2023-06-01` (`:215-219`), `skipSubscriptionIdentity: true` (`:560-566`; usado em `provider-client.ts:917`). Sem `?beta=true`, sem UA próprio nem imitação do UA oficial: nenhum `User-Agent` é definido para este endpoint, então sai o padrão do `fetch` do Node (outros endpoints definem UA em `provider-endpoints.ts:280,455,675,741`).
- Roteamento assinatura: `moonshot` -> `moonshot-subscription` (`packages/backend/src/routing/proxy/provider-hooks.ts:23`).
- Política de parâmetros: remove `thinking: {type:"disabled"}` em K3/K3.1 no plano (`packages/backend/src/routing/proxy/param-policy.ts:347-356`).
- Listagem de modelos: assinatura `moonshot` não tem fetcher e usa a lista fixa (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1741`, `:1906-1911`). O `/models` do plano não é consultado.
- Inferência de provedor por id: `^kimi-|^moonshot-|^k3(?:-|\.1-pro|$)` -> `moonshot` (`packages/shared/src/provider-inference.ts:20`).
- Cota: `moonshotRule` (`packages/backend/src/routing/proxy/quota-reset.ts:372-377`) casa `exceeded_current_quota_error` e esfria a conexão; polling de `/coding/v1/usages` em `packages/backend/src/quota/poll/client-adapters.ts:673-760` (`documented: false`, `minIntervalMs` 5 min, origem tirada de `inferenceUrl`, padrão `https://api.kimi.com`).
- Outras referências a `k3`/`k3-256k`: `packages/backend/src/database/quality-score.util.ts:26,28`, `packages/backend/src/model-discovery/known-model-modalities.ts:53`, `packages/backend/src/routing/routing-core/provider-param-spec.service.ts:58`.
- A chave de API `moonshot` (não assinatura) usa `https://api.moonshot.ai` (`provider-endpoints.ts:553-559`), escopo de `api-moonshot`.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/quota/poll/client-adapters.ts`
- `packages/backend/src/database/quality-score.util.ts`
- `packages/backend/src/model-discovery/known-model-modalities.ts`
- `packages/backend/src/routing/routing-core/provider-param-spec.service.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 429 `exceeded_current_quota_error` esfria a conexão por 1 h (G5 resolvida); o `reset_time` de `/usages` entra com o polling.
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /coding/v1/usages` no host do Kimi Code, aceitando os dois formatos de resposta descritos no dossiê. Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `k3.1-pro` e `k3.1-pro-highspeed` fora de `knownModels` e da inferência de provedor; K3.1 Pro exige thinking. | providers | #342 | resolvida (lista de modelos atualizada) |
| G2 | degradação | `kimi-for-coding` com contexto de até 1M; Thinker assumia 262144. | providers | #344 | resolvida (janela de contexto por modelo) |
| G3 | oportunidade | Ler `GET /coding/v1/usages` (5 h, 7 d, mês, saldo Extra Usage, `reset_time`) com a chave colada para exibir uso restante e usar `reset_time` no cooldown. Uso com chave de API só confirmado por terceiro (CodexBar). | backend-dev | sem issue (oportunidade) | resolvida em b58f9364 (#671) |
| G4 | oportunidade | Região overseas `api.kimi.ai` não suportada (base fixa em `.com`). Diretrizes proíbem alterar a identidade do cliente e compartilhar por proxy reverso; o Thinker não imita UA (correto), mas não repassa o UA do harness. Confirmar com conta real se chaves `.ai` funcionam em `.com`. | providers | sem issue (oportunidade) | aberta |
| G5 | degradação | 429 de cota (`exceeded_current_quota_error`: 5 h, semanal, saldo Extra Usage) não é reconhecido; só o mensal casa no regex. A rota esgotada é retentada a cada 15 s por horas. Sugestão: reconhecer o `type`/`code` e as mensagens; cooldown até `Retry-After`, 1 h padrão ou `reset_time` de `/usages`. | backend-dev | [#636](https://github.com/patrickbrandao/thinker/issues/636) | resolvida em e6e5667a (#668) |
| G6 | oportunidade | `k3.1-pro-highspeed` sem entrada em `modelContextWindows` (fica 262144; doc: até 1M em Pro+). E o `/models` do plano devolve `limit.context` por conta, que resolveria janelas por plano. | providers | sem issue (oportunidade) | aberta |
| G7 | quebra | `k3` e `k3-256k` saem do Kimi Code Plan em 2026-12-18 20:00 UTC+8 (doc de modelos, 2026-12-09); o Thinker os lista em `knownModels` (`packages/shared/src/subscription/configs.ts:193-194`) e em tabelas de qualidade/modalidade. Sugestão: remover da assinatura após a data e migrar rotas salvas para `k3.1-pro`; manter a inferência `^k3` (usada por `k3.1-pro`). | providers | [#715](https://github.com/patrickbrandao/thinker/issues/715) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (kimi-code 2.4.1, kimi-cli 1.52.0). Lacunas G1-G4.
- 2026-12-07: revisão com foco em cotas (kimi-code 2.9.1). Nova seção "Cotas, créditos e saldo" (formato atual de `/usages` com `used_ratio`/`reset_time` e `boosterWallet`, erros 429 da doc de erros), diretrizes da comunidade (uso interativo, sem proxy reverso compartilhado, sem alterar identidade), `Formato na rede` escrito com sonda sem credencial (401 sem `type` de topo, `x-trace-id`). G1 e G2 confirmadas resolvidas; novas G5 (#636) e G6. Mapa de fontes criado em [fontes/kimi-cli.md](../fontes/kimi-cli.md).
- 2026-12-09: revisão periódica (kimi-code 2.9.1 estável; `main` sem mudança em identidade, OAuth, `/usages` nem protocolo Kimi). Nova G7 (#715): retirada de `k3`/`k3-256k` em 2026-12-18. G3 e G5 marcadas resolvidas (polling de `/usages` e `moonshotRule` já no código). Identificação: relatos de filtro de UA no gateway `/coding` (`Anthropic*` em `/messages`, lista de permissão em `/chat/completions`) registrados como não confirmados.
