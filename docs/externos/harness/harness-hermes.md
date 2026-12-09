---
id: harness-hermes
categoria: harness
entidade: Hermes Agent
agente: harness-hermes
thinker_ids: [hermes]
revisado_em: 2026-12-09
versao_observada: hermes-agent v1.0.0 (commit 2e0157dd, 2026-12-08)
---

# Hermes Agent (harness)

Especificação mantida pelo agente `harness-hermes` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Hermes Agent (Nous Research, MIT, Python) é um agente de CLI/TUI/Desktop/gateway de mensageria. Repositório `NousResearch/hermes-agent`; release estável atual `v1.0.0` (2026-12-08), com canários diários.
- Fala com o Thinker como provedor "custom" OpenAI-compatible, em Chat Completions (`transport: chat_completions`). Também sabe falar `anthropic_messages` e `codex_responses` com endpoints custom; o snippet do Thinker usa só Chat Completions.
- Sessão de saída é opt-in: só com `providers.<nome>.session_affinity_header`, cujo NOME é livre. O snippet declara `x-session-key`; o agrupamento funciona, mas a sessão não é rotulada como Hermes (G4, #741).
- `X-Hermes-Session-Id` / `X-Hermes-Session-Key` são cabeçalhos de ENTRADA do API server do próprio Hermes; o Hermes nunca os envia a um provedor por conta própria.
- Novo na v1.0.0: ciclo de vida do cache de prompt com keep-alives (réplica do pedido com `max_tokens: 1`, sem stream). Para um Thinker custom não dispara hoje, porque o Hermes exige preço conhecido do modelo e o `/v1/models` do Thinker não publica `pricing`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Hermes Agent repository (código) | <https://github.com/NousResearch/hermes-agent> | v1.0.0, commit 2e0157dd (2026-12-08) |
| Release notes (v0.23.1 a v1.0.0) | <https://github.com/NousResearch/hermes-agent/releases> | v1.0.0 (2026-12-08); v0.23.x só resumem a janela, as notas curadas estão na v1.0.0 |
| Docs no repositório: providers (Custom & Self-Hosted) | `website/docs/integrations/providers.md` | v1.0.0 |
| Docs no repositório: configuração, timeouts, retentativas | `website/docs/user-guide/configuration.md` | v1.0.0 |
| Docs no repositório: `providers:`, `session_affinity_header` | `website/docs/user-guide/configuring-models.md` | v1.0.0 |
| Docs no repositório: API server (entrada, só referência) | `website/docs/user-guide/features/api-server.md` | v0.22.7 (não relido) |
| Código: cabeçalhos de afinidade | `agent/opencode_affinity.py`, `hermes_cli/config_providers.py` | v1.0.0 |
| Código: sondagem do tipo de servidor e context length | `agent/model_metadata.py` | v1.0.0 |
| Código: transporte Chat Completions | `agent/transports/chat_completions.py`, `agent/request_compat.py`, `agent/chat_completion_helpers.py` | v1.0.0 |
| Código: cache de prompt, keep-alives, preço | `agent/prompt_cache_clock.py`, `agent/prompt_cache_lifecycle/`, `agent/prompt_cache_routes.py`, `agent/usage_pricing.py` | v1.0.0 |

Cadência: patches a cada 4 a 7 dias (`v0.23.1` 2026-11-09, `v0.23.2` 11-16, `v0.23.3` 11-19, `v0.23.4` 11-23, `v0.23.5` 11-27, `v0.23.6` 12-01, `v1.0.0` 12-08) e canários diários. O site público de docs (hermes-agent.nousresearch.com) não foi consultado; a fonte foi `website/docs` na tag.

## Contrato

### Configuração do gateway

Fonte: `website/docs/integrations/providers.md` e `user-guide/configuring-models.md`, v1.0.0. Sem mudança desde a v0.22.7.

- Superfície: qualquer endpoint com `/v1/chat/completions`. `config.yaml` (em `~/.hermes/`, aberto por `hermes config edit`) é a fonte da verdade.
- Bloco mínimo: `model.provider: custom`, `model.base_url` (inclui `/v1`), `model.api_key` ou `model.key_env`, `model.default`.
- Forma nomeada: `providers.<nome>` com `api` (alias `base_url`/`url`), `api_key`/`key_env`/`key_cmd`, `transport` (`chat_completions` | `anthropic_messages` | `codex_responses`), `default_model`, `models`, `context_length`, `discover_models`, `extra_body`, `extra_headers`, `session_affinity_header`, `ssl_ca_cert`/`ssl_verify`, `catalog_provider`, `enabled`, `request_timeout_seconds`, `stale_timeout_seconds`. Seleção com `model.provider: custom:<nome>` ou `/model custom:<nome>:<modelo>`. A lista antiga `custom_providers:` ainda é migrada.
- Wizard: `hermes model` -> "Custom endpoint" (gravado em `config.yaml`). Não existe comando `hermes onboard` (grep em `hermes_cli` e `website/docs` na v1.0.0 sem ocorrência).
- `model.default_headers` (cabeçalhos do usuário, mesclados aos do host) existe no cliente auxiliar (`agent/auxiliary_client.py:2168-2186`) `(não confirmado para o turno principal)`.

### Seleção de modelo

- O id vem de `model.default` (ou `providers.<nome>.default_model`), trocado em sessão com `/model custom[:<nome>]:<modelo>`.
- `/model custom` consulta `GET <base>/models`; `discover_models: false` desliga.
- Janela de contexto: pin `model.context_length`, `providers.<nome>.models.<id>.context_length`, cache, `GET /models` do endpoint, metadados externos, 128K. Lê `context_length`, `context_window`, `max_model_len`, `max_input_tokens` etc. do item; saída máxima de `max_completion_tokens`, `max_output_tokens`, `max_tokens` (`agent/model_metadata.py`, v1.0.0).
- Preço: para provedor `custom`, o Hermes lê `pricing` do item de `GET /models` no formato OpenRouter (`prompt`, `completion`, `request`, `cache_read`/`cached_prompt`/`input_cache_read`, `cache_write`/`cache_creation`/`input_cache_write`, `cache_write_1h`; valores por token, negativos ignorados) (`agent/usage_pricing.py:577-617`, `:645-666`). Sem `pricing`, o custo fica desconhecido (`billing_mode: unknown`, `:488-489`).

### Cabeçalhos e sessão

- User-Agent do turno principal: o padrão do SDK OpenAI para Python. O Hermes só injeta UA próprio para hosts conhecidos (`agent/agent_init.py:937-946`: OpenRouter, NVIDIA, RouterMint, Kimi, Qwen, chatgpt.com, x.ai); nenhum casa um Thinker custom. Para WAF, `extra_headers` (ex.: `User-Agent: HermesAgent/<versão>`).
- Sessão: nenhum cabeçalho de sessão por padrão. Com `providers.<nome>.session_affinity_header: <NOME>` o Hermes envia `<NOME>: <id da conversa>` em todo turno principal e nas chamadas auxiliares (compressão, título, visão), nos três transportes. A entrada é escolhida pela URL da rota (`hermes_cli/config_providers.py:538-555`), então `model.base_url` igual ao `api` da entrada também casa. O valor é opaco, estável na compactação e diferente por conversa (`agent/opencode_affinity.py:114-143`, `configuring-models.md:207`). O nome do cabeçalho é escolha do usuário; o Hermes não tem nome preferido.
- OpenCode (`x-opencode-session`), xAI (`x-grok-conv-id`) e OpenRouter têm cabeçalhos próprios; nenhum se aplica ao Thinker.
- `X-Hermes-Session-Id` / `X-Hermes-Session-Key`: entrada do API server do Hermes, não saem para o provedor.
- `prompt_cache_key` só quando o endpoint declara suporte (`supports_prompt_cache_key`, padrão falso) (`agent/transports/chat_completions.py:76-116`, `:334-341`). Para o Thinker custom não é enviado `(não confirmado)`.

### Outros endpoints

- `GET /models`: descoberta, janela e preço. Falha não é fatal.
- Sondagem do tipo de servidor (`detect_local_server_type`, `agent/model_metadata.py:728-781`, v1.0.0): igual à v0.23.0. Detalhes abaixo.
- Sem chamada a `/v1/embeddings`, `/v1/messages/count_tokens` ou telemetria no caminho do provedor custom nas fontes lidas `(não confirmado para plugins opcionais)`.

### Sondagem do tipo de servidor (`/version`, `/props`, `/api/tags`)

Fonte: `agent/model_metadata.py` na tag `v1.0.0` (`:728-781`). Sem mudança de lógica desde a v0.23.0.

- Só para endpoints que não são um host hospedado conhecido (`_infer_provider_from_url` nulo, `:737`); na prática loopback, nomes sem ponto, `*.local`, RFC 1918, link-local e Tailscale. Um Thinker em host público não conhecido também passa por esse filtro, mas os chamadores da sondagem só a usam para endpoints locais (`is_local_endpoint`).
- Raiz: `base_url` sem `/v1`, `localhost` trocado por `127.0.0.1`. Envia `Authorization: Bearer <api_key>`; timeout 2 s.

| Veredito | Requisição | Condição para casar |
|---|---|---|
| `lm-studio` | `GET /api/v1/models` | qualquer 200 |
| `ollama` | `GET /api/tags` | 200 e JSON com a chave `models` |
| `llamacpp` | `GET /v1/props`, depois `GET /props` | 200 e o corpo contém `default_generation_settings` |
| `vllm` | `GET /version` | 200 e JSON (objeto) com a chave `version` |

- Cache do veredito: positivo 3600 s em memória e 300 s em disco (`~/.hermes/cache/local_endpoint_probes.json`); negativo 300 s só em memória (`:86`, `:92`, `:156`).
- Efeito: `vllm` libera `GET /v1/models/{id}`; `lm-studio` troca a descoberta para o formato nativo do LM Studio; `llamacpp` lê `n_ctx` de `/props`; `ollama` usa `POST /api/show`.
- Restrições para o gateway: nunca 200 em `GET /api/v1/models`; nada de `default_generation_settings` em `/props`; nada de `models` em `/api/tags`.

### Cache de prompt e keep-alives (novo na v1.0.0)

Fonte: `agent/prompt_cache_clock.py:1-50`, `agent/prompt_cache_lifecycle/replay.py`, `warmer.py:41-60`, `:1006-1060`, release notes v1.0.0 (PRs #156101, #156455, #160592).

- `prompt_caching.cache_ttl: auto` por padrão. Sem marcadores `cache_control`, um endpoint OpenAI-compatible é tratado como cache automático de 30 min renovado por leitura; com marcadores (Claude), 5 min ou 1 h.
- Keep-alive em Chat Completions: o mesmo pedido, sem `stream`/`stream_options`, com `max_tokens` (ou `max_completion_tokens`, se o pedido usava esse) = 1 (16 para GPT-5/o-series) e sem campos de saída em `extra_body` (`replay.py:85-93`). Até 3 por mensagem do usuário, mais os enviados durante execução de ferramentas; para após 2 falhas reais de leitura de cache ou 3 seguidas de qualquer tipo.
- Só dispara se o custo da réplica e da perda de cache for calculável (`warmer.py:1006-1032`): para `custom`, isso exige `pricing` com `cache_read` no `GET /models`. O Thinker não publica `pricing`, então hoje não há keep-alive para o Thinker.
- O Hermes lê o campo `provider` da resposta (ou o prefixo do `id`, ex. `chatcmpl`, `gen`) para saber qual upstream atendeu; upstreams diferentes entre pedidos fazem um "miss" não contar como expiração (`prompt_cache_clock.py:318-337`).
- Uso de cache lido de `prompt_tokens_details.cached_tokens`, `cache_read_input_tokens`, `prompt_cache_hit_tokens` ou `cached_tokens`; escrita de `prompt_tokens_details.cache_write_tokens`, `cache_creation_input_tokens` ou `cache_write_tokens` (`usage_pricing.py:687-693`).
- O aprendizado por rota fica em `~/.hermes/cache/prompt_cache_routes.json`, chave `(provider, base_url, model, explicit|implicit)` (`prompt_cache_routes.py`).

### Recursos usados

- Chat Completions com `tools`, streaming com `stream_options: {include_usage: true}` (`agent/request_compat.py:66-81`), `reasoning_effort` no topo para perfis custom/OpenAI-compatible, `extra_body` por provedor, imagens `image_url` com `supports_vision`, role `developer` no lugar de `system` quando o id do modelo contém `gpt-5` ou `codex` (`agent/prompt_builder.py:658`).
- Compactação própria e tarefas auxiliares (título, visão, MoA, compressão) ao mesmo provedor por padrão (`auxiliary.*.provider: auto`). Subagentes sem limite de passos desde a v1.0.0 (`delegation.max_iterations` repõe); subagentes duráveis retomados após queda (`delegate_task(action="continue")`). Subagentes irmãos compartilham prefixo de cache.
- Cerca de 2.600 tokens a menos por pedido na lista de ferramentas (TTS e `manage_connections` sob demanda) desde a v1.0.0.

### Erros e retentativas

- `agent.api_max_retries` (padrão 3, 4 tentativas) para 429, quedas de conexão e 5xx antes do fallback (`agent/agent_init.py:1252`, `configuration.md:1439-1449`). Respeita `Retry-After`.
- v1.0.0: fallback anunciado na hora com o erro do provedor; primário morto passa adiante de imediato; um throttle curto afasta a chave por 30 s (antes 1 h).
- Timeouts: não-streaming 1800 s; stream stale 180 s (240 s acima de 50k tokens, 300 s acima de 100k, até 600 s para modelos de raciocínio; 900 s em endpoints locais); não-streaming stale 90 s (desligado em endpoint local quando implícito). Pings SSE sem conteúdo não contam como progresso (`configuration.md:1517-1532`). Configuráveis por `providers.<id>.request_timeout_seconds` e `stale_timeout_seconds`.
- 403 com página de bloqueio = firewall/CDN; 401 = credencial inválida (`agent/error_classifier.py`).

### Snippet de setup do Thinker

O formato do snippet atual segue válido na v1.0.0:

```yaml
providers:
  thinker:
    api: http://localhost:2099/v1
    api_key: thk_SUA_CHAVE
    session_affinity_header: x-session-key
model:
  provider: custom:thinker
  default: auto
```

Recomendado (G4): `session_affinity_header: x-hermes-session-id`, que o Thinker já lê como sessão e como rótulo "Hermes Agent". O wizard `hermes model` não pergunta pelo cabeçalho de sessão; quem usa o wizard precisa editar o `config.yaml` depois.

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede). O Hermes usa o SDK OpenAI para Python; abaixo só o que ele envia além do base e o que exige da resposta.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, messages, tools?, stream: true, stream_options: {include_usage: true}, max_tokens? \| max_completion_tokens?, reasoning_effort?, ...extra_body}`; `temperature` só se configurado no perfil; system prompt como role `system`, ou `developer` quando o id contém `gpt-5`/`codex`; imagens como partes `image_url` só com `supports_vision`; `prompt_cache_key` só com `supports_prompt_cache_key` | sdk NousResearch/hermes-agent@v1.0.0 `agent/transports/chat_completions.py:311-341`, `agent/request_compat.py:66-81`, `agent/prompt_builder.py:658` | não verificado em produção |
| Pedido (keep-alive) | mesmo corpo do turno anterior, sem `stream`/`stream_options`, `max_tokens: 1` (16 em GPT-5/o-series); só com `pricing` conhecido do modelo, portanto não ocorre com o Thinker hoje | sdk NousResearch/hermes-agent@v1.0.0 `agent/prompt_cache_lifecycle/replay.py:85-93`, `warmer.py:1006-1032` | não verificado em produção |
| Cabeçalhos | UA do SDK OpenAI Python (`OpenAI/Python x.y.z`) e `X-Stainless-*`; `<session_affinity_header>: <id da conversa>` só se configurado; `extra_headers` do usuário | sdk NousResearch/hermes-agent@v1.0.0 `agent/agent_init.py:937-946`, `agent/opencode_affinity.py:114-143` | não verificado em produção |
| Resposta | lê `choices[].message.content`, `tool_calls`, `reasoning_content` (também em `model_extra`) e `reasoning`; lê `provider` no topo ou o prefixo do `id` para identificar o upstream | sdk NousResearch/hermes-agent@v1.0.0 `agent/chat_completion_helpers.py:1611-1630`, `agent/prompt_cache_clock.py:318-332` | não verificado em produção |
| Uso | `prompt_tokens`/`completion_tokens` (ou `input_tokens`/`output_tokens`); cache lido de `prompt_tokens_details.cached_tokens`, `cache_read_input_tokens`, `prompt_cache_hit_tokens` ou `cached_tokens`; escrita de `prompt_tokens_details.cache_write_tokens`, `cache_creation_input_tokens` ou `cache_write_tokens`; no stream, o chunk final de `include_usage` também é a prova de término | sdk NousResearch/hermes-agent@v1.0.0 `agent/usage_pricing.py:687-693`, `agent/chat_completion_helpers.py:3245` | não verificado em produção |
| Stream | SSE `data:` com `[DONE]`; raciocínio aceito em `delta.reasoning_content` ou `delta.reasoning`; pings sem conteúdo não reiniciam o detector de stream parado (180 s) | sdk NousResearch/hermes-agent@v1.0.0 `agent/chat_completion_helpers.py:528`, doc `website/docs/user-guide/configuration.md` (2026-12-09) | não verificado em produção |
| Ferramentas | chamadas paralelas aceitas; chamada sem argumento obrigatório é recusada localmente com o campo nomeado; nome de ferramenta errado não é executado como outra | doc release notes v1.0.0 (2026-12-08) | não verificado em produção |
| Raciocínio | `reasoning_effort` no topo (padrão `medium` quando nada é configurado); reenvio de `reasoning_content` em turnos seguintes `(não confirmado)` | sdk NousResearch/hermes-agent@v1.0.0 `agent/prompt_cache_lifecycle/replay.py:52-66` | não verificado em produção |
| Erro | 429/5xx/queda: até 3 retentativas com `Retry-After` (cabeçalho ou `retry_after` no corpo); 401 = chave inválida; 403 HTML = WAF | sdk NousResearch/hermes-agent@v1.0.0 `agent/retry_utils.py`, `agent/error_classifier.py` | não verificado em produção |

#### GET /v1/models (leitura pelo Hermes)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `data[].id`; janela em `context_length` (ou `context_window`, `max_model_len`, `max_input_tokens`); saída em `max_completion_tokens`/`max_output_tokens`/`max_tokens`; preço em `pricing` estilo OpenRouter (por token) | sdk NousResearch/hermes-agent@v1.0.0 `agent/model_metadata.py`, `agent/usage_pricing.py:577-617` | não verificado em produção |

## Como o Thinker implementa hoje

- Superfície: Chat Completions (`packages/shared/src/agent-type.ts:77`, `hermes: 'chat_completions'`); nome `Hermes Agent` (`agent-type.ts:109`); categoria `personal` (`agent-type.ts:137`); ícone (`agent-type.ts:145`).
- Snippet: `packages/frontend/src/components/HermesSetup.tsx:27-28` (`providers.thinker` com `api`, `api_key`, `session_affinity_header: x-session-key`; `model.provider: custom:thinker`, `default: auto`). Abas "Configuration file" (`hermes config edit`, `:60`) e "Hermes onboard" (`:53`) que mostra `hermes model` e os campos do wizard sem cabeçalho de sessão (`:95-121`).
- Guia do usuário: `docs/usuario/conectar-harnesses.md:158-171` (mesmo YAML) e `:453` (sessão via `x-session-key`).
- Sessão: o proxy usa `detectHarnessSession` (`packages/backend/src/routing/proxy/proxy.controller.ts:680`, `:1400`), que lê a primeira de uma lista que inclui `x-session-key` e `x-hermes-session-id`/`x-hermes-session-key` (`packages/backend/src/routing/proxy/harness-session.ts:22-37`). O rótulo do harness no menu Sessões vem de `harnessName` (`packages/backend/src/live-session/live-wire.ts:43-55`), que reconhece Hermes só por `x-hermes-session-id`/`x-hermes-session-key`, cabeçalhos que o snippet não configura (G4).
- `GET /v1/models` (`proxy.controller.ts:318`): `auto`, virtuais e modelos reais publicam `context_length`, `max_output_tokens`, `top_provider`, `supported_parameters` e `reasoning.supported_efforts` (`packages/backend/src/routing/proxy/model-list-facts.ts:246-266`). Não publica `pricing`. `GET /v1/models/:id`: `proxy.controller.ts:435`.
- Sondas: `GET /version` responde `{"version":"thinker-X.Y.Z","name":"thinker"}` (`packages/backend/src/health/version.controller.ts:14-19`), veredito `vllm`. `/props` cai na SPA (HTML sem `default_generation_settings`); `/v1/props`, `/api/tags`, `/api/v1/models` respondem 404 JSON (`packages/backend/src/common/filters/spa-fallback.filter.ts:8`).
- Erros com corpo JSON incluem `provider` (`packages/backend/src/routing/proxy/proxy-response-handler.ts:216`); respostas de sucesso não têm `provider` no topo `(não confirmado)`.
- Classificação do chamador: `caller-classifier.ts` sem regra de Hermes (o UA é o do SDK OpenAI). `envelope-peeler.ts` cita Hermes.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/live-session/live-wire.ts`
- `packages/backend/src/routing/proxy/model-list-facts.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/health/version.controller.ts`
- `packages/backend/src/common/filters/spa-fallback.filter.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/scoring/envelope-peeler.ts`
- `docs/usuario/conectar-harnesses.md`
- `packages/frontend/src/components/HermesSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/components/VirtualModelsHint.tsx`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Hermes só envia cabeçalho de sessão com `session_affinity_header`; o snippet antigo não declarava. | frontend-dev | [#378](https://github.com/patrickbrandao/thinker/issues/378) | resolvida (snippet com providers.thinker e session_affinity_header) |
| G2 | oportunidade | A aba "Hermes onboard" executa `hermes model`; `hermes onboard` não existe (confirmado na v1.0.0). Renomear o rótulo. Sem issue (parte do texto entra em #741). | frontend-dev | — | aberta |
| G3 | oportunidade | Publicar `context_length` para modelos reais. | backend-dev | — | resolvida (2026-11-06, emenda do ADR 0004 §7) |
| G4 | degradação | O snippet usa `session_affinity_header: x-session-key`; agrupa, mas `harnessName` (`live-wire.ts:51`) só rotula Hermes por `x-hermes-session-*`, então a sessão aparece sem harness. A aba do wizard não diz para declarar o cabeçalho (sessão `default`). Sugestão: usar `x-hermes-session-id` no snippet e no guia (sem mudança de backend) e orientar o wizard. Arquivos: `HermesSetup.tsx:27-28,95-121`, `conectar-harnesses.md:158-171,453`. | frontend-dev | [#741](https://github.com/patrickbrandao/thinker/issues/741) | aberta |
| G5 | oportunidade | O Hermes calcula custo e decide keep-alives de cache pelo `pricing` (estilo OpenRouter) do `GET /models`; o Thinker não publica `pricing`, então o Hermes mostra custo desconhecido e nunca aquece o cache. Publicar `pricing` em modelos reais ligaria o custo no Hermes, mas também ligaria keep-alives (`max_tokens: 1`, até 3 por mensagem) que o Thinker precisaria rotear para o mesmo upstream (momentum por sessão). Para `auto`/virtuais o preço varia por rota: não publicar. Decisão de produto; sem issue. Arquivo: `model-list-facts.ts:246`. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `hermes-agent` v0.22.7 (commit 9302ba9e). `X-Hermes-Session-*` são de entrada; sessão de saída é opt-in via `session_affinity_header`. Issue #378 (G1).
- 2026-11-06: revisão pontual contra `v0.23.0` (commit 2bd378ed): sondagem do tipo de servidor e TTLs documentados. G3 resolvida.
- 2026-12-09: revisão completa contra `v1.0.0` (commit 2e0157dd), cobrindo v0.23.1 a v1.0.0. Configuração custom, afinidade de sessão e sondagem sem mudança. Novo: ciclo de vida do cache de prompt com keep-alives (dependem de `pricing` no `/models`), leitura de `pricing` OpenRouter para custo, fallback mais rápido, subagentes sem limite de passos. No Thinker, o agrupamento por sessão passou a usar `detectHarnessSession`, mas o rótulo Hermes depende de `x-hermes-session-*`: G4 (#741). G5 registrada sem issue. Formato na rede escrito (doc). G1 marcada resolvida (issue #378 fechada).
