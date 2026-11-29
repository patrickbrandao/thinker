# Parâmetros e modelos: Bifrost x Thinker

Revisão: Bifrost `5ca2ca36` (branch padrão, 2026-11-28, última release `transports/v2.7.0`), 2026-11-28. Thinker comparado: `main` em `d78f0a75` (v0.47.0, [ADR 0004](../../adr/0004-modelos-virtuais-por-harness.md) seção 7).

Os caminhos citados são da árvore do Bifrost, salvo os que começam com `packages/` ou `docs/` (Thinker).

## Resumo

- O Bifrost tem, no **catálogo interno** ("datasheet"), quase o mesmo que o MPS do Thinker: por par (modelo, provedor) guarda níveis de esforço aceitos, renomeações de nível, faixa de orçamento de raciocínio, teto e piso de saída, campos rejeitados, campos renomeados e dezenas de flags de capacidade (`core/schemas/modelcapabilities.go`). Ele **usa** isso no caminho de requisição, a cada tentativa, para traduzir esforço, cortar `max_tokens` e descartar parâmetro não suportado.
- **O que ele publica em `/v1/models` é muito menos do que o Thinker v0.47.0.** O tipo `Model` declara `supported_parameters`, `default_parameters` e `reasoning` (`core/schemas/models.go:179-181`), mas **nada no caminho de listagem preenche esses campos a partir do catálogo**. Eles só aparecem quando o upstream os traz e o Bifrost os repassa sem tocar: na prática, os modelos `openrouter/*` (o provedor OpenRouter desserializa direto para `schemas.BifrostListModelsResponse`, `core/providers/openrouter/openrouter.go:205`). Os demais provedores saem com `context_length`, limites, preço, arquitetura e depreciação. O vocabulário `reasoning.supported_efforts` do Thinker é o mesmo do OpenRouter, que o Bifrost copiou no tipo.
- **Não existe `default_params` nem override de parâmetro por modelo, por chave virtual ou por regra de roteamento.** Os únicos "padrões" são os parâmetros de uma **versão de prompt** (plugin `prompts`: padrões que o pedido pode sobrescrever) e o `extra_params` por pedido. As regras de roteamento escolhem provedor/modelo/chave, não parâmetros.
- Comparado à v0.47.0, o Thinker está **à frente** em três pontos: publica fatos por modelo na listagem, publica a **união** nos virtuais, e tem `capability_mode=require` (pular rota sem capacidade). O Bifrost está à frente em dois: **encaixa o orçamento de `thinking`** junto com o corte de `max_tokens`, e tem um **editor de datasheet com detecção de deriva** (ver `recursos.md`).

## (a) `/v1/models` e as listagens por cliente

### Rotas e quem as serve (verificado em código)

| Rota | Formato | Onde |
|---|---|---|
| `GET /v1/models` (nativa) | `schemas.Model` inteiro, com id `provedor/modelo` | `transports/bifrost-http/handlers/inference.go:875`, `listModels` em `:983` |
| `GET /openai/v1/models`, `/openai/models` | `OpenAIModel`: só `id`, `object`, `owned_by`, `created`, `context_window` (e `shutdown_date` no retrieve) | `integrations/openai.go:1780`, `core/providers/openai/models.go:98`, `types.go:1687` |
| `GET /anthropic/v1/models` | `AnthropicModel`: `id` (sem prefixo), `display_name`, `created_at`, `max_input_tokens`, `max_tokens`, `capabilities` | `integrations/anthropic.go:331`, `core/providers/anthropic/models.go:71` |
| `GET /cursor/v1/models` | o mesmo conversor OpenAI, com prefixo `/cursor` | `integrations/cursor.go:1067` |
| `GET /litellm/v1/models` | o mesmo conversor OpenAI (`CreateOpenAIRouteConfigs("/litellm")`) | `integrations/litellm.go:22` |
| `GET /genai/v1beta/models` | formato Gemini | `integrations/genai.go:348` |
| `GET /v1/models/{model}` | retrieve de um modelo, com o mesmo enriquecimento | `handlers/inference.go` (`modelRetrieve`), `integrations/openai.go:1825` |
| `GET /api/models/parameters?model=` | **a linha inteira do datasheet** do modelo (JSON bruto), sem autenticação de cliente: é API de gestão | `handlers/providers.go:1635` |

