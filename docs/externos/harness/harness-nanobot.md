---
id: harness-nanobot
categoria: harness
entidade: Nanobot
agente: harness-nanobot
thinker_ids: [nanobot]
revisado_em: 2026-12-09
versao_observada: nanobot v0.5.0 (commit 55265dce)
---

# Nanobot (harness)

Especificação mantida pelo agente `harness-nanobot` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Nanobot é o agente pessoal open source [HKUDS/nanobot](https://github.com/HKUDS/nanobot) (Python, PyPI `nanobot-ai`, config em `~/.nanobot/config.json`). Não confundir com `obot-platform/nanobot` (agente MCP em Go).
- Versão atual v0.5.0 (2026-12-07); desde o corte saíram v0.4.1 (2026-11-06), v0.4.2 (2026-11-21) e v0.5.0. Nada muda no fio do provedor `custom`: Chat Completions pelo SDK `openai` (>=2.8.0), `x-session-affinity` por processo, `stream_options.include_usage`.
- O snippet do Thinker (`agents.defaults.provider`/`model`) ainda é aceito, mas o Quick Start e a WebUI ativam um `modelPreset`, que vence; a doc oficial do provedor custom agora mostra o formato com preset (G4, #716).
- `nanobot serve` (API própria do Nanobot) foi aposentado na v0.4.2; `apiType`/`api_type` deixam de ser migrados após a v0.4.1; `unifiedSession` é ignorado.
- G1 e G3 resolvidas no Thinker (lê `x-session-affinity`; reconhece `AsyncOpenAI/Python`).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório HKUDS/nanobot | <https://github.com/HKUDS/nanobot> | v0.5.0, commit 55265dce (2026-12-07) |
| Releases (notas de v0.4.1, v0.4.2, v0.5.0) | <https://github.com/HKUDS/nanobot/releases> | v0.5.0 |
| Configuração (`docs/configuration.md`: Custom Provider, Custom connection APIs, Request overrides) | <https://github.com/HKUDS/nanobot/blob/v0.5.0/docs/configuration.md> | v0.5.0 |
| Código dos provedores (`nanobot/providers/openai_compat_provider.py`, `base.py`, `registry.py`, `model_api.py`) | <https://github.com/HKUDS/nanobot/tree/v0.5.0/nanobot/providers> | v0.5.0 |
| Schema de config (`nanobot/config/schema.py`) e onboarding (`nanobot/cli/onboard.py`) | <https://github.com/HKUDS/nanobot/blob/v0.5.0/nanobot/config/schema.py> | v0.5.0 |
| PyPI `nanobot-ai` | <https://pypi.org/project/nanobot-ai/> | 0.5.0 |

## Contrato

Fonte de tudo abaixo, salvo indicação: código e docs de `HKUDS/nanobot` na tag v0.5.0 (commit 55265dce), lidos em clone parcial em 2026-12-09.

### Configuração do gateway

- Arquivo `~/.nanobot/config.json` (camelCase ou snake_case); a WebUI (Settings -> Models) edita o mesmo arquivo; `${VAR}` expande variáveis de ambiente.
- Provedor interno `custom` (`registry.py`, `ProviderSpec(name="custom")`, backend `openai_compat`, `request_apis` Chat Completions, Responses e Anthropic Messages). Sem declaração `api`, usa Chat Completions (`model_api.py`, padrão `supported_apis=("chat_completions",)`; doc "Custom connection APIs"). Campos: `apiKey` (sem ela, chave literal `no-key`), `apiBase`, `extraHeaders`, `api.supportedApis`/`api.preferredApi`, `useProxy`.
- Qualquer outra chave sob `providers` vira um provedor custom nomeado (`providers.companyProxy`).
- Modelo ativo: `agents.defaults.modelPreset` tem precedência sobre `agents.defaults.provider` + `model` (`schema.py:199`). O Quick Start (`nanobot onboard`) cria `modelPresets.primary` e ativa `modelPreset: "primary"` (`cli/onboard.py`, `_set_primary_quick_start_preset`); a WebUI também sempre ativa um preset (`webui/settings_models.py`).
- Formato recomendado pela doc para endpoint custom: `providers.custom` + `modelPresets.<nome>: {provider: "custom", model}` + `agents.defaults.modelPreset: "<nome>"` (`docs/configuration.md`, "Custom Provider").
- Presets e fallbacks inline aceitam `extraHeaders`, `extraQuery`, `extraBody`, `maxTokens`, `contextWindowTokens`, `temperature`, `reasoningEffort`, `api` (`schema.py:131-165`; doc "Request overrides for a model preset"). Trocar o provedor de um preset na WebUI limpa os overrides.
- `apiBase` vira `base_url` do `AsyncOpenAI`; o SDK acrescenta `/chat/completions`, logo a URL do Thinker termina em `/v1`.
- Padrões de `agents.defaults` (`schema.py:195-225`): `model` "anthropic/claude-opus-4-5", `provider` "auto", `maxTokens` 8192, `contextWindowTokens` 200000, `temperature` 0.1, `maxConcurrentSubagents` 4, `providerRetryMode` "standard", `reasoningEffort` null.
- Removido/alterado desde o corte: `apiType`/`api_type` só são convertidos para `api` até a v0.4.1; `unifiedSession` é ignorado desde a v0.4.2 (notas de release).

### Seleção de modelo

- Sem ids fixos: o id vem do preset ou de `agents.defaults.model` e vai ao `custom` sem alteração; `auto` e virtuais (`deepseek/flash`) passam intactos.
- `GET {apiBase}/models` só pela WebUI ao listar modelos de uma conexão (Bearer, timeout 10 s, 401/403 = credencial recusada); falha não impede id digitado à mão.
- `temperature` é enviada exceto para nomes com `gpt-5`, `o1`, `o3`, `o4`, `gpt-6` (salvo effort `none`) (`_supports_temperature`, `openai_compat_provider.py:802`); `auto` recebe temperature.

### Cabeçalhos e sessão

| Cabeçalho | Quando | Valor |
|---|---|---|
| `x-session-affinity` | toda chamada `openai_compat` | uuid hex gerado no construtor do provedor, fixo durante o processo (`openai_compat_provider.py:453`); não é por conversa |
| `x-opencode-session` | só com provedor OpenCode ou host `*.opencode.ai` (`:311`) | uuid por processo, ou sha256 do `session_id` da conversa (`:819-830`) |
| `Authorization: Bearer` | sempre | `apiKey` ou `no-key` |
| `User-Agent` | sempre | padrão do SDK `openai` (`AsyncOpenAI/Python <versão>`; não confirmado ao vivo) |
| `HTTP-Referer`/`X-Title` | só se o host contiver `openrouter` (`:305`) | atribuição OpenRouter |
| extras | `extraHeaders` da conexão ou do preset | mesclados (`:456`) |

- Sem id de subagente nem de pai; subagentes compartilham o provedor e o `x-session-affinity`.

### Outros endpoints

- No gateway: só `POST /chat/completions` (e `GET /models` pela WebUI). Sem contagem de tokens, telemetria ou health.
- Responses só com `api.preferredApi: "responses"` ou `supportedApis` sem `chat_completions`; nesse caso há circuito que volta ao Chat após 3 falhas e reprova a cada 300 s (`:318-319`).
- `nanobot serve` (API própria `/v1`, porta 8900) foi aposentado na v0.4.2 (#6614); irrelevante para o Thinker.

### Recursos usados

- Streaming com `stream_options: {"include_usage": true}` (`:1589`); tools; imagens (`image_url`); compactação de histórico; subagentes; MCP (descoberta sob demanda na v0.5.0); ferramenta `apply_patch` substitui `edit_file` (v0.5.0, local ao agente).
- `max_tokens`, ou `max_completion_tokens` para gpt-5/o-series ou specs que o exigem (`:860-863`).
- `reasoning_effort` só se configurado; a v0.4.2 permite escolher o effort por mensagem no compositor, sem mudar o preset (notas v0.4.2, #6441).
- `cache_control` só para specs com `supports_prompt_caching` e modelo `anthropic/`/`claude*` (`:847`); não ocorre com `custom`.
- `fallbackModels` resolvidos no cliente.

### Erros e retentativas

- `max_retries=0` no SDK; política própria em `providers/base.py`: 408, 409, 429 e >=500 retentáveis (`:836`, `:951`); 429 de cota/saldo não (`_NON_RETRYABLE_429_*`). Lê `Retry-After`, `retry-after-ms` e `x-should-retry`. Modo `persistent` repete sem limite. 401/403 não retentam.
- Stream ocioso: aborta se nenhum chunk chegar em 90 s (`NANOBOT_STREAM_IDLE_TIMEOUT_S`, máx. 3600; `base.py:45-47`). Comentários SSE não geram chunk no SDK, então não reiniciam o relógio (inferência do código).

### Snippet de setup do Thinker

Ainda aceito pelo schema v0.5.0, mas sem efeito quando há `modelPreset` ativo, o que é o caso após o Quick Start ou qualquer uso da WebUI (G4). Formato correto: o da doc oficial com `modelPresets` + `agents.defaults.modelPreset`.

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede). Fonte comum: `sdk HKUDS/nanobot@v0.5.0 nanobot/providers/openai_compat_provider.py`. Nenhuma linha tem evidência ao vivo; não há capturas em `docs/externos/capturas/harness-nanobot/`.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `stream: true` + `stream_options:{include_usage:true}`; `temperature` (0.1) salvo modelos gpt-5/o*; `max_tokens` ou `max_completion_tokens`; `reasoning_effort` só se configurado; `extraBody` do preset mesclado no corpo. Mensagens só com as chaves `role, content, tool_calls, tool_call_id, name, reasoning_content, extra_content` | sdk HKUDS/nanobot@v0.5.0 `openai_compat_provider.py:77-80,857-938,1587-1589` | não verificado em produção |
| Resposta | Texto em `content` (string ou lista de partes); raciocínio lido de `reasoning_content` ou, na falta, `reasoning`; `finish_reason` ausente vira `stop` | sdk HKUDS/nanobot@v0.5.0 `:1396-1420` | não verificado em produção |
| Uso | Lê `prompt_tokens`/`completion_tokens`; cache de `prompt_tokens_details.cached_tokens` ou `cached_tokens` no topo; escrita de cache de `prompt_tokens_details.cache_write_tokens`; descarta ambos se a soma passar de `prompt_tokens` | sdk HKUDS/nanobot@v0.5.0 `:1310-1336` | não verificado em produção |
| Stream | Exige ao menos um chunk com `finish_reason`; sem ele lança "Model stream ended before a finish reason was received" (retentado). Delta de raciocínio em `reasoning_content` ou `reasoning`. Inatividade de 90 s entre chunks aborta | sdk HKUDS/nanobot@v0.5.0 `:1600-1660`; `base.py:45-47` | não verificado em produção |
| Ferramentas | Chamadas acumuladas por `index`; ids repetidos ou vazios são trocados por id curto gerado no cliente; preserva `extra_content` (ex. `google.thought_signature`) e campos extras da chamada e os devolve no histórico. Resultados em `role:"tool"` com `tool_call_id` | sdk HKUDS/nanobot@v0.5.0 `:276-302,1421-1440,1700-1750` | não verificado em produção |
| Raciocínio | Devolve `reasoning_content` das respostas anteriores nas mensagens `assistant` (o `custom` não tem `strip_history_reasoning_content`) | sdk HKUDS/nanobot@v0.5.0 `:629-636` | não verificado em produção |
| Erro | Ver "Erros e retentativas": status + corpo via SDK `openai`; lê `retry-after`, `retry-after-ms`, `x-should-retry`; textos de cota/billing em 429 tornam o erro definitivo | sdk HKUDS/nanobot@v0.5.0 `base.py:420-440,834-951,1486` | não verificado em produção |

## Como o Thinker implementa hoje

- Superfície `chat_completions`, rótulo "Nanobot", grupo `personal`, ícone `/icons/nanobot.svg` (`packages/shared/src/agent-type.ts:27,78,110,137,146`).
- Snippet `getNanobotConfigSnippet` (`packages/shared/src/setup-snippets.ts:149-164`): `agents.defaults.provider: "custom"`, `model: "auto"`, `providers.custom.apiKey`/`apiBase`; sem `modelPresets` nem `modelPreset`. Registrado em `PLATFORM_SETUP_SNIPPETS` (`:555`). Reexportado em `packages/frontend/src/services/framework-snippets.ts:6,8`; UI em `packages/frontend/src/components/NanobotSetup.tsx`.
- Guia do usuário: `docs/usuario/conectar-harnesses.md:173` (fala Chat Completions) e `:478` (`agents.defaults.model`).
- Sessão: `x-session-affinity` é cabeçalho de fallback em `packages/backend/src/routing/proxy/harness-session.ts:36` (usado por `proxy.controller.ts:58`); para o Nanobot dá uma sessão por processo, não por conversa.
- Identificação: `caller-classifier.ts:108` casa `^(?:Async|Azure)?OpenAI/(\w+)` e atribui `openai-python` ao UA do Nanobot.
- `envelope-peeler.ts:4` cita NanoBot como agente que embrulha o prompt.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/scoring/envelope-peeler.ts`
- `docs/usuario/conectar-harnesses.md`
- `packages/frontend/src/components/NanobotSetup.tsx`
- `packages/frontend/src/services/framework-snippets.ts`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`, `VirtualModelsHint.tsx`, `i18n/locales/*/harnesses.ts`, `i18n/locales/*/models.ts` (citam `nanobot`)

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O Nanobot envia `x-session-affinity` (uuid por processo) e nenhum `x-session-key`. | backend-dev | [#318](https://github.com/patrickbrandao/thinker/issues/318) (comentado) | resolvida (`harness-session.ts:36` lê `x-session-affinity`; sessão por processo, não por conversa) |
| G2 | oportunidade | Padrões do Nanobot (`maxTokens` 8192, `contextWindowTokens` 200000) não refletem o modelo roteado; o snippet poderia pôr `maxTokens`/`contextWindowTokens` no preset (campos aceitos em `modelPresets`, `schema.py:146-148`). | frontend-dev | — (sem issue; citada em #716) | aberta |
| G3 | oportunidade | `classifyCaller` não reconhecia o UA `AsyncOpenAI/Python`. | backend-dev | — | resolvida (`caller-classifier.ts:108`, harness-openai-sdk G4) |
| G4 | degradação | O snippet só define `agents.defaults.provider`/`model`; `agents.defaults.modelPreset` vence e o Quick Start/WebUI sempre ativam um preset, então colar o snippet num config existente não muda nada, sem erro. A doc v0.5.0 usa `modelPresets.<nome>` + `agents.defaults.modelPreset`. Gerar esse formato em `setup-snippets.ts:149-164` e ajustar `conectar-harnesses.md:478`. | frontend-dev | [#716](https://github.com/patrickbrandao/thinker/issues/716) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra HKUDS/nanobot v0.4.0 (8f7a7d1). Projeto confirmado; snippet válido; G1-G3 registradas; comentário em #318.
- 2026-12-09: revisão periódica contra v0.5.0 (55265dce), cobrindo v0.4.1, v0.4.2 e v0.5.0. Fio do `custom` inalterado. G1 e G3 marcadas resolvidas; G4 nova (#716, snippet sem `modelPreset`). `Formato na rede` escrito a partir do código (nível doc). `nanobot serve` aposentado.
