---
id: sub-anthropic
categoria: assinatura
entidade: Claude Max / Pro
agente: sub-anthropic
thinker_ids: [anthropic]
revisado_em: 2026-12-09
versao_observada: claude-code 2.1.337 (npm latest; stable 2.1.332; next 2.1.340)
---

# Claude Max / Pro (assinatura)

Especificação mantida pelo agente `sub-anthropic` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Thinker usa a assinatura Claude (Pro/Max/Ultra) por dois caminhos: OAuth PKCE com código colado e o token colado de `claude setup-token` (`sk-ant-oat01-`/`oat02-`). Inferência em `POST https://api.anthropic.com/v1/messages` com `Authorization: Bearer`, imitando o Claude Code.
- Claude Code em **2.1.337** (`latest`) / **2.1.332** (`stable`). O Thinker fixa `claude-cli/2.1.318`, Stainless `0.80.0` e runtime `v24.14.0`. O cliente atual usa Stainless `0.128.0` e runtime `v26.12.1` (Bun 1.4.6). O servidor tem **versão mínima de cliente por modelo** (400 `claude_code_version_too_old`), então um UA velho pode ter modelos novos recusados (G2, #659).
- Nesta revisão o código do cliente foi lido (binário Bun do pacote npm; mapa em [`fontes/claude-code.md`](../fontes/claude-code.md)). Hosts de OAuth, escopos, cabeçalhos de cota e o endpoint de uso agora têm âncora no código.
- Cota: a assinatura se lê de dois jeitos sem gastar inferência extra: cabeçalhos `anthropic-ratelimit-unified-*` em toda resposta e `GET https://api.anthropic.com/api/oauth/usage` (não documentado; exige o escopo `user:profile`, que o `setup-token` **não** tem).
- Revisão de 2026-12-09: `latest` segue 2.1.337; `next` é 2.1.340 (mesma identidade: Stainless `0.128.0`, runtime `v26.12.1`). Desde 2.1.339 o binário é compilado AOT e as âncoras `var …=` do mapa deixaram de existir; os valores foram conferidos por busca de strings.
- O Thinker já esfria a rota pelo `unified-reset` (G7, v0.48.5) e lê/consulta a cota (G5, v0.49.0 a v0.50.1). Lacuna nova: o sufixo de cabeçalho `7d_oi` é a semanal **com overage**, não a de Opus (G8, #722). Seguem abertas G2 (#659) e G6 (#660).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Claude Code repository and CHANGELOG | <https://github.com/anthropics/claude-code> | CHANGELOG até 2.1.340 (2026-12-08) |
| npm @anthropic-ai/claude-code (version for user agent) | <https://www.npmjs.com/package/@anthropic-ai/claude-code> | latest 2.1.337, stable 2.1.332, next 2.1.340 (`npm view`, 2026-12-09) |
| Binário do Claude Code (código do cliente, minificado) | `@anthropic-ai/claude-code-linux-x64@2.1.337`; mapa [`fontes/claude-code.md`](../fontes/claude-code.md) | 2.1.337 (`GIT_SHA 880a43ce`, build 2026-12-04); 2.1.340 (`next`, AOT, sem as âncoras `var`) lido por strings em 2026-12-09 |
| Using Claude Code with Pro or Max | <https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan> | página datada 2026-10-30, sem mudança em 2026-12-09 |
| Consumer terms | <https://www.anthropic.com/legal/consumer-terms> | vigência 2025-10-08 (sem mudança em 2026-12-09) |
| Leitores de terceiros do endpoint de uso (pistas) | crates `cship`, `clauth`, `claude-usage`, `ai-usagebar` em docs.rs | lidos por busca em 2026-12-07 `(não confirmado)` |

## Contrato

### Planos

Fonte: artigo de suporte (2026-10-30) e CHANGELOG.

- Pro, Max e Ultra cobrem Claude web/desktop/mobile e o Claude Code; os limites são **compartilhados** entre apps e Claude Code. Team e Enterprise têm outro fluxo.
- Janelas: Pro e Max têm sessão de **5 horas** e **semanal**. Max tem ainda uma **semanal de Fable**. Ultra tem semanal e semanal de Fable, sem a de 5 h (contas verificadas). O artigo não distingue Max 5x de 20x nem publica números absolutos.
- "Wrap-up": ao estourar a de 5 h no meio de uma resposta, o cliente pode terminar o passo atual. Conta no semanal; Pro uma vez por semana, Max a cada estouro.
- Usage credits (overage, cobrados a preço de API): Pro após 5 h ou semanal; Max após 5 h, semanal ou semanal de Fable; Ultra após semanal ou Fable. Créditos de API mensais inclusos em Max/Ultra/Team **não** valem no Claude Code. Modelos podem exigir usage credits (`credits_required`; Fable no Pro, por exemplo).
- `ANTHROPIC_API_KEY` sobrepõe o login da assinatura no cliente (irrelevante para o Thinker, que nunca manda `x-api-key` na rota de assinatura).
- Modelos no Claude Code (CHANGELOG): Opus 5.5 (`claude-opus-5-5`), Sonnet 5.5 (`claude-sonnet-5-5`), Haiku 5.5 (`claude-haiku-5-5`), Fable 5.2 (`claude-fable-5-2`, padrão de Fable desde 2.1.321, 1M, $8/$40), Fable 5/5.1, Opus 4.8/4.7, Sonnet 5. `/model` deixa de listar modelos aposentados (2.1.336).
- Preços de API de referência (a assinatura não cobra por token): Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50, Fable 5.2 $8/$40 por Mtok.

### Autenticação

Fonte: binário 2.1.337 (âncoras em [`fontes/claude-code.md`](../fontes/claude-code.md)).

| Item | Claude Code 2.1.337 | Âncora |
|---|---|---|
| `client_id` | `9d1c250a-e61b-44d9-88ed-5944d1962f5e` | `CLIENT_ID:"9d1c250a` |
| Authorize (login claude.ai) | `https://claude.com/cai/oauth/authorize` (com flag, `https://claude.ai/oauth/authorize`) | `CLAUDE_AI_AUTHORIZE_URL` |
| Authorize (login Console) | `https://platform.claude.com/oauth/authorize` | `CONSOLE_AUTHORIZE_URL` |
| Token | `POST https://platform.claude.com/v1/oauth/token`, JSON | `TOKEN_URL` |
| Redirect manual | `https://platform.claude.com/oauth/code/callback` (mostra `code#state`) | `MANUAL_REDIRECT_URL` |
| Parâmetros | `code=true`, `client_id`, `response_type=code`, `redirect_uri`, `scope`, `code_challenge` S256, `state` (+ `orgUUID`, `login_hint`, `login_method` opcionais) | `function ARi({codeChallenge` |
| Escopos (login normal) | `org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload` (+ `user:plugins`, `user:privacy_consents:write`) | `n=[iK,jD,NKe,` |
| `setup-token` | `inferenceOnly`: escopo **só `user:inference`**, `expires_in` pedido = 31536000 (1 ano) | `var tXe=31536000` |
| Troca | `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `code_verifier`, `state` | `grant_type:"authorization_code"` |
| Refresh | `grant_type=refresh_token`, `refresh_token`, `client_id`, `scope` (lista de escopos); refresh pode rotacionar | `grant_type:"refresh_token",refresh_token:e` |
| Prefixo do token | `sk-ant-oat01-` ou `sk-ant-oat02-` (CHANGELOG 2.1.332) | — |

- Hosts antigos (`console.anthropic.com` no redirect, `api.anthropic.com/v1/oauth/token`) seguem aceitos? `(não confirmado)`. O Thinker ainda os usa (G3).
- Erros de login: `OAuth token revoked` em 401/403 de token revogado; 403 de região/rede não é falha de login.

### Endpoints

- Inferência: `POST https://api.anthropic.com/v1/messages`, `Authorization: Bearer <token>`, `anthropic-version: 2023-06-01`, `anthropic-beta` com `oauth-2025-04-20`. Sem `x-api-key`.
- Uso do plano: `GET https://api.anthropic.com/api/oauth/usage` (ver "Cotas, créditos e saldo").
- Outros endpoints OAuth do cliente (mesma auth): `/api/oauth/profile`, `/api/oauth/account`, `/api/oauth/claude_cli/roles`, `/api/oauth/claude_cli/create_api_key`, `/v1/models?` (listagem). Não usados pelo Thinker.
- O cliente reenvia sem um beta quando o destino o recusa (2.1.290, 2.1.310, 2.1.314); `prompt-caching-scope` não vai para `ANTHROPIC_BASE_URL` customizado (2.1.307).

### Identificação do cliente

O backend aceita a requisição da assinatura quando ela se parece com o Claude Code / Agent SDK.

| Item | Thinker | Claude Code 2.1.337 | Fonte |
|---|---|---|---|
| `user-agent` | `claude-cli/2.1.318 (external, sdk-cli)` | `claude-cli/2.1.337 (external, <entrypoint>)`; `cli` por padrão, `sdk-cli` pelo Agent SDK, `, agent-sdk/<v>` opcional | âncora ``claude-cli/${`` |
| `x-app` | `cli` | `cli` | CHANGELOG 2.1.285 |
| `x-stainless-package-version` | `0.80.0` | `0.128.0` | `var aG="0.128.0"` |
| `x-stainless-runtime` / `-version` | `node` / `v24.14.0` | `node` / `v26.12.1` (Bun 1.4.6 reporta essa versão) | strings `node/v26.12.1` |
| `anthropic-beta` | `claude-code-20250219,oauth-2025-04-20,context-management-2025-06-27,effort-2025-11-24` | conjunto por requisição de um registro com cerca de 40 flags (`interleaved-thinking-2025-05-14`, `context-1m-2025-08-07`, `prompt-caching-scope-2026-01-05`, `redact-thinking-2026-02-12`, `fast-mode-2026-02-01`, …); o conjunto exato numa requisição de assinatura `(não confirmado)` | `var lYt=A("claude_code"` |
| `anthropic-dangerous-direct-browser-access` | `true` | presente no SDK embutido | string no binário |
| `metadata.user_id` | repassa o do chamador | JSON serializado `{device_id, account_uuid, session_id, …}` | `function PGt(` |
| Bloco de system de identidade | `You are a Claude agent, built on Anthropic's Claude Agent SDK.` | exigência para Sonnet/Opus `(não confirmado)` | `anthropic-adapter.ts:49` |

- **Versão mínima por modelo:** o servidor pode responder 400 com `error_code` `claude_code_version_too_old` ou a mensagem "Claude Code X does not support this model; version Y or newer is required". A versão vem do user agent (G2).
- Cabeçalho opcional `anthropic-usage-limit: slow` pede o modo "lower priority" quando a janela acaba (âncora `var oOt="anthropic-usage-limit"`). O Thinker não usa.
- Cabeçalho `anthropic-usage-limit: extended` pede a zona de graça ("wrap-up"): o servidor só manda `anthropic-ratelimit-unified-grace-*` para requisições que enviaram esse valor (descrição interna no binário 2.1.340, string também presente no 2.1.337). O Thinker não envia.
- Cliente a espelhar: `@anthropic-ai/claude-code`; UA = `stable` do npm (conservador) ou `latest`. O `next` 2.1.340 (2026-12-08) mantém Stainless `0.128.0` e runtime `v26.12.1` e passa a ser compilado AOT (CHANGELOG 2.1.339).

### Clientes permitidos e termos

- Termos de consumo (vigência 2025-10-08, sem mudança): a seção 3 proíbe acesso automatizado (bot, script) exceto por API key ou com permissão explícita. A seção 2 proíbe compartilhar credenciais. Os termos não citam OAuth, Claude Code nem gateways.
- O artigo de suporte trata do Claude Code no terminal e nas IDEs e não autoriza outros clientes. Rotear a assinatura por um gateway que imita o Claude Code é **risco de ação na conta**.
- Para o produto: só para uso pessoal do dono da conta; não compartilhar o token.

### Erros

- **429** com `{"type":"error","error":{"type":"rate_limit_error",...}}`. Distinguir pelos cabeçalhos `unified` (ver abaixo), não pelo corpo.
- **400 `credits_required`**: `error.details` traz `error_code:"credits_required"`, `disabled_reason`, `can_user_purchase_credits`, `has_chargeable_saved_payment_method` (âncora `error_code!=="credits_required"`). O modelo exige usage credits que estão desligados ou acabaram.
- **400 `claude_code_version_too_old`**: cliente abaixo da versão mínima do modelo ou da organização.
- **401**: token expirado ou revogado (`authentication_error`; corpo da sonda abaixo). **403**: revogado (`OAuth token has been revoked`) ou bloqueio de região/rede.
- Outros `error_code` reconhecidos pelo cliente: `extra_usage_out_of_credits`, `spend_limit_reached`, `model_access_suspended`.

### Cotas, créditos e saldo

**1. Modelo de limite.** Assinatura com janelas, sem saldo pré-pago: sessão de 5 h, semanal (todos os modelos), semanais por modelo (`seven_day_opus`, `seven_day_sonnet`, Fable em `limits[]`), e overage pago (usage credits) com teto mensal e créditos em moeda. Números absolutos por plano não são publicados; o servidor só informa percentuais.

**2. Endpoint de consulta (não documentado).**

| Item | Valor | Fonte |
|---|---|---|
| Método/URL | `GET https://api.anthropic.com/api/oauth/usage`; variantes do cliente: `?skip_spend=1`, `?at_wall=1&skip_spend=1`, `?cedar_ember=1&skip_spend=1`, `?kind_fountain=1` | âncora `function yt(e){switch(e.read)` |
| Auth | `Authorization: Bearer <access token OAuth>` + `anthropic-beta: oauth-2025-04-20`; `Content-Type: application/json`; mesmo token da inferência | âncora `"anthropic-beta":uh}}` |
| Escopo | exige **`user:profile`**. Token de `setup-token` (só `user:inference`) não lê o endpoint; o cliente cai para os cabeçalhos (CHANGELOG: "`/usage` keeps the session and weekly bars for setup tokens") | descrição `rate_limits_available` no binário |
| Resposta | `{five_hour, seven_day, seven_day_oauth_apps, seven_day_opus, seven_day_sonnet: {utilization, resets_at} \| null, extra_usage: {is_enabled, monthly_limit, used_credits, utilization, currency, disabled_reason} \| null, limits: [{kind, group, percent, resets_at, severity, is_active, scope:{model|surface:{display_name}}}]}` (mais chaves internas `cinder_cove`, `wattle_ember`) | âncora `five_hour:e.nullish(),seven_day:e.nullish()` |
| Unidades | `utilization` e `percent` em **0–100**; `resets_at` ISO 8601 (UTC); `extra_usage.monthly_limit`/`used_credits` em **unidades menores** da moeda (centavos de USD) | descrições no esquema do SDK |
| `limits[].kind` | `session`, `weekly_all`, `weekly_scoped`, `spend`; `severity` `normal`/`warning`/`critical` | idem |
| Frequência | o cliente reaproveita por 60 s e descarta após 1 h; o endpoint tem rate limit próprio ("temporarily limiting requests to the usage page") e o cliente dá backoff | `var Di=3600000,ir=60000` |
| Custo | não consome inferência | — |

**3. Cabeçalhos da inferência.** Em toda resposta da inferência por assinatura (sucesso e erro; também no início do stream, pois são cabeçalhos HTTP). Âncoras `function Lt(e,o)` e `var $6e=[["five_hour","5h"]`.

| Cabeçalho | Semântica |
|---|---|
| `anthropic-ratelimit-unified-status` | `allowed` \| `allowed_warning` \| `rejected` (estado agregado) |
| `anthropic-ratelimit-unified-reset` | epoch em segundos do reset da janela que manda |
| `anthropic-ratelimit-unified-representative-claim` | janela que manda: `five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`, `seven_day_overage_included`, `overage` |
| Sufixos por janela | `five_hour`→`5h`, `seven_day`→`7d`, `seven_day_overage_included`→`7d_oi`, `overage`→`overage` (âncora 2.1.337 `var $6e=[["five_hour","5h"],["seven_day","7d"],["seven_day_overage_included","7d_oi"],["overage","overage"]]`). **`7d_oi` não é Opus**; as semanais por modelo (`seven_day_opus`, `seven_day_sonnet`, Fable) não têm cabeçalho próprio e só aparecem em `/api/oauth/usage` ou como `representative-claim` |
| `anthropic-ratelimit-unified-{5h,7d,7d_oi,overage}-utilization` | fração **0–1** usada da janela |
| `anthropic-ratelimit-unified-{5h,7d,7d_oi,overage}-reset` | epoch em segundos |
| `anthropic-ratelimit-unified-{5h,7d,7d_oi}-status` | `allowed`/`allowed_warning`/`rejected` por janela |
| `anthropic-ratelimit-unified-{…}-surpassed-threshold` | limiar de aviso ultrapassado (ex. `0.75`, `0.95`) |
| `anthropic-ratelimit-unified-fallback` | `available` quando há modelo de fallback |
| `anthropic-ratelimit-unified-overage-status` / `-reset` / `-utilization` / `-disabled-reason` | estado dos usage credits; `disabled-reason` ex.: `out_of_credits`, `org_level_disabled`, `org_spend_cap_reached`, `overage_not_provisioned`, `member_zero_credit_limit` |
| `anthropic-ratelimit-unified-overage-{in-use,scope,group,period,period-monthly-utilization,period-channel-utilization,daily-cap-paused}` | detalhes do overage (Team/Enterprise e grupos) |
| `anthropic-ratelimit-unified-upgrade-paths` | lista separada por vírgula de upgrades oferecidos |
| `anthropic-ratelimit-unified-grace-{status,5h-utilization,7d-utilization}` | zona de "wrap-up" |
| `anthropic-ratelimit-unified-slow-*` | modo "lower priority" (`-status`, `-budget-utilization`, `-budget-reset`, `-retry-after`, `-max-wait`, `-offer`) |

`status=rejected` com `overage-status` `allowed`/`allowed_warning` quer dizer que a janela do plano acabou mas a requisição foi aceita e paga com usage credits. Os cabeçalhos `anthropic-ratelimit-requests-*`/`tokens-*` são da API por chave, não da assinatura.

**4. Erros de cota.**
- Janela esgotada: **429** `rate_limit_error` + `unified-status: rejected` + `unified-reset` (horário do reset) + `representative-claim` (qual janela). Se `retry-after` vem junto `(não confirmado)`.
- Modelo que exige créditos desligados ou acabados: **400** `error.details.error_code = credits_required` (com `disabled_reason`).
- Créditos acabaram no meio do uso: `extra_usage_out_of_credits`; teto de gasto: `spend_limit_reached`.
- Rate limit comum (burst, sobrecarga): 429 sem `unified-status: rejected`, ou 529 `overloaded_error`.
- O cliente também faz uma **sonda de cota** (`messages.create` com `max_tokens:1` e texto `quota`, âncora `source:"quota_check"`) para ler os cabeçalhos quando não tem dado. Isso gasta um pouco de cota.

**5. Terceiros (pistas).** Crates `cship`, `clauth`, `claude-usage`, `ai-usagebar` e `burnrate` (docs.rs) chamam o mesmo `GET /api/oauth/usage` com `anthropic-beta: oauth-2025-04-20` e tratam `utilization` como 0–100. Confirmado agora pelo binário oficial.

**6. Recomendação para o Thinker.**
- **Leitura passiva de cabeçalhos** (todas as credenciais, inclusive `setup-token`): guardar por conexão o último `unified-5h/7d/7d_oi/overage-utilization`, `-reset`, `-status`, `representative-claim` e `overage-status` de cada resposta da assinatura. Custo zero, sem risco extra de ToS. Mostrar 5 h, semanal e overage em %.
- **Polling de `/api/oauth/usage`** só para logins OAuth do Thinker (escopo `user:profile` presente): sob demanda no painel, com cache de pelo menos 60 s (sugestão: 5 min) e backoff em 429. Traz semanais por modelo e o gasto de usage credits em centavos. Riscos: endpoint não documentado e instável, e chamadas que não vêm do Claude Code aumentam a exposição de conta.
- **Cooldown**: usar `unified-reset` no 429 com `status=rejected` (G7).
- Não fazer a "sonda de cota" por inferência: gasta cota.

**7. O que o Thinker faz hoje.** Ver "Como o Thinker implementa hoje" (cooldown por `unified-reset`, leitura passiva dos cabeçalhos e consulta de `/api/oauth/usage`). Erro de mapeamento de `7d_oi` em G8.

### Formato na rede

Base: [Anthropic Messages](../api/api-anthropic.md#formato-na-rede). Só diferenças.

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Auth `Authorization: Bearer <sk-ant-oat…>` em vez de `x-api-key`; `anthropic-beta` precisa conter `oauth-2025-04-20` (e o cliente sempre manda `claude-code-20250219`); cabeçalhos de identidade da tabela "Identificação do cliente". `metadata.user_id` do cliente é JSON serializado. Bloco de identidade do Agent SDK como primeiro bloco de `system` `(não confirmado)` | binário 2.1.337 (`"anthropic-beta":uh`, `var lYt`, `function PGt(`) | sonda 2026-12-07: POST sem credencial com `anthropic-beta: claude-code-20250219,oauth-2025-04-20` → 401 |
| Resposta | Sem diferenças no corpo. Cabeçalhos extras `anthropic-ratelimit-unified-*` (ver "Cotas, créditos e saldo") | binário 2.1.337 (`function Lt(e,o)`) | não verificado em produção (a sonda sem credencial não traz cabeçalhos `unified`) |
| Uso | Sem diferenças conhecidas | binário 2.1.337 | não verificado em produção |
| Stream | Sem diferenças conhecidas; cabeçalhos `unified` chegam na resposta HTTP antes do primeiro evento | binário 2.1.337 | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | — | não verificado em produção |
| Raciocínio | Sem diferenças conhecidas; betas de raciocínio (`interleaved-thinking`, `redact-thinking-2026-02-12`, `thinking-token-count-2026-05-13`) dependem do conjunto de betas enviado | binário 2.1.337 (`var lYt`) | não verificado em produção |
| Erro | Corpo `{"type":"error","error":{type,message[,details]},"request_id"}`; `details.error_code` próprio da assinatura (`credits_required`, `claude_code_version_too_old`, `extra_usage_out_of_credits`, `spend_limit_reached`). Sem credencial: 401 `authentication_error` "x-api-key header is required", cabeçalhos `request-id`, `x-should-retry: false` | binário 2.1.337 (`error_code!=="credits_required"`, `claude_code_version_too_old`) | sonda 2026-12-07 (401 sem credencial) |

#### GET /api/oauth/usage (sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, sem corpo; `Authorization: Bearer`, `anthropic-beta: oauth-2025-04-20` | binário 2.1.337 (`fetchUtilization: GET`) | não verificado em produção |
| Resposta | `{five_hour, seven_day, seven_day_oauth_apps, seven_day_opus, seven_day_sonnet, extra_usage, limits[]}` (ver tabela acima) | binário 2.1.337 | não verificado em produção |
| Erro | 401 (token inválido ou sem escopo); 429 do próprio endpoint ("limiting requests to the usage page") | binário 2.1.337 | não verificado em produção |

## Como o Thinker implementa hoje

- Configuração (`packages/shared/src/subscription/configs.ts:6-46`): rótulo `Claude Max / Pro subscription`, modo `token`, comando `claude setup-token`, prefixo `sk-ant-oat`. Lista curada sem descoberta: `claude-fable-5`, `claude-fable-5-1`, `claude-opus-4`, `claude-sonnet-4`, `claude-haiku-4`, `claude-opus-5`, `claude-opus-5-5`, `claude-sonnet-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` (falta `claude-fable-5-2`, G6). Janela padrão 200K; 1M para `claude-fable-5`, `claude-haiku-5-5`, `claude-opus-4-7`, `claude-opus-4-8`, `claude-opus-5`, `claude-sonnet-5` e derivados por prefixo.
- OAuth (`packages/backend/src/routing/oauth/anthropic/anthropic-oauth.config.ts:15-23`; URLs em `packages/backend/src/routing/provider-urls/provider-url-constants.ts:24-28`): authorize `https://claude.ai/oauth/authorize`, token `https://api.anthropic.com/v1/oauth/token`, redirect `https://console.anthropic.com/oauth/code/callback`, scope `org:create_api_key user:profile user:inference`. URLs editáveis por conta (ADR 0012, `anthropic-oauth.service.ts:37-45`). Authorize em `anthropic-oauth.service.ts:128-139`; `User-Agent: anthropic` nas chamadas de token (`:74`); refresh sem `scope` (`:233-252`). Token guardado como blob `{t, r, e}`; token de `setup-token` usado como veio.
- Inferência: `anthropic` → `https://api.anthropic.com/v1/messages` (`provider-endpoints.ts:307-312`); assinatura usa `buildClaudeCodeSubscriptionHeaders` (`provider-endpoints.ts:194-197`, `subscription-clients.ts:88-105`).
- Valores fixados (`subscription-clients.ts:52-60`): `claude-cli/2.1.318 (external, sdk-cli)`, Stainless `0.80.0`, runtime `v24.14.0`, betas `claude-code-20250219, oauth-2025-04-20, context-management-2025-06-27, effort-2025-11-24`; `x-stainless-timeout: 600`, `x-stainless-helper-method: stream`.
- Bloco de identidade como primeiro bloco de system (`anthropic-adapter.ts:46-49`). Mescla de `anthropic-beta` do chamador (`anthropic-beta.ts`); sem retry sem o beta recusado.
- Cooldown de cota (`packages/backend/src/routing/proxy/quota-reset.ts:210-243`, v0.48.5): 429 com `unified-status: rejected` esfria até `unified-reset` (ou o `-reset` da janela do `representative-claim`); escopo `connection` só para `five_hour`/`seven_day`, `model` para o resto; mapeia `seven_day_opus`→`7d_oi` (`:227-228`, errado, G8). 400 `credits_required` esfria o modelo (`:241`).
- Leitura passiva (`packages/backend/src/quota/quota-header-reader.ts:60-80`, v0.49.0): lê `anthropic-ratelimit-unified-*` de toda resposta; rótulo `7d_oi` = `Weekly (Opus)` (`:66`, errado, G8). Retrato por conexão em `provider_quota_snapshots`, painel **Quota**.
- Consulta (`packages/backend/src/quota/poll/client-adapters.ts:116-215`, v0.50.0/v0.50.1, ADR 0017): `GET <origem>/api/oauth/usage` com `authorization`, `user-agent` do Claude Code e só o beta `oauth-*` (`:137-150`); mínimo 5 min; não consulta com setup-token (`:161`). Grava `seven_day_opus` e `weekly_scoped` de Opus com o id `7d_oi` (`:121`, `:202`), colidindo com a janela de overage dos cabeçalhos (G8).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/provider-urls/provider-url-constants.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/anthropic-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/oauth-credentials.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/oauth/anthropic/` (config, service, controller)
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/poll/client-adapters.ts` ([ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md); `THINKER_QUOTA_POLLING=false` desliga)


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Janelas de 1M de Fable 5/5.1, Haiku 5.5 e Opus 4.7 não mapeadas. | providers | [#323](https://github.com/patrickbrandao/thinker/issues/323) | resolvida (janela de contexto por modelo) |
| G2 | degradação | UA `claude-cli/2.1.318`, Stainless `0.80.0`, runtime `v24.14.0` (`subscription-clients.ts:52-54`); atual 2.1.337/stable 2.1.332, Stainless `0.128.0`, runtime `v26.12.1`. O servidor tem versão mínima de cliente por modelo (400 `claude_code_version_too_old`), então um UA velho pode perder modelos novos. Atualizar; opcionalmente tratar esse 400 com mensagem clara. | providers | [#659](https://github.com/patrickbrandao/thinker/issues/659) | aberta |
| G3 | oportunidade | OAuth do Thinker usa authorize `claude.ai/oauth/authorize`, token `api.anthropic.com/v1/oauth/token` e redirect `console.anthropic.com/oauth/code/callback`; o cliente usa `claude.com/cai/oauth/authorize`, `platform.claude.com/v1/oauth/token` e `platform.claude.com/oauth/code/callback`, e manda `scope` no refresh. Hosts antigos ainda aceitos `(não confirmado)`. | providers | — | aberta |
| G4 | oportunidade | O cliente reenvia sem o beta recusado; o Thinker não, e `effort-2025-11-24` fixo pode falhar em modelo sem suporte. | providers | — | aberta |
| G5 | oportunidade | Mostrar o uso da assinatura: (a) leitura passiva de `anthropic-ratelimit-unified-*` em toda resposta (funciona com `setup-token`); (b) `GET /api/oauth/usage` para logins OAuth com `user:profile` (semanais por modelo, gasto de usage credits). Ver "Cotas, créditos e saldo". | backend-dev, frontend-dev | — | resolvida em v0.49.0 (#669) e v0.50.0/v0.50.1 (#670, #671) |
| G6 | degradação | `claude-fable-5-2` (Fable padrão desde 2.1.321, 1M) falta em `knownModels` (`configs.ts:13-35`); a lista curada é a única fonte de modelos da assinatura. | providers | [#660](https://github.com/patrickbrandao/thinker/issues/660) | aberta |
| G7 | degradação | 429 de janela esgotada (`unified-status: rejected`, reset em `unified-reset`) não é reconhecido como cota; vira cooldown de ≤ 5 min / 15 s e a rota é testada de novo por horas (`quota-reset.ts:23-24,117-134`, `proxy-fallback.service.ts:1062-1101`). Usar os cabeçalhos `unified` para o cooldown. | backend-dev | [#661](https://github.com/patrickbrandao/thinker/issues/661) | resolvida em v0.48.5 (#668) |
| G8 | degradação | O sufixo `7d_oi` dos cabeçalhos `unified` é `seven_day_overage_included` (semanal com overage), não Opus. O Thinker rotula `7d_oi` como `Weekly (Opus)` (`quota-header-reader.ts:66`), grava a semanal de Opus de `/api/oauth/usage` com o mesmo id (`client-adapters.ts:121,202`), mapeia o claim `seven_day_opus`→`7d_oi` no cooldown e põe `seven_day_overage_included`/`overage` em escopo `model` em vez de `connection` (`quota-reset.ts:222-240`). Corrigir rótulo, ids e mapeamento. | backend-dev | [#722](https://github.com/patrickbrandao/thinker/issues/722) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (só documentação, CHANGELOG e npm). Claude Code 2.1.318. Lacunas G1 a G5; issue #323 para G1.
- 2026-12-07: revisão completa com leitura do binário 2.1.337 (mapa `fontes/claude-code.md`). Novos: hosts e escopos OAuth atuais, `setup-token` só com `user:inference` por 1 ano, Stainless 0.128.0 / runtime v26.12.1, versão mínima de cliente por modelo, Fable 5.2, prefixo `oat02-`, seção "Cotas, créditos e saldo" (endpoint `/api/oauth/usage` e cabeçalhos `anthropic-ratelimit-unified-*`), "Formato na rede" escrito com sonda sem credencial. G1 marcada resolvida; G2 sobe para degradação (#659); G6 (#660) e G7 (#661) novas.
- 2026-12-09: revisão periódica. `latest` segue 2.1.337; `next` 2.1.340 lido (AOT desde 2.1.339; identidade igual). G5 e G7 marcadas resolvidas (v0.48.5 a v0.50.1); G8 nova (#722): `7d_oi` é a semanal com overage, não Opus. Acrescentados `anthropic-usage-limit: extended` (zona de graça) e a variante `?kind_fountain=1` do endpoint de uso. Artigo de suporte e termos sem mudança.