Resumo do desenho: **uma listagem, vários conversores**. A rota de integração pede a lista ao núcleo (`ListAllModels`, `integrations/router.go`), enriquece com o catálogo (`EnrichListModelsResponse`) e só então converte para o formato do cliente. Por isso a rota OpenAI/Cursor/LiteLLM é **mais pobre** que a nativa: o conversor descarta tudo que não é `id`/`owned_by`/`context_window`. Quem quer limites e preço usa a rota nativa `/v1/models`.

Outros comportamentos verificados da listagem:

- **Id prefixado** (`openai/gpt-4o`): o cliente escolhe o provedor pelo prefixo. O Thinker publica ids "reais" e resolve o provedor sozinho; é um modelo de nomes diferente.
- **Cabeçalho `x-bf-model-provider`** (ou `?provider=`) restringe a um provedor; `all` volta ao fan-out (`integrations/router.go`, ramo `ListModelsRequest`).
- **Chave direta** (`Authorization` com a chave do provedor, sem chave virtual) pergunta só ao provedor da rota (`directKeyListModelsProvider`, `router.go:1016`), para não vazar a chave a todos.
- A listagem é **filtrada pelo que a chave virtual pode alcançar** (`NarrowListModelsProviders`) e pelas listas `models` / `blacklisted_models` / aliases de cada chave de provedor (`ListModelsPipeline` em `core/providers/utils`).
- Falha de um provedor: `ListAllModels` responde com os **últimos modelos conhecidos** do catálogo (`lastKnownListModelsResponse`, `core/bifrost.go:650`), com prazo por página.
- Paginação por `page_size`/`page_token`.

### Campos publicados e de onde vêm

Campos de `schemas.Model` (`core/schemas/models.go:163-195`): `id`, `canonical_slug`, `name`, `normalized_name`, `alias`, `created`, `context_length`, `max_input_tokens`, `max_output_tokens`, `architecture` (modalidades), `is_deprecated`, `shutdown_date`, `pricing`, `top_provider`, `per_request_limits`, `supported_parameters`, `default_parameters`, `reasoning`, `hugging_face_id`, `description`, `owned_by`, `supported_methods`, `additional_attributes`.

| Campo | De onde vem | Verificado |
|---|---|---|
| `id`, `created`, `owned_by`, `context_length` | resposta do provedor (`ToBifrostListModelsResponse`, ex.: `core/providers/openai/models.go:11`) | sim |
| `max_input_tokens`, `max_output_tokens`, `context_length` (se faltar), `architecture`, `is_deprecated`, `normalized_name`, `additional_attributes`, `pricing` | **backfill do catálogo** por `ApplyModelInfo` (`framework/modelcatalog/modelinfo.go:92`), que **só preenche o que o provedor não informou**: "provider-reported values always win" | sim |
| `supported_parameters` | **só** (1) repasse do upstream quando ele traz (OpenRouter) ou (2) `GetModelInfo`, que é API de **plugin** (`ctx.GetModelInfo`, `modelinfo.go:23-42`), não a listagem HTTP | sim: `enrichModel` não chama `GetSupportedParameters` |
| `default_parameters` (`temperature`, `top_p`, `frequency_penalty`) | só repasse do upstream | sim: nenhum escritor no código |
| `reasoning` (`mandatory`, `default_enabled`, `supported_efforts`, `default_effort`) | só repasse do upstream; o comentário do tipo cita "OpenRouter's per-model `reasoning` object" (`models.go:234-243`) | sim |
| Anthropic `capabilities` | repasse cru do que a Anthropic devolve (`ProviderExtra`, campo `json:"-"`) | sim |

Conclusão: **o catálogo rico (esforços, renomeações, faixa de orçamento) não chega ao cliente pela listagem.** Ele só é consultável pelo endpoint de gestão `/api/models/parameters?model=` (uma chamada por modelo) ou por plugin. A documentação OpenAPI (`docs/openapi/schemas/inference/models.yaml:47-54,133-149`) descreve os três campos como "advertised by the provider's list-models API".

### De onde vem o catálogo

