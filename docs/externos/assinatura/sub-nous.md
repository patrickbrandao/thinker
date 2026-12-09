---
id: sub-nous
categoria: assinatura
entidade: NousResearch subscription
agente: sub-nous
thinker_ids: [nous]
revisado_em: 2026-12-09
versao_observada: hermes-agent v1.0.0 (commit c53eb4e, 2026-12-08); portal.nousresearch.com 2026-12-09 (termos de 2026-11-10)
---

# NousResearch subscription (assinatura)

Especificação mantida pelo agente `sub-nous` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md). Dossiê irmão (acesso por API): [api-nous](../api/api-nous.md). Harness: [harness-hermes](../harness/harness-hermes.md). Mapa do código-fonte do cliente oficial: [fontes/hermes-agent](../fontes/hermes-agent.md).

## Resumo

- A "assinatura" da Nous é a conta do **Nous Portal** (`portal.nousresearch.com`): Free, Plus (US$ 20), Super (US$ 100), Ultra (US$ 200), mais créditos avulsos. Os planos pagos passaram a ser **planos de janela de uso** (limites que zeram por dia, semana e mês, mais um limite mensal de "modelos grandes"); o modelo anterior de créditos mensais com rollover ainda existe no código do cliente.
- O cliente oficial (Hermes Agent) entra por **OAuth device code** (`client_id=hermes-cli`) e usa um JWT curto (`scope inference:invoke`) como Bearer no gateway `https://inference-api.nousresearch.com/v1`. A página do Portal agora diz textualmente que **chaves de API sempre consomem créditos (pay-as-you-go), nunca a franquia do plano**.
- O Thinker trata `nous` como assinatura por token colado. Com uma chave de API, isso cobra créditos, não o plano; com o JWT colado, expira sem refresh (G1, fechada por decisão do mantenedor).
- O uso restante chega passivamente nos cabeçalhos `x-nous-credits-*` de toda resposta (incluindo o 402) e na conta `GET {portal}/api/oauth/account` (só com o JWT do OAuth). O Thinker já lê os cabeçalhos (painel Quota) e esfria os modelos pagos no 402/404 de cota; falta separar o medidor `top_tier` (modelos grandes) dos medidores `scope: all` (G7, #745).
- Na Nous, 401 = chave ruim, expirada ou sem saldo; 403 recusa só aquele pedido (política, upstream do modelo), nunca a credencial (Hermes v1.0.0).
- Confiança: alta no fluxo OAuth, cabeçalhos e erros (código do cliente oficial v1.0.0); média nos planos (página pública lida por resumo); os termos de 2026-11-10 proíbem automação de terceiros e compartilhamento de credenciais em termos gerais.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Hermes Agent (código do cliente oficial; mapa em [fontes/hermes-agent](../fontes/hermes-agent.md)) | <https://github.com/NousResearch/hermes-agent> | v1.0.0 (2026-12-08), commit c53eb4e |
| Nous Portal (planos, preços, frase sobre chaves de API) | <https://portal.nousresearch.com> | 2026-12-09 |
| Portal `llms.txt` (lista de endpoints anônimos) | <https://portal.nousresearch.com/llms.txt> | 2026-12-09 |
| OpenAPI do gateway (só `/chat/completions` e `/completions`, mínima) | <https://portal.nousresearch.com/api/openapi> | 1.0.0, 2026-12-07 |
| Metadados OAuth (RFC 8414, para clientes MCP) | <https://portal.nousresearch.com/.well-known/oauth-authorization-server> | 2026-12-07 |
| Termos de uso | <https://portal.nousresearch.com/terms> | atualização de 2026-11-10 (sem mudança em 2026-12-09) |
| Fatos oficiais do Hermes (tabela antiga de planos por créditos) | <https://nousresearch.com/hermes.md> | tabela de 2026-10-26 |
| Releases do Hermes | <https://github.com/NousResearch/hermes-agent/releases> | v1.0.0 "The Olympus Release" (2026-12-08; notas cobrem v0.23.1 a v0.23.6) |

`portal.nousresearch.com/api-docs` é renderizado no cliente e não trouxe conteúdo legível em 2026-12-07.

## Contrato

### Planos

Fonte: página do Portal, 2026-12-09 (resumo, sem mudança desde 2026-12-07), e `agent/usage_gauges.py`, `agent/plan_limits.py` (v1.0.0).

| Plano | Preço | O que libera |
|---|---|---|
| Free | US$ 0 | Só modelos gratuitos, limites de taxa padrão, US$ 0 de créditos |
| Plus | US$ 20/mês | Uso do Hermes Agent incluído, com limites que zeram por dia, semana e mês; qualquer modelo (os mais caros gastam a franquia mais rápido); agente em nuvem 4 GB RAM / 25 GB |
| Super | US$ 100/mês | Mesmo texto de limites (a página não publica números nem multiplicador); nuvem 4 GB / 100 GB |
| Ultra | US$ 200/mês | Idem; nuvem 8 GB / 100 GB |

- Créditos avulsos de US$ 10, 20, 50, 100 ou 200 via Stripe. "Keep going on credits" (ligado/desligado) decide se a franquia esgotada passa a gastar créditos; há auto top-up.
- **Chaves de API**: "API keys always use your credits (pay-as-you-go), not included usage" (página do Portal, 2026-12-07).
- Plano legado por créditos (tabela de `hermes.md`, 2026-10-26): Plus US$ 22 de créditos/mês com rollover até US$ 10, Super US$ 110 / US$ 50, Ultra US$ 220 / US$ 100. O cliente ainda trata esse tipo (`denominator-kind: subscription_cap`), então contas antigas podem continuar nele (não confirmado quais).
- Os medidores da janela são definidos pelo servidor: ids conhecidos `day`, `week`, `month` (`scope: all`, bloqueiam todo modelo pago) e `top_tier` (`scope: top_tier`, "modelos grandes", mensal; cheio, bloqueia só os modelos que o gateway marca como top tier). Ids novos podem surgir sem release do cliente (o Hermes mostra o `label` do servidor). Modelos gratuitos não consomem janela (`agent/usage_gauges.py:1-10`, v1.0.0). Cada modelo tem um `usage_multiplier` no `/v1/models` autenticado para contas de janela (`hermes_cli/model_picker_usage.py:4-8`); a listagem pública sem credencial não traz o campo (sonda 2026-12-07).
- "ChatGPT plan sharing": uma conta ChatGPT elegível pode ser ligada para inferência sem plano Nous pago.
- Camada gratuita anônima ("welcome"): host `https://welcome-api.nousresearch.com/v1`, sem conta Nous. O host pago recusa JWT anônimo com 400 e o welcome recusa credencial nomeada com 400 (`hermes_cli/auth_constants.py:55-59`).

### Autenticação

Fonte: `hermes_cli/auth_nous.py`, `auth_device_flow.py`, `auth_constants.py` (v1.0.0). Fluxo igual ao de v0.22.7; mudanças de v1.0.0 marcadas abaixo.

| Item | Valor |
|---|---|
| Pedido do código | `POST {portal}/api/oauth/device/code`, form `client_id=hermes-cli`, `scope` (`auth_device_flow.py:275`) |
| Polling | `POST {portal}/api/oauth/token`, `grant_type=urn:ietf:params:oauth:grant-type:device_code`; `authorization_pending`, `slow_down`; 403 com `x-vercel-mitigated`, 408, 429 e 5xx fazem backoff (`auth_device_flow.py:426`) |
| Escopos | `inference:invoke` (padrão); desde v1.0.0 o login do Hermes pede também `cloud_agents:manage` (máquinas Hermes Cloud), exceto numa máquina Cloud; o refresh pede o escopo se faltar e o Portal responde com o escopo guardado; `invalid_scope` → repete sem ele; 403 `insufficient_scope` no Portal = conta sem esse escopo (commit 9653a00). `billing:manage` só para cobrança (step-up, exige ADMIN que marque "Allow Remote Spending") |
| Token | JWT, usado direto como Bearer de inferência; renovado 120 s antes do `exp` (`auth_constants.py:69`). Claims úteis: `paid_access`, `subscription_tier`, `account_tier` (`anonymous` = welcome), `tool_access`, `org_id` |
| Refresh | `POST {portal}/api/oauth/token`, cabeçalho `x-nous-refresh-token`, form `grant_type=refresh_token&client_id=hermes-cli` (`auth_nous.py:779-785`) |
| Rotação | refresh token de uso único; reuso derruba a cadeia (`refresh_token_reused`). 429 no refresh é limite de taxa, repetível; credenciais mantidas (commit 5621fbf, v1.0.0) |
| Resposta do token | inclui `inference_base_url`; só `inference-api.` e `welcome-api.nousresearch.com` são aceitos (`auth_nous.py:190`) |
| Sem assinatura | `subscription_required` no login/refresh (`hermes_cli/auth.py:448`) |
| Expiração da sessão | o access token é renovado a cada 45 a 60 min. A concessão do device code vale 30 dias a partir da aprovação, e a rotação não estende; desde 2026-12-02 o Portal pode mandar `refresh_token_expires_in` em cada resposta de token, um horizonte que desliza a cada refresh e substitui a estimativa de 30 dias (commits f72cc27 e c93b0ae, v1.0.0; valor fora de 0 a ~10 anos é ignorado). O gateway do Hermes avisa antes de expirar |

O servidor OAuth também anuncia `authorization_code` com PKCE S256, `client_credentials`, token exchange e registro dinâmico (`/api/oauth/register`) para clientes MCP, com escopo publicado `mcp:manage_agents` (metadados RFC 8414, 2026-12-07). Não há escopo de inferência anunciado ali.

Modo chave de API: `NOUS_API_KEY` (`plugins/model-providers/nous/__init__.py:72`). Chave "opaca": o Hermes não consegue ler a conta com ela (`nous_account.py:513-530`, erro `portal_oauth_missing`).

### Endpoints

- Inferência: `https://inference-api.nousresearch.com/v1` (pago) e `https://welcome-api.nousresearch.com/v1` (gratuito anônimo). Protocolos e catálogo: ver [api-nous](../api/api-nous.md).
- `GET {inference}/models` responde **sem credencial** (sonda 2026-12-07: 200, 405 entradas, formato OpenRouter com `pricing.input_cache_read`/`input_cache_write`/`input_cache_write_1h`, `reasoning.mandatory`, `expiration_date`).
- Catálogo recomendado por plano: `GET {portal}/api/nous/recommended-models` (`hermes_cli/models.py:413`).
- Conta: `GET {portal}/api/oauth/account` com o JWT (`nous_account.py:609-615`). Cobrança: `GET /api/billing/state` e `GET /api/billing/subscription` (sem escopo extra), `PATCH /api/billing/auto-top-up`, `PATCH /api/billing/keep-going-on-credits`, `POST /api/billing/charge` (escopo `billing:manage`) (`hermes_cli/nous_billing.py:344-437`).

### Identificação do cliente

- Sem `User-Agent` fixo nem versão mínima (sem mudança em v1.0.0). Identificação no corpo: `tags` = `product=hermes-agent`, `client=hermes-client-v<versão>`, `conversation=<id>` (`agent/portal_tags.py:73-95`), mais `session_id` de topo como chave de roteamento sticky (`plugins/model-providers/nous/__init__.py:23-38`).
- O Portal está atrás do Vercel Security Checkpoint: 403/429 com `x-vercel-mitigated` em `/api/oauth/*` não é recusa de credencial. O gateway de inferência está atrás de Cloudflare + Railway (cabeçalhos `x-railway-request-id`, `x-railway-edge`, `x-hikari-trace`; sonda 2026-12-09). A sonda de 2026-12-09 também viu `access-control-expose-headers: X-Nous-Token-Sharing`: cabeçalho novo, sem uso no código do Hermes v1.0.0 e sem documentação (significado não confirmado).

### Clientes permitidos e termos

Termos de 2026-11-10 (resumo; nenhum item cita OAuth, gateway ou proxy pelo nome):

- 5.2 e 10.1(6): credenciais não podem ser usadas por várias pessoas nem compartilhadas.
- 10.2(1): sem consentimento escrito, não revender nem disponibilizar os serviços a terceiros.
- 10.2(3): proibido usar os serviços "por programas que enviam requisições automáticas", salvo programa fornecido pela Nous.
- 10.1(7): proibido contornar limites de uso, de taxa ou controles de acesso. 8.5: a Nous pode limitar ou suspender de imediato.

Leitura prática: um Thinker pessoal, com a chave de API do próprio usuário, é o uso menos arriscado (pay-as-you-go por créditos). Usar o JWT do `hermes-cli` fora do Hermes cai no item 10.2(3) por interpretação (não confirmado como a Nous aplica). Expor a conta a vários usuários do Thinker viola 5.2/10.1(6).

### Cotas, créditos e saldo

**Modelo de cobrança.** Três tipos de conta, distinguidos pelo cabeçalho `x-nous-credits-denominator-kind` (`agent/credits_tracker.py:37`):

| `denominator-kind` | Conta | O que limita |
|---|---|---|
| `usage_window` | planos pagos atuais | medidores `day`/`week`/`month` (`scope: all`) e `top_tier` (mensal, modelos grandes), em pontos-base (0 a 10000); depois, créditos comprados se "Keep going" estiver ligado |
| `subscription_cap` | plano legado por créditos | créditos mensais do plano (`subscription-limit-micros`) + rollover + comprados |
| `none` | Free, chave de API, só créditos | saldo de créditos comprados; Free tem limites de taxa não publicados |

Limites numéricos (RPM/TPM, tamanho das janelas por plano) não são publicados.

**Consulta sem gastar inferência.**

| Endpoint | Credencial | Campos | Observação |
|---|---|---|---|
| `GET https://portal.nousresearch.com/api/oauth/account` | JWT do OAuth (`inference:invoke`); chave de API não serve | `subscription{plan, tier, monthly_charge, monthly_credits, current_period_end, credits_remaining, rollover_credits}`, `paid_service_access{allowed, total_usable_credits, purchased_credits_remaining, subscription_credits_remaining, member_spend_cap_*}`, `usage_window{gauges[], featured_model_ids, auto_top_up_enabled, paused_reason, keep_going_on_credits}`, `tool_access`, `account_tier` | valores de dinheiro em dólares (float); `gauges[]` = `{id, scope, label, used_bp, resets_at_ms}` (epoch ms, UTC). Não documentado; usado pelo cliente oficial (`hermes_cli/nous_account.py:609-615`, `:656-686`). Grátis; o Hermes faz cache e lê no início da sessão |
| `GET {portal}/api/billing/subscription`, `GET {portal}/api/billing/state` | JWT do OAuth, sem `billing:manage` | plano, tiers, uso (JSON cru, não modelado pelo cliente) | não documentado (`hermes_cli/nous_billing.py:344`, `:382`) |
| claims do próprio JWT | JWT | `paid_access`, `subscription_tier`, `tool_access` | sem chamada de rede (`nous_account.py:618-653`) |

Para chave de API não há endpoint de saldo conhecido (não confirmado; a OpenAPI pública só tem inferência).

**Cabeçalhos da inferência** (`agent/credits_tracker.py:536-648`). Vêm nos cabeçalhos HTTP da resposta, portanto no início do stream e também no 402/403. Só são válidos com `x-nous-credits-version: 1`; valores de dinheiro em micros inteiros (`*_micros`) e texto `^-?\d+\.\d{2}$` (`*_usd`); booleanos `"true"`/`"false"`.

| Cabeçalho | Semântica |
|---|---|
| `x-nous-credits-version` | obrigatório; `1` |
| `x-nous-credits-denominator-kind` | `usage_window`, `subscription_cap` ou `none` |
| `x-nous-credits-window-gauges` | JSON `[{id, scope, label, used_bp, resets_at_ms}]`; obrigatório em `usage_window` |
| `x-nous-credits-spend-source` | `included` ou `payg`: de onde saiu o gasto deste pedido |
| `x-nous-credits-window-paused-reason` | ex. `payment_past_due` (franquia retida, não gasta) |
| `x-nous-credits-keep-going-on-credits` | `on`/`off` |
| `x-nous-credits-remaining-{micros,usd}`, `-subscription-{micros,usd}` (pode ser negativo), `-rollover-micros`, `-purchased-{micros,usd}`, `-as-of-ms` | saldos (obrigatórios fora de `usage_window`; o 402 de janela omite `purchased`) |
| `x-nous-credits-subscription-limit-{micros,usd}` | teto do plano legado (par) |
| `x-nous-credits-paid-access` | `false` = acesso pago cortado (é o sinal de esgotado, não `remaining == 0`) |
| `x-nous-credits-disabled-reason` | motivo, omitido quando nulo |
| `x-nous-tool-pool-micros`, `x-nous-tool-pool-gated-off` | franquia gratuita de ferramentas |
| `x-nous-model-switch` | o gateway trocou o modelo pedido (conta nomeada pedindo o modelo do welcome) (`hermes_cli/anon_auth.py:795`) |
| `x-ratelimit-{limit,remaining,reset}-{requests,tokens}[-1h]`, `retry-after` | limites de taxa; o Hermes os lê no 429 (`agent/nous_rate_guard.py:49-57`); não apareceram na sonda sem credencial |

Não confirmado se os cabeçalhos `x-nous-credits-*` vêm para chave de API (o código do Hermes não depende disso).

**Erros de cota e saldo** (`agent/error_classifier.py`, v1.0.0):

| Situação | Status e corpo | Reset |
|---|---|---|
| Janela esgotada sem créditos (ou "Keep going" desligado) | 402, `code: usage_window_and_credits_exhausted`, `display_message` opcional; corpo `{error:{code,message}}` ou `{status, code, message, display_message}`. O **mesmo código** sai quando só a franquia de modelos grandes (`top_tier`) acabou (comentário em `error_classifier.py:158-163`) | entre os medidores `scope: all` cheios, o `resets_at_ms` do que libera por último; sem `all` cheio, o próprio `top_tier` vale só para os modelos grandes (`binding_gauge`, `usage_gauges.py:99-108`); a mensagem também cita o horário |
| Saldo zerado pedindo modelo pago | **404**, `code: insufficient_credits_for_paid_model` (`:175-176`) | nenhum; só após recarga |
| Outros 402/404/403 de cobrança | `no_usable_credits`, `balance_depleted`, `model_not_supported_on_free_tier`, `member_spend_cap_exceeded` | nenhum |
| Credencial ruim, expirada ou sem saldo | **401** (texto pode citar "out of funds") | nenhum |
| 403 sem código de cobrança | recusa daquele pedido (política de dados, provedor upstream do modelo, borda); não invalida a credencial: o Hermes v1.0.0 não renova o token nem troca de login, e faz fallback (`error_classifier.py:1406`, commits 524660c e 1fc804a) | — |
| Rate limit (conta nomeada) | 429; pode ser só um upstream sem capacidade. O Hermes só considera cota real se um bucket `x-ratelimit-remaining-*` = 0 com reset >= 60 s (`nous_rate_guard.py:126-140`) | `x-ratelimit-reset-requests-1h`, `x-ratelimit-reset-requests`, `retry-after`; padrão 300 s |
| Plano Free (conta nomeada, modelo gratuito) | 429 com bucket `x-ratelimit-remaining-*` = 0; o Hermes v1.0.0 cruza o `org_id` do JWT com o plano e mostra o cartão "limite do plano Free" até o reset (`agent/nous_rate_guard.py`, PR #162581) | reset do bucket |
| Camada welcome | 429 com `reason` (`model_not_free`, `feature_not_free`, `at_capacity`, `admission_closed`, `rate_limited`) e `retry_after` no corpo (`:980-1023`) | `retry_after` |
| Plano pausado por pagamento | resposta normal com `x-nous-credits-window-paused-reason`; gasta créditos | — |

**Terceiros.** Nenhum leitor de cota de terceiros (CodexBar, ccusage, plugins do OpenCode, LiteLLM, OmniRoute) para a Nous foi encontrado (busca de 2026-12-07).

**Recomendação para o Thinker.**

1. **Leitura passiva de cabeçalhos**: feita (G2, painel Quota).
2. **Cooldown correto**: feito para 402/404/401 (G6); falta usar só medidores `scope: all` para a família paga e tratar o `top_tier` por modelo (G7, #745).
3. **Polling de `/api/oauth/account`**: só possível com o JWT do OAuth, que o Thinker não guarda de forma renovável (G1). Não recomendado agora: endpoint não documentado, atrás de Vercel, e o JWT é do `hermes-cli`.
4. Com chave de API, sem endpoint de saldo conhecido: contar localmente o custo (preços do `/v1/models`) é o único fallback.

**O que o Thinker faz hoje.** `nousRule` (`packages/backend/src/routing/proxy/quota-reset.ts:446-455`): `usage_window_and_credits_exhausted` e `insufficient_credits_for_paid_model` esfriam a família `paid` da conexão; 401 com "out of funds" também. O reset vem de `nousGaugeReset` (`:459-479`), que pega o medidor cheio que libera por último **sem filtrar `scope`** (G7, #745). `readNousCredits` (`packages/backend/src/quota/quota-header-reader.ts:193-235`, despachado em `:366-367`) grava medidores e saldos `*-usd` no retrato por conexão (painel Quota). Não há consulta ativa: o poller não tem adaptador `nous` de assinatura (`packages/backend/src/quota/poll/client-adapters.spec.ts:110`).

### Formato na rede

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

Base canônica: [api-openai](../api/api-openai.md#formato-na-rede). O formato da API por chave está em [api-nous](../api/api-nous.md); aqui só o que muda na conta do Portal/assinatura.

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras aceitos: `tags: string[]` (`product=`, `client=`, `conversation=`), `session_id` (string, roteamento sticky para cache), `reasoning: {enabled, effort}` (omitir quando o modelo tem `reasoning.mandatory`; `enabled:false` nele dá 400 "reasoning is mandatory"), `provider: {data_collection:"deny", zdr?:true}`. Qualquer outro campo de roteamento (`provider` com outras chaves, `provider_preferences`) dá 400. Marcadores `cache_control` estilo Anthropic aceitos (TTL até 1h para Claude) | sdk NousResearch/hermes-agent@v1.0.0 `plugins/model-providers/nous/__init__.py:23-66` (sem mudança desde v0.23.6) | não verificado em produção |
| Resposta | Sem diferenças conhecidas | sdk hermes-agent@v1.0.0 | não verificado em produção |
| Uso | `stream_options.include_usage` aceito; campos de cache seguem o upstream (não confirmado quais) | sdk hermes-agent@v1.0.0 `agent/chat_completion_helpers.py:2866` | não verificado em produção |
| Stream | Cabeçalhos `x-nous-credits-*` vêm na resposta HTTP do stream (antes do primeiro chunk); nada de cota dentro do SSE | sdk hermes-agent@v1.0.0 `agent/chat_completion_helpers.py` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | sdk hermes-agent@v1.0.0 | não verificado em produção |
| Raciocínio | Controlado por `reasoning` (acima); campo de saída igual ao do upstream via OpenRouter (não confirmado) | sdk hermes-agent@v1.0.0 | não verificado em produção |
| Erro | Corpo **não** é o envelope OpenAI: `{"status":<n>,"message":"..."}`, às vezes com `code`/`display_message` no topo, ou `{error:{code,message}}`. Sem credencial e com modelo inexistente: 404 `{"status":404,"message":"Model 'x' not found. ..."}` (modelo é validado antes da credencial); cabeçalhos `x-railway-request-id`, `x-railway-edge`, sem `x-ratelimit-*`. Status: 401 = credencial; 403 = recusa do pedido, não da credencial (Hermes v1.0.0). Códigos de cota na seção acima | sdk hermes-agent@v1.0.0 `agent/error_classifier.py:1406`, `tests/agent/test_credits_usage_window.py`, `tests/agent/test_credit_404_fallback.py` | sonda 2026-12-07 (POST sem credencial, `model:"x"`, `max_tokens:1` → 404 acima) |

#### GET /v1/models

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{data:[{id, canonical_slug, name, pricing{prompt, completion, input_cache_read, input_cache_write, input_cache_write_1h, ...}, context_length, top_provider, supported_parameters, reasoning{mandatory, supported_efforts, default_effort}, expiration_date, endpoints, aliases, ...}]}`; preços como string decimal (`"0.0000000000"`). Sem credencial: 200 | doc <https://portal.nousresearch.com/llms.txt> (2026-12-09) | sonda 2026-12-09 (GET sem credencial → 200, 414 entradas, 1 gratuita `upstage/solar-mini-4-5:free`, sem `usage_multiplier`; cabeçalho `access-control-expose-headers: X-Nous-Token-Sharing`) |

## Como o Thinker implementa hoje

Conferido contra o código em 2026-12-09.

- Registro: id `nous`, "NousResearch", aliases `nousresearch`, `nous-research`, `nous research`, exige chave, `minKeyLength: 10`, sem prefixo (`packages/shared/src/providers.ts:366-377`).
- Assinatura: `supportsSubscription`, rótulo "NousResearch subscription", modo `token`, placeholder "Paste your NousResearch API key", `maxContextWindow: 1000000`, `supportsPromptCaching: false`, sem batch (`packages/shared/src/subscription/configs.ts:215-226`). Na prática, colar a chave de API cobra créditos, não o plano.
- Inferência: base `https://inference-api.nousresearch.com` (`packages/backend/src/routing/proxy/provider-endpoints.ts:241`), formato `openai`, Bearer, `/v1/chat/completions`, `include_usage` no stream (`provider-endpoints.ts:489-495`, `:126`). Mesma base para chave e assinatura.
- Decisions: entrada `nous` com `POST /v1/decisions`, `wireFormat: typesafe_systemone` (`provider-endpoints.ts:1029-1035`); assunto do `api-nous`.
- Id de modelo não é cortado na barra (`packages/backend/src/routing/proxy/model-prefix.ts:39`).
- Descoberta: `GET https://inference-api.nousresearch.com/v1/models` com Bearer, parser `parseOpenRouter` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:97`, `:1568-1572`, `:753`), que descarta `:batch` e modelos com `expiration_date` vencida (`:760-766`) e lê preço de cache (`:812-820`). Não consulta `/api/nous/recommended-models`.
- Cota: regra própria `nousRule` e leitura passiva de `x-nous-credits-*` (ver "Cotas, créditos e saldo"); sem consulta a `/api/oauth/account`.
- Não existe: OAuth device code, refresh, `tags`/`session_id`, host welcome, rota Messages. Uma 403 da Nous não invalida a conexão (só o pool de chaves de provedor custom gira em 401/403, `proxy-fallback.service.ts:223`).
- Frontend: catálogo (`packages/frontend/src/services/providers.ts:509-512`, `:731`), link da chave (`packages/frontend/src/services/provider-api-key-urls.ts:48`), ícone (`packages/frontend/src/components/ProviderIcon.tsx:434-437`).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/shared/src/providers.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts` (cooldown de 402/429)
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- referência de device code no Thinker: `packages/backend/src/routing/oauth/copilot/copilot-device-auth.service.ts`, `packages/backend/src/routing/oauth/opencode/opencode-oauth.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts` (`nousRule`, `nousGaugeReset`)
- `packages/backend/src/quota/quota-header-reader.ts` (`readNousCredits`)
- `packages/backend/src/quota/poll/client-adapters.ts` (sem adaptador `nous` de assinatura)

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | A franquia do plano só é alcançada por OAuth device code (JWT `inference:invoke` curto, refresh de uso único). O Thinker só aceita token colado: o JWT expira sem renovação e a chave de API **sempre** cobra créditos (confirmado na página do Portal, 2026-12-07). Os termos (10.2(3)) restringem programas automáticos de terceiros. | providers | [#343](https://github.com/patrickbrandao/thinker/issues/343) | fechada: documentado que o token colado expira (decisão do mantenedor) |
| G2 | oportunidade | Ler `x-nous-credits-*` de toda resposta (medidores com `used_bp`/`resets_at_ms`, saldo em micros, `paid-access`, motivo de pausa) para mostrar uso restante; no 402 `usage_window_and_credits_exhausted`, esfriar até o `resets_at_ms` do medidor `scope: all` cheio e para todos os modelos pagos da conexão, em vez de 1 h por modelo. | providers | — | resolvida em #669/#668 (leitura passiva no painel Quota; cooldown da família paga até o reset do medidor); resíduo do `top_tier` em G7 |
| G3 | oportunidade | Enviar `tags` e `session_id` de topo para roteamento sticky e cache de prompt. Hoje `supportsPromptCaching: false`. Confirmar que o gateway aceita os campos de clientes que não são o Hermes. | providers | — | aberta |
| G4 | oportunidade | Camada gratuita anônima (`welcome-api.nousresearch.com`) e modelos gratuitos do Free: descoberta sem chave, no estilo do OpenCode (ADR 0009). | providers | — | aberta |
| G5 | oportunidade | Listar modelos por plano via `/api/nous/recommended-models`; rota Messages nativa para `anthropic/*` quando o problema de cache (NousResearch/api#227) estiver resolvido. | providers | — | aberta |
| G6 | degradação | O 404 `insufficient_credits_for_paid_model` (saldo zerado, caso comum com chave de API) não é reconhecido como cota em `quota-reset.ts:23-24`; a rota é tentada de novo a cada pedido. Incluir esse código e `usage_window_and_credits_exhausted` em `QUOTA_EXHAUSTED_RE`. | providers | [#626](https://github.com/patrickbrandao/thinker/issues/626) | resolvida em #668 (`nousRule`, `quota-reset.ts:446-455`) |
| G7 | degradação | O 402 `usage_window_and_credits_exhausted` também sai quando só o medidor `top_tier` (modelos grandes, mensal) está cheio. `nousGaugeReset` (`quota-reset.ts:459-479`) não filtra `scope`: com só o `top_tier` cheio, esfria todos os modelos pagos até o reset mensal; com `day` e `top_tier` cheios, esfria até o fim do mês em vez do dia. Usar só medidores `scope: all` para a família paga; com só o `top_tier` cheio, esfriar o modelo até o reset dele (`binding_gauge`, hermes-agent@v1.0.0 `agent/usage_gauges.py:99-108`). | providers | [#745](https://github.com/patrickbrandao/thinker/issues/745) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (Hermes Agent v0.22.7, commit 9302ba9; página do Portal). Lacunas G1 a G5; G1 aberta como #343.
- 2026-12-07: revisão com Hermes Agent v0.23.6 (commit a6d60ed). Planos pagos agora por janela de uso (dia, semana, mês, modelos grandes); confirmado que chave de API sempre cobra créditos; termos de 2026-11-10 resumidos; nova seção "Cotas, créditos e saldo" (cabeçalhos `x-nous-credits-*`, `/api/oauth/account`, códigos 402/404); "Formato na rede" preenchido com sondas (`/v1/models` público, corpo de erro `{status,message}`). Nova lacuna G6 (#626). Mapa de fontes criado em `docs/externos/fontes/hermes-agent.md`.
- 2026-12-09: revisão com Hermes Agent v1.0.0 (commit c53eb4e). Sem mudança de planos, termos nem formato. Novos: 403 da Nous é recusa do pedido, não da credencial; horizonte de refresh `refresh_token_expires_in` deslizante; escopo `cloud_agents:manage` no login; 429 do refresh; o 402 de janela também cobre o `top_tier`. G2 e G6 resolvidas (#668, #669); nova G7 (#745). Sonda: 414 modelos, cabeçalho `X-Nous-Token-Sharing`.
