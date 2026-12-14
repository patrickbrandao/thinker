---
id: harness-langflow
categoria: harness
entidade: Langflow
agente: harness-langflow
thinker_ids: [langflow]
revisado_em: 2026-12-09
versao_observada: langflow v1.14.0 (commit ed91fed, 2026-12-08); lfx-openai 0.2.1, lfx-openai-compatible 0.2.1
---

# Langflow (harness)

Especificação mantida pelo agente `harness-langflow` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **Identificação:** o projeto é o Langflow da `langflow-ai/langflow` (construtor visual de fluxos e agentes em Python, sobre LangChain). Fontes da seed corretas, nenhuma trocada.
- **Superfície:** só **Chat Completions** (`POST {base}/chat/completions`, mais `GET {base}/models` para descoberta). O tráfego sai do **servidor** Langflow (processo Python), via `langchain_openai.ChatOpenAI` / SDK `openai`, nunca do navegador. `/v1/responses` só por remediação automática no provedor `OpenAI`.
- **Duas formas de apontar para o Thinker:** (1) provedor global **OpenAI Compatible** (`OPENAI_COMPATIBLE_BASE_URL` + `OPENAI_COMPATIBLE_API_KEY`) usado pelos componentes Language Model e Agent (recomendado); (2) componente legado **OpenAI** com o campo `OpenAI API Base` (ou o provedor global OpenAI com `OPENAI_BASE_URL`).
- **Armadilhas:** (a) a proteção SSRF (ligada por padrão) bloqueia hosts privados (RFC1918, link-local) até `LANGFLOW_SSRF_ALLOWED_HOSTS`; o componente legado também exige https e bloqueia loopback. O Thinker já ensina isso (G2 resolvida). (b) **Novo desde 1.13.4:** se a chave `thk_` vier do **ambiente** do servidor Langflow, o destino também precisa estar em `LANGFLOW_PROVIDER_CREDENTIAL_ALLOWED_HOSTS` (com `http://` para HTTP sem TLS), agora também no provedor OpenAI Compatible. O Thinker não ensina isso (G5, #729).
- **Sessão:** o Langflow não envia cabeçalho de sessão nem identificação própria; todo tráfego cai na sessão `default` do Thinker (G1, limitação do lado do Langflow, documentada no guia).
- Confiança: alta no código (tags v1.13.0 e v1.14.0 lidas e comparadas); média nos comportamentos de `langchain-openai` (ver [harness-langchain](harness-langchain.md)).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Langflow repository | <https://github.com/langflow-ai/langflow> | v1.14.0 (publicada 2026-12-08), commit `ed91fed1fd40bbed6a159afd46671778b0db2d6c` |
| Docs (fontes `docs/docs` no repositório, mesma tag) | <https://docs.langflow.org/> | v1.14.0 (`Components/bundles-openai-compatible.mdx`, `Develop/api-keys-and-authentication.mdx`) |
| Notas de release (GitHub Releases) | <https://github.com/langflow-ai/langflow/releases> | v1.13.1 a v1.13.5 e v1.14.0 lidas em 2026-12-09 |
| Dossiê relacionado: comportamento do `ChatOpenAI` | [harness-langchain.md](harness-langchain.md) | 2026-11-03 |

Releases desde o corte: 1.13.1 (2026-11-04), 1.12.9/1.12.10 (manutenção da linha 1.12), 1.13.2 (2026-11-10), 1.13.3 (2026-11-17), 1.13.4 (2026-11-24), 1.13.5 (2026-12-01), 1.14.0 (2026-12-08). Cadência semanal. Pacote PyPI `langflow`; imagem `langflowai/langflow`.

## Contrato

### Configuração do gateway

Todos os caminhos abaixo são feitos no servidor Langflow.

| Caminho | Onde se configura | Variáveis / campos | Observação |
|---|---|---|---|
| **OpenAI Compatible** (recomendado) | Settings > Model Providers > OpenAI Compatible; ou ambiente do servidor | `OPENAI_COMPATIBLE_BASE_URL` (obrigatória), `OPENAI_COMPATIBLE_API_KEY` (opcional) | Se a base não termina em `/v1`, o Langflow acrescenta `/v1` (`base_url_suffix`). Chave vai como `Authorization: Bearer`; sem chave, o SDK recebe o placeholder `EMPTY`. Classe `ChatOpenAI`, `max_tokens_field_name: max_tokens`. |
| **OpenAI** (provedor global) | Model Providers > OpenAI | `OPENAI_API_KEY`, `OPENAI_BASE_URL` / `OPENAI_API_BASE` (opcional) | `localhost` é reescrito para `host.docker.internal` (ou gateway) quando o Langflow roda em contêiner (`transform_localhost_url`). Desde 1.14.0 `OPENAI_API_BASE`/`OPENAI_BASE_URL` do ambiente viram `base_url` explícito antes da checagem de credencial. |
| Componente **OpenAI** (legado, bundle `lfx-openai` 0.2.1) | campo avançado `OpenAI API Base` | `api_key`, `openai_api_base` | Padrão `https://api.openai.com/v1`. Caminho **estrito** (ver abaixo). |

Fontes: `src/bundles/openai-compatible/src/lfx_openai_compatible/extension.json` (0.2.1); `src/lfx/src/lfx/base/models/unified_models/instantiation.py`; `src/bundles/openai/src/lfx_openai/components/openai/openai_chat_model.py` (tag v1.14.0).

**Proteção SSRF e HTTPS:**

- Ligada por padrão (`LANGFLOW_SSRF_PROTECTION_ENABLED=True`, `LANGFLOW_CONNECTOR_SSRF_VALIDATION_ENABLED=True`). Libera por `LANGFLOW_SSRF_ALLOWED_HOSTS` (hosts, IPs, CIDR, `*.dominio`, separados por vírgula, sem esquema nem porta). Fonte: `lfx/services/settings/groups/security.py`, `lfx/utils/ssrf_protection.py`; docs `api-keys-and-authentication.mdx#ssrf-protection` (v1.14.0).
- **Componente OpenAI legado:** política estrita (`provider_ssrf.openai_compatible_client_kwargs`): loopback literal bloqueado e `http://` só passa se o host estiver em `LANGFLOW_SSRF_ALLOWED_HOSTS`; senão `ValueError` pedindo https.
- **Provedores globais (OpenAI Compatible / OpenAI com base custom):** política de conector (`_protect_model_connection` -> `ssrf_protected_openai_clients_for_url`, DNS fixado): loopback literal permitido por padrão (`LANGFLOW_CONNECTOR_SSRF_ALLOW_LOOPBACK=True`), RFC1918 bloqueado. Sem mudança de código entre v1.13.0 e v1.14.0. A página `bundles-openai-compatible.mdx` (v1.14.0) continua dizendo que loopback é bloqueado sem allowlist; e `#provider-allowed-hosts` diz que endpoint custom exige HTTPS salvo allowlist. Divergência docs x código não resolvida `(não confirmado: precisa de teste ao vivo)`. Na prática, liberar o host em `LANGFLOW_SSRF_ALLOWED_HOSTS` cobre os dois casos.
- Redirecionamentos (v1.14.0, `ssrf_httpx.py`): ao seguir redirect para outra origem, o cliente remove `Authorization` e qualquer cabeçalho de credencial (ex. `X-API-Key`), exceto no upgrade seguro http -> https do mesmo host. O Thinker não deve responder `/v1/*` com redirect.

**Destino de credencial do servidor (novo no provedor unificado desde 1.13.4, PR #16565; presente em v1.14.0):**

- `get_llm` chama `ensure_credential_endpoint_allowed` para toda classe `ChatOpenAI`, o que inclui OpenAI Compatible. Se a chave for **do ambiente** (valor igual, cru ou aparado, a qualquer variável de ambiente do processo; ou chave ausente com `OPENAI_API_KEY` setada), o destino precisa ser o endpoint padrão do provedor ou estar em `LANGFLOW_PROVIDER_CREDENTIAL_ALLOWED_HOSTS` (host, `host:porta`, `*.dominio`; sem CIDR). Para HTTP sem TLS a entrada precisa do prefixo `http://` (ex. `http://172.17.0.3:2099`). Erro: `ValueError` "Refusing to send a server-provisioned API credential to the non-default endpoint ...". A validação ao salvar o provedor aplica a mesma regra (PR #16290, 1.13.2).
- Chave colada na UI (variável do usuário no banco) não é "do ambiente" e não passa por essa checagem. Fontes: `src/lfx/src/lfx/base/models/provider_ssrf.py` (`ensure_credential_endpoint_allowed`, `_parse_allowlist_entry`, `is_env_sourced_credential`), `instantiation.py` (v1.14.0); docs `api-keys-and-authentication.mdx#provider-allowed-hosts`.

### Seleção de modelo

- **Provedor OpenAI Compatible / OpenAI com base custom:** `GET {base}/models` (timeout 5 s no OpenAI Compatible, sem redirect) com `Authorization: Bearer`, lendo `data[].id` (aceita também lista simples). Todos os ids viram modelos de Language Model e Embedding Model, com `tool_calling` assumido verdadeiro. Os dois primeiros ficam como padrão. Falha vira lista vazia, silenciosamente. O usuário precisa habilitar os modelos descobertos. Ao salvar, valida com `GET /v1/models` (401/403 vira "Authentication failed"). Fontes: `lfx_openai_compatible/discovery.py`; `base/models/model_utils.py` (v1.14.0).
- **Componente OpenAI legado:** dropdown de ids fixos da OpenAI em modo `combobox` (aceita id livre, como `auto`). Não consulta `/models`.
- Nenhum formato de nome exigido: `auto` e modelos virtuais do Thinker funcionam como id literal.
- **Decision models / Smart Router** (novo em 1.14.0, desligado por padrão): usa só endpoints hospedados fixos (`api.typesafe.ai`, `api.perplexity.ai`, `api.openai.com/v1/decisions`, `openrouter.ai/api/v1/systemone`) e recusa base URL custom no OpenAI Decisions (`base/models/decisions/providers.py`). Não passa pelo Thinker.

### Cabeçalhos e sessão

- Cabeçalhos enviados: os do SDK `openai` (`Authorization: Bearer <chave>`, `User-Agent: OpenAI/Python <versão>`, `x-stainless-*`). Nenhum cabeçalho de sessão, fluxo, usuário ou versão do Langflow.
- O `session_id` do Langflow (conversa do Playground) fica no grafo e não é propagado ao provedor.
- Cabeçalhos custom: OpenAI Compatible e componente legado não expõem campo de cabeçalhos (só provedores com variáveis `is_header`, como OpenRouter, montam `default_headers`, `instantiation.py` v1.14.0). Contorno seria componente customizado; desde 1.14.0 `custom_component_admin_only` vem **ligado** por padrão (`security.py`), então só admin edita código de componente.
- Telemetria do Langflow vai ao backend da Langflow, não ao gateway.

### Outros endpoints

- `GET {base}/models` (descoberta e validação). Se falhar, o provedor aparece sem modelos.
- Teste de credencial do provedor OpenAI (`credentials.py`): `ChatOpenAI.invoke("test")` com `max_tokens=1` ao salvar a chave quando há base custom.
- **`/v1/responses` por remediação** (só provedor `OpenAI`): 400 com "function tools with reasoning_effort are not supported" ou "use function tools, use /v1/responses" faz o Langflow refazer com `use_responses_api=True` (`model_remediation.py`).
- Outras remediações por texto de erro (qualquer provedor): "temperature ... not supported/deprecated" reenvia sem `temperature`; novas em 1.14.0: "`top_k` is deprecated" e "`top_p` is deprecated" reenviam sem esses campos. Remediação só ocorre se nenhum chunk foi entregue no stream (`chat_result.py`).
- Embeddings só pelo componente de embeddings (`POST {base}/embeddings`). Sem `count_tokens`, sem áudio.

### Recursos usados

- Chat Completions com `messages`, `temperature` (omitida para modelos marcados `reasoning`), `seed` (componente legado), `max_tokens`, `response_format: {"type":"json_object"}` (JSON Mode), `model_kwargs` livre.
- Agent: tool calling via `bind_tools` (detecção de tool calling também para modelos que recebem tools por kwargs, PR #16398 em 1.14.0); streaming SSE no Playground/API com stream.
- `stream_usage=True` só para provedores `OpenAI` e `Anthropic` e no componente legado (`instantiation.py:368-369`, `openai_chat_model.py:150`, v1.14.0). OpenAI Compatible não liga. 1.13.4 (PR #16560) preserva a resposta quando falta usage.
- Sem prompt caching explícito, imagens, compaction ou subagentes. Fluxos em paralelo geram requisições concorrentes.

### Erros e retentativas

- Componente legado: `max_retries=5` e `timeout=700` s, repassados ao `ChatOpenAI`/SDK `openai` (repete 408, 409, 429 e 5xx com backoff). Embeddings: `max_retries=3`.
- `NotFoundError` com `code == model_not_found` vira mensagem sobre conta OpenAI; `BadRequestError` mostra `body.message`. O texto de erro do Thinker é o que dispara (ou não) as remediações acima.

### Snippet de setup do Thinker

Receita correta para v1.14.0:

1. Ambiente do servidor Langflow, se o Thinker não estiver em HTTPS público: `LANGFLOW_SSRF_ALLOWED_HOSTS=<host do Thinker>` (hostname, IP ou CIDR; sem esquema e sem porta).
2. Se a chave `thk_` também for provisionada por ambiente (`OPENAI_COMPATIBLE_API_KEY`): `LANGFLOW_PROVIDER_CREDENTIAL_ALLOWED_HOSTS=http://<host>:2099` (sem `http://` se HTTPS; sem CIDR).
3. Settings > Model Providers > **OpenAI Compatible**: Base URL `http://<host>:2099/v1` e API Key `thk_...`. Salvar valida `GET /v1/models`.
4. Habilitar os modelos descobertos (`auto` e virtuais) e escolher um no Language Model ou Agent.
5. Em contêiner, `localhost` é reescrito para `host.docker.internal`.

O snippet atual do Thinker cobre 1, 3, 4 e 5; falta 2 (G5).

### Formato na rede

Base: OpenAI Chat Completions, seção canônica em [api-openai](../api/api-openai.md#formato-na-rede). O cliente é `langchain-openai` (`ChatOpenAI`) sobre o SDK `openai` Python; os detalhes do cliente estão em [harness-langchain](harness-langchain.md#formato-na-rede).

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos padrão: `model`, `messages` (system como `role:"system"`), `stream`, `temperature` (ausente para modelos marcados `reasoning`), `max_tokens` (nunca `max_completion_tokens` no OpenAI Compatible), `seed` (componente legado), `response_format:{type:"json_object"}` (JSON Mode), extras de `model_kwargs`. Sem `metadata`, `user` nem campos proprietários. Só texto (sem partes de imagem nos componentes padrão). | sdk langflow-ai/langflow@v1.14.0 `src/lfx/src/lfx/base/models/unified_models/instantiation.py`, `src/bundles/openai-compatible/.../extension.json` | não verificado em produção |
| Uso | `stream_options:{include_usage:true}` só no provedor `OpenAI` e no componente legado (`stream_usage=True`); OpenAI Compatible não pede. Lê `usage` do chunk final se vier; tolera ausência (PR #16560). | sdk langflow-ai/langflow@v1.14.0 `instantiation.py:368`, `openai_chat_model.py:150` | não verificado em produção |
| Stream | SSE `data:` + `[DONE]` padrão, consumido por `ChatOpenAI.stream`. Se um erro ocorrer antes do primeiro chunk e casar com uma remediação, o pedido é refeito; depois do primeiro chunk, não. | sdk langflow-ai/langflow@v1.14.0 `src/lfx/src/lfx/base/models/chat_result.py` | não verificado em produção |
| Ferramentas | Agent usa `bind_tools`: `tools:[{type:"function",function:{name,description,parameters}}]`; `tool_choice` não fixado pelo Agent padrão. Resultados como `role:"tool"` com `tool_call_id`. Chamadas paralelas seguem o padrão do `ChatOpenAI` (índices em `tool_calls[].index`). | sdk langflow-ai/langflow@v1.14.0 `src/lfx/src/lfx/components/models_and_agents/agent.py`; ver harness-langchain | não verificado em produção |
| Raciocínio | Não lê `reasoning_content` (o `ChatOpenAI` o ignora para provedores não OpenAI). Nada a devolver entre turnos. | ver harness-langchain (`(não confirmado)` para Langflow especificamente) | não verificado em produção |
| Erro | Lê `error.message` do corpo 4xx (`BadRequestError.body.message`) e casa texto para remediação: "temperature ... not supported", "`top_k` is deprecated", "`top_p` is deprecated", "use /v1/responses" (só provedor OpenAI). SDK repete 408/409/429/5xx (`max_retries` 5 no legado). | sdk langflow-ai/langflow@v1.14.0 `src/lfx/src/lfx/base/models/model_remediation.py` | não verificado em produção |

#### GET /v1/models (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | Lê só `data[].id` (aceita lista simples); ignora demais campos. Timeout 5 s, sem seguir redirect. 401/403 vira "Authentication failed" ao salvar. | sdk langflow-ai/langflow@v1.14.0 `src/bundles/openai-compatible/src/lfx_openai_compatible/discovery.py` | não verificado em produção |

## Como o Thinker implementa hoje

Verificado no código em 2026-12-09.

- Tipo `langflow`: lista de plataformas `packages/shared/src/agent-type.ts:33`, superfície `chat_completions` em `:87`, rótulo `:116`, categoria `automation` em `:138`, ícone `:152`.
- **Snippet:** `getLangflowSnippet` em `packages/shared/src/setup-snippets.ts:516`, registrado em `:564`: `LANGFLOW_SSRF_ALLOWED_HOSTS=<host>`, depois Model Providers > OpenAI Compatible com Base URL e API Key, habilitar `auto` e virtuais, nota de `host.docker.internal`. Não menciona `LANGFLOW_PROVIDER_CREDENTIAL_ALLOWED_HOSTS`.
- **Card de setup:** `packages/frontend/src/components/LangflowSetup.tsx:30-57` (extrai o host da base em `:21-27`, gera `LANGFLOW_SSRF_ALLOWED_HOSTS` em `:32`), usado em `packages/frontend/src/components/SetupStepAddProvider.tsx:152`; textos em `packages/frontend/src/i18n/locales/{en,pt-BR}/harnesses.ts` (`guides.langflow`, `guides.langflowProvider`).
- **Guia:** `docs/usuario/conectar-harnesses.md:376-384` (mesma receita), `:457` (sessão fica `default`), `:484` (modelos vêm de `GET /v1/models`).
- **Sessão:** `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts:22-80`) lê `x-session-key` e outros cabeçalhos de harness; usado em `proxy.controller.ts:680` e `:1400`. O Langflow não envia nenhum, então a sessão é `default`.
- **Identificação do chamador:** `caller-classifier.ts:108` reconhece `OpenAI/Python <versão>` como SDK OpenAI; o Langflow chega sem marca própria e é identificado só pela chave `thk_` do agente.
- **Listagem de modelos:** `GET /v1/models` em `proxy.controller.ts:318`, formato OpenAI com `auto` e virtuais (compatível com `data[].id`).
- **Streaming usage:** `provider-client.ts:1081-1086` injeta `stream_options.include_usage` no pedido ao provedor quando o endpoint declara `openai_stream_options`; o chunk de usage do provedor provavelmente chega também ao cliente, mesmo sem pedido dele `(não confirmado)`.
- **Responses:** o Thinker serve `/v1/responses`, cobrindo a remediação `use_responses_api`.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/LangflowSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`, `packages/frontend/src/i18n/locales/pt-BR/harnesses.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O Langflow não envia cabeçalho de sessão e os componentes padrão não aceitam cabeçalhos custom (e desde 1.14.0 componente customizado é só para admin). Toda chamada cai na sessão `default`. O guia do Thinker já documenta a limitação (`conectar-harnesses.md:457`); não há id de sessão alternativo para ler. | frontend-dev | [#380](https://github.com/patrickbrandao/thinker/issues/380) (fechada) | descartada (limitação do Langflow, documentada no guia) |
| G2 | degradação | Sem snippet nem guia do Langflow; setup padrão falha na proteção SSRF até `LANGFLOW_SSRF_ALLOWED_HOSTS`. | frontend-dev | [#388](https://github.com/patrickbrandao/thinker/issues/388) | resolvida (snippet `setup-snippets.ts:516`, card `LangflowSetup.tsx`, guia `conectar-harnesses.md:376`) |
| G3 | oportunidade | O provedor OpenAI Compatible não liga `stream_usage`. Se o Thinker sempre entregar o chunk final de `usage` no streaming (já injeta `include_usage` upstream), o Langflow ganha contadores. Confirmar com captura se o chunk chega ao cliente sem `stream_options` dele. | backend-dev | — (oportunidade) | aberta |
| G4 | oportunidade | `GET /v1/models` só é lido em `data[].id`; o Langflow assume `tool_calling` e oferece todo id também como embedding. Nada a fazer até o Langflow ler capacidades. | backend-dev | — (oportunidade) | aberta |
| G5 | degradação | Desde 1.13.4 o provedor OpenAI Compatible recusa enviar chave vinda do **ambiente** do servidor (`OPENAI_COMPATIBLE_API_KEY`) a destino fora de `LANGFLOW_PROVIDER_CREDENTIAL_ALLOWED_HOSTS` (e exige `http://` na entrada para HTTP). Snippet, card e guia do Thinker só ensinam `LANGFLOW_SSRF_ALLOWED_HOSTS` e chave colada na UI. Sugestão: linha opcional `LANGFLOW_PROVIDER_CREDENTIAL_ALLOWED_HOSTS=http://<host>:2099` para quem provisiona por ambiente. Arquivos: `setup-snippets.ts:516`, `LangflowSetup.tsx:32`, `conectar-harnesses.md:376`. | frontend-dev | [#729](https://github.com/patrickbrandao/thinker/issues/729) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `langflow-ai/langflow` v1.13.0 (clone raso da tag, só leitura). Seed confirmada. Contrato escrito; lacunas G1 a G4; G1 vinculada a #380, G2 aberta como #388.
- 2026-12-09: revisão contra v1.14.0 (commit `ed91fed`), comparada por diff com v1.13.0 e notas de 1.13.1 a 1.14.0. Novidades: política de destino de credencial no provedor unificado (G5, #729), remediações `top_k`/`top_p`, remoção de cabeçalhos de credencial em redirect, decision models (não passam pelo gateway), `custom_component_admin_only` ligado por padrão. G1 descartada (documentada), G2 resolvida. `### Formato na rede` escrito (nível doc).