- **Datasheet remoto**, sincronizado a cada 24 h (`framework/modelcatalog/datasheet/store.go:23-24`, `DefaultSyncInterval`): preço em `https://getbifrost.ai/datasheet` e parâmetros em `https://getbifrost.ai/datasheet/model-parameters`. Persiste no banco (tabela de parâmetros de modelo) e, se a URL falhar, usa o banco (`SyncModelParamsFromURL`, `params.go`). Linhas vazias ou malformadas do feed são rejeitadas antes de apagar dado salvo.
- `pricing_url` e `model_parameters_url` são configuráveis, inclusive `file://` no `config.json` (`docs/providers/custom-pricing.mdx:55-56`). **Isso é phone-home por padrão**, ao contrário do Thinker, que só fala com openrouter.ai e models.dev (ADR 0003) e desliga com `THINKER_CATALOG_SYNC=false`. Não encontrei no código lido uma chave que desligue a sincronização sem apontar para outra URL.
- **Editor de datasheet** (`docs/providers/datasheet-editor.mdx`): o operador edita limites, flags e preços de um (provedor, modelo, modo) e as edições sobrevivem ao sync (merge patch RFC 7386 em `pricing_patch` e `params_patch`, aplicado em memória no carregamento; `framework/modelcatalog/datasheet/overrides.go`). Se o upstream muda um valor editado, a entrada fica marcada "Upstream changed". Também permite **cadastrar modelo que o datasheet não lista**.
- Fallback por nome: quando não há linha, cada provedor tem uma tabela embutida por nome de modelo (ex.: `defaultEffortControl` em `core/providers/gemini/utils.go:99`, `openai/utils.go:161`).

### Comparação com o Thinker v0.47.0

| Aspecto | Bifrost | Thinker v0.47.0 |
|---|---|---|
| Fatos por modelo na listagem | só limites, preço, depreciação; `supported_parameters`/`reasoning` só se o upstream (OpenRouter) trouxer | `max_output_tokens`, `top_provider`, `supported_parameters`, `reasoning.supported_efforts` (+`default_effort`) em todo modelo conhecido (`routing/proxy/model-list-facts.ts`) |
| Modelo agregado (`auto`, virtual) | não existe | publica a **união** do que qualquer rota alcançável oferece |
| Listagem por cliente | conversores por formato; OpenAI/Cursor/LiteLLM só `id`+`context_window` | `ModelInfo` Anthropic com `capabilities` quando o cliente manda `anthropic-version`; mesma lista nas demais |
| Catálogo detalhado acessível ao cliente | `/api/models/parameters?model=` (gestão, uma linha por chamada) | embutido na própria listagem |
| Fonte do catálogo | datasheet remoto próprio, 24 h, editável com deriva | MPS + models.dev + descoberta; sync desligável (ADR 0003) |
| Preço na listagem | sim (`pricing`) | só com `?cost=true` e nunca em `auto`/virtual |

**Lacuna do Thinker frente ao Bifrost neste ponto:** a única ideia aproveitável é o **retrieve** `GET /v1/models/{model}` com o mesmo enriquecimento e o `ShutdownDate`/`is_deprecated` na listagem. Não verifiquei se o Thinker já tem o retrieve; ver `Não verificado`.

## (b) Padrões e overrides de parâmetro por modelo, e precedência

**Verificado: o Bifrost não tem padrão nem override de parâmetro por modelo.** Busca por `default_params`, `param_overrides`, `request_overrides` e variantes em `core`, `framework`, `plugins`, `transports` não encontra nada que injete parâmetro de geração por modelo ou por escopo. Os mecanismos que existem:

