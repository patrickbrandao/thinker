---
id: sub-minimax
categoria: assinatura
entidade: MiniMax M Plan (antigo Coding Plan / Token Plan)
agente: sub-minimax
thinker_ids: [minimax]
revisado_em: 2026-12-09
versao_observada: docs platform.minimax.io 2026-12-09; mmx-cli v1.0.31 (2026-12-04)
---

# MiniMax M Plan (assinatura)

Especificação mantida pelo agente `sub-minimax` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O "Coding Plan" virou **M Plan** (a URL antiga `/docs/coding-plan/intro` serve a página do M Plan; a CLI e os códigos de erro ainda dizem "Token Plan"). Quatro níveis: **Go** (1x), **Explore** (3x), **Build** (7,5x) e **Scale** (11,5x, sem janela de 5 h). Preço mensal regular: Go US$ 22, Explore US$ 55, Build US$ 132 (Scale não publicado na doc).
- Texto: **MiniMax-M4** (novo, 2026-12-03) e **MiniMax-M3.1-Flash** em todos os níveis. M4 consome só a cota semanal; M3.1 Flash consome a de 5 h e a semanal.
- Acesso por **chave do M Plan** (`sk-cp-...`) em `https://api.minimax.io/anthropic` (Messages) ou `/v1` (Chat Completions). O app oficial **MiniMax Code** entra por login; a CLI oficial `mmx` usa device code em `account.minimax.io`.
- Restante da cota: `GET {api}/v1/token_plan/remains` com a mesma chave (ou token OAuth), sem custo; responde janela de 5 h e semanal por modelo com horários de reset em ms epoch. Erros vêm em **HTTP 200** com `base_resp`.
- Na rota Anthropic (a que o Thinker usa), a janela esgotada (2056) chega como **429 `rate_limit_error`** com `resets at <ISO> (2056)` na mensagem. O Thinker já lê esse sufixo (G3 resolvida) e já consulta `token_plan/remains` (G4 resolvida); falta o `MiniMax-M4` no catálogo (G6).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| M Plan: introdução, FAQ, uso | <https://platform.minimax.io/docs/m-plan/intro.md>, `faq.md`, `usage-rules.md` | docs 2026-12-09 |
| M Plan: migração do Token Plan, oferta fora de pico | <https://platform.minimax.io/docs/m-plan/token-plan-notice.md>, `off-peak-offer.md` | docs 2026-12-09 |
| M Plan: guias por ferramenta (Claude Code, Codex, OpenCode, outras) | <https://platform.minimax.io/docs/m-plan/other-tools.md> | docs 2026-12-09 |
| Referência Anthropic Messages (OpenAPI 1.0.0 embutido) | <https://platform.minimax.io/docs/api-reference/text-chat-anthropic.md> | docs 2026-12-09 |
| Códigos de erro | <https://platform.minimax.io/docs/api-reference/errorcode.md> | docs 2026-12-09 |
| Limites de taxa | <https://platform.minimax.io/docs/guides/rate-limits.md> | docs 2026-12-09 |
| M Plan: oferta mensal (encerrada) e guia de combinação de modelos | <https://platform.minimax.io/docs/m-plan/monthly-offer.md>, `model-pairing-guide.md` | docs 2026-12-09 |
| Notas de modelos | <https://platform.minimax.io/docs/release-notes/models.md> | última entrada 2026-12-03 (M4), sem novidade em 2026-12-09 |
| Índice da doc | <https://platform.minimax.io/docs/llms.txt> | 2026-12-09 |
| Código da CLI oficial `mmx` ([mapa de fontes](../fontes/mmx-cli.md)) | <https://github.com/MiniMax-AI/cli> | tag v1.0.31, commit 95de8fe, 2026-12-04 (ainda a última em 2026-12-09) |
| Relato de 2056 na rota Anthropic | <https://github.com/MiniMax-AI/MiniMax-M2.7/issues/36> | 2026-05-15 (comunidade) |
| CodexBar (leitor de cota de terceiros) | <https://github.com/steipete/CodexBar/blob/main/docs/minimax.md> | main, 2026-12-07 |
| Termos de uso | <https://platform.minimax.io/docs/guides/terms-of-service.md> | não lido (página renderizada por JS; não confirmado) |

