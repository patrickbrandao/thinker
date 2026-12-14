---
id: harness-chatwoot
categoria: harness
entidade: Chatwoot
agente: harness-chatwoot
thinker_ids: [chatwoot]
revisado_em: 2026-12-09
versao_observada: chatwoot v4.20.3 (develop 4aa7615, 2026-12-09); ruby_llm 2.1.1; ai-agents 0.15.0
---

# Chatwoot (harness)

Especificação mantida pelo agente `harness-chatwoot` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O harness é o **Captain**, módulo de IA do Chatwoot (`chatwoot/chatwoot`, código em `enterprise/` e `lib/captain`, `lib/llm`), que fala Chat Completions com um endpoint estilo OpenAI via **RubyLLM** e **ai-agents**.
- Configuração global por instalação, em Super Admin > App Configs > Captain. Uma chave `thk_` serve a instalação inteira.
- O endpoint recebe a **origem sem `/v1`**; o Chatwoot acrescenta `/v1`.
- **Nome do modelo (novo, G6, quebra):** o Chatwoot valida o id no registro local do RubyLLM antes de chamar a rede. `auto` falha no próprio Chatwoot com "Unknown model". Só ids `openai` do registro (ex.: `gpt-6-luna`, `gpt-5.2`) chegam ao Thinker: use um modelo virtual com esse nome.
- Superfícies: `POST /v1/chat/completions` (sem stream), `POST /v1/embeddings`, `POST /v1/audio/transcriptions`. O Thinker serve as três.
- Sem cabeçalho de sessão; `User-Agent` padrão do Faraday. Tudo cai na sessão `default` (G4).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Chatwoot repository | <https://github.com/chatwoot/chatwoot> | tag `v4.20.3` (2026-12-02); `develop` commit 4aa7615 (2026-12-09), clone raso; diff contra `v4.19.1` |
| RubyLLM (cliente HTTP do Captain) | <https://github.com/crmne/ruby_llm> | tag `v2.1.1` (commit a40182d), versão travada no `Gemfile.lock` do Chatwoot |
| ai-agents (runner de agentes do Captain) | <https://github.com/chatwoot/ai-agents> | tag `v0.15.0` (bump no Chatwoot em 05e025c, 2026-12-07) |
| Developer docs | <https://developers.chatwoot.com/> | não consultada (API de canais/webhooks, sem contrato de LLM); contrato tirado do fonte |

Arquivos lidos no Chatwoot: `config/installation_config.yml`, `config/initializers/ai_agents.rb`, `config/llm.yml`, `config/llm_models.json`, `lib/llm/config.rb`, `lib/llm/feature_router.rb`, `lib/llm/models.rb`, `lib/captain/base_task_service.rb`, `lib/captain/responses_config.rb`, `lib/integrations/llm_usage_details.rb`, `lib/integrations/llm_base_service.rb`, `enterprise/app/services/llm/base_ai_service.rb`, `enterprise/app/services/captain/llm/embedding_service.rb`, `enterprise/app/services/llm/speech_to_text_service.rb`, `Gemfile.lock`. No RubyLLM: `protocols/chat_completions/chat.rb`, `models.rb`, `models/lookup.rb`, `transport/connection.rb`, `transport/error_middleware.rb`, `configuration.rb`. No ai-agents: `lib/agents/runner.rb`, `agent.rb`.

## Contrato

### Configuração do gateway

- Onde: Super Admin (`/super_admin/app_configs?config=captain`) > Captain. Campos: `CAPTAIN_OPEN_AI_API_KEY` (segredo), `CAPTAIN_OPEN_AI_ENDPOINT` (padrão `https://api.openai.com/`), `CAPTAIN_OPEN_AI_MODEL` (padrão `gpt-6-luna`), `CAPTAIN_EMBEDDING_MODEL` (padrão `text-embedding-3-small`). Não vêm do `.env`. (`config/installation_config.yml`, v4.20.3)
- Formato do endpoint: origem sem `/v1`; o código faz `"#{endpoint.chomp('/')}/v1"` (`config/initializers/ai_agents.rb`, `lib/llm/config.rb`). Exemplo: `http://<host>:2099`.
- Chave: `Authorization: Bearer <thk_...>` (RubyLLM, provedor `openai`).
- `CAPTAIN_OPENROUTER_API_KEY` + `CAPTAIN_OPENROUTER_DECISION_MODEL_ENDPOINT` (classificador e monitores de conversa) continuam como endpoint separado; superfície não verificada (não confirmado).
- Novo desde v4.19.1, sem efeito no tráfego de LLM: `CAPTAIN_CHATWOOT_DOCS_URL` (busca do Copilot no guia do Chatwoot, sai para o portal configurado, não para o endpoint de LLM).