1. **Parâmetros de versão de prompt** (plugin `plugins/prompts/main.go:210-300`): uma versão de prompt guarda `ModelParams`; `buildMergedParamsMap` (`main.go:254`) faz `merged = versão` e depois sobrepõe os do pedido. Precedência: **pedido > versão do prompt**. O cliente escolhe o prompt por `x-bf-prompt-id` / `x-bf-prompt-version` (`main.go:29-30`). É o único "default" real, e é por prompt, não por modelo.
2. **`extra_params` / `x-bf-passthrough-extra-params: true`**: campos desconhecidos do corpo viram `ExtraParams` e são mesclados **recursivamente** no corpo do provedor; "Parameters already handled by Bifrost are not duplicated" (`docs/providers/request-options.mdx:674-752`). Isto é repasse, não padrão.
3. **Regras de roteamento** (`docs/providers/routing-rules.mdx`): CEL sobre cabeçalhos, parâmetros e métricas; a ação é escolher alvos ponderados (provedor, modelo, chave), `fallbacks`, `chain_rule`, `ttft_timeout_ms`. **Não alteram parâmetros.** Precedência entre escopos: chave virtual > time > cliente > global, primeira regra que casa vence; dentro do escopo, por `priority` crescente.
4. **Chave de provedor**: `models`, `blacklisted_models`, `aliases` (apelido de modelo para id do provedor, ex.: deployment do Azure). Também não mexe em parâmetros.
5. **Overrides do datasheet** (editor): mudam **fatos** do modelo (o que ele aceita), nunca o valor de um parâmetro enviado.
6. **Cabeçalhos por pedido** que mudam o tratamento de parâmetros: `x-bf-compat` (`true`, `["*"]` ou lista) liga/desliga drop/convert só naquele pedido (`docs/features/compat-plugin.mdx:270-280`; chaves de contexto `BifrostContextKeyCompat*` em `core/schemas/bifrost.go:505`).

**Thinker hoje:** parâmetros por modelo em escopos (`tier:*`, `virtual:<id>`, header tier, especificidade; ADR 0004 seção 9), editáveis por REST/MCP/CLI, aplicados por rota (`ParamMergeContext`), mais `applyParamPolicy`. O Thinker **tem o que o Bifrost não tem** (padrão/override por modelo e por harness). O inverso útil: o Bifrost deixa o cliente optar por sair do ajuste automático por pedido (`x-bf-compat`); o Thinker não tem esse botão (o `explicit_model_override` desliga parâmetros, mas não o encaixe).

## (c) Tradução de esforço/`thinking` entre provedores e descarte do não suportado

### Modelo interno

O pedido de entrada, em qualquer dialeto (Chat, Responses, Anthropic `thinking`), vira um objeto neutro `reasoning` com `effort`, `max_tokens` (orçamento), `summary`, `type` e `display` (`docs/providers/reasoning.mdx`, tipos `ChatReasoning` e `ResponsesParametersReasoning`). Cada provedor converte esse objeto na hora de montar o corpo da **própria tentativa**. Como um fallback roda o conversor do próximo provedor, a tradução é **por rota**, igual ao encaixe do Thinker.

### Passo 1: plugin `compat` (descarte e ajuste de valor, por tentativa)

`plugins/compat/main.go:125` (`PreLLMHook`), ligado por padrão (`framework/configstore/clientconfig.go:176-184`: `should_drop_params` e `should_convert_params` ligados quando ausentes). Limpa a lista de descartes no início de cada tentativa para não herdar a anterior (`main.go:130-136`).

- **Descarte** (`dropparams.go`): usa `supportedParameters(provider, model)` (lista de parâmetros do datasheet) e zera `temperature`, `top_p`, `stop`, `seed`, `logit_bias`, `response_format`, `service_tier`, `prediction`, `parallel_tool_calls`, `audio`, `metadata`, `prompt_cache_*` etc. que o modelo não lista. **Sem lista no catálogo, não descarta nada** ("no params dropped", `main.go:190`), igual ao "rota sem entrada segue como antes" do Thinker.
- **Esforço nunca é descartado aqui** ("Reasoning effort is always kept", `docs/features/compat-plugin.mdx`); `reasoning` inteiro sai só se o modelo não raciocina (`!isSupported["reasoning"]`).
- **Raciocínio com ferramentas**: modelo cujo datasheet diz `supports_reasoning_with_tool_calls:false` é **roteado para a Responses API** (`force_reasoning_only_models_to_responses`, padrão ligado) ou, com isso desligado, tem o raciocínio zerado (ou `effort:"none"` quando aceita) quando há ferramentas.
- **`reasoning.summary`** não suportado vira `auto` se o modelo aceita `auto`, senão cai (`fitReasoningSummary`).
- **Ajuste de valor** (`convertparams.go:13`, `providerUtils.FitOutputTokens`, `core/providers/utils/modelcapabilities.go:108`): corta `max_completion_tokens` ao teto do modelo, **sobe ao piso** (`MinOutputTokens`, ex.: 16 em Bedrock/OpenAI), e **reescala o orçamento de `thinking`** proporcionalmente quando o teto baixou, prende-o à faixa `[min,max]` do datasheet e garante `budget < max_tokens`. Cada mudança vira uma linha `"param: de -> para"`.
- **Rastro**: as chaves descartadas voltam no **corpo da resposta**, em `extra_fields.dropped_compat_plugin_params` (`core/schemas/bifrost.go:2138`) e vão para o log; os ajustes de valor também. Não encontrei cabeçalho HTTP equivalente ao `X-Thinker-Params-Adjusted`.

