---
id: api-anthropic
categoria: api
entidade: Anthropic
agente: api-anthropic
thinker_ids: [anthropic]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (API version 2026-10-21; release notes até 2026-12-08; SDK TS sdk-v1.18.0)
---

# Anthropic (acesso por API)

Especificação mantida pelo agente `api-anthropic` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- A API Messages segue em `https://api.anthropic.com/v1/messages`. Versão de API nova `2026-10-21`; `2023-06-01` continua aceita e é a que o Thinker envia.
- Linha atual: Fable 5.2 (novo em 2026-11-09, $8/$40), Opus 5.5, Sonnet 5.5 e Haiku 5.5, todos com 1M de contexto e 128K de saída. Sonnet 4.5 foi aposentado em 2026-11-30; Opus 4.5 está deprecated e sai em 2027-01-22.
- Cobrança: créditos pré-pagos (ou fatura por contrato) com teto mensal por tier (Start, Build, Scale, Custom). Não existe endpoint de saldo de créditos; uso, custo e limites configurados só pela Admin API (chave admin ou chave pessoal/de service account com escopo de organização). A inferência traz `anthropic-ratelimit-*` em cada resposta.
- G1 a G8 resolvidas. Abertas: G9 (Admin API para limites e gasto, oportunidade) e G10 (fast mode custeado pelo preço padrão, #685).
- Desde 2026-12-04 as release notes só trazem itens de Admin/Enterprise/Managed Agents/Terraform; nada muda no caminho de inferência.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| API reference | <https://docs.claude.com/en/api/overview> (redireciona para platform.claude.com/docs) | 2026-12-07 |
| Models overview | <https://platform.claude.com/docs/en/models/overview> | 2026-12-07 |
| Model deprecations | <https://docs.claude.com/en/docs/about-claude/model-deprecations> | 2026-12-09 (sem anúncio novo desde 2026-11-23) |
| Pricing | <https://claude.com/pricing#api> (tabela completa em platform.claude.com/docs/en/about-claude/pricing) | 2026-12-07 |
| API release notes | <https://platform.claude.com/docs/en/release-notes/api> | 2026-12-09 (entradas até 2026-12-08) |
| Rate limits, Rate Limits API | <https://platform.claude.com/docs/en/api/rate-limits>, <https://platform.claude.com/docs/en/manage-claude/rate-limits-api> | 2026-12-07 |
| Admin API, chaves | <https://platform.claude.com/docs/en/manage-claude/admin-api>, <https://platform.claude.com/docs/en/manage-claude/api-keys> | 2026-12-07 |
| Usage and Cost Analytics API (beta) e Usage and Cost API (legado) | <https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api>, <https://platform.claude.com/docs/en/manage-claude/usage-cost-api> | 2026-12-07 |
| Códigos de erro (`ErrorDetails`) | <https://platform.claude.com/docs/en/api/$shared>, <https://platform.claude.com/docs/en/api/errors> | 2026-12-07 |
| Fast mode | <https://platform.claude.com/docs/en/build-with-claude/fast-mode> | 2026-12-07 |
| Camada OpenAI-compatible | <https://platform.claude.com/docs/en/api/openai-sdk> | 2026-12-07 |
| Créditos pré-pagos (suporte) | <https://support.claude.com/en/articles/8977456-how-do-i-pay-for-my-claude-api-usage> | 2026-12-07 |
| TypeScript SDK (betas, types) | <https://github.com/anthropics/anthropic-sdk-typescript> | sdk-v1.18.0 (2026-12-07), notas de release de 1.5.0 a 1.18.0; código não lido |
| Guia de migração 2026-10-21 | <https://platform.claude.com/docs/en/api/migration-2026-10-21> | 2026-11-04 |
| Erros, rate limits, caching, effort, thinking, beta headers, List Models | páginas em platform.claude.com/docs/en/ (`api/errors`, `api/rate-limits`, `build-with-claude/prompt-caching`, `build-with-claude/effort`, `build-with-claude/thinking`, `api/beta-headers`, `api/models/list`) | 2026-11-04 |
| Formato na rede | páginas em platform.claude.com/docs/en/ (`api/messages/create`, `build-with-claude/streaming`, `agents-and-tools/tool-use/define-tools`, `handle-tool-calls`, `parallel-tool-use`, `api/errors`) e sonda sem credencial | 2026-11-15 |

## Contrato

### Endpoints e protocolos

- Base URL: `https://api.anthropic.com` (global; residência de dados dos EUA via `inference_geo: "us"`, preço x1,1 em modelos 4.6+). Não há escolha de região por URL na API de primeira parte.
- Protocolo principal: Anthropic Messages, `POST /v1/messages`; contagem em `POST /v1/messages/count_tokens`; lote em `/v1/messages/batches`; modelos em `GET /v1/models`. Há uma camada OpenAI-compatible em `POST /v1/chat/completions` (status estável, mas a doc a descreve como para teste e comparação, não para produção; sem prompt caching, sem thinking na resposta, `reasoning_effort` ignorado) ([openai-sdk](https://platform.claude.com/docs/en/api/openai-sdk), 2026-12-07). Não há Responses.
- Autenticação: `Authorization: Bearer <chave>` (forma preferida na doc) ou `x-api-key: <chave>` (legado); mandar só um ([api-keys](https://platform.claude.com/docs/en/manage-claude/api-keys), 2026-12-07). Os SDKs novos (Python/TS v1) enviam `Authorization: Bearer`.
- Tipos de chave de desenvolvedor: *personal key* (age como o usuário), *service account key* e *workspace key* (legado). Personal e service account podem ter escopo de um workspace ou da organização. **Com escopo de organização, toda chamada à Claude API precisa de `anthropic-workspace-id: wrkspc_...`**; sem ele, 400 `This API key is not scoped to a workspace...`; workspace fora do alcance, 404; papel sem permissão (Workspace User/Billing), 403. Chave expirada dá 401. Validade escolhida na criação (3 h a nunca). As mesmas chaves com escopo de organização também autenticam a Admin API, com as permissões do dono (ver "Cotas, créditos e saldo").
- `anthropic-version`: `2023-06-01` (atual do Thinker) ou `2026-10-21`. Na `2026-10-21`: `temperature`/`top_p`/`top_k` retornam 400 mesmo com valor padrão; bloco `document` em mensagem `assistant` e `citations` em texto de `user` retornam 400.
- Cabeçalhos de resposta úteis: `request-id` (também `request_id` no corpo de erro), `anthropic-ratelimit-*`, `anthropic-priority-*`, `anthropic-fast-*`, `retry-after`, `x-should-retry`, `anthropic-organization-id`, `anthropic-workspace-id` (workspace em que a chave resolveu).
- Tamanho máximo de requisição: Messages e count_tokens 128 MB (era 32 MB até 2026-10-28), batch 256 MB, Files 500 MB.
- Beta headers: `anthropic-beta` com flags separadas por vírgula ou o cabeçalho repetido. Flag inválida ou sem acesso dá 400 (`Unexpected value(s) ... for the anthropic-beta header`). Flags datadas, por exemplo `thinking-binding-controls-2026-08-01`, `compact-2026-09-04`, `inline-tools-2026-09-15`, `mcp-client-2026-09-15`, `server-side-fallback-2026-07-01`, `output-300k-2026-03-24`. GA sem header (2026-08-19 em diante): Files API, Skills API, `computer_toolset_20260801`; cache diagnostics (2026-09-23); fast mode do Opus 5.5 (2026-10-15) e do Fable 5.2 (2026-11-09). Novos desde 2026-11-04: `message-threads-2026-08-12` (2026-11-02), `user-profiles-billing-2026-10-01` (linked billing com `billing_policy`, 2026-11-17), `analytics-usage-cost-2026-08-24` (Admin API, 2026-10-29); `fast-mode-2026-02-01` continua exigido só para Opus 5. Valores antigos marcados deprecated no SDK (sdk-v1.9.0, 2026-11-16): `prompt-caching-2024-07-31`, `pdfs-2024-09-25`, `token-counting-2024-11-01`, `token-efficient-tools-2025-02-19`, `extended-cache-ttl-2025-04-11`, `cache-diagnosis-2026-04-07`, `message-batches-2024-09-24`; a API ainda os aceita, mas um SDK futuro deixa de enviá-los. `files-api-2025-04-14` e `skills-2025-10-02` ainda selecionam o formato beta da resposta.

### Modelos

`GET /v1/models` (cursor `after_id`/`before_id`, `limit` 1 a 1000, padrão 20; `lifecycle=active|deprecated|retired`, por padrão active e deprecated). Cada item: `id`, `display_name`, `created_at`, `type: "model"`, `max_input_tokens`, `max_tokens`, `capabilities` (batch, citations, effort com `low`..`xhigh`/`max`, image_input, pdf_input, server_tools, structured_outputs, thinking.types adaptive/enabled/disabled/between_tools, context_management), `lifecycle`, `deprecated_at`, `retires_at`, `line` (haiku, sonnet, opus, fable, mythos). Resposta: `data`, `first_id`, `last_id`, `has_more`.

| Modelo (id) | Contexto / saída | Entrada / saída por MTok | Aposentadoria |
|---|---|---|---|
| `claude-fable-5-2` | 1M / 128K | $8 / $40 | não antes de 2027-11-09 |
| `claude-fable-5-1` | 1M / 128K | $10 / $50 | não antes de 2027-09-01 |
| `claude-fable-5` | 1M / 128K | $10 / $50 | não antes de 2027-06-09 |
| `claude-opus-5-5` | 1M / 128K | $4 / $20 | não antes de 2027-09-22 |
| `claude-opus-5` | 1M / 128K | $5 / $25 | não antes de 2027-07-24 |
| `claude-opus-4-8`, `-4-7`, `-4-6` | 1M / 128K | $5 / $25 | 4.8: 2027-05-28; 4.7: 2027-04-16; 4.6: 2027-02-05 |
| `claude-opus-4-5-20251101` | 200K / 64K | $5 / $25 | **2027-01-22** (deprecated em 2026-11-23; substituto `claude-opus-5-5`) |
| `claude-sonnet-5-5` | 1M / 128K | $2 / $10 | não antes de 2027-09-28 |
| `claude-sonnet-5` | 1M / 128K | $2 / $10 (preço introdutório virou padrão) | não antes de 2027-06-30 |
| `claude-sonnet-4-6` | 1M / 128K | $3 / $15 | não antes de 2027-02-17 |
| `claude-haiku-5-5` | 1M / 128K | $0,10 / $0,50 até 100K tokens de prompt; $0,50 / $2,50 acima | não antes de 2027-10-07 |
| `claude-haiku-4-5-20251001` | 200K / 64K | $1 / $5 | não antes de 2026-10-15 (sem aviso de depreciação visto) |
| `claude-mythos-5-2`, `claude-mythos-5-1`, `claude-mythos-5` | como o Fable da mesma versão | 5.2: $8 / $40; 5.1 e 5: $10 / $50 | acesso limitado (programa de verificação) |

- Desde a linha 4.6 os ids não têm data (cada id é um snapshot fixado e o alias repete o id). Antes disso o alias aponta para o id datado.
- Aposentados: Sonnet 4.5 (2026-11-30; pedidos dão erro), Opus 4.1 (2026-08-05), Opus 4 e Sonnet 4 (2026-06-15), Sonnet 3.7, Haiku 3.5 (2026-02-19), Haiku 3 (2026-04-20). Aviso mínimo de 60 dias antes de aposentar modelo público.
- Lançamentos recentes (release notes): Opus 4.8 (05-28), Fable 5 e Mythos 5 (06-09), Sonnet 5 (06-30), Opus 5 (07-24), Fable 5.1 e Mythos 5.1 (09-01), Opus 5.5 (09-22), Sonnet 5.5 (09-28), Haiku 5.5 (10-07), Fable 5.2 e Mythos 5.2 (11-09; exigem retenção de 30 dias, fora de ZDR salvo autorização).
- Tokenizador: Claude 4.7 e posteriores geram cerca de 30% mais tokens para o mesmo texto que o 4.6 e anteriores.

### Capacidades

- Entrada de texto e imagem, saída de texto, tool use em todos os modelos atuais; PDF, structured outputs (`output_config.format` com `json_schema`), citações e server tools (web search, code execution) conforme `capabilities` do modelo.
- Thinking:
  - Fable 5.x, Mythos, Opus 5.5: adaptativo, sempre ligado (effort padrão: Fable 5.2 `high`). `thinking: {"type":"disabled"}` dá 400.
  - Sonnet 5.5: adaptativo; desligar usa `{"type":"between_tools"}` (só funciona com effort `low`, `medium`, `high`); `disabled` e `enabled` dão 400.
  - Haiku 5.5: adaptativo; aceita `disabled` somente com effort `high` ou menor; `enabled` dá 400.
  - Claude 4.7 e posteriores: `thinking.type: "enabled"` com `budget_tokens` retorna 400 (`"thinking.type.enabled" is not supported for this model`). Opus 4.6 e Sonnet 4.6 aceitam mas está deprecated. Claude 4.5 e anteriores só aceitam `enabled` e rejeitam `adaptive`.
  - Modelos 5.1 e posteriores validam a assinatura dos blocos `thinking` reenviados (prefixo precisa ser idêntico). Erro: `Invalid signature in thinking block. The block is bound to a different conversation`; mitigação com o beta `thinking-binding-controls-2026-08-01` e `thinking.block_binding.prefix_mismatch_behavior: "drop_block"`.
  - Fable 5.2 muda em relação ao 5.1 (release notes 2026-11-09): prefix check falho dá 400 quando `prefix_mismatch_behavior` não é enviado; blocos de thinking de outro modelo (troca de modelo na conversa) são descartados em silêncio; `computer_20251124` dá 400 fora do Bedrock.
  - Blocos `thinking`/`redacted_thinking` do último turno do assistente não podem ser editados, reordenados ou removidos (400).
  - `thinking.display: "omitted"` esconde o conteúdo; `"updates"` exige o beta `thinking-display-updates-2026-08-18`. `usage.output_tokens_details.thinking_tokens` informa o consumo.
- Effort: `output_config.effort`, sem beta header. Níveis `low`, `medium`, `high`, `xhigh`, `max` (nem todo modelo aceita `xhigh`/`max`; Sonnet 5.5 e Haiku 5.5 aceitam os cinco). Padrão da API: `high`, exceto `medium` em Opus 5.5 e Haiku 5.5. Effort por mensagem via mensagem `role: "system"` (beta).
- Proibido ou ignorado:
  - `tool_choice` `{type:"any"}` e `{type:"tool"}` dão 400 em Fable 5.2, Mythos 5.2, Fable 5.1, Mythos 5.1, Opus 5.5 e Sonnet 5.5 (também em count_tokens); só `auto` e `none`.
  - Prefill da última mensagem do assistente dá 400 em Claude 4.6 e posteriores.
  - `temperature`, `top_p`, `top_k` com valor não padrão dão 400 em 4.7 e posteriores; qualquer valor dá 400 na versão `2026-10-21`.
  - Opus 5.5, Sonnet 5.5 e Haiku 5.5 recusam as versões antigas do computer use (`computer_20251124`, `computer_20250124`); usar `computer_toolset_20260801`.
  - Fast mode (`speed: "fast"`): Fable 5.2, Mythos 5.2 e Opus 5.5 (GA, sem beta), Opus 5 (pesquisa, beta `fast-mode-2026-02-01`). Removido do Opus 4.8 em 2026-11-30 (pedido com `speed: "fast"` dá erro) e do Opus 4.7 em 2026-07-24. Modelo sem suporte dá erro; exceção: Opus 4.6 com o beta roda em velocidade padrão (`usage.speed: "standard"`). Fast e padrão não compartilham cache.
- Prompt caching:
  - Padrão 5 minutos (`{"type":"ephemeral"}`); 1 hora com `"ttl":"1h"`. Escrita 5m = 1,25x da entrada, escrita 1h = 2x; leitura = 0,1x (0,05x em Opus 5.5 e Sonnet 5.5; 0,025x em Fable 5.1 e Mythos 5.1).
  - Máximo de 4 breakpoints explícitos. `cache_control` no topo da requisição ativa cache automático (consome um dos 4 slots; 400 se já houver 4, ou se o último bloco tiver TTL diferente).
  - Ordem: breakpoints de TTL maior vêm antes dos de TTL menor (1h antes de 5m), senão 400.
  - Mínimo cacheável: 512 tokens (Fable/Mythos/Opus 5.x, Sonnet 5.5, Haiku 5.5), 1024 (Opus 4.8, Sonnet 5, Sonnet 4.6/4.5), 2048 (Opus 4.7), 4096 (Opus 4.6/4.5, Haiku 4.5). Abaixo disso não há erro, só não cacheia.
  - `max_tokens: 0` pré-aquece o cache. Mensagem `role: "system"` no meio da conversa preserva o cache; trocar o `system` de topo invalida.
  - Não pode haver `cache_control` em blocos `thinking`; a janela de lookback é de 20 blocos.
- Contexto: 1M tokens nos modelos 4.6+ sem tarifa extra (exceto Haiku 5.5, que tem faixa acima de 100K tokens de prompt). Saída síncrona máxima 128K; até 300K na Batch API com o beta `output-300k-2026-03-24`.
- Mensagem de thread (beta `message-threads-2026-08-12`, 2026-11-02): o servidor guarda a conversa por 5 minutos. Recurso novo; não confirmado se algum harness já usa.

### Streaming e uso

- SSE padrão da Messages (`message_start`, `content_block_*`, `message_delta`, `message_stop`); erro pode chegar no meio do stream com HTTP 200 (evento `error`). Para `max_tokens` grande ou requisições longas, usar streaming.
- `usage`: `input_tokens` (somente após o último breakpoint), `cache_read_input_tokens`, `cache_creation_input_tokens` e o detalhe `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` (a soma é igual a `cache_creation_input_tokens`), `output_tokens`, `output_tokens_details.thinking_tokens`. Entrada total = lidos + escritos + `input_tokens`.
- `stop_reason` inclui `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `refusal`, `model_context_window_exceeded`.

### Preços

Valores por MTok (fonte: [pricing](https://platform.claude.com/docs/en/about-claude/pricing), 2026-12-07). Colunas: entrada, escrita 5m, escrita 1h, leitura de cache, saída.

| Modelo | Entrada | Escrita 5m | Escrita 1h | Leitura | Saída |
|---|---|---|---|---|---|
| Fable 5.2 / Mythos 5.2 | 8 | 10 | 16 | 0,20 | 40 |
| Fable 5.1 / Mythos 5.1 | 10 | 12,50 | 20 | 0,25 | 50 |
| Fable 5 / Mythos 5 | 10 | 12,50 | 20 | 1 | 50 |
| Opus 5.5 | 4 | 5 | 8 | 0,20 | 20 |
| Opus 5, 4.8, 4.7, 4.6, 4.5 | 5 | 6,25 | 10 | 0,50 | 25 |
| Sonnet 5.5 | 2 | 2,50 | 4 | 0,10 | 10 |
| Sonnet 5 | 2 | 2,50 | 4 | 0,20 | 10 |
| Sonnet 4.6 (e 4.5, aposentado) | 3 | 3,75 | 6 | 0,30 | 15 |
| Haiku 5.5 (até 100K) | 0,10 | 0,125 | 0,20 | 0,01 | 0,50 |
| Haiku 5.5 (acima de 100K) | 0,50 | 0,625 | 1 | 0,05 | 2,50 |
| Haiku 4.5 | 1 | 1,25 | 2 | 0,10 | 5 |

- Batch API: 50% de desconto em entrada e saída; os multiplicadores de cache e de residência empilham.
- Fast mode (entrada / saída por MTok, vale no contexto inteiro; multiplicadores de cache e residência empilham; não existe em batch nem com Priority Tier): Fable 5.2 e Mythos 5.2 $16 / $80; Opus 5.5 $8 / $40; Opus 5 $10 / $50.
- Sem tier gratuito nem créditos iniciais; compra mínima de créditos $5. Planos Max, Ultra e Team incluem créditos mensais de API (gastos antes dos comprados, expiram no ciclo).
- `inference_geo: "us"`: x1,1 em todas as categorias (modelos 4.6+).
- Haiku 5.5 cobra pela faixa do prompt inteiro (conta leituras e escritas de cache), por requisição.

### Limites e erros

| HTTP | `error.type` | `error.details.error_code` relevante | Significado | Retentável |
|---|---|---|---|---|
| 400 | `invalid_request_error` | `organization_on_hold` (trust and safety, com `appeal_url`) | Corpo inválido, parâmetro recusado pelo modelo, beta inválido, chave de organização sem `anthropic-workspace-id`; **limite de gasto definido pelo usuário** (mensagem `You have reached your specified API usage limits` ou `... workspace API usage limits`, diz quando volta); **saldo de créditos zerado** (mensagem `Your credit balance is too low to access the Anthropic API...`, sem código; (não confirmado), só relatos de comunidade) | não |
| 401 | `authentication_error` | | Chave malformada, revogada ou expirada | não |
| 402 | `billing_error` | `linked_organization_spend_limit_reached`, `linked_organization_billing_unavailable` (linked billing) | Problema de pagamento ou cobrança | não |
| 403 | `permission_error` | | Chave sem acesso ao recurso, modelo ou workspace | não |
| 404 | `not_found_error` | | Recurso, modelo (inclui aposentado) ou workspace inexistente | não |
| 409 | `conflict_error` | | Conflito de estado | depois de resolver |
| 413 | `request_too_large` | | Acima do tamanho máximo | não |
| 429 | `rate_limit_error` | `ramp_limit_exceeded` (com `retry-after`); `enforced_spend_limit_reached` (teto mensal do tier, **sem** `retry-after`, volta 00:00 UTC do dia 1); `contract_spend_limit_reached` (teto do contrato) | RPM/ITPM/OTPM, rampa, fast mode, ou teto de gasto | sim com `retry-after`; tetos de gasto não |
| 500 | `api_error` | | Erro interno; não repetir se `x-should-retry: false` | sim, com backoff |
| 504 | `timeout_error` | | Tempo esgotado | sim |
| 529 | `overloaded_error` | | Sobrecarga (503 com `overloaded_error` conta como 5xx) | sim |

Fonte: [errors](https://platform.claude.com/docs/en/api/errors) e [$shared › ErrorDetails](https://platform.claude.com/docs/en/api/$shared), 2026-12-07. A doc diz para não casar `message` em código; usar `error.details.error_code` quando existir. Códigos novos no SDK desde 2026-11-04 que podem aparecer na inferência: `ramp_limit_exceeded` (1.6.0), `contract_spend_limit_reached` (1.10.0), `image_dimensions_too_large` (1.12.0, superfície não confirmada), código de criação de batch (1.13.0); os demais (`storage_not_ready`, `organization_url_fetch_disabled`, `storage_capacity_reached`) são de Admin/Managed Agents. O SDK segue `x-should-retry` quando presente; senão repete 408, 409, 429 e 5xx (2 vezes, backoff 0,5 a 8 s, respeitando `retry-after`). Os SDKs expõem uma classe de exceção por código desde 2026-11-04.

- Limites por modelo e tier (Start, Build, Scale; Custom sob contrato; organizações novas podem começar no tier **Evaluation**, abaixo do Start). Start: Fable 5.2, Fable 5.1+5 (balde comum) 4.000 RPM / 500K ITPM / 100K OTPM; Opus 5.5, Sonnet 5.5, Haiku 5.5 4.000 / 2M / 400K; Opus 5, Opus 4.x (balde comum 4.5 a 4.8), Sonnet 5, Sonnet 4.6, Haiku 4.5 1.000 / 2M / 400K. Build e Scale multiplicam (Opus 5.5 Build 10.000 / 5M / 1M; Scale 13.000 / 10M / 2M). Mythos 5.x tem balde próprio. Algoritmo token bucket (reposição contínua, sem janela fixa). Só `input_tokens` e escrita de cache contam no ITPM; leitura de cache não. `max_tokens` não conta no OTPM.
- Ramp limit: teto de crescimento por minuto acima do pico recente; 429 `ramp_limit_exceeded` mesmo abaixo do RPM/TPM. Fast mode tem limites e rampa próprios.
- Message Batches: 1.000 / 2.000 / 4.000 RPM e 200K / 300K / 500K pedidos na fila (Start / Build / Scale); 100K por lote. Sem ramp limit.
- Tetos de gasto mensal: Start $500, Build $1.000, Scale $200.000; Custom sem teto. Workspace do Claude Code pode devolver 429 com `retry-after` em vez de 400 ao bater o próprio limite.

### Cotas, créditos e saldo

**Modelo de cobrança.** Créditos pré-pagos em USD (compra mínima $5; expiram 1 ano após a compra; auto-reload opcional com limite mínimo e alvo) ou fatura mensal pós-paga por contrato com vendas. Sem créditos, a API para de responder até recarregar ([suporte](https://support.claude.com/en/articles/8977456-how-do-i-pay-for-my-claude-api-usage), 2026-12-07). Além do saldo, cada tier tem teto mensal de gasto (mês civil UTC) e limites de taxa por minuto (seção anterior). Sem janelas de 5 h ou semanais na API (isso é da assinatura, ver [sub-anthropic](../assinatura/sub-anthropic.md)). Claude Platform on AWS e Foundry são só pós-pagos (CCU, $0,01).

**Endpoints de consulta** (todos `GET` em `https://api.anthropic.com`, com `anthropic-version`; nenhum custa inferência):

| Endpoint | Credencial | Resposta | Frequência | Fonte |
|---|---|---|---|---|
| `/v1/organizations/rate_limits` (filtros `model`, `group_type`) e `/v1/organizations/workspaces/{id}/rate_limits?include_inherited=true` | Admin API: chave `sk-ant-admin...`, token OAuth `org:admin`, ou chave pessoal/de service account **com escopo de organização** (com as permissões do dono); chave de workspace não serve | `data[]` de `{type:"rate_limit", group{type:"model_group"\|"batch"\|..., id:"rlg_...", display_name}, models[], limits[{type:"requests_per_minute"\|"input_tokens_per_minute"\|"output_tokens_per_minute"\|"enqueued_batch_requests", value}]}`. Só limites **configurados**, não consumo nem saldo | a doc sugere ler na partida e periodicamente | [rate-limits-api](https://platform.claude.com/docs/en/manage-claude/rate-limits-api) |
| `/v1/organizations/analytics/usage` e `/v1/organizations/analytics/cost` (beta `analytics-usage-cost-2026-08-24`) | mesma da linha acima (Enterprise usa chave `read:analytics`) | linhas `{starting_at, ending_at, group{model, workspace_id, api_key_id, speed, service_tier, ...}, usage{uncached_input_tokens, cache_creation{ephemeral_5m_input_tokens, ephemeral_1h_input_tokens}, cache_read_input_tokens, output_tokens, total_tokens, requests}}`; custo `{currency:"USD", amount, list_amount}` em **centavos**, string com 6 casas, antes de créditos; `data_refreshed_at` | dados atrasam até 4 h (até 24 h); intervalo máximo 31 dias, desde 2026-01-01 | [usage-cost-analytics-api](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api) |
| `/v1/organizations/usage_report/messages` e `/v1/organizations/cost_report` (legado, ainda suportado) | mesma | buckets `1m`/`1h`/`1d`; custo diário em centavos; `has_more`/`next_page` | polling de 1 vez por minuto sustentado; uso aparece em ~30 min | [usage-cost-api](https://platform.claude.com/docs/en/manage-claude/usage-cost-api) |
| `/v1/organizations/me` | mesma | `{id, type:"organization", name}` (sem tier nem saldo) | sob demanda | [admin-api](https://platform.claude.com/docs/en/manage-claude/admin-api) |

- **Não há endpoint documentado de saldo de créditos, de tier atual, de teto mensal nem de gasto acumulado contra o teto.** O saldo só aparece no Console (`platform.claude.com/spending/billing`); o tier e os limites em `/spending/rate-limits`. A Spend Limits API existe só para Claude Enterprise (limite por membro), não para organizações do Console. Endpoints internos do Console (cookie de sessão) não foram pesquisados e não devem ser usados.
- O gasto do mês pode ser aproximado somando `amount` de `/analytics/cost` desde o dia 1 (atraso de horas; antes de créditos; não inclui Priority Tier). Comparar com o teto do tier exige saber o tier, que nenhuma API devolve.

**Cabeçalhos da inferência** ([rate-limits](https://platform.claude.com/docs/en/api/rate-limits#response-headers), 2026-12-07):

- `anthropic-ratelimit-requests-{limit,remaining,reset}`, `anthropic-ratelimit-tokens-{limit,remaining,reset}`, `anthropic-ratelimit-input-tokens-{...}`, `anthropic-ratelimit-output-tokens-{...}`. `reset` em RFC 3339 (instante em que o balde fica cheio); `remaining` de tokens arredondado ao milhar. `tokens-*` mostra o limite mais restritivo em vigor (por exemplo o do workspace) ou a soma entrada+saída.
- `anthropic-priority-input-tokens-*` e `anthropic-priority-output-tokens-*` só com Priority Tier; `anthropic-fast-input-tokens-*` e `anthropic-fast-output-tokens-*` com `speed: "fast"`.
- `retry-after` (segundos) em 429 de taxa e de rampa; ausente no 429 de teto de gasto. `x-should-retry` em erros.
- A doc diz "the API response includes" sem dizer se vêm em toda resposta ou só no sucesso, nem detalhar o stream; por serem cabeçalhos HTTP, chegam no início da resposta SSE (não confirmado). Não refletem saldo de créditos nem teto mensal. `anthropic-ratelimit-unified-*` é da assinatura (sub-anthropic), não aparece com chave de API (não confirmado).
- Na camada OpenAI-compatible: `x-ratelimit-requests`, `x-ratelimit-tokens`, `x-ratelimit-remaining-*`, `x-ratelimit-reset-*`, `retry-after`, `x-request-id`.

**Erros de cota e saldo.** Ver a tabela de "Limites e erros". Resumo para classificar: 429 com `ramp_limit_exceeded` ou sem código e com `retry-after` = rate limit curto; 429 `enforced_spend_limit_reached`/`contract_spend_limit_reached` = teto até o mês seguinte (horário na mensagem: `You will regain access on <data> at 00:00 UTC`); 400 `You have reached your specified ... usage limits` = limite próprio (horário na mensagem); 400 `credit balance is too low` = saldo zerado, sem horário (não confirmado); 402 `billing_error` = pagamento.

**Fontes de terceiros.** ccusage lê os logs locais do Claude Code, não a API (não confirmado para chave de API). Integrações de observabilidade (Datadog, Grafana, Vantage, CloudZero e outras listadas na doc) usam a Usage and Cost API com chave admin. LiteLLM repassa os cabeçalhos `anthropic-ratelimit-*` ao cliente com prefixo próprio (não confirmado; não lido no código).

**Recomendação para o Thinker.**

1. Passivo e barato (recomendado): ler `anthropic-ratelimit-*` (e `anthropic-fast-*`) de cada resposta bem-sucedida da chave e guardar o último valor por conexão e modelo, para mostrar folga de RPM/ITPM/OTPM e `reset`. Usa a mesma chave, sem chamada extra, sem risco de ToS.
2. Classificar erros (G6): teto de gasto e limite próprio viram cooldown longo com horário de retorno; saldo zerado vira cooldown de 1 h e um aviso "sem créditos" na conexão.
3. Opcional, com credencial extra: um campo "Admin key" na conexão (ou detectar que a própria chave tem escopo de organização) para ler `/v1/organizations/rate_limits` (limites e tier implícito) e `/analytics/cost` (gasto do mês) a cada 15 a 60 min. Riscos: chave admin dá poder de gerenciar a organização (guardar cifrada, preferir chave de leitura restrita quando existir); API em beta; dados atrasam horas.
4. Saldo de créditos: **não é monitorável** por API; só inferir pelo erro de saldo ou estimar com o custo local do Thinker contra um saldo informado pelo usuário.

**O que o Thinker já faz hoje** (conferido em 2026-12-09; os três itens abaixo descrevem o estado anterior a #668/#669 e ficam como histórico; o estado atual está em "Como o Thinker implementa hoje"):

- Cooldown de cota: `parseQuotaSignal` (`packages/backend/src/routing/proxy/quota-reset.ts:117-134`) não tem regra da Anthropic; o regex genérico (`quota-reset.ts:23-24`) não casa as mensagens de teto, limite próprio ou saldo da Anthropic, e `error.details.error_code` não é lido.
- `recordRateLimitCooldown` (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:1062-1101`): 429 sem `retry-after` vira cooldown de 15 s (`:205`); com `retry-after`, até 5 min (`:206`); 402 vira cota esgotada de 1 h (`:1069-1077`, `:213`); 400 não gera cooldown. Logo o teto mensal da Anthropic é tentado de novo a cada 15 s e o limite próprio e o saldo zerado a cada pedido (G6).
- Cabeçalhos: `anthropic-ratelimit-{requests,tokens}-*` só aparecem no Playground, por whitelist (`packages/backend/src/playground/playground-response-headers.ts:1-16`); `input-tokens-*`, `output-tokens-*` e `fast-*` não. O proxy não lê nem repassa esses cabeçalhos ao harness (`proxy-response-handler.ts:178-179` só grava os cabeçalhos do Thinker). Nenhum polling de saldo, uso ou limites da Anthropic.

### Formato na rede

Seção canônica do protocolo **Anthropic Messages**. Dossiês de outras entidades que servem `/v1/messages` (Bedrock, Vertex, runtimes locais, coding plans, assinatura Claude) registram só as diferenças e apontam para cá. Legenda de `Fonte` e `Ao vivo`: [índice](../README.md#formato-na-rede).

#### `POST /v1/messages` (Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Obrigatórios `model`, `max_tokens`, `messages[]`. Opcionais: `system` (string ou lista de blocos `text`), `tools`, `tool_choice`, `thinking`, `output_config{effort, format}`, `metadata{user_id}`, `stop_sequences`, `stream`, `cache_control` de topo, `service_tier`, `speed`, `inference_geo`, `container`, `diagnostics`. Mensagem: `{role, content}`, `content` string (atalho de um bloco `text`) ou lista de blocos. Blocos de entrada: `text`, `image` (`source` `base64`, `url` ou `file`), `document`, `search_result`, `tool_result`; no histórico do assistente: `text`, `thinking`, `redacted_thinking`, `tool_use`, `server_tool_use` e resultados de server tools | doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Resposta | `{id, type:"message", role:"assistant", content:[blocos], model, stop_reason, stop_sequence, stop_details, usage, container, diagnostics}`. Blocos de saída: `text{text, citations}`, `thinking{thinking, signature}`, `redacted_thinking{data}`, `tool_use`, `server_tool_use`, `*_tool_result`, `container_upload`. `stop_reason` ∈ `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`, `model_context_window_exceeded`; nunca nulo sem stream. `stop_details{type:"refusal", category, explanation}` só em recusa. O formato do `id` pode mudar (exemplos usam `msg_`) | doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Uso | `usage{input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens, cache_creation{ephemeral_5m_input_tokens, ephemeral_1h_input_tokens}, output_tokens_details{thinking_tokens}, server_tool_use{web_search_requests, web_fetch_requests, code_execution_requests}, service_tier, speed, inference_geo}` (`speed` é `"fast"` ou `"standard"`). Entrada total = `input_tokens` + escrita + leitura de cache. No stream o `usage` do `message_delta` é **cumulativo** e pode trazer `input_tokens` e os campos de cache (ou `null`) | doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15); doc [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) (2026-11-15) | não verificado em produção |
| Stream: transporte | SSE com `event: <nome>` e `data: <json>`; o `type` do JSON repete o nome. O último evento é `message_stop` (a doc não descreve terminador `[DONE]`). Eventos `ping` podem vir a qualquer momento; tipos novos podem surgir e devem ser ignorados | doc [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) (2026-11-15) | não verificado em produção |
| Stream: ordem | `message_start{message}` (Message com `content: []`, `stop_reason: null`, `usage` inicial) → por bloco: `content_block_start{index, content_block}`, n × `content_block_delta{index, delta}`, `content_block_stop{index}` → um ou mais `message_delta{delta{stop_reason, stop_sequence, stop_details}, usage}` → `message_stop`. `index` é a posição do bloco no `content` final. `redacted_thinking`, resultados de server tools e o bloco `fallback` chegam inteiros no `content_block_start`, sem delta | doc [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) (2026-11-15); doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Stream: deltas | `text_delta{text}`; `input_json_delta{partial_json}` (string parcial; concatenar e fazer parse no `content_block_stop`; o `content_block_start` traz `input: {}` e o primeiro delta pode ser `""`; a API bufferiza cada chave até ficar completa); `thinking_delta{thinking}`; `signature_delta{signature}` (um, logo antes do `content_block_stop` do bloco `thinking`; com `display: "omitted"` o bloco recebe um `thinking_delta` vazio e o `signature_delta`); `citations_delta{citation}` | doc [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) (2026-11-15); doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Stream: erro | Depois do HTTP 200 o erro chega como `event: error` com `data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}` (equivale ao 529 sem stream) | doc [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) (2026-11-15); doc [errors](https://platform.claude.com/docs/en/api/errors) (2026-11-15) | não verificado em produção |
| Ferramentas: definição | `tools[]` com `{name, description, input_schema, input_examples?, strict?, cache_control?, defer_loading?, allowed_callers?}`; `name` casa `^[a-zA-Z0-9_-]{1,128}$`; `input_examples` inválido pelo schema dá 400. Ferramentas da Anthropic e server tools usam `type` datado (ex. `web_search_*`, `computer_toolset_20260801`) | doc [define-tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) (2026-11-15); doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Ferramentas: escolha | `tool_choice{type: "auto" \| "any" \| "tool" \| "none", name?, disable_parallel_tool_use?}`; padrão `auto` com ferramentas, `none` sem. `any`/`tool` dão 400 (`tool_choice: type "tool" and "any" are not supported for this model.`) em Fable 5.x, Mythos 5.x, Opus 5.5 e Sonnet 5.5, e também com `thinking.type: "enabled"`. Forçar ferramenta pula o thinking | doc [define-tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) (2026-11-15); doc [errors](https://platform.claude.com/docs/en/api/errors) (2026-11-15) | não verificado em produção |
| Ferramentas: chamada | Bloco `{type:"tool_use", id, name, input}` no `content` do assistente, `input` sempre objeto; opcionais `caller{type:"direct"…}` e `toolset_name` (membros de computer/browser use). `id` gerado pela API, casa `^[a-zA-Z0-9_-]+$`, exemplos com prefixo `toolu_`. Server tools: `server_tool_use` com `id` `srvtoolu_…` e o resultado vem no próprio turno. `stop_reason: "tool_use"` | doc [handle-tool-calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls) (2026-11-15); doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Ferramentas: paralelas | Várias `tool_use` no mesmo turno do assistente, cada uma com `id` próprio; no stream, cada uma é um bloco com `index` próprio e seus `input_json_delta`. Ligado por padrão. `disable_parallel_tool_use: true` (dentro de `tool_choice`, não no topo) limita a no máximo uma com `auto` e exatamente uma com `any`/`tool`. A API não impõe ordem de execução | doc [parallel-tool-use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/parallel-tool-use) (2026-11-15); doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | não verificado em produção |
| Ferramentas: resultado | Próxima mensagem `role: "user"` com `{type:"tool_result", tool_use_id, content?, is_error?}`; `content` string ou lista de blocos `text`, `image`, `document`, `search_result`; pode faltar (resultado vazio). Todos os resultados do turno numa **única** mensagem `user`, logo após o turno com as `tool_use`, e os `tool_result` antes de qualquer `text`. Quebrar a regra dá 400 (`tool_use ids were found without tool_result blocks immediately after`). Membros de toolset ecoam `toolset_name` | doc [handle-tool-calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls) (2026-11-15); doc [parallel-tool-use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/parallel-tool-use) (2026-11-15) | não verificado em produção |
| Raciocínio | `thinking{thinking, signature}` e `redacted_thinking{data}` (opaco) na resposta. Devem voltar intactos no histórico, inclusive com `thinking` vazio; editar o último turno do assistente dá 400 (`cannot be modified`); modelos 5.1+ validam o prefixo da conversa (erro `Invalid signature in thinking block`, ver "Capacidades") | doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15); doc [errors](https://platform.claude.com/docs/en/api/errors) (2026-11-15) | não verificado em produção |
| Erro | Corpo `{"type":"error","error":{"type","message","details"?:{"error_code"}},"request_id"}`; `details.error_code` distingue causas do mesmo `type` (ex. `enforced_spend_limit_reached`, `ramp_limit_exceeded`); `request-id` em toda resposta; `x-should-retry` em erros; tipos e retentativas em "Limites e erros". Novos `type` e códigos podem surgir | doc [errors](https://platform.claude.com/docs/en/api/errors) (2026-12-07); doc [$shared](https://platform.claude.com/docs/en/api/$shared) (2026-12-07); doc [messages/create](https://platform.claude.com/docs/en/api/messages/create) (2026-11-15) | sonda 2026-11-15: `POST /v1/messages` sem credencial, `anthropic-version: 2023-06-01`, corpo trivial → HTTP 401, `content-type: application/json`, corpo `{"type":"error","error":{"type":"authentication_error","message":"x-api-key header is required"},"request_id":"req_…"}`, cabeçalhos `request-id` (igual ao do corpo) e `x-should-retry: false` (este último não aparece na doc de erros) |

#### `POST /v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `system`/`developer` em qualquer posição são concatenados no `system` de topo; `n` só 1; `response_format` só `json_schema` com `strict: true` (outros dão 400); `input_audio` e `file` dão 400; `temperature` > 1 vira 1; `reasoning_effort`, `logprobs`, `seed`, `service_tier`, `metadata`, `user`, penalidades e `strict` de ferramenta são ignorados; `thinking` vai no corpo como extra (`adaptive` dá 400; `enabled` vira adaptativo nos modelos que o recusam); chave com escopo de organização exige `anthropic-workspace-id` | doc [openai-sdk](https://platform.claude.com/docs/en/api/openai-sdk) (2026-12-07) | não verificado em produção |
| Resposta | `choices` sempre com 1 item; sem thinking; `refusal`, `logprobs`, `system_fingerprint`, `service_tier` vazios | doc [openai-sdk](https://platform.claude.com/docs/en/api/openai-sdk) (2026-12-07) | não verificado em produção |
| Uso | só `prompt_tokens`, `completion_tokens`, `total_tokens`; `*_tokens_details` vazios (prompt caching não é suportado nessa camada) | doc [openai-sdk](https://platform.claude.com/docs/en/api/openai-sdk) (2026-12-07) | não verificado em produção |
| Erro | formato de erro OpenAI, mensagens diferentes; cabeçalhos `x-ratelimit-requests`, `x-ratelimit-tokens`, `x-ratelimit-remaining-*`, `x-ratelimit-reset-*`, `retry-after`, `x-request-id` | doc [openai-sdk](https://platform.claude.com/docs/en/api/openai-sdk) (2026-12-07) | não verificado em produção |

O Thinker não usa esta superfície (traduz para `/v1/messages`).

- Onde o Thinker lê e escreve este formato: `anthropic-adapter.ts` (tradução Chat Completions ↔ Messages e SSE, inclusive `input_json_delta` e `signature_delta`), `anthropic-messages-adapter.ts` e, para as gravações, `packages/shared/src/chat-message.ts`.
- Capturas pedidas ao mantenedor (nenhuma ainda): stream com thinking e duas `tool_use` paralelas; turno seguinte com dois `tool_result`, um com `is_error: true`; `event: error` depois do HTTP 200; 429 com `retry-after` e os `anthropic-ratelimit-*`; 400 de `tool_choice` `any` em Opus 5.5; 429 `enforced_spend_limit_reached` e 400 de saldo zerado (corpo e cabeçalhos completos); cabeçalhos de uma resposta 200 em stream com `anthropic-ratelimit-*`.

## Como o Thinker implementa hoje

Conferido no código em 2026-12-09 nos itens de cota e fast mode; em 2026-12-07 nos itens de endpoint, cabeçalhos, descoberta, política de parâmetros, custo de cache de 1h e cotas; os demais mantêm as referências de 2026-11-04.

- Endpoint: `anthropic` com base `https://api.anthropic.com`, caminho `/v1/messages`, formato `anthropic` (`packages/backend/src/routing/proxy/provider-endpoints.ts:307-312`).
- Cabeçalhos da chave de API: `Content-Type`, `anthropic-version: 2023-06-01` e `x-api-key` (`provider-endpoints.ts:194-205`). Uma conexão de chave de API com ID de workspace (`wrkspc_...`, guardado na coluna `region`, escolhido em "Key scope" no formulário) envia `anthropic-workspace-id` no proxy, no Playground, na descoberta de modelos e no `count_tokens` (`routing/anthropic-workspace.ts`, G7). O caminho de assinatura usa outro construtor (cobertura em `sub-anthropic`).
- Autenticação de entrada: aceita `Authorization: Bearer thk_...` e `x-api-key`; recusa os dois com credenciais diferentes (`packages/backend/src/common/errors/error-codes.ts:11,34`, `packages/backend/src/otlp/guards/agent-key-auth.guard.ts:161-165`). Compatível com os SDKs novos, que mandam só `Authorization`.
- Beta headers: o `anthropic-beta` do cliente é saneado (tokens minúsculos, até 20 flags e 1024 bytes) e mesclado, e só é enviado quando o host de destino é exatamente `api.anthropic.com` (`packages/backend/src/routing/proxy/anthropic-beta.ts`, `provider-client.ts:129-141`, `proxy.service.ts:485-642`). O Thinker não injeta flags próprias no caminho de chave de API; na assinatura injeta o par OAuth (`packages/backend/src/common/constants/subscription-clients.ts:70-71`). Pedidos traduzidos de Chat Completions não carregam flags.
- Descoberta de modelos: `GET https://api.anthropic.com/v1/models?limit=100` com `anthropic-version` e `x-api-key` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1637-1650`). O parser usa `max_input_tokens` como contexto (padrão `ANTHROPIC_DEFAULT_CONTEXT = 200000` quando ausente) e descarta `lifecycle: "retired"` (`provider-model-fetcher.service.ts:82,645-658`). Sem paginação além de 100.
- Política de parâmetros: remove sampling em Claude 4.7+ e rebaixa `tool_choice` forçado em Fable/Mythos (qualquer versão) e Opus/Sonnet 5.5+, o que já cobre Fable 5.2 e Mythos 5.2 (`packages/backend/src/routing/proxy/param-policy.ts:62-77`).
- Ids: o Thinker aceita ids curtos com ponto (`claude-sonnet-4.5`) e normaliza para o formato com hífen (`packages/backend/src/common/utils/anthropic-model-id.ts:25-49`); `provider-inference.ts` associa `^claude-` ao provedor `anthropic` (`packages/shared/src/provider-inference.ts:9`).
- Cache: nas rotas traduzidas coloca `cache_control` efêmero (5m) no último bloco de `system` e na última ferramenta (`anthropic-adapter.ts:490-520`). No caminho nativo `/v1/messages` adiciona breakpoints de 5m apenas se o cliente não usar TTL de 1h e se houver espaço nos 4 slots (`anthropic-adapter.ts:62-135,609-650`).
- Uso: lê `cache_read_input_tokens`, `cache_creation_input_tokens` e `cache_creation.ephemeral_1h_input_tokens` (`anthropic-adapter.ts:785,926-931`). Custo: escrita de 1h a 2x da entrada (`packages/backend/src/common/utils/cost-calculator.ts:256`), demais preços vindos de catálogos (OpenRouter/models.dev). `usage.speed` (fast mode, preço 2x) não é lido; o custo de fast mode depende do catálogo (não confirmado).
- Conversão: `tool_choice` `required` vira `any` e função nomeada vira `tool` (`anthropic-adapter.ts:347-367`); `temperature`, `top_p`, `top_k` e `thinking` são copiados (`anthropic-adapter.ts:530-538`); `reasoning_effort` não é mapeado; `response_format` vira `output_config.format` com `additionalProperties:false` forçado (`anthropic-adapter.ts:440-470`); `max_tokens` padrão = saída máxima do modelo pelo models.dev (sem stream, teto de 21.333; desconhecido, 4096; `anthropic-max-tokens.ts`, #753).
- Thinking: blocos `thinking`/`redacted_thinking` sem assinatura reaproveitável são removidos e os assinados são reinjetados do cache antes do `tool_use` (`anthropic-adapter.ts:159-175,296-310`, `thinking-block-cache.ts`).
- Fast mode: `speed` do corpo nativo é repassado, mas `usage.speed` não é lido e o custo usa o preço padrão (`cost-calculator.ts:187-256`); `anthropic-fast-*` não é lido (`packages/backend/src/quota/quota-header-reader.ts:356-360`, só o prefixo `anthropic-ratelimit-`). G10.
- Erros: `stop_reason` `refusal` vira `content_filter` e `model_context_window_exceeded` vira `length` (`anthropic-adapter.ts:733-748`). Cotas e cabeçalhos de limite: ver "O que o Thinker já faz hoje" em "Cotas, créditos e saldo".
- Setup do harness: o Claude Code usa a superfície `messages` (`packages/shared/src/agent-type.ts:79-85`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/anthropic-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/cache-injection.ts`
- `packages/backend/src/routing/proxy/thinking-block-cache.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/common/utils/anthropic-model-id.ts`
- `packages/backend/src/common/utils/cost-calculator.ts`
- `packages/backend/src/model-prices/model-pricing-cache.service.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts` (sem adaptador da Admin API da Anthropic; G9)
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): `error.details.error_code` `enforced_spend_limit_reached`/`contract_spend_limit_reached` esfria a conexão até o dia 1 00:00 UTC; limite próprio ("reached your specified ... usage limits") até a data da mensagem; "credit balance is too low" por 1 h (G6 resolvida).
- Leitura passiva de cota (2026-12-07, `packages/backend/src/quota/quota-header-reader.ts`): lê os baldes `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-*` de toda resposta. O retrato fica por conexão (`provider_quota_snapshots`, gravação a cada 30 s no máximo) e aparece no painel **Quota** do detalhe da conexão. Nenhuma chamada extra ao provedor.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Descoberta fixa o contexto em 200000 e ignora `max_input_tokens`, `max_tokens`, `capabilities` e `lifecycle` do `GET /v1/models` (modelos 5.x têm 1M de contexto e 128K de saída). Mudança: ler esses campos e avisar modelos deprecated. Não confirmado se o enriquecimento por catálogo corrige depois | providers | [#401](https://github.com/patrickbrandao/thinker/issues/401) | resolvida (contexto lido da descoberta) |
| G2 | degradação | Custo de escrita de cache usa um preço só; escrita de 1h custa 2x (não 1,25x) e o detalhe `cache_creation.ephemeral_1h_input_tokens` não é lido. Leitura 0,05x e 0,025x dos modelos 5.x depende do catálogo (não confirmado) | backend-dev | [#402](https://github.com/patrickbrandao/thinker/issues/402) | resolvida (escrita de cache de 1h a 2x da entrada) |
| G3 | quebra | `temperature`/`top_p`/`top_k` seguem no pedido e dão 400 em Claude 4.7+ com valor não padrão. Mudança: remover por família de modelo | providers | [#403](https://github.com/patrickbrandao/thinker/issues/403) | resolvida (política de parâmetros: sampling removido em Claude 4.7+) |
| G4 | quebra | `tool_choice` `any`/`tool` (de `required`/função nomeada ou do corpo nativo) dá 400 em Fable 5.1, Mythos 5.1, Opus 5.5 e Sonnet 5.5. Mudança: rebaixar para `auto` ou erro claro | providers | [#404](https://github.com/patrickbrandao/thinker/issues/404) | resolvida (tool_choice any/tool rebaixado para auto) |
| G5 | oportunidade | `reasoning_effort` do Chat Completions não vira `output_config.effort` e `thinking` não é traduzido por modelo (`enabled` com `budget_tokens` dá 400 em 4.7+; `disabled` dá 400 em Fable/Opus 5.5/Sonnet 5.5) | providers | [#405](https://github.com/patrickbrandao/thinker/issues/405) | resolvida (normalização de reasoning na entrada e na saída) |
| G6 | degradação | Teto mensal (429 `enforced_spend_limit_reached`/`contract_spend_limit_reached`, sem `retry-after`) cai no cooldown de 15 s; limite de gasto próprio (400 `You have reached your specified ... usage limits`) e saldo zerado (400 `credit balance is too low`, não confirmado) não geram cooldown. Mudança: ler `error.details.error_code` e essas mensagens em `quota-reset.ts`, com reset em 00:00 UTC do dia 1 seguinte para o teto | backend-dev | [#607](https://github.com/patrickbrandao/thinker/issues/607) | resolvida em #668 (`quota-reset.ts:210-255`, regra `anthropicRule`) |
| G7 | degradação | Chave pessoal ou de service account com escopo de organização exige `anthropic-workspace-id` em toda chamada (sem ele, 400); a conexão não tem o campo e o proxy e a descoberta não enviam. Mudança: campo opcional de workspace enviado no proxy, descoberta e `count_tokens`, ou ao menos uma dica no erro | providers | [#623](https://github.com/patrickbrandao/thinker/issues/623) | resolvida |
| G8 | oportunidade | Ler passivamente `anthropic-ratelimit-*` e `anthropic-fast-*` das respostas e mostrar a folga e o `reset` por conexão e modelo; hoje só o Playground mostra parte deles (`playground-response-headers.ts:1-16`) | backend-dev, frontend-dev | sem issue (plano de cotas) | resolvida em #669 (`quota-header-reader.ts`, painel Quota); `anthropic-fast-*` ficou de fora, coberto em G10 |
| G9 | oportunidade | Admin key opcional na conexão para ler `/v1/organizations/rate_limits` e `/v1/organizations/analytics/cost` (gasto do mês) periodicamente. Saldo de créditos não tem API | backend-dev | sem issue (plano de cotas) | aberta (#670 trouxe o poller de cotas, mas sem adaptador da Admin API da Anthropic) |
| G10 | degradação | Fast mode (`speed: "fast"`, GA em Opus 5.5, Fable 5.2 e Mythos 5.2) cobra 2x o preço padrão em todas as categorias e a resposta informa `usage.speed`; o Thinker não lê `usage.speed` e custeia pelo preço padrão (`anthropic-adapter.ts`, `cost-calculator.ts:187-256`), nem lê `anthropic-fast-*`. Mudança: ler `usage.speed` e aplicar o multiplicador; opcionalmente ler `anthropic-fast-*` no leitor de cota | backend-dev | [#685](https://github.com/patrickbrandao/thinker/issues/685) | aberta |

Observações sem lacuna aberta:

- `claude-sonnet-4-5-20250929` foi aposentado em 2026-11-30 e `claude-opus-4-5-20251101` sai em 2027-01-22. O Thinker lê a lista de modelos da API e descarta `retired`, então os modelos somem sozinhos; rotas salvas para eles falham com 404 (acompanhar).
- Fable 5.2 recusa prefix check falho com 400 quando `prefix_mismatch_behavior` não é enviado e descarta thinking de outro modelo. O Thinker reinjeta blocos `thinking` do cache (`thinking-block-cache.ts`); não confirmado se isso dispara o 400 em fallback entre modelos. Pedir captura antes de abrir lacuna.
- Sem confirmação, não há lacuna aberta para a versão de API `2026-10-21`: o Thinker envia sempre `2023-06-01`. Se um dia passar a repassar o `anthropic-version` do cliente, G3 vira obrigatório e `document` em `assistant` e `citations` em `user` passam a dar 400.
- Os valores antigos de `anthropic-beta` marcados deprecated (sdk-v1.9.0) seguem aceitos pela API; o Thinker repassa o que o cliente manda e não injeta nenhum deles, então não há lacuna. Se a API passar a recusá-los (400 `Unexpected value(s)`), o saneamento em `anthropic-beta.ts` é o lugar para filtrá-los.
- Beta flags dos clientes são repassadas só no host `api.anthropic.com`; provedor customizado apontando para outro domínio que fale com a Anthropic (por exemplo, um proxy) não recebe as flags. Consistente com a decisão registrada em `anthropic-beta.ts`.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa contra a documentação (platform.claude.com/docs, API version 2026-10-21, release notes até 2026-11-02). Contrato escrito, código conferido, lacunas G1 a G5 abertas (#401 a #405). Não lidos: tabela de fast mode, páginas individuais de cada modelo e o código do SDK TypeScript.
- 2026-11-15: seção `Formato na rede` (canônica do Messages) escrita a partir da referência da API e dos guias de streaming e ferramentas, mais uma sonda sem credencial (formato do 401). Revisão parcial: o resto do contrato não foi reconferido, por isso `revisado_em` não mudou. Nenhuma captura ainda.
- 2026-12-07: revisão completa (release notes até 2026-12-04) e rodada de cotas. Fable 5.2 e Mythos 5.2, aposentadoria do Sonnet 4.5, deprecation do Opus 4.5, fim do fast mode no Opus 4.8, camada `/v1/chat/completions`, tipos de chave e `anthropic-workspace-id`, `error.details.error_code`, tier Evaluation e ramp limits. Seção nova `Cotas, créditos e saldo` (Rate Limits API, Usage and Cost Analytics API, ausência de API de saldo). G1 a G5 marcadas resolvidas; G6 (#607) e G7 (#623) abertas; G8 e G9 oportunidades sem issue.
- 2026-12-09: revisão periódica (release notes até 2026-12-08, deprecations, SDK TS até sdk-v1.18.0). Nada novo no caminho de inferência; registrados os valores de `anthropic-beta` deprecated e os códigos de erro novos. G6 e G8 marcadas resolvidas (#668, #669); G10 aberta (#685, fast mode sem custo próprio).