## Contrato

### Planos

Fonte: [intro](https://platform.minimax.io/docs/m-plan/intro.md), [FAQ](https://platform.minimax.io/docs/m-plan/faq.md), 2026-12-07.

| Nível | Cota relativa ao Go | Texto | Vídeo | Imagem | Janela de 5 h |
|---|---|---|---|---|---|
| Go | 1x | M4, M3.1 Flash | não incluso | H3 Image | sim (exceto M4/imagem/vídeo) |
| Explore | 3x | M4, M3.1 Flash | H3 | H3 Image + Highspeed | sim (idem) |
| Build | 7,5x | M4, M3.1 Flash | H3 | H3 Image + Highspeed | sim (idem) |
| Scale | 11,5x | M4, M3.1 Flash | H3 | H3 Image + Highspeed | não, só semanal |

- Fala, busca web e entendimento multimodal inclusos em todos.
- Preço mensal regular: Go US$ 22, Explore US$ 55, Build US$ 132; Scale sem preço na doc ([monthly-offer](https://platform.minimax.io/docs/m-plan/monthly-offer.md), 2026-12-09; a oferta de 50% no 1º mês acabou em 2026-10-14).
- Cobrança anual: paga 10 meses, ganha 2.
- **Créditos** (1 ano de validade, compráveis sem assinatura) cobrem o excedente depois da cota, ao preço da API; consumo automático ligável/desligável nas configurações. A chave do plano nunca cobra o saldo pay-as-you-go.
- **Token Plan** (Plus/Max/Ultra) deixou de ser vendido; assinantes podem manter (com benefícios antigos: "∞" e semanal 150%) ou migrar ([token-plan-notice](https://platform.minimax.io/docs/m-plan/token-plan-notice.md)).
- Oferta fora de pico (23h–9h UTC+8, 0,5x da cota para LLM) vale **só no MiniMax Code**, não para chave usada em outras ferramentas ([off-peak-offer](https://platform.minimax.io/docs/m-plan/off-peak-offer.md)).
- "Uso individual e interativo"; produção deve usar pay-as-you-go.

### Autenticação

1. **Chave do M Plan** (colada), em <https://platform.minimax.io/console/plan>. Prefixo `sk-cp-` (a `mmx` v1.0.31 distingue `sk-cp-` de `sk-api-`, `src/client/endpoints.ts:65`). Enviada como `Authorization: Bearer` (a referência Anthropic também aceita `x-api-key`; a `mmx` usa `x-api-key` no chat, `src/commands/text/chat.ts:252`).
2. **Device code da `mmx`** (v1.0.31, sem mudança desde v1.0.28; ver [mapa](../fontes/mmx-cli.md)):
   - hosts `https://account.minimax.io` (global) e `https://account.minimaxi.com` (CN);
   - `POST {host}/oauth2/device/code` (form): `client_id=659cf4c1-615c-45f6-a5f6-4bf15eb476e5`, `scope=openid profile coding_plan`, PKCE S256, `state`; resposta `user_code`, `verification_uri`, `expired_in` (ms absolutos), `interval` (ms);
   - `POST {host}/oauth2/token`: `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `client_id`, `user_code`, `code_verifier`; `status` `pending`/`success`; sucesso traz `access_token`, `refresh_token`, `expired_in`, `resource_url` opcional;
   - refresh: mesmo endpoint com `grant_type=refresh_token`; 4xx = sessão perdida; renova 5 min antes; mantém o refresh anterior se o novo vier vazio; v1.0.29 passou a coalescer refreshes concorrentes;
   - o token OAuth vai como Bearer; `resource_url` vira a base de **todas** as chamadas (host nu, a `mmx` concatena `/anthropic/v1/messages` e `/v1/token_plan/remains`; `src/config/loader.ts:85-90`).
3. **Login no MiniMax Code** (app fechado). Não documentado.

### Endpoints

| Uso | URL |
|---|---|
| Messages (Anthropic) | `POST https://api.minimax.io/anthropic/v1/messages` |
| Chat Completions (OpenAI) | base `https://api.minimax.io/v1` |
| Responses (OpenAI) | listado no índice (`responses-create.md`); não detalhado aqui |
| Modelos | `GET https://api.minimax.io/anthropic/v1/models` e `/v1/models` (401 sem chave) |
| Cota | `GET {api}/v1/token_plan/remains` (ver "Cotas, créditos e saldo") |
| Busca web / visão do plano | `{base}/v1/coding_plan/search`, `/v1/coding_plan/vlm` (mmx v1.0.31 `src/client/endpoints.ts:50-54`) |
| Região China | `mmx` usa `https://api.minimax.cn`; `api.minimaxi.com` (usado pelo Thinker) também responde (sonda 2026-12-07, mesmo corpo `1004`) |

### Identificação do cliente

- Nenhum header obrigatório documentado além da credencial e `anthropic-version`. Sem gate de versão ou beta flag.
- A `mmx` envia `User-Agent: mmx-cli/<versão>` (`src/client/http.ts:103`). Sem indício de checagem de UA (não confirmado).
- Cliente a espelhar: nenhum exigido; referência `mmx-cli` v1.0.31.

### Clientes permitidos e termos

- A doc aceita qualquer ferramenta compatível com os protocolos Anthropic ou OpenAI (Claude Code, Codex, Cursor, OpenCode, Pi, Hermes Agent, OpenClaw, Xcode, Zed, Kilo Code, Dify...). Um gateway se enquadra em "outras ferramentas". O uso é compartilhado entre todas as ferramentas.
- "Uso individual e interativo"; não compartilhar a chave. Cláusula de revenda/proxy: não confirmada.

### Modelos e parâmetros (rota Anthropic)

Fonte: [referência Messages](https://platform.minimax.io/docs/api-reference/text-chat-anthropic.md), 2026-12-07.

| Modelo | No plano | Contexto | `max_tokens` (recomendado / máx.) | Raciocínio |
|---|---|---|---|---|
| `MiniMax-M4` | sim, só cota semanal | 1M (mmx `src/agent/types.ts:37`); o MiniMax Code oferece 400K (padrão) ou 1M, e o guia de outras ferramentas configura 512K ([model-pairing-guide](https://platform.minimax.io/docs/m-plan/model-pairing-guide.md), [other-tools](https://platform.minimax.io/docs/m-plan/other-tools.md), 2026-12-09) | 131072 / 262144 | sempre ligado; `thinking.type` só `adaptive`; `output_config.effort` `low..max` (padrão `max`) |
| `MiniMax-M3.1-Flash` | sim, 5 h + semanal | 1M (doc recomenda configurar 512K no cliente; padrão 512K no MiniMax Code) | 131072 / 524288 | idem M4 |
| `MiniMax-M3` | não listado no plano (só no enum da API) | n/d | 131072 / 524288 | desligado por padrão; `adaptive` liga; ignora `effort` |

### Cotas e uso

Fonte: [usage-rules](https://platform.minimax.io/docs/m-plan/usage-rules.md), [FAQ](https://platform.minimax.io/docs/m-plan/faq.md), [rate-limits](https://platform.minimax.io/docs/guides/rate-limits.md), 2026-12-07.

- Janela de **5 h** (Go/Explore/Build; todos os modelos exceto M4, imagem e vídeo) e **semanal** de 7 dias (todos os níveis e modelos). Ambas começam no primeiro uso e resetam no fim fixo da janela (ex.: 10:00 → 15:00, mesmo que esgote às 12:00), independentes entre si. Sobra não acumula.
- Divergência na doc: usage-rules diz que, esgotada a janela de 5 h, M4/imagem/vídeo continuam disponíveis; a FAQ diz que "todos os modelos" esperam o reset da cota esgotada. Tratar como: M4 segue disponível até a semanal acabar (coerente com "M4 não consome a de 5 h"), não confirmado ao vivo.
- O consumo por requisição depende do modelo (M4 gasta mais rápido), contexto, complexidade e esforço de raciocínio; não há contagem em tokens publicada.
- Limite de taxa separado: `MiniMax-M4`, `MiniMax-M3.1-Flash`, `MiniMax-M3`: 200 RPM e 10.000.000 TPM; pode apertar em pico, recupera em ~1 min.

### Erros

Fonte: [errorcode](https://platform.minimax.io/docs/api-reference/errorcode.md) (2026-12-07). Nos endpoints nativos os códigos vêm em `base_resp.status_code`, com **HTTP 200** (sonda 2026-12-07 em `/v1/token_plan/remains`). Na rota Anthropic vêm no envelope `{"type":"error","error":{type,message},"request_id"}` com o código numérico ao fim da mensagem, ex. `... resets at 2026-05-15T15:00:00Z (2056)` com HTTP 429 `rate_limit_error` ([relato](https://github.com/MiniMax-AI/MiniMax-M2.7/issues/36), não confirmado por captura).

| Código | Significado | Ação sugerida |
|---|---|---|
| 1002 | rate limit | retry com espera |
| 1004 / 2049 | não autorizado / chave inválida | reautenticar |
| 1008 | saldo insuficiente (pay-as-you-go) | n/a para chave do plano |
| 2053 | créditos insuficientes | fim de cota |
| 2056 | cota esgotada (janela de 5 h; mensagem traz `resets at <ISO>`) | cooldown até o reset; M4 ainda pode servir |
| 2057 | chave não é do M Plan | usar a chave do plano |
| 2061 / 2068 | plano/nível não inclui o modelo (2068 vem como 402 nas rotas de imagem, mmx `src/errors/api.ts:84`) | trocar de modelo/plano |
| 2062 | limite de taxa do M Plan; em `/token_plan/remains`, sem assinatura ativa | retry curto |
| 2067 | cota esgotada e consumo automático de créditos desligado | fim de cota até o reset |
| 2069 | modelo aposentado | trocar de modelo |
| 2022 | modelo não existe | |
| 2045 / 2046 / 2047 | crescimento brusco de requisições/tokens/conexões | suavizar |
| 2064 / 2066 | carga alta / timeout | retry |

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Assinatura mensal/anual com cota relativa (1x/3x/7,5x/11,5x) medida em duas janelas: 5 h (exceto Scale e exceto M4/imagem/vídeo) e semanal. Excedente vai para **créditos** pré-pagos (1 ano de validade, cobrados ao preço da API), se o consumo automático estiver ligado; senão 2067. Rate limit separado (200 RPM / 10M TPM por modelo de texto). Não há tier gratuito no plano.

**2. Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Doc |
|---|---|---|---|
| `GET https://api.minimax.io/v1/token_plan/remains` (CN: `api.minimax.cn` ou `api.minimaxi.com`; a FAQ usa `https://www.minimax.io/v1/token_plan/remains`) | a mesma de inferência: `Authorization: Bearer <sk-cp-...>` ou token OAuth (a `mmx` usa `{resource_url}/v1/token_plan/remains`) | `{model_remains:[...], base_resp:{status_code,status_msg}}` | FAQ (curl) + mmx v1.0.31 `src/client/endpoints.ts:57`, `src/types/api.ts:399-433` |
| `GET {api}/account/query_balance` | só chave pay-as-you-go `sk-api-` (a `mmx` escolhe por prefixo) | `available_amount`, `cash_balance`, `voucher_balance`, `credit_balance`, `owed_amount` (strings), `balance_alert_*` | não documentado; mmx `src/client/endpoints.ts:61-91` (assunto de `api-minimax`) |
| Console: `/backend/account/token_plan/remains_percent` (CN) e legado `/v1/api/openplatform/coding_plan/remains` | cookie de sessão do console | percentuais usado/total por janela | não documentado; só CodexBar (não confirmado) |

Campos de cada item de `model_remains` (mmx `src/types/api.ts:415-433`): `model_name`; janela atual `start_time`, `end_time` (ms epoch), `remains_time` (ms até o reset); `current_interval_total_count`, `current_interval_usage_count`, `current_interval_remaining_percent`, `current_interval_status`; semanal `weekly_start_time`, `weekly_end_time`, `weekly_remains_time`, `current_weekly_total_count`, `current_weekly_usage_count`, `current_weekly_remaining_percent`, `current_weekly_status`; `weekly_boost_permille` (multiplicador de exibição, 1500 = 150%, benefício do Token Plan antigo).

- Status: 1 normal, 2 esgotado, 3 ilimitado; status 3 nas duas janelas com totais 0 significa "modelo fora do plano" (mmx `src/output/quota-table.ts:99-111`).
- **Unidade**: contagens abstratas ("prompts"/unidades de cota), não tokens. `*_usage_count` é ambíguo: respostas antigas trazem **restante**, novas podem trazer **usado**; a `mmx` decide comparando com `*_remaining_percent` (tolerância 1 ponto) e, sem percentual, assume restante (`src/utils/quota.ts:9-51`). Use o percentual como verdade.
- O comprimento da janela sai de `end_time - start_time` (5 h, ou 1 semana no Scale). Horários em ms epoch UTC, sem fuso a converter.
- Erros em **HTTP 200** com `base_resp.status_code != 0` (sonda 2026-12-07: sem credencial → `1004 login fail...`); 2062 = sem assinatura ativa; 2057 = chave não é do plano.
- Custo: nenhum documentado; a `mmx` chama logo após o login (`src/commands/auth/login.ts:64`) e o usa como sonda de região/credencial (`src/config/detect-region.ts:20-60`), indício de que é barato e não conta como uso. Frequência razoável: 1 a 5 min por credencial (sem limite publicado; não confirmado).
- `www.minimax.io` passa por Akamai bot manager (define cookies `_abck`, `bm_sz` na sonda); `api.minimax.io` não. Preferir `api.*`. CodexBar relata fallback quando o host global devolve 404 (não confirmado).

**3. Cabeçalhos de resposta da inferência.** Nenhum cabeçalho de cota/limite documentado. A sonda 401 na rota Anthropic trouxe só `trace-id`, `minimax-request-id`, `alb_request_id`, `cache-control` (sem `x-ratelimit-*`, `anthropic-ratelimit-*` nem `retry-after`). Em respostas 200 e 429 reais: desconhecido (captura pedida).

**4. Erros de cota.** Janela esgotada: 2056 (429 `rate_limit_error` na rota Anthropic, reset em `resets at <ISO>Z` na mensagem). Cota + créditos esgotados com consumo automático desligado: 2067 (formato na rota Anthropic não confirmado). Créditos insuficientes: 2053. Rate limit comum: 1002/2062 (também 429 `rate_limit_error`, sem horário). Para distinguir: o código entre parênteses no fim da mensagem. Horário de reset: na mensagem do 2056, ou `remains_time`/`end_time` do endpoint de cota.

**5. Terceiros.** CodexBar lê `token_plan/remains` com `sk-cp-` (override `MINIMAX_REMAINS_URL`) e endpoints de console por cookie; `pi-minimax-usage` (extensão do Pi) e `minimax-remaining-mcp` fazem polling do mesmo endpoint (não confirmado, só README). O endpoint em si está confirmado pela FAQ e pelo código da `mmx`.

**6. Recomendação para o Thinker.**
- **Polling** de `GET https://api.minimax.io/v1/token_plan/remains` (ou `api.minimaxi.com` em região `cn`; para OAuth, a origem do `resource_url`) com a credencial já guardada, a cada ~5 min e sob demanda no painel; mostrar por modelo `%` restante e reset da janela de 5 h e semanal; usar `current_*_status == 2` para pré-esfriar a rota do modelo afetado até `end_time` (M3.1 Flash), mantendo M4 se a semanal tiver saldo.
- **Passivo**: parsear o 2056/2067 da rota Anthropic (G3) para cooldown até `resets at`.
- Riscos: endpoint documentado só por curl na FAQ (sem contrato formal); semântica ambígua de `usage_count`; erro em HTTP 200 (não confiar no status); tráfego de polling não é inferência mas é saída para o provedor configurado (permitido, não é phone-home).

**7. O que o Thinker faz hoje.**
- Cooldown passivo: `minimaxRule` lê o código de `base_resp.status_code` ou do sufixo `(NNNN)` de `error.message`; 2056 esfria **o modelo** até o ISO de `resets at`, 2067/2053/1008 a conexão (`packages/backend/src/routing/proxy/quota-reset.ts:379-399`).
- Consulta ativa: `minimaxPlanAdapter` faz `GET {origem}/v1/token_plan/remains` (origem do `resource_url` OAuth, da URL de inferência ou `https://api.minimax.io`), a cada 5 min no mínimo, trata `base_resp` ≠ 0 mesmo com HTTP 200 (1004/2057/2062 = indisponível), prefere `*_remaining_percent`, ignora status 3 e deriva a janela curta de `end_time - start_time` (`packages/backend/src/quota/poll/client-adapters.ts:869-958`). Formato ainda não capturado ao vivo.

### Formato na rede

#### `POST /anthropic/v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model`, `messages` obrigatórios; `temperature` fixo 1 e `top_p` fixo 0,95 (valores ignorados); `thinking.type` só `adaptive` para M4/M3.1 Flash (`disabled` → 400); `output_config.effort` `low|medium|high|xhigh|max` (`none` → 400); `metadata.user_id`. Blocos extras de entrada: `video` (`source` URL/base64/`mm_file://`) e `mid_conv_system`; papéis extras no enum (`user_system`, `group`, `sample_message_*`). Sem `top_k`, `stop_sequences`, `document` documentados. Limites: imagem ≤ 10 MB, vídeo ≤ 50 MB, corpo ≤ 128 MB, até 200 imagens/20 vídeos | doc text-chat-anthropic.md (2026-12-07) | não verificado em produção |
| Resposta | Blocos só `text`, `tool_use`, `thinking` (com `signature`); `stop_reason` `end_turn|max_tokens|tool_use|pause_turn` (sem `stop_sequence`, `refusal`) | doc text-chat-anthropic.md (2026-12-07) | não verificado em produção |
| Uso | `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; cache automático (exemplos mostram `cache_read_input_tokens` > 0) mas `cache_control` **não suportado** em M4/M3.1 Flash/M3; no stream, `usage` em `message_start` e `message_delta` | doc text-chat-anthropic.md (2026-12-07) | não verificado em produção |
| Stream | Mesmos eventos (`message_start`, `ping`, `content_block_*`, `message_delta`, `message_stop`); deltas documentados `text_delta`, `thinking_delta`, `signature_delta` (`input_json_delta` não listado, não confirmado se existe) | doc text-chat-anthropic.md (2026-12-07) | não verificado em produção |
| Ferramentas | `tools[]` `{name, description, input_schema}`; `tool_choice` só `{type:"auto"}`; formato de id e chamadas paralelas não documentados | doc text-chat-anthropic.md (2026-12-07) | não verificado em produção |
| Raciocínio | Bloco `thinking` com `signature`, devolver inalterado nas próximas voltas; sempre presente em M4/M3.1 Flash | doc text-chat-anthropic.md (2026-12-07) | não verificado em produção |
| Erro | Envelope Anthropic `{type:"error", error:{type,message}, request_id}`; tipos `invalid_request_error`, `authentication_error`, `permission_error`, `not_found_error`, `request_too_large`, `rate_limit_error`, `api_error`, `overloaded_error`; erro no meio do stream como `event: error` com o mesmo corpo; código MiniMax no fim de `message` (`(2056)`). Headers: `trace-id`, `minimax-request-id` (= `request_id`), sem `retry-after` observado. Sem credencial: 401 `authentication_error` "login fail: Please carry the API secret key in the 'X-Api-Key' field" | doc text-chat-anthropic.md (2026-12-07); 2056: relato MiniMax-M2.7#36 (não confirmado) | sonda 2026-12-07: POST sem credencial, `model: MiniMax-M4`, `max_tokens: 1` → 401 com o corpo descrito |

#### `GET /v1/token_plan/remains` (nativo MiniMax)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, `Authorization: Bearer <chave do plano ou token OAuth>`, sem corpo | doc m-plan/faq.md (2026-12-07); sdk MiniMax-AI/cli@v1.0.31 `src/commands/quota/show.ts` | não verificado em produção |
| Resposta | `{model_remains:[{model_name, start_time, end_time, remains_time, current_interval_*, current_weekly_*, weekly_*_time, weekly_remains_time, weekly_boost_permille?}], base_resp}` (ver "Cotas, créditos e saldo") | sdk MiniMax-AI/cli@v1.0.31 `src/types/api.ts:399-433` | não verificado em produção |
| Erro | HTTP 200 com `{base_resp:{status_code, status_msg}}`; sem credencial `1004` | sdk MiniMax-AI/cli@v1.0.31 `src/client/http.ts:188` | sonda 2026-12-07: GET sem credencial em `api.minimax.io`, `www.minimax.io`, `api.minimaxi.com`, `api.minimax.cn` → 200 `{"base_resp":{"status_code":1004,...}}` |

## Como o Thinker implementa hoje

- Provedor `minimax`, rótulo "MiniMax M Plan", modo `device_code`, `knownModels` só `MiniMax-M3.1-Flash`, contexto 1.000.000, `supportsPromptCaching: true` (`packages/shared/src/subscription/configs.ts:115-131`). Nenhuma referência a `MiniMax-M4` em `packages/` (G6).
- Subtítulo do frontend fixo "MiniMax M3.1 Flash" (`packages/frontend/src/services/providers.ts:447-449`); métodos login ou chave colada `sk-cp-`.
- Endpoint `minimax-subscription`: base `https://api.minimax.io/anthropic/v1`, `/messages`, formato Anthropic, `Authorization: Bearer` (`packages/backend/src/routing/proxy/provider-endpoints.ts:231`, `533-538`); ligado ao provedor em `provider-hooks.ts`. OAuth: `resource_url` do blob vira a base, validado por lista fixa (`provider-base-url.ts`, `forward-endpoint-resolver.ts`); `sk-cp-` em região `cn` cai em `https://api.minimaxi.com/anthropic/v1`. URLs editáveis por conexão (ADR 0012, `scopedProviderUrl`).
- Descoberta de modelos: `GET https://api.minimax.io/anthropic/v1/models?limit=100` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts`).
- Device code próprio (inalterado): `POST {api.minimax.io|api.minimaxi.com}/oauth/code` e `/oauth/token` (`packages/backend/src/routing/oauth/minimax/minimax-oauth-helpers.ts:31-35`), client `78257093-7e40-4613-99e0-527b14b39113` (sobrescrevível por `MINIMAX_OAUTH_CLIENT_ID`, `minimax-oauth.service.ts:48`, `114`), escopo `group_id profile model.completion`, grant `user_code` (`minimax-oauth.service.ts:145`, `213`). Reescreve `verification_uri` para `platform.*` (`minimax-oauth-helpers.ts:47-63`).
- Raciocínio: família `minimax` reconhecida em `reasoning-format.ts`.
- Cota: cooldown passivo por código MiniMax e consulta ativa de `token_plan/remains` (ver "Cotas, créditos e saldo", item 7; [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)); `THINKER_QUOTA_POLLING=false` desliga a consulta.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/provider-base-url.ts`
- `packages/backend/src/routing/subscription-region.ts`
- `packages/backend/src/routing/oauth/minimax/` (helpers, service, controller)
- `packages/backend/src/quota/poll/client-adapters.ts` (`minimaxPlanAdapter`, `minimaxBalanceAdapter`)
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/model-discovery/known-model-modalities.ts`
- `packages/frontend/src/services/providers.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O device code do Thinker usa `api.minimax.io/oauth/code` + `/oauth/token`, client `78257093-...`, escopo `group_id profile model.completion`, grant `user_code`. A `mmx` v1.0.31 (igual à v1.0.28) usa `account.minimax.io/oauth2/device/code` + `/oauth2/token`, client `659cf4c1-...`, escopo `openid profile coding_plan`, grant `device_code`. Não se sabe se o fluxo antigo segue vivo; o caminho `sk-cp-` colado funciona. Sugestão: testar ao vivo e, se preciso, migrar para o fluxo da `mmx` mantendo o antigo como fallback. | providers | #339 | aberta |
| G2 | degradação | Catálogo da assinatura listava M3 e M2.x fora do plano. | providers | #340 | resolvida (lista reduzida a M3.1 Flash) |
| G3 | degradação | Erros de cota não reconhecidos na rota usada. A correção lê só `base_resp.status_code` (`quota-reset.ts:107-111`), mas na rota Anthropic o 2056 chega como 429 `rate_limit_error` com `... resets at <ISO>Z (2056)` em `error.message` (relato MiniMax-M2.7#36). Resultado: cooldown de rate limit de 15 s em vez de até o reset. Sugestão: casar `\((2056|2067)\)\s*$` em `error.message`, extrair `resets at` para `resetInMs`, cooldown por modelo (M4 não consome a janela de 5 h). | backend-dev | #341 | resolvida em e6e5667a (#668): sufixo `(NNNN)` lido, 2056 esfria o modelo até `resets at` |
| G4 | oportunidade | Ler `GET {api}/v1/token_plan/remains` com a credencial guardada (polling ~5 min) para mostrar % e reset das janelas de 5 h e semanal por modelo e pré-esfriar a rota quando `current_*_status == 2`. Usar `api.*` (não `www.`, que tem Akamai), checar `base_resp` mesmo com HTTP 200 e preferir `*_remaining_percent` a `*_usage_count`. | backend-dev | — | resolvida em 8f032632/b58f9364 (#670, #671): `minimaxPlanAdapter` |
| G5 | oportunidade | Documentar no dashboard que o M Plan é "uso individual e interativo" e que a chave é separada da pay-as-you-go; termos sobre proxy/revenda não confirmados. | frontend-dev | — | aberta |
| G6 | degradação | M Plan inclui `MiniMax-M4` desde 2026-12-03 (todos os níveis, inclusive o novo Scale), modelo padrão nos guias; consome só a cota semanal, então serve quando a janela de 5 h esgota. Thinker só conhece `MiniMax-M3.1-Flash` (`configs.ts:115-131`) e o subtítulo diz "MiniMax M3.1 Flash". Sugestão: adicionar `MiniMax-M4` (contexto máx. 1M; a doc configura 512K em clientes de terceiros; saída máx. 262144) e atualizar o subtítulo. Segue sem correção em 2026-12-09. | providers | #616 | aberta |

## Histórico

- 2026-12-09: revisão periódica. Fonte sem mudança de contrato (sem modelo novo, `mmx` ainda v1.0.31, códigos de erro e limites iguais). Registrados preços mensais (Go 22, Explore 55, Build 132 USD) e janelas de contexto do MiniMax Code (M4 400K/1M, M3.1 Flash 512K/1M). G3 resolvida (#668) e G4 resolvida (#670/#671) no código; G1, G5 e G6 seguem abertas.
- 2026-12-07: revisão completa + rodada de cotas. M4 e nível Scale no plano (G6, #616); `mmx` v1.0.31 com mapa de fontes em `docs/externos/fontes/mmx-cli.md`; nova subseção "Cotas, créditos e saldo" (`token_plan/remains`, campos, ambiguidade de `usage_count`, erro em HTTP 200); G3 reaberta porque o 2056 na rota Anthropic vem como 429 `rate_limit_error` sem `base_resp`; "Formato na rede" preenchido a partir da referência Messages, com sondas sem credencial.
- 2026-11-03: primeira revisão completa. Doc agora fala em M Plan (Go/Explore/Build) e M3.1 Flash único; levantado o device code da `mmx` v1.0.28 e o endpoint de cota; abertas G1-G5.
- 2026-11-03: esqueleto criado, sem pesquisa.