### Passo 2: conversor de cada provedor (esforço e `thinking`)

**Níveis de esforço** (`core/schemas/modelcapsreasoning.go:152`, `NormalizeReasoningEffort`):

1. `reasoning_effort_renames` do datasheet tem prioridade (ex.: Gemini 3 Pro `{"minimal":"low","medium":"high"}`).
2. Se o nível pedido está em `reasoning_effort_levels`, passa.
3. Senão, **encaixa no degrau mais próximo** da escada `minimal < low < medium < high < xhigh < max` (`effortLadder`, linha 38), com **empate para cima** ("a clamp never silently spends less reasoning than the caller asked for"). `none` fica fora da escada de propósito, para nunca ser alcançado descendo de um esforço real.
4. Sem linha no catálogo, cada provedor tem escada por nome (`defaultEffortControl`).

**OpenAI** (`openai/chat.go:343`): normaliza o esforço pelo catálogo, incluindo um `minimal` que o modelo não aceita; Mistral e Grok têm regras próprias.

**Anthropic** (`core/providers/anthropic/chat.go:795-870`, árvore de decisão):

| Entrada | Modelo | Saída |
|---|---|---|
| `reasoning.max_tokens` (orçamento) | só adaptativo (Opus 4.7+, Fable/Mythos) | `thinking:{type:"adaptive"}`, orçamento descartado |
| idem | demais | `thinking:{type:"enabled", budget_tokens}`; `-1` vira o mínimo; abaixo de 1024 **retorna erro** `ErrReasoningMaxTokensTooLow`; refaz o orçamento se o teto baixou (`fitThinkingBudget`) |
| `effort` | suporta `adaptive` (Opus 4.6+) | `thinking:{type:"adaptive"}` + `output_config.effort` |
| `effort` | só esforço nativo (Opus 4.5) | `output_config.effort` + `thinking enabled` com orçamento derivado |
| `effort` | modelo antigo | só `thinking enabled` com orçamento derivado |
| `effort:"none"` | pode desligar | `thinking:{type:"disabled"}`; Fable/Mythos **omitem** o campo (rejeitam `disabled`) |

Esforço → orçamento: `GetBudgetTokensFromReasoningEffort` (`core/providers/utils/utils.go:5207`) usa razões fixas sobre `max_tokens - mínimo`: `minimal 2,5%`, `low 15%`, `medium 42,5%`, `high 80%`, `xhigh 92%`, `max 100%`, com o mínimo de 1024 e sempre `< max_tokens`. `MapBifrostEffortToAnthropic` leva `minimal` a `low` e `adaptive` (que é modo, não nível) a `high`.

**Gemini** (`core/providers/gemini/utils.go`): Gemini 3+ recebe `thinkingLevel` com a escada por modelo; modelos 2.5 recebem `thinkingBudget`. O inverso também existe: orçamento enviado a um modelo que **rejeita orçamento** (Gemini 4) vira nível (`thinkingLevelFromBudget`, linha 535: `<=1024 low`, `<=8192 medium`, resto `high`) e orçamento `0` cai no piso do modelo quando não dá para desligar. `supports_reasoning_disable`, `supports_dynamic_reasoning_budget` (`-1`) e `default_reasoning_effort` são lidos do datasheet.

**Bedrock**: escada `converseReasoningEffortLevels` e formato de raciocínio por modelo (`bedrock_reasoning_shape`: texto assinado da Anthropic/DeepSeek x blob opaco da OpenAI/xAI).