### Seleção de modelo

- **Validação local do id (sdk ruby_llm@v2.1.1 `lib/ruby_llm/models/lookup.rb:50-63`; chatwoot@4aa7615 `enterprise/app/services/llm/base_ai_service.rb:24`, `lib/captain/base_task_service.rb:88`, `lib/llm/models.rb:43`; ai-agents@v0.15.0 `runner.rb:206`):** todo chat é criado com `RubyLLM.chat(model:)` sem `provider` e sem `assume_model_exists`. Um id ausente de `config/llm_models.json` levanta `ModelNotFoundError` ("Unknown model: ...") antes de qualquer requisição. O registro tem `openrouter/auto`, não `auto`. Um id do registro de outro provedor (`claude-*`, `gemini-*`) é enviado ao provedor daquele id (Anthropic, Gemini), não ao endpoint OpenAI configurado. Portanto só ids com `provider: openai` no registro chegam ao Thinker.
- Origem do id por feature (`base_ai_service.rb:57-86`, `lib/llm/feature_router.rb`):
  - padrão (tarefas, copilot self-hosted, FAQ, tradução etc.): `CAPTAIN_OPEN_AI_MODEL`, senão o `default` da feature em `config/llm.yml`;
  - **assistente do Captain v2** (conta com a flag `captain_integration`): ignora `CAPTAIN_OPEN_AI_MODEL` e usa `gpt-5.2` (`CAPTAIN_V2_ASSISTANT_MODEL`) ou o override da conta;
  - override por conta: só ids listados em `config/llm.yml` para a feature (hoje `gpt-6-luna`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-5.1`, `gpt-5.2`). Claude e Gemini saíram da lista em v4.20 (eram `coming_soon`); `gpt-5-mini`/`gpt-5-nano` também saíram.
- Nenhuma chamada a `GET /v1/models` do endpoint configurado.
- Com endpoint customizado (`standard_openai_endpoint?` falso) o Captain fica em Chat Completions e não manda `reasoning_effort` (`lib/captain/responses_config.rb`, `feature_router.rb`).
- `temperature` é omitida quando o registro marca o modelo sem suporte (`lib/llm/models.rb:41-45`); valor padrão 1.0 (`base_ai_service.rb:7`).

### Cabeçalhos e sessão

- Nenhum cabeçalho de sessão, subagente ou versão. RubyLLM não define `User-Agent`: vai o padrão do Faraday (`Faraday v2.x`) (sdk ruby_llm@v2.1.1 `transport/connection.rb`; não confirmado ao vivo).
- Sem campo para cabeçalhos customizados: impossível enviar `x-session-key`.
- `metadata` de instrumentação (`api_protocol`, `reasoning_effort`) é só para Langfuse/OTel, não vai no corpo.

### Outros endpoints

| Endpoint (relativo a `<endpoint>/v1`) | Uso | Origem |
|---|---|---|
| `POST /chat/completions` | assistente, copilot, tarefas (resumo, reescrita, rótulos, tradução, FAQ, sugestão de ferramentas de cenário), com `tools` e `response_format` | `lib/llm/config.rb`, `base_ai_service.rb`, `base_task_service.rb` |
| `POST /embeddings` | embeddings de artigos/FAQ (`RubyLLM.embed`, `CAPTAIN_EMBEDDING_MODEL`; o id também passa pelo registro) | `captain/llm/embedding_service.rb:20` |
| `POST /audio/transcriptions` | transcrição de áudio (multipart) | `llm/speech_to_text_service.rb` |

Falha de embedding levanta `EmbeddingsError`; não há fallback.

### Recursos usados

- Chat Completions **sem stream** no Captain (nenhum serviço de chat chama com bloco de stream; não confirmado ao vivo).
- Tool calling (ai-agents; ferramentas novas desde v4.19.1: MCP aprovadas pelo admin, `copilot_mcp_tool`, `public_mcp_tool`, executadas no Chatwoot e expostas ao modelo como funções comuns). O Chatwoot não define `parallel_tool_calls` nem `tool_choice`.
- `response_format` `json_object` (Chat Completions) ou `json_schema` via `with_schema` (`base_task_service.rb:92`).
- Imagens e anexos via conteúdo multimodal.
- **Uso de cache (novo, 6c45255, 2026-12-08):** o Chatwoot lê `prompt_tokens_details.cached_tokens` e `prompt_tokens_details.cache_write_tokens` e os reporta ao Langfuse (`lib/integrations/llm_usage_details.rb`). Só observabilidade; não afeta o funcionamento.
- Não envia `prompt_cache_key` (nenhum uso de `caching` no Chatwoot).

### Erros e retentativas

- RubyLLM 2.1.1 (`configuration.rb`, `transport/connection.rb:202-254`): até **3 retentativas**, intervalo inicial 0,1 s, backoff ×2, jitter 0,5, teto 30 s; respeita `Retry-After` e `retry-after-ms`; se o servidor pedir espera maior que 30 s, falha na hora. Retenta em timeout, falha de conexão, 429, 500, 502-504 e 529; nunca depois que um stream já começou.
- Mapeamento de status (`transport/error_middleware.rb`): 400, 401, 402, 403, 413, 429 (vira `ContextLengthExceededError` se a mensagem casa com padrões de contexto), 500, 502-504, 529. A mensagem vem de `error.message` do corpo.
- Timeout de requisição padrão 300 s.

### Snippet de setup do Thinker

| Campo | Valor correto hoje |
|---|---|
| OpenAI API Key | chave `thk_...` do harness |
| OpenAI API Endpoint | `http://<host>:2099` (sem `/v1`) |
| OpenAI Model | um id OpenAI do registro do Chatwoot (ex.: `gpt-6-luna`) **e** um modelo virtual no Thinker com esse mesmo nome; **não** `auto` (G6) |
| Embedding Model | id de embedding do registro (padrão `text-embedding-3-small`) que o Thinker consiga rotear |

Com Captain v2 ativo, criar também o modelo virtual `gpt-5.2`.

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede). O Captain é cliente; abaixo, o que ele manda além da base e o que lê da resposta.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, messages, stream:false, temperature?, tools?, response_format?}`. Sem `reasoning_effort`, `prompt_cache_key`, `parallel_tool_calls`, `tool_choice` com endpoint customizado. `max_completion_tokens` só se um limite for pedido (provedor `openai`). `model` é sempre um id `openai` do registro do Chatwoot | sdk ruby_llm@v2.1.1 `protocols/chat_completions/chat.rb:57-95`; chatwoot@4aa7615 `responses_config.rb`, `base_ai_service.rb` | não verificado em produção |
| Resposta | lê `choices[0].message` (`content`, `tool_calls`, e `reasoning_content`/`reasoning` se vier) e `finish_reason` (`stop`, `length`, `tool_calls`, `content_filter`). Sem `choices[0].message` levanta erro. Um `error.message` num corpo 200 vira erro | sdk ruby_llm@v2.1.1 `chat.rb:116-148` | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens` (ou `prompt_cache_hit_tokens`), `prompt_tokens_details.cache_write_tokens`, `completion_tokens_details.reasoning_tokens`; só para Langfuse | sdk ruby_llm@v2.1.1 `chat.rb:187-199`; chatwoot@4aa7615 `llm_usage_details.rb` | não verificado em produção |
| Stream | n/a: o Captain não usa stream. Se usasse, RubyLLM manda `stream_options:{include_usage:true}` | sdk ruby_llm@v2.1.1 `chat.rb:92` | não verificado em produção |
| Ferramentas | definições de função padrão; o RubyLLM executa as chamadas em sequência (`tool_concurrency` padrão false) e devolve `role:"tool"` com `tool_call_id` | sdk ruby_llm@v2.1.1 `configuration.rb`; ai-agents@v0.15.0 `runner.rb` | não verificado em produção |
| Raciocínio | nada enviado com endpoint customizado | chatwoot@4aa7615 `responses_config.rb` | não verificado em produção |
| Erro | lê `error.message`; retentativas como em "Erros e retentativas" | sdk ruby_llm@v2.1.1 `error_middleware.rb` | não verificado em produção |

