---
id: api-opencode
categoria: api
entidade: OpenCode (API: paid and free models)
agente: api-opencode
thinker_ids: [opencode]
revisado_em: 2026-12-09
versao_observada: opencode v2.5.0 (2026-12-09) e docs da Console na mesma tag; catálogos vivos em 2026-12-09
---

# OpenCode (API: paid and free models) (acesso por API)

Especificação mantida pelo agente `api-opencode` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O OpenCode (antigo "Zen") serve inferência paga por uso e modelos gratuitos em `https://opencode.ai/inference/...`, uma base por protocolo (Chat Completions, Responses, Messages, Google). O catálogo público `GET /inference/v1/models` (sem autenticação) diz, por modelo, qual protocolo, base URL, preços, limites e capacidades.
- Os modelos gratuitos só atendem o próprio OpenCode (reconhecido pelo corpo, não pelos headers; docs: outros clientes recebem 403, observado 429 `FreeUsageLimitError`). O Thinker usa a chave `public` só para pedidos do app OpenCode (ADR 0016, G7 resolvida). A cota gratuita é diária, contada **por rede** (IP), reinicia 00:00 UTC e não tem tamanho publicado; `subq-savant-1.4-free` e `muse-ember-1.1-free` têm limite diário próprio.
- Cobrança paga é **pré-paga** (créditos em USD por workspace; saldo zerado = HTTP 402) ou por fatura (402 ao atingir o limite de crédito). Não há endpoint público que devolva o **saldo**; o que se lê sem gastar inferência: orçamentos (`/console/api/policies/current-budgets`, não documentado, sessão do Console), export diário de uso (`/console/api/v2/usage/export`, documentado, chave com Usage › Read) e o custo por pedido em `usage.cost` / `usage.opencode` da própria resposta. Ver "Cotas, créditos e saldo".
- O Thinker classifica os erros do OpenCode por tipo (v0.48.5): 402 e `BudgetLimitError` `coverage: "all"` esfriam todos os pagos da chave até `metadata.resetsAt`; `GoUsageLimitError` esfria a conexão; `FreeUsageLimitError` só o modelo (G6 e G10 resolvidas).
- Catálogo vivo em 2026-12-09: 116 modelos (85 chat), 12 gratuitos; dois gratuitos falam **Responses** (`subq-savant-1.4-free`, `muse-ember-1.1-free`, este novo e com limite diário próprio); `tinsel-alpha-free` saiu, mas segue vivo no models.dev v2 junto com `tidepool-alpha-free` (G12). Novos pagos: `amazon-ergo-1.0`, `qwen3.8-omni-flash` (áudio e vídeo em Chat), `deepseek-v4.1-flash-ultra-fast` (temporário). Claude Sonnet 4.5 aposentado em 2026-12-07. Gemini lista `generate-content` e `interactions` (`recommended_api: interactions`). Cliente oficial `v2.5.0`, Thinker imita `2.4.3` (G9).
- 32 modelos de chat recusam `temperature`/`top_p`/`top_k` com 400 (`capabilities.temperature: false`); o cliente `v2.5.0` passou a removê-los, o Thinker só cobre algumas famílias (G5, [#707](https://github.com/patrickbrandao/thinker/issues/707)).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| OpenCode Zen docs | <https://opencode.ai/docs/zen/> | lida em 2026-11-03 (redireciona 302; sem data de versão) |
| OpenCode repository | <https://github.com/anomalyco/opencode> | tag `v2.5.0` (2026-12-09; antes `v2.4.6` em 2026-12-08 e `v2.4.5` 891bb1b); prévia `cli-rs-v0.1.0-preview.4` (cliente Rust `opencode-native`, usa o mesmo servidor 2.5.0), cópia local em `tmp/fontes/opencode` (mapa do `sub-opencode`, `docs/externos/fontes/opencode.md`, ainda não escrito nesta data); backend legado do Console em `packages/console/*` só na linha `v1.19.6` (f4e363c, 2026-11-17); o backend novo de inferência não é público |
| Docs de cobrança e uso da Console | `services/site/src/docs/content/console/billing.mdx`, `api/usage-export.mdx`, `api/models.mdx`, `api/inference.mdx` (seção "Cost") | tag `v2.5.0` (2026-12-09; só `billing.mdx` e `models.mdx` mudaram desde `v2.4.5`) |
| Plugins de cota de terceiros | [slkiser/opencode-quota](https://github.com/slkiser/opencode-quota), [mtrojnar/pi-usage](https://cdn.jsdelivr.net/gh/mtrojnar/pi-usage@main/README.md) | READMEs lidos em 2026-12-07; nenhum lê saldo Zen por API `(não confirmado)` |
| Issue fixada dos gratuitos | <https://github.com/anomalyco/opencode/issues/59387> | lida em 2026-12-09 (comentários até 2026-12-09, ainda aberta); fonte da comunidade, `(não confirmado)` |
| models.dev v2 do OpenCode (fonte do cliente e do Thinker) | <https://models.opencode.ai/experimental/v2.0/api.json?type=chat,decision,image> | 2026-12-09: `opencode` 160 modelos (95 não `deprecated`), `opencode-go` 52 (34); traz `tidepool-alpha-free` e `tinsel-alpha-free` como vivos, ausentes do catálogo da inferência |
| Docs da Console (API, chaves, orçamentos) | <https://opencode.ai/docs/console/api>, <https://opencode.ai/docs/console/budgets>; fonte em `services/site/src/docs/content/console/` | relidas na tag `v2.5.0` (2026-12-09) |
| Catálogo pago (API) | <https://opencode.ai/inference/v1/models> | 2026-12-09, 116 modelos (85 chat, 12 gratuitos) |
| Catálogo Go (API) | <https://opencode.ai/inference/go/v1/models> | 2026-11-03, 28 modelos |
| ADR 0009 (internal) | [0009-opencode-catalogo-proprio-e-modelos-gratuitos.md](../../adr/0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) | 2026-11-02 |
| models.dev catalog | <https://models.dev> | `api.json` 2026-11-03: `opencode` (132 modelos) e `opencode-go` (37), base `https://opencode.ai/inference/openai/v1` |

Código do cliente lido: `packages/core/src/session/model-request.ts` (headers), `app.ts` (User-Agent), `plugin/provider/opencode.ts` (chave `public`), `models-dev.ts` (fonte e filtro de modelos), `session/to-session-error.ts` (erros) na tag `v2.4.3`, relidos em `v2.4.5` junto com `core/src/usage-limits.ts`, `core/src/console-access.ts`, `ai/src/provider-error.ts`, `ai/src/route/executor.ts` e `app/src/session/composer/free-limit-panel.tsx`; `packages/console/app/src/lib/inference-proxy.ts` e `routes/zen/util/handler.ts` na `v1.19.6`. Em 2026-12-09, diff `v2.4.5`→`v2.5.0` de `model-request.ts` (headers iguais), `ai/src/provider-error.ts` (413 de corpo grande), `session/to-session-error.ts` (403 do Go) e PR #69016 (sampling).

## Contrato

### Endpoints e protocolos

Base `https://opencode.ai/inference` (Go: `https://opencode.ai/inference/go`). Fonte: catálogo `api.<protocolo>.base_url` e docs Zen.

| Protocolo (chave `api` do catálogo) | URL | Modelos de chat (catálogo 2026-12-09) |
|---|---|---|
| `chat-completions` | `{base}/openai/v1/chat/completions` | GLM 5.3 e 5.3 Flash, DeepSeek V4.x (inclui `deepseek-v4.1-flash-ultra-fast`, temporário), Kimi K3/K3.1 Pro, MiniMax M2.5-M3, Mistral Large 4, Qwen3.8 Max e Omni Flash, Amazon Ergo 1.0, e os gratuitos `big-pickle`, `deepseek-v4.1-flash-free`, `flint-40b-free`, `hy4-flash-free`, `iceman-free`, `mimo-v2.6-flash-free`, `nemotron-3.5-*-free`, `seaglass-alpha-free` |
| `responses` | `{base}/openai/v1/responses` | GPT 5.x/6.x, Grok 4.5-4.7 e Build, Muse, e os gratuitos `subq-savant-1.4-free` e `muse-ember-1.1-free` |
| `messages` | `{base}/anthropic/v1/messages` | Claude (Fable, Opus, Sonnet, Haiku; `claude-sonnet-4-5` saiu em 2026-12-07), Qwen 3.5 Plus, 3.6 Plus, 3.8 Flash |
| `generate-content` | `{base}/google/v1beta/models/<id>` (`:generateContent` / `:streamGenerateContent`) | Gemini 3.5-3.8 Flash, 4 Argon/Carbon/Hydrogen/Neon (também listam `interactions`, que é o `recommended_api`) |
| `systemone` / `decisions` | `{base}/systemone/v1/systemone`, `{base}/openai/v1/decisions` | modelos de decisão (Jev, Gemini Decision, GPT 6 Luna Decision) |
| Outros tipos | `/openai/v1/embeddings`, `images`, `videos`, `transcriptions`, `live`; `/inference/v1/batches` (Batch API) | `type` ≠ `chat`; fora de escopo do proxy de chat |

- Cada modelo de chat declara um protocolo; exceção: os Gemini listam `generate-content` e `interactions`, e o item traz `recommended_api` (hoje `interactions` em todos os Gemini; nos demais, o único protocolo) apontando o preferido. O Thinker pega a primeira chave que conhece (`generate-content`), o que continua correto. No Go o mapeamento difere do pago: `minimax-m3` e `qwen3.8-max` são `messages` no Go, mas `chat-completions` no pago; `qwen3.8-flash` é `messages` nos dois. Por isso o catálogo de cada provedor é a fonte, não a família.
- Segundo os docs Zen, todo modelo de texto também funciona pelas outras APIs (o Console traduz); lista completa de bases em `/console/harnesses#base-urls` (não lida). (não confirmado em chamada real)
- Os caminhos antigos `/zen/v1/...` ainda respondem (testado só o erro de cota igual ao de `/inference`); os docs atuais não os citam. O catálogo e o medidor Go usam `opencode.ai/zen/go/v1/usage` (cliente v2.2.5, `core/src/usage-limits.ts`).
- Autenticação: chave do Console como `Authorization: Bearer <key>` (OpenAI/Responses); Anthropic aceita `x-api-key` e Bearer (Bearer é o que o cliente usa com token OAuth do Console); Google usa `x-goog-api-key` (não conferido na fonte). Sem chave, o cliente oficial usa `Bearer public` e só habilita modelos com preço zero (`plugin/provider/opencode.ts`).
- Login do Console: device code em `{server}/auth/device/code` e `/auth/device/token` (cliente v2.2.5).

### Modelos

- Listagem: `GET /inference/v1/models` e `/inference/go/v1/models`, públicos. Formato: `{"object":"list","data":[...]}`; cada item tem `id`, `name`, `type` (`chat` em todos hoje), `family`, `canonical_id` (Go), `modalities.{input,output}`, `capabilities`, `limit.{context,input,output}`, `cost`, `api`, `knowledge`, `release_date`.
- Ids são nus (`glm-5.3`), o Thinker prefixa com `opencode/` ou `opencode-go/`.
- Gratuitos vivos no pago (catálogo `/inference/v1/models`, sonda 2026-12-09): `big-pickle`, `mimo-v2.6-flash-free`, `deepseek-v4.1-flash-free`, `iceman-free`, `flint-40b-free`, `nemotron-3.5-super-vl-free`, `nemotron-3.5-lightning-free`, `hy4-flash-free`, `seaglass-alpha-free` (`chat-completions`), `subq-savant-1.4-free` (`responses`, `status: "beta"`, contexto 4M, limite diário próprio) e `muse-ember-1.1-free` (`responses`, novo em `v2.5.0`; só em algumas regiões e com limite diário próprio, `console/models.mdx`), mais `jev-1.13-free` (`systemone`). Saíram: `beam-free` (até 2026-11-30), `tinsel-alpha-free` (entre 2026-12-07 e 2026-12-09). Os docs (`console/models.mdx` em `v2.5.0`) ainda citam `tidepool-alpha-free`, ausente do catálogo vivo; o models.dev v2 mantém os dois como vivos (G12).
- Relato (issue #59387, 2026-12-09, `(não confirmado)`): com Go ativo no Japão, o catálogo com chave lista só 4 gratuitos e o cliente recusa `deepseek-v4.1-flash-free` com "Model unavailable"; coerente com a restrição regional e com "com chave, só o que o workspace pode usar".
- O catálogo com chave lista só os modelos que o workspace da chave pode usar; sem chave, todos os públicos. Privados e `deprecated` nunca aparecem (`console/api/models.mdx`, `v2.4.5`).
- Gratuitos vivos no Go (models.dev v2): `beam-free`, `hungerg-free`, `hy4-flash-free`, `iceman-contributor-free`.
- **Aposentados ficam no models.dev** com `status: "deprecated"` e preço 0: em `opencode`, 44 dos 55 gratuitos (p.ex. `kimi-k2.5-free`, `glm-5-free`, `minimax-m3-free`, `qwen3.6-plus-free`, `grok-code`, `longcat-2.5-free`, `ling-*-free`, `mimo-v2*-free` antigos, `nemotron-3-*-free`, `pulse-alpha-free`); no `opencode-go`, 6 de 10. O cliente oficial descarta todo modelo `deprecated` e todo sem `tools.supported` (`v2.4.3` `packages/core/src/models-dev.ts:253`). Chamá-los dá 400 "Model is unavailable" ou 410 (relato de usuário do Thinker, 2026-11-30; não sondado aqui). O catálogo `/inference/v1/models` só traz os vivos.
- Aposentadorias: a tabela "deprecated" dos docs lista datas (p.ex. Claude Sonnet 4.5 em 2026-12-07, família Codex em 2026-07-23, Claude Sonnet 4 em 2026-06-15, GLM 5 em 2026-05-14); o catálogo é a lista viva.
- `pulse-alpha-free` e `beam-free` têm restrição geográfica (docs).

### Capacidades

Do campo `capabilities` do catálogo (por modelo):

- `tools.supported`; por protocolo, `api.<p>.capabilities.tools` com `strict`, `choice` (`auto|none|required|tool`), `search`, `freeform`.
- `reasoning.supported` e `reasoning.effort` (ex.: Claude Opus 5 `low..max`, GPT 5.5 `none..xhigh`, DeepSeek V4.1 Flash `low|high|max`).
- Em chat-completions, o raciocínio vem em `reasoning_content` (`api.compatibility.reasoning_field`).
- `structured_output`, `temperature`/`top_p`/`top_k`, `system_updates`, `effort_updates`. `temperature: false` (sonda 2026-12-09) em 32 modelos de chat: Claude 4.7+, Fable, Haiku 5.5, Opus/Sonnet 5.x; `gpt-5`, `gpt-5-codex`, `gpt-5-nano`, `gpt-5.1/5.2/5.3-codex*`, `gpt-5.4-pro`, `gpt-5.5-pro`, `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-*`; `gemini-4-*`; `kimi-k3`, `kimi-k3.1-pro`; `subq-savant-1.4-free`; `amazon-ergo-1.0`. Enviar o parâmetro a esses modelos dá 400 no pedido inteiro; o cliente `v2.5.0` passou a removê-lo pela flag do catálogo (PR anomalyco/opencode#69016).
- `qwen3.8-omni-flash` aceita áudio e vídeo em Chat Completions, só como URL `data:` ou HTTPS pública (base64 cru é recusado) (`console/models.mdx`, `v2.5.0`).
- Cache explícito (Claude): `cache.explicit` com `ttl` `5m|1h`, `max_breakpoints: 4`, `min_tokens: 512`.
- Contexto/saída por modelo em `limit` (ex.: Claude Opus 5 1.000.000 / 128.000; GPT 5.5 1.050.000 / 128.000). Modalidades de entrada incluem imagens e, no Gemini, áudio/vídeo.

### Streaming e uso

- Cada protocolo se comporta como o upstream nativo (SSE de Chat Completions, Responses, Messages, Gemini). Campos de uso: `cached` / escrita de cache seguem o protocolo; preço de escrita de cache só existe onde o catálogo traz `cache.write`.
- Requisições levam sessão em `x-opencode-session` (pina a sessão a um upstream). O cliente oficial envia mais (ver "Headers do cliente").
- Toda resposta traz o custo junto do uso do protocolo (`usage` em OpenAI/Anthropic, `usageMetadata` no Gemini): `cost` (USD debitado do saldo; 0 em gratuito e Go dentro da cota) e o objeto `opencode` com `billing_source` (`free`, `balance`, `go`, `go-plus`, `byok`), `list_cost` (preço de lista com pico e contexto longo), `tokens.{input, output, reasoning, cache_read, cache_write_5m, cache_write_1h}` (input sem cache; output inclui reasoning), `allowance` (só Go) e `estimated` (só BYOK). No stream, vem no evento do uso final: último chunk de Chat com `stream_options.include_usage`, `response.completed`, `message_delta`, último chunk Gemini. O custo é fechado antes do débito; se o saldo acabar no meio, cobra-se menos, nunca mais (`console/api/inference.mdx` "Cost", `v2.4.5`).

### Preços

- Preços em USD por 1M tokens em `cost.text.input.price`, `output.price`, `input.cache.read/write`.
- **Faixas por contexto**: `cost.text.input.overrides` / `output.overrides` com `when.context.gt` (100K, 200K, 256K, 272K, 512K conforme modelo) e novos `price`/`cache`. Ex.: `gpt-5.5` 5 -> 10 acima de 272K; `claude-sonnet-4-5` 3 -> 6 acima de 200K.
- **Multiplicadores** `cost.multipliers[].{when, factor}`: horário de pico no Go (`deepseek-v4.1-flash`, `deepseek-v4-pro`: seg-sex, 01:00-04:00 e 06:00-10:00 UTC, fator 2) e por data (`gemini-4-argon`: a partir de 2026-12-01 fator 2; até lá o preço de 2/10 já inclui o desconto de 50%, docs).
- `cost.audio` existe nos Gemini (não usado pelo Thinker).
- Taxa de processamento de crédito: 4,6% + $0,31 (docs). Modelos baratos (Haiku, Nano, Flash) podem aparecer no uso por geração de título de sessão.

### Limites e erros

- Cota gratuita diária, reinicia 00:00 UTC, tamanho não publicado, contada por rede (o cliente `v2.4.5` diz "Free usage is counted per network, not per session", `app/src/session/composer/free-limit-panel.tsx`; no legado, por IP em `ipRateLimiter.ts`). Atrás do Thinker, todos os usuários do mesmo IP de saída dividem a cota. Esgotada ou cliente não reconhecido: HTTP 429, `retry-after` em segundos até 00:00 UTC, corpo `{"type":"error","error":{"type":"FreeUsageLimitError","message":"Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go"}}` (sonda 2026-11-30). Ver "Modelos gratuitos: como o servidor reconhece o OpenCode".
- Outros tipos tratados pelo cliente oficial: `GoUsageLimitError` (`to-session-error.ts`). O cliente classifica como cota (não como throttle, sem retry) todo 402 e os códigos `freeusagelimiterror`, `budgetlimiterror`, `gousagelimiterror`, `creditlimitexceeded`, `insufficient_quota`, `billing_error` (`v2.4.5` `ai/src/provider-error.ts:80-89`, `:244-249`).
- Saldo zerado (pré-pago) ou limite de crédito/fatura vencida (faturado): HTTP 402 em todo pedido pago; o saldo nunca fica negativo (`console/billing.mdx`, `v2.4.5`). Corpos conhecidos: `CreditLimitExceeded` "Credit limit exceeded." (teste do cliente), "Insufficient account funds" (docs) e `invalid_request_error` "Your balance is empty. Switch to an OpenCode Go model" (visto pelo mantenedor com chave de login Go, #598; não capturado). Não há reset: volta só com recarga (manual ou auto-recharge).
- Modelos gratuitos de outro cliente: os docs dizem 403; o observado é o mesmo 429 `FreeUsageLimitError` da cota. Outras mensagens citadas na issue #59387: "OpenCode's free tier can only be used from within OpenCode", "OpenCode 1.18.0 or newer is required to use the free tier", "This version of OpenCode Desktop no longer supports free models" (status e corpo não confirmados). 401 para chave inválida.
- Orçamento de política atingido: 429 `BudgetLimitError` com `metadata.{coverage, resetsAt}` (ver "Chaves de API do Console").
- `Retry-After` / `retry-after-ms` são honrados pelo cliente oficial (`ai/src/route/executor.ts`).
- Corpo acima de 64 MiB: HTTP 413 com `error.code: "context_length_exceeded"` e mensagem "Request bodies must be at most 64 MiB..." (envelope OpenAI). O cliente `v2.5.0` trata como corpo grande (corta mídia antiga) e não como estouro de contexto (`ai/src/provider-error.ts` e teste `provider-error.test.ts:100-110`, comentário "Console's 64 MiB 413"). O Thinker repassa como `context_length_exceeded` mantendo a mensagem (`proxy-error-sanitizer.ts:218-224`), o que preserva o sinal para o OpenCode. `(não verificado em produção)`
- Relatos (issue #59387, até 2026-12-09, `(não confirmado)`): com chave de API os gratuitos continuam limitados por IP, só o login do Console contorna o IP compartilhado; há quem veja limite por sessão (sessão nova volta a funcionar) e mensagem de "rolling 7-day period" para conta logada.

### Headers do cliente oficial (v2.5.0)

`core/src/session/model-request.ts:502-510` em `v2.5.0` (conjunto sem mudança desde a 2.2.5): `User-Agent: opencode/<channel>/<version>/<name>` (`app.ts:22`; release estável usa canal `latest`, nome do artefato `cli` por padrão ou `OPENCODE_CLIENT`), `x-opencode-client: <name>`, `x-opencode-session-id` (id da sessão atual), `x-opencode-session`, `x-session-affinity` e `X-Session-Id` (os três com o id de afinidade: o da sessão raiz, `ses_...`), `x-opencode-project`, e só em subagente `x-opencode-parent-session-id` e `x-parent-session-id`. Chave: `Authorization: Bearer public` sem conta (`plugin/provider/opencode.ts:481-486`). Fora de inferência: `x-opencode-org-id`. Sem assinatura, token de dispositivo, id de instalação ou campo extra de corpo para o OpenCode (rotas `openai-compatible`; `prompt_cache_key` não é enviado por essa rota).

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
| Crédito esgotado (novo) | 402 | `CreditLimitExceeded` "Credit limit exceeded."; docs citam "Insufficient account funds"; mantenedor viu `invalid_request_error` "Your balance is empty. Switch to an OpenCode Go model" | sdk `@v2.4.5` `session-error.test.ts`; doc `console/billing.mdx` |
| Região ou política de dados | 403 | `RegionError`, `DataPolicyError` | fonte `handler.ts` |

### Cotas, créditos e saldo

Escopo: chave de API do Console (`oc_sk_...` ou legada `sk-...`) e a chave compartilhada `public` dos gratuitos. A cota do plano Go e o login OAuth do Console são dos dossiês `sub-opencode-go` e `sub-opencode`; aqui só aparecem quando a mesma chave os alcança.

**Modelo de cobrança e limites** (docs `console/billing.mdx`, `budgets.mdx`, `models.mdx`, `api/usage-export.mdx`, tag `v2.4.5`):

| Mecanismo | Como funciona | Reset |
|---|---|---|
| Saldo pré-pago (créditos USD por workspace) | compra de $10/$50/$100 ou valor livre, taxa 4,6% + $0,31; auto-recharge opcional (limiar e valor; desliga se a cobrança falhar). Saldo zerado: 402 em todo modelo pago; nunca negativo | não há; volta com recarga |
| Faturado (acordo de crédito) | consome um limite de crédito; fatura no dia 1 (UTC), vence em 14 dias; 402 ao atingir o limite ou com fatura vencida | pagamento |
| Orçamentos de política | limite mensal em USD por workspace, membro, tag, conta de serviço ou modelo; 429 `BudgetLimitError` com `metadata.{coverage, resetsAt}` | dia 1, 00:00 UTC |
| Gratuitos | cota diária por rede (IP), tamanho não publicado; 429 `FreeUsageLimitError` com `retry-after` até 00:00 UTC; `subq-savant-1.4-free` e `muse-ember-1.1-free` têm limite diário próprio | 00:00 UTC |
| Rate limit da inferência paga | não publicado para o backend novo (legado: 1000 req/min por chave e modelo) | n/a |
| Rate limit da API da Console | 300 req/min por conta, compartilhado entre os endpoints da Console; 429 com `Retry-After` em segundos | 1 min |

**Endpoints de consulta** (nenhum devolve o saldo em USD a uma chave de API):

| Endpoint | Credencial | Resposta | Documentado? |
|---|---|---|---|
| `GET https://opencode.ai/console/api/v2/usage/export?range=7d\|30d\|90d[&user_id=]` | Bearer chave com **Usage › Read** (conta de serviço, ou chave pessoal de owner/admin; membro comum recebe 403) | CSV, uma linha por dia UTC × pessoa × provedor × modelo: `requests`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_5m_tokens`, `cache_write_1h_tokens`, `cost_micro_cents` (1 USD = 100000000), `cost_usd`. Atrasa ~1 min; dia de hoje cresce até 00:00 UTC; 503 quando os totais do dia ainda não estão prontos. Grátis, conta no limite de 300/min | sim, `console/api/usage-export.mdx` |
| `GET https://opencode.ai/console/api/policies/current-budgets` | Bearer (token OAuth do login do Console ou chave) **e** `x-org-id: <workspace>`; chave de conta de serviço recebe 403 | array `{ruleID, limitDollars, spentDollars, scope: each\|combined, per: set\|model, coverage: all\|models, models[{providerID, modelID, name, spentDollars?}], vendors[], inputPriceAtLeast?, picked, shared, resetsAt}` (ISO) | não; usado pelo cliente `v2.4.5` `core/src/usage-limits.ts:75-146`, só com login do Console (precisa de `orgID` nos metadados; com chave pura o cliente não chama) |
| `GET https://opencode.ai/console/api/v1/models` e `GET /inference/v1/models` com chave | chave com **Models › Read** | lista do que o workspace pode usar. Um teste e2e do cliente diz que a Console desabilita os modelos pagos de um workspace sem saldo nem faturamento (`app/e2e/regression/settings.spec.ts:2410`); se isso valer para essas listas, sumir os pagos seria um sinal "sem saldo" sem gastar inferência `(não confirmado)` | listas sim; efeito do saldo não |
| `GET https://opencode.ai/zen/go/v1/usage` | Bearer + `x-opencode-org-id` | janelas Go `rolling`/`weekly`/`monthly` com `percent`, `status`, `resetsAt` | não; dono `sub-opencode-go` |

**Cabeçalhos de resposta da inferência:** nenhum de cota ou saldo é documentado. Nas sondas sem credencial (401) e no 429 gratuito só vieram `x-opencode-log-id`, `server-timing` e, no 429, `retry-after` (segundos). O cliente oficial lê genericamente `retry-after-ms`, `retry-after` (segundos ou data), `x-ratelimit-{limit,remaining,reset}-*` e `anthropic-ratelimit-*` (`ai/src/route/executor.ts:57-110`), mas nada indica que o OpenCode os envie em respostas 200 `(não confirmado; precisa de captura)`.

**Erros de cota/saldo** (corpo sempre `{"type":"error","error":{"type","message"}, "metadata"?}`):

| Situação | Status | Como distinguir | Reset |
|---|---|---|---|
| Saldo zerado / limite de crédito | 402 | status 402 (corpo varia: `CreditLimitExceeded`, "Insufficient account funds", "Your balance is empty") | nenhum; recarga |
| Orçamento de política | 429 | `error.type: "BudgetLimitError"`; `metadata.coverage` `all` (pausa todos os pagos) ou `models` | `metadata.resetsAt` (dia 1 00:00 UTC) |
| Cota gratuita / cliente não reconhecido | 429 (docs dizem 403 para cliente errado) | `FreeUsageLimitError` | `retry-after` até 00:00 UTC |
| Janela Go (chave que chama `/inference/go`) | 429 | `GoUsageLimitError`, `metadata.limitName` (`5 hour`, `weekly`, `monthly`) | `retry-after` |
| Rate limit comum | 429 | sem tipo de cota | `retry-after` se houver |

**Terceiros:** nenhum leitor de cota conhecido lê o saldo Zen por API. `slkiser/opencode-quota` cobre o Go raspando o painel com cookie `auth` e ID do workspace; `pi-usage` testa a disponibilidade da chave Zen com um pedido de 1 token (gasta inferência) e marca "rate limited" a partir de 429; o plugin `provider-usage` do Hermes declara que não acompanha o Zen pago `(não confirmado)`.

**Recomendação para o Thinker:**

- **Saldo em USD: não monitorável** com a chave de API. Não há endpoint documentado nem usado pelo cliente oficial; o painel da Console é a única fonte. Raspar o painel exigiria cookie de sessão, fora do que o Thinker guarda.
- **Gasto, sem custo de inferência:** já dá para contar localmente, porque toda resposta traz `usage.cost` (o Thinker já lê). Ler também `usage.opencode.billing_source` permitiria separar gasto de saldo, Go e BYOK (G11). Para reconciliar, um polling lento (por exemplo a cada 15-60 min) de `/console/api/v2/usage/export?range=7d` com chave que tenha Usage › Read; é tráfego para o provedor cadastrado, sem custo, dentro de 300 req/min.
- **Estado "sem saldo":** inferir do 402 e marcar a chave inteira como sem saldo até uma resposta paga dar certo (G10). Opcional: checar a lista de modelos com chave depois de um 402, se a captura confirmar que os pagos somem.
- **Orçamentos:** ler `metadata.resetsAt` do `BudgetLimitError` (G6). Ler `current-budgets` só para conexões de login do Console (dono `sub-opencode`); com chave pura a chamada não é usada pelo cliente e não é documentada.
- **Gratuitos:** só reação ao 429 com `retry-after`; não há contador consultável, e a cota é do IP de saída.
- **Riscos:** `current-budgets` e `/zen/go/v1/usage` não são documentados e podem mudar; `usage/export` exige permissão que chaves de membro comum não têm (403), então a UI deve tratar a ausência sem erro.

**O que o Thinker já faz:** regex de cota em `packages/backend/src/routing/proxy/quota-reset.ts:23-24` (inclui `balance is empty` desde #598); 402 vira cota esgotada sem reset (1 h padrão, teto 24 h, `Retry-After` vence) em `proxy-fallback.service.ts:207-213` e `:1062-1100`, com chave de cooldown por agente, provedor, chave e **modelo** (`:1138-1153`); custo reportado lido de `usage.cost` (`stream-writer.ts:249-257`), preço de lista do catálogo quando não vem (`proxy-message-recorder.ts:539-543`); o medidor Go existe só para o login OAuth (`routing/oauth/opencode/opencode-oauth.service.ts:534-`, dono `sub-opencode-go`). Não lê `metadata.resetsAt`, `billing_source` nem nenhum endpoint de gasto ou orçamento para chaves de API.

### Formato na rede

Chat Completions coberto; Responses e Messages só com o que vale para todas as superfícies (uso com custo, envelope de erro). Google continua pendente: use a seção canônica do [índice](../README.md#formato-na-rede) e trate diferenças como não verificadas.

#### `POST /inference/openai/v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](api-openai.md#post-v1chatcompletions-openai-chat-completions))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo padrão. Modelo gratuito exige ser reconhecido como OpenCode: headers `User-Agent: opencode/<canal>/<versão>/<artefato>`, `x-opencode-client`, `x-opencode-session[-id]`, `x-session-affinity`, `X-Session-Id`, `x-opencode-project`, `Authorization: Bearer public` não bastam; o reconhecimento depende do corpo (prompt de sistema e ferramentas do OpenCode) (não confirmado). Nenhum campo extra de corpo é enviado pelo cliente. Modelos com `capabilities.temperature: false` recusam `temperature`/`top_p`/`top_k` com 400 | sdk `anomalyco/opencode@v2.5.0` `packages/core/src/session/model-request.ts:502-510`; PR #69016 (`v2.5.0`); issue #59387 (não confirmado) | sonda 2026-11-30: headers completos e curl sem headers recebem o mesmo 429 |
| Resposta | Raciocínio em `message.reasoning_content` (campo declarado em `api.chat-completions.compatibility.reasoning_field`) | catálogo `/inference/v1/models` (2026-11-30) | não verificado em produção |
| Uso | Campos extras em `usage`: `cost` (USD) e `opencode.{billing_source, list_cost, tokens, allowance?, estimated?}` | doc `console/api/inference.mdx` "Cost" (`v2.4.5`, 2026-12-07) | não verificado em produção |
| Stream | Raciocínio em `delta.reasoning_content`; `usage` com `cost`/`opencode` só no chunk final quando `stream_options.include_usage`; demais sem diferenças conhecidas | catálogo (2026-12-07); doc `console/api/inference.mdx` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | doc (2026-11-30) | não verificado em produção |
| Raciocínio | `reasoning_content`, sem assinatura | catálogo (2026-11-30) | não verificado em produção |
| Erro | Envelope próprio, não o da OpenAI: `{"type":"error","error":{"type","message"}}`. Header `x-opencode-log-id` (UUID v7) em toda resposta; `retry-after` em segundos no 429. Tipos: `AuthError` (401), `FreeUsageLimitError` (429, cota ou cliente não reconhecido; `retry-after` até 00:00 UTC), `BudgetLimitError` (429, com `metadata`), `GoUsageLimitError` (429, `metadata.limitName`), 402 de saldo (corpo varia, ver "Cotas, créditos e saldo"). Sem `x-ratelimit-*`. Modelo aposentado: 400 "Model is unavailable" ou 410 (corpo não registrado). Corpo > 64 MiB: 413 com envelope OpenAI `{error:{type:"invalid_request_error", code:"context_length_exceeded", message:"Request bodies must be at most 64 MiB..."}}` | sdk `@v2.4.5` `core/src/session/to-session-error.ts:37-131`, `ai/src/provider-error.ts:80-89`; doc `console/billing.mdx`; legado `@v1.19.6` `lib/inference-proxy.ts` (404 vira 400); sdk `@v2.5.0` `ai/test/provider-error.test.ts:100-110` (413) | sonda 2026-11-18 (401 `AuthError`) e 2026-11-30 (429 `FreeUsageLimitError`, `retry-after: 45933`, `server-timing: gateway;dur=0`); 402 e 400/410 só por relato |

#### `POST /inference/openai/v1/responses` (diferenças em relação a [OpenAI Responses](api-openai.md#post-v1responses-openai-responses))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo padrão; os gratuitos `subq-savant-1.4-free` e `muse-ember-1.1-free` também vêm por aqui, com a mesma restrição de cliente OpenCode. GPT-5 codex/pro, GPT-6 e `subq` recusam `temperature`/`top_p` (400) | catálogo `/inference/v1/models`; PR #69016 (`v2.5.0`) | sonda 2026-12-09 (só o catálogo: `api` e `capabilities`) |
| Resposta | Sem diferenças conhecidas | doc `console/api/inference.mdx` (`v2.4.5`) | não verificado em produção |
| Uso | `usage.cost` e `usage.opencode` também aqui; no stream, em `response.completed` | doc `console/api/inference.mdx` "Cost" (`v2.4.5`) | não verificado em produção |
| Stream | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Raciocínio | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Erro | Envelope do OpenCode `{"type":"error","error":{"type","message"}}` em vez do envelope OpenAI; tipos iguais aos do Chat | sdk `@v2.4.5` `to-session-error.ts` | sonda 2026-12-07: sem credencial, `gpt-5-nano`, corpo trivial → 401 `{"type":"error","error":{"type":"AuthError","message":"Missing API key."}}`, headers `x-opencode-log-id`, `server-timing` |

#### `POST /inference/anthropic/v1/messages` (diferenças em relação a [Anthropic Messages](api-anthropic.md#post-v1messages-anthropic-messages))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo padrão; `max_tokens` obrigatório; autenticação por `x-api-key` ou Bearer | doc `console/api/inference.mdx` (`v2.4.5`) | não verificado em produção |
| Resposta | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Uso | `usage.cost` e `usage.opencode` em `usage`; no stream, em `message_delta` | doc `console/api/inference.mdx` "Cost" (`v2.4.5`) | não verificado em produção |
| Stream | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Raciocínio | Sem diferenças conhecidas | doc (`v2.4.5`) | não verificado em produção |
| Erro | Mesmo formato de envelope do Anthropic (`type: "error"`), mas `error.type` com os tipos do OpenCode (`AuthError`, `BudgetLimitError`...) em vez de `authentication_error` etc.; sem `request-id` / `anthropic-ratelimit-*`, só `x-opencode-log-id` | sdk `@v2.4.5` `to-session-error.ts` | sonda 2026-12-07: sem credencial, `claude-haiku-4-5`, `max_tokens: 1` → 401 `{"type":"error","error":{"type":"AuthError","message":"Missing API key."}}`, headers `x-opencode-log-id`, `server-timing` |

## Como o Thinker implementa hoje

- Bases `https://opencode.ai/inference` e `.../inference/go`, quatro endpoints por provedor: `opencode` (Chat), `-responses`, `-anthropic`, `-google` (`packages/backend/src/routing/proxy/provider-endpoints.ts:195`, `:610-611`, `:621-662`).
- Headers: `User-Agent: opencode/latest/2.4.3/cli` e `x-opencode-client: cli` em todo request (`subscription-clients.ts:25-27`, `provider-endpoints.ts:715-727`); `x-opencode-session`, `x-opencode-session-id`, `x-session-affinity`, `X-Session-Id` com um id `ses_...` estável por conversa (ou agente) e `x-opencode-project` (sha1 do agente ou `global`) (`packages/backend/src/routing/proxy/provider-hooks.ts:54-66`, `:79-`). Igual ao cliente 2.4.5, exceto a versão (e `x-opencode-session-id`, que no cliente é o id da sessão atual, não o da raiz). Anthropic envia `x-api-key` e `Authorization: Bearer` (`provider-endpoints.ts:641-647`); Google `x-goog-api-key` e caminhos `:generateContent` / `:streamGenerateContent` (`:650-659`).
- Escolha do endpoint: `ProviderClient.resolveOpencodeEndpoint` consulta `OpencodeCatalogService.resolveFormat` e cai na heurística por família (`provider-client.ts:634-635`, `:654-671`, `:1069-1076`). A heurística erra para `qwen3.5-plus`, `qwen3.6-plus` e `qwen3.8-flash` no pago (catálogo diz Messages) e qualquer fora do catálogo; os docs dizem que a tradução do Console cobre, então o impacto é baixo (não confirmado).
- Catálogo: `OpencodeCatalogService` busca `opencode.ai/inference[/go]/v1/models`, cache de 1 h, backoff de 5 min com último bom, aquecimento só com provedor cadastrado e `THINKER_CATALOG_SYNC` (`model-discovery/opencode-catalog.service.ts:45`, `:52-57`, `:331-`). O parse pega a primeira chave de `api` que o Thinker conhece (`chat-completions`, `responses`, `messages`, `generate-content`, `systemone`, `decisions`; `opencode-catalog.service.ts:85-92`, `:600-605`), ignora `recommended_api` e `interactions` (os Gemini caem corretamente em `generate-content`), lê `limit`, `capabilities`, preços base e multiplicadores só de horário (`:381-`).
- Modo gratuito: variante "free" do assistente com chave `public` (`packages/frontend/src/components/ProviderWizard.tsx:57`, `packages/frontend/src/services/providers.ts:613`, `subscription-clients.ts:29-34`). ADR 0016: só pedidos do app OpenCode (`User-Agent: opencode/...`) usam a chave, saindo com os headers de identidade do próprio chamador (`routing/proxy/opencode-free-caller.ts:35-58`, `provider-client.ts:571-574`); outros harnesses pulam a rota com 403 local (`proxy-fallback.service.ts:990-999`). Vale para qualquer protocolo, inclusive os gratuitos novos em Responses.
- Fonte do catálogo: o documento models.dev v2 do OpenCode (`OPENCODE_MODELS_URL`, `opencode-catalog.service.ts:54-55`), com os catálogos `/inference[/go]/v1/models` só quando `THINKER_CATALOG_SYNC=false` ou sem resposta (`:62-65`, `:319-330`). `parseModels` filtra `type` (`chat` e `decision`), pula `status: "deprecated"` e protocolo desconhecido, e marca `free` por preço 0 (`opencode-catalog.service.ts:590-635`). Com chave `public` a descoberta mostra só os `free` (`provider-model-fetcher.service.ts:2345`, `:2366`); sem catálogo, o fallback do models.dev filtra preço 0 igual (`model-discovery.service.ts:252`).
- Modelos descobertos: `opencode/<id>` com preços, cache, reasoning, imagem; Go grava preço 0 (cota) (`provider-model-fetcher.service.ts:1516-1545`).
- Custo: lê `usage.cost` da resposta quando vem (`routing/proxy/stream-writer.ts:249-257`); senão preço de lista do catálogo; `ignoreReportedCost` só no Go (`opencode-catalog.service.ts:291-305`, `proxy-message-recorder.ts:539-543`). `usage.opencode.billing_source` não é lido.
- Cota esgotada: regex `freeusagelimiterror|gousagelimiterror|budgetlimiterror|creditlimitexceeded|insufficient_quota|credit_balance_exhausted|...|balance is empty` (`routing/proxy/quota-reset.ts:23-24`); qualquer 402 também conta como cota esgotada (`proxy-fallback.service.ts:1069-1077`, desde 0.48.2, #598). Desde v0.48.5 (#668) `opencodeRule` classifica por tipo (`quota-reset.ts:645-670`): `GoUsageLimitError` esfria a conexão até `metadata.resetsAt`; `BudgetLimitError` esfria a família `paid` (com `coverage: "all"`) ou o modelo, até `resetsAt`; `FreeUsageLimitError` só o modelo; 402 ou `CreditLimitExceeded`/"balance is empty"/"insufficient account funds" esfriam a família `paid` sem reset. A família é decidida pelo sufixo `-free`/`:free` (`quota-reset.ts:58-66`), então `big-pickle` (gratuito) cai em `paid`; só pesa se a mesma chave paga chamar gratuitos. Escopo aplicado em `proxy-fallback.service.ts:1255-1266`. Nenhum endpoint de gasto, orçamento ou saldo é consultado para chaves de API (o poller de cota só cobre `opencode-go`, `quota/poll/documented-adapters.ts:43-65`).
- Parâmetros: `param-policy.ts` remove sampling por família e endpoint (Claude no formato Anthropic `:227`, Gemini no Google `:380`, Kimi só em `moonshot` `:334`, GPT-6 só em `openai*` `:423`); não lê `capabilities.temperature` do catálogo (`opencode-catalog.service.ts:558`, `:617-618`). Pelo `opencode`, Kimi K3, GPT-5 codex/pro, GPT-6, `subq` e `amazon-ergo` seguem com `temperature` (G5).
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
- `packages/backend/src/routing/proxy/opencode-free-caller.ts`
- `packages/backend/src/routing/proxy/stream-writer.ts`
- `packages/backend/src/routing/proxy/proxy-message-recorder.ts`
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
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/proxy-error-sanitizer.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O catálogo traz faixas de preço por contexto (`input/output.overrides`, `when.context.gt`) que o parse ignora; contexto longo é cobrado a preço base (`opencode-catalog.service.ts:331-`). Sugestão: modelar a faixa no `PricingEntry`. | providers | [#317](https://github.com/patrickbrandao/thinker/issues/317) | resolvida (faixa por contexto e multiplicador por data lidos do catálogo) |
| G2 | degradação | `gemini-4-argon` tem multiplicador por data (`when.date.gte 2026-12-01`, fator 2) descartado por `parseMultipliers`; custo ficará 50% abaixo do real a partir de 2026-12-01. | providers | [#319](https://github.com/patrickbrandao/thinker/issues/319) | resolvida (faixa por contexto e multiplicador por data lidos do catálogo) |
| G3 | oportunidade | O cliente oficial envia também `x-opencode-session-id`, `x-session-affinity`, `X-Session-Id`, `x-opencode-project` (e pai de subagente). Se o servidor usar afinidade para cache, enviar esses headers pode melhorar acerto de cache. (não confirmado) Exige teste real. | backend-dev | — | aberta |
| G4 | oportunidade | Docs Zen: todo modelo de texto funciona por qualquer API (tradução do Console). A heurística de família (`provider-client.ts:1069`) poderia ser dispensada ou o fallback sem catálogo cair em Chat Completions. Confirmar com chamada real. | providers | — | aberta |
| G6 | oportunidade | O 429 `BudgetLimitError` do Console traz `metadata.resetsAt` (reset do orçamento, dia 1 00:00 UTC) e `coverage` (`all` pausa o workspace; `models` só aquele modelo). `parseQuotaSignal` só casa o regex genérico, então a rota volta a ser tentada a cada 1 h (`quota-reset.ts:19-20`, `proxy-fallback.service.ts:166`). Sugestão: ler `resetsAt` (também no `ErrorInfo.metadata` do envelope Google), respeitando o teto de 24 h. | backend-dev | — | resolvida em v0.48.5 (#668: `opencodeRule` lê `metadata.resetsAt` e `coverage`) |
| G7 | quebra | Modelos gratuitos só atendem pedidos reconhecidos como do próprio OpenCode. Os headers do cliente não bastam (sonda 2026-11-30: headers completos e curl sem headers dão o mesmo 429 `FreeUsageLimitError`); relato da comunidade indica reconhecimento pelo prompt de sistema e ferramentas (não confirmado). Docs e issue fixada: outros clientes e proxies não usam gratuitos. O Thinker oferece a variante "free" com chave `public` e repassa o corpo de qualquer harness (`ProviderWizard.tsx:57`, `provider-endpoints.ts:715-727`), premissa do ADR 0009 que não vale mais. Sugestão (decisão de produto, revisa o ADR 0009): limitar a chave `public` a pedidos do harness OpenCode com corpo intacto (precisa de captura) ou retirar a variante; avisar na UI; com chave `public`, tratar o 429 como "cliente recusado" e não como cota. Forjar prompt e ferramentas do OpenCode está fora de questão. | providers | [#573](https://github.com/patrickbrandao/thinker/issues/573) | resolvida (ADR 0016: chave `public` só para pedidos do app OpenCode, com a identidade do chamador; outros harnesses pulam a rota) |
| G8 | quebra | O models.dev v2 do OpenCode mantém aposentados com `status: "deprecated"` (44 dos 55 gratuitos em `opencode`, 6 de 10 no Go); o cliente oficial os descarta (`models-dev.ts:253`), o `parseModels` do Thinker não (`opencode-catalog.service.ts:584-618`). Usuário vê ~54 gratuitos e 44 falham com 400 "Model is unavailable"/410. Sugestão: pular `status === 'deprecated'` (e `tools.supported === false`) no parse; tratar 400 "Model is unavailable" e 410 do OpenCode como modelo indisponível. | providers | [#574](https://github.com/patrickbrandao/thinker/issues/574) | resolvida (v0.47.6: `parseModels` pula `status: "deprecated"`) |
| G9 | oportunidade | `OPENCODE_CLIENT_VERSION` foi a `2.4.3` em v0.47.6; a última release agora é `2.5.0` (2026-12-09; antes 2.4.5 e 2.4.6). Histórico: era `2.2.5` contra `2.4.3` em 2026-11-30. Há gate de versão citado ("OpenCode 1.18.0 or newer is required to use the free tier"), que a 2.2.5 já passa, e a versão não mudou o resultado na sonda. Atualizar é barato e mantém o UA igual ao cliente (`subscription-clients.ts:25`). | providers | — | aberta |
| G10 | degradação | Saldo zerado dá 402 em **todo** modelo pago da chave (docs `console/billing.mdx`, `v2.4.5`); `BudgetLimitError` com `coverage: "all"` pausa todos os pagos; `FreeUsageLimitError` vale para todos os gratuitos do mesmo IP. O Thinker esfria por modelo (`proxy-fallback.service.ts:1138-1153`), então cada outro modelo da mesma chave leva um 402/429 por hora antes de esfriar. Sugestão: no `opencode`, 402 e `BudgetLimitError` `coverage: "all"` esfriam todos os modelos pagos da chave; `FreeUsageLimitError` com `public` esfria todos os gratuitos. | backend-dev | [#617](https://github.com/patrickbrandao/thinker/issues/617) | resolvida em v0.48.5 (#668: 402 e `coverage: "all"` esfriam a família `paid`; `FreeUsageLimitError` ficou por modelo, coerente com o limite próprio de `subq`/`muse-ember` e com a recusa por corpo) |
| G11 | oportunidade | Monitoramento de gasto sem inferência: toda resposta traz `usage.cost` e `usage.opencode.{billing_source, list_cost, tokens}`; `GET /console/api/v2/usage/export` dá o gasto diário por modelo (chave com Usage › Read). O saldo em USD não é exposto a chaves de API. Sugestão: gravar `billing_source` (separa saldo, Go, gratuito, BYOK), mostrar estado "sem saldo" na conexão depois de um 402 até um pedido pago dar certo, e opcionalmente reconciliar com o export a cada 15-60 min. Ver "Cotas, créditos e saldo". | backend-dev, frontend-dev | — | aberta |
| G5 | degradação | O catálogo marca `capabilities.temperature: false` (e `top_p`/`top_k`) em 32 modelos de chat, que devolvem 400 se o parâmetro vier; o cliente `v2.5.0` os remove pela flag (PR anomalyco/opencode#69016). O Thinker só remove por família/endpoint (`param-policy.ts:227`, `:334`, `:380`, `:423`), sem cobrir pelo `opencode` Kimi K3, GPT-5 codex/pro, GPT-6, `subq-savant-1.4-free`, `amazon-ergo-1.0`; o parse do catálogo não lê a flag (`opencode-catalog.service.ts:558`). Sugestão: ler a flag e remover os campos marcados `false` nos quatro formatos. Resto (`reasoning.effort`, `cache.explicit`) segue como oportunidade. | providers | [#707](https://github.com/patrickbrandao/thinker/issues/707) | aberta (era oportunidade até 2026-12-07) |
| G12 | degradação | O models.dev v2 do OpenCode (fonte primária do Thinker) mantém `tidepool-alpha-free` e `tinsel-alpha-free` sem `deprecated`, mas o catálogo da inferência já não os lista (sonda 2026-12-09). O Thinker usa o models.dev v2 e só cai no catálogo vivo se a sincronização falhar (`opencode-catalog.service.ts:320-335`), então os mostra como gratuitos e eles falham. Sugestão: com provedor OpenCode cadastrado (ADR 0009), cruzar com `/inference[/go]/v1/models`; ou esconder o modelo após 400 "Model is unavailable"/410. | providers | [#708](https://github.com/patrickbrandao/thinker/issues/708) | aberta |

## Histórico

- 2026-12-09: revisão periódica (corte 2026-12-07). Lidos: releases `v2.4.6` e `v2.5.0` e a prévia `cli-rs-v0.1.0-preview.4`; diff `v2.4.5`→`v2.5.0` de `model-request.ts`, `provider-error.ts`, `to-session-error.ts` e docs da Console (`billing`, `models`); PR #69016; comentários da issue #59387 até 2026-12-09. Sondas: `GET /inference/v1/models` (116 modelos, 85 chat, 12 gratuitos) e models.dev v2. Novidades: `muse-ember-1.1-free` (Responses), saída de `tinsel-alpha-free`, três pagos novos, Claude Sonnet 4.5 aposentado, 413 de 64 MiB, remoção de sampling pelo cliente. G6 e G10 resolvidas em v0.48.5; G5 virou degradação ([#707](https://github.com/patrickbrandao/thinker/issues/707)); aberta G12 ([#708](https://github.com/patrickbrandao/thinker/issues/708)); G9 atualizada (2.5.0).
- 2026-12-07: revisão completa com foco em cotas, créditos e saldo. Lidos: cliente `v2.4.5` (891bb1b; `usage-limits.ts`, `console-access.ts`, `ai/src/provider-error.ts`, `ai/src/route/executor.ts`, `free-limit-panel.tsx`, `model-request.ts`) e docs da Console na mesma tag (`billing`, `budgets`, `api/inference` seção Cost, `api/models`, `api/usage-export`); catálogo vivo (111 modelos, 12 gratuitos, dois em Responses, campo novo `recommended_api`, Gemini com `interactions`); READMEs de plugins de cota de terceiros. Sondas sem credencial em Messages e Responses: 401 `AuthError` no envelope do OpenCode. Nova subseção "Cotas, créditos e saldo"; `### Formato na rede` ganhou blocos de Responses e Messages. Abertas G10 ([#617](https://github.com/patrickbrandao/thinker/issues/617)) e G11; G9 atualizada (2.4.5).
- 2026-11-30: revisão parcial, só modelos gratuitos (usuário sem nenhum gratuito atendendo: 41 com 400, 9 com 429, 3 com 410). Lidos: cliente `v2.4.3` (headers, chave `public`, filtro de modelos), legado `v1.19.6` (`inference-proxy.ts`, `handler.ts`), docs da Console em `v2.4.3`, catálogo vivo (110 modelos, 11 gratuitos), models.dev v2 do OpenCode, issue #59387. Sondas: `big-pickle` com os headers completos do cliente 2.4.3 e sem headers, as duas 429 `FreeUsageLimitError` idênticas. Abertas G7 ([#573](https://github.com/patrickbrandao/thinker/issues/573)), G8 ([#574](https://github.com/patrickbrandao/thinker/issues/574)) e G9. `### Formato na rede` passou a cobrir Chat Completions (diferenças).
- 2026-11-18: revisão parcial, só chaves de API do Console (pedido para planejar várias chaves por harness e listas de IP). Lidos: docs da Console `v2.3.2` (api, budgets, members, workspaces, go, models, policies), backend legado `packages/console/*` em `v1.19.6`, `usage-limits.ts` e `to-session-error.ts` do cliente `v2.3.2`. Nova subseção "Chaves de API do Console". Sonda sem credencial confirmou 401 `AuthError` "Missing API key." e o header `x-opencode-log-id`. Aberta G6 (oportunidade, sem issue). Catálogo, preços e protocolos não foram revistos nesta rodada.
- 2026-11-03: primeira revisão completa. Fontes lidas: catálogos vivos (80 + 28 modelos), docs Zen, cliente `v2.2.5`, models.dev. Contrato escrito; Thinker alinhado em bases, protocolo por modelo, UA 2.2.5 e erro de cota. Abertas G1, G2 (issues #317, #319); G3-G5 como oportunidade sem issue. Uma chamada com a chave pública a um modelo gratuito confirmou o 429 `FreeUsageLimitError` e que `/zen/v1` ainda responde.