### Comparação com o encaixe por rota da v0.47.0

| Aspecto | Bifrost | Thinker v0.47.0 |
|---|---|---|
| Fonte da decisão | datasheet por (modelo, provedor) + tabela por nome como reserva | MPS por rota + models.dev |
| Nível de esforço fora da lista | renomeação do datasheet, depois degrau mais próximo, **empate para cima** | `effort_fit` configurável: `nearest` (empate para baixo, padrão), `down`, `up`, por virtual |
| `none` | nunca alcançado por descida | não verificado em `param-fit.ts` |
| `thinking` enabled/adaptive | decidido por capacidade (`adaptive_thinking`, `native_effort`, só-adaptativo) | troca `enabled`/`adaptive` ou remove |
| **Orçamento de `thinking`** | **ajustado**: reescalado com o teto, preso à faixa, `< max_tokens`; orçamento enviado a modelo que só aceita nível (Gemini 4) vira nível | **não visto em `param-fit.ts`** (só a troca para `adaptive` remove `budget_tokens`; ver Não verificado) |
| `max_tokens` | corta ao teto **e sobe ao piso** | corta ao teto |
| Parâmetro não suportado | descarta pela lista do datasheet (`supported_parameters`) | remove amostragem não listada; demais pelo `applyParamPolicy` |
| Raciocínio + ferramentas | **muda de API** (Responses) ou zera o raciocínio | não tem |
| Capacidade ausente | só adapta; **não pula rota** | `capability_mode=require` pula a rota |
| Rastro | corpo da resposta + log (sem cabeçalho) | coluna `param_adjustments`, detalhe da tentativa e `X-Thinker-Params-Adjusted` |
| Opt-out por pedido | `x-bf-compat` | não tem |
| Rota sem entrada no catálogo | não descarta | "segue como antes" |

### O que valeria olhar (nenhum item é urgente)

1. **Encaixe do orçamento de `thinking`** (valor médio, esforço P): `param-fit.ts` corta `max_tokens` e, pelo que li do arquivo, não reescala `thinking.budget_tokens`: se o corte deixar o orçamento `>= max_tokens`, a Anthropic responde 400. Confirmar antes de agir (outro ponto da cadeia pode tratar isso). A regra do Bifrost (`FitOutputTokens`: reescalar proporcional, prender à faixa, `budget < max_tokens`) cabe em `routing/proxy/param-fit.ts`, junto de `fitMaxTokens`, se o catálogo MPS guardar a faixa de orçamento.
2. **Piso de saída** (valor baixo, esforço P): `MinOutputTokens` do Bedrock/OpenAI (16). Só se aparecer 400 real por `max_tokens` pequeno.
3. **Raciocínio com ferramentas fora de suporte** (valor baixo): o Bifrost troca para a Responses API. No Thinker, o equivalente seria `capability_mode`, que já pula a rota; trocar de API é outro desenho e não é lacuna.
4. **Empate para cima** no `nearest`: o Bifrost gasta mais raciocínio em vez de menos; o Thinker oferece os dois via `effort_fit`. Só vale revisar o **padrão** (hoje para baixo) se houver queixa de qualidade.
5. **`x-bf-compat` por pedido**: um cabeçalho `X-Thinker-Param-Fit: off` para depuração. Baixo valor.

## Não verificado

- Se o Bifrost fora do clone raso (tags, histórico) já preenche `supported_parameters` na listagem por outro caminho: no SHA revisado, `enrichModel` (`modelinfo.go:67`) e `ApplyModelInfo` não o fazem; o único preenchimento a partir do catálogo é `GetModelInfo` para plugins.
- O conteúdo e o formato exato de `https://getbifrost.ai/datasheet/model-parameters` (serviço hospedado); só vi o tipo `ModelCapabilities` que o consome.
- Se há chave de configuração para **desligar** a sincronização do datasheet sem trocar a URL.
- Funcionalidades **(enterprise)** (roteamento adaptativo, guardrails) podem alterar parâmetros; não li código, só os títulos da documentação.
- No Thinker: se existe `GET /v1/models/{model}` com os mesmos fatos, e como `param-fit.ts` trata `effort:"none"`. Não li os dois pontos além do cabeçalho do arquivo.