#### POST /v1/embeddings e POST /v1/audio/transcriptions

Sem diferenças conhecidas em relação à API OpenAI (corpo montado pelo RubyLLM, `protocols/chat_completions/embeddings.rb` e `transcription.rb`, v2.1.1); não verificado em produção.

## Como o Thinker implementa hoje

- Plataforma `chatwoot` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:34`), superfície `chat_completions` (`:88`), nome (`:117`), categoria `automation` (`:138`), ícone (`:153`). Catálogo do CLI: `packages/cli/src/provider-catalog.gen.ts`.
- Snippet: `getChatwootSnippet` (`packages/shared/src/setup-snippets.ts:470-478`), endpoint via `stripV1Suffix`, **`OpenAI Model: auto`** (`:475`). Componente `ChatwootSetup` (`packages/frontend/src/components/ChatwootSetup.tsx:22` tira `/v1`; `:44` sugere `auto`), ligado em `SetupStepAddProvider.tsx:150`. Textos em `packages/frontend/src/i18n/locales/*/harnesses.ts:353-356`.
- Guia: `docs/usuario/conectar-harnesses.md:364-374` (endpoint sem `/v1` correto; OpenAI Model "`auto` ou o nome de um modelo virtual").
- Rotas: `POST v1/embeddings` (`proxy.controller.ts:455`) e `POST v1/audio/transcriptions` (`:467`) em passthrough (`passthrough.ts`); `POST v1/chat/completions` (`:645`).
- Modelo virtual com o mesmo nome de um id explícito vence o id (`docs/usuario/provedores-e-roteamento.md:67,78`): é o mecanismo para servir `gpt-6-luna`/`gpt-5.2` pela cadeia do usuário.
- Sessão: cabeçalhos em `harness-session.ts:23` (`x-session-key` etc.); sem nenhum, sessão `default`. Sem classificação por `User-Agent` para o Chatwoot em `caller-classifier.ts`.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/ChatwootSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/i18n/locales/pt-BR/harnesses.ts`, `packages/frontend/src/i18n/locales/en/harnesses.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/passthrough.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/cli/src/provider-catalog.gen.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Captain gera embeddings em `POST /v1/embeddings`; o Thinker não tinha a rota | providers / backend-dev | [#365](https://github.com/patrickbrandao/thinker/issues/365) | resolvida (POST /v1/embeddings em passthrough) |
| G2 | degradação | Transcrição em `POST /v1/audio/transcriptions`; o Thinker não tinha a rota | providers / backend-dev | [#366](https://github.com/patrickbrandao/thinker/issues/366) | resolvida (POST /v1/audio/transcriptions em passthrough) |
| G3 | degradação | Endpoint sem `/v1`; sem snippet nem guia | frontend-dev | [#367](https://github.com/patrickbrandao/thinker/issues/367) | resolvida (guia e snippet com endpoint sem /v1) |
| G4 | oportunidade | Sem cabeçalho de sessão nem cabeçalhos customizados: toda a instalação cai na sessão `default`. Possível: classificar o chamador pelo `User-Agent` Faraday (fraco, genérico) ou por chave `thk_` | backend-dev | — (sem issue) | aberta |
| G5 | oportunidade | `CAPTAIN_OPENROUTER_DECISION_MODEL_ENDPOINT` (classificador/monitores) como segunda superfície a apontar ao Thinker; formato não verificado | providers | — (sem issue) | aberta |
| G6 | quebra | O Chatwoot valida o id no registro local do RubyLLM: `auto` falha com "Unknown model" antes de chamar o Thinker; só ids `openai` do registro chegam. Captain v2 fixa `gpt-5.2`. Snippet, componente e guia sugerem `auto` (`setup-snippets.ts:475`, `ChatwootSetup.tsx:44`, `conectar-harnesses.md:370`). Mudança: orientar um id do registro (`gpt-6-luna`, e `gpt-5.2` com Captain v2) + modelo virtual de mesmo nome | frontend-dev | [#712](https://github.com/patrickbrandao/thinker/issues/712) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (chatwoot v4.19.1, develop bbe3454). G1-G5, issues #365-#367.
- 2026-12-09: revisão periódica (v4.20.0-v4.20.3, develop 4aa7615; ruby_llm 2.0.0→2.1.1; ai-agents 0.13→0.15). Confirmado no fonte que ids fora do registro são rejeitados localmente: G6 (quebra, #712). `config/llm.yml` sem Claude/Gemini e com gpt-6-sol/gpt-6.1-terra; leitura de tokens de cache para Langfuse; política de retry do RubyLLM documentada; ferramentas MCP do Captain. G1-G3 marcadas resolvidas na revisão anterior confirmadas no código. `Formato na rede` escrito a partir do fonte (nível `doc`).
