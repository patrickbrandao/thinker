# Parâmetros e modelos: Portkey x Thinker

Revisão: Portkey `669825cb` (branch padrão, 2026-05-25), 2026-11-28. Thinker comparado: `main` em `d78f0a75` (v0.47.0, [ADR 0004](../../adr/0004-modelos-virtuais-por-harness.md) seção 7).

## Resumo

- O Portkey **não publica metadados de modelo** no gateway de código aberto. `GET /v1/models` ou vai para o plano de controle hospedado, ou repassa a listagem crua do provedor.
- Existe `override_params` (verificado no código). **Não existem `default_params` nem `drop_params` no gateway**: a busca por `default_params`, `drop_params` e `defaultParams` em todo o clone não encontra nada. Quem usa essa grafia está pensando em LiteLLM.
- A tradução de parâmetros é **declarativa por provedor** (tabela `ProviderConfig`): o que não está na tabela some em silêncio. Não há catálogo de capacidades por modelo, então o gateway não ajusta nível de esforço, não corta `max_tokens` por modelo e não sabe que uma rota não aceita `thinking`.
- Comparado à v0.47.0, o Thinker está à frente em tudo que é por modelo (fatos publicados, encaixe de esforço, modo `require`). O Portkey tem de útil só a ideia do **teto/piso numérico declarado na tabela** (`min`/`max`/`default`), que o Thinker já cobre melhor pelo catálogo MPS.

## (a) Listagem de modelos (`/v1/models`)

**O que o código faz** (`src/handlers/modelsHandler.ts`, rota em `src/index.ts:103`):

1. Lê a chave (`x-portkey-api-key` ou `Authorization: Bearer`), a config (`x-portkey-config`), o provedor (`x-portkey-provider`) e a chave virtual (`x-portkey-virtual-key`).
2. Se o pedido já traz provedor, chave virtual ou `config.provider`/`config.virtual_key`, **ou** se não há `ALBUS_BASEPATH` (URL do plano de controle) no ambiente, chama `next()`. Cai em `app.get('/v1/:path{(?!realtime).*}', requestValidator, proxyHandler)` (`src/index.ts:293`), que repassa o `GET /models` ao provedor e devolve a resposta **crua do provedor**, sem normalizar nem enriquecer.
3. Caso contrário, faz `fetch` para `${ALBUS_BASEPATH}/v2/models` com a chave e devolve o corpo (**hospedado**: o formato e o conteúdo vêm do plano de controle, não do código lido).

Consequências verificadas:

- No gateway puro (sem `ALBUS_BASEPATH` e sem provedor), `GET /v1/models` não lista nada: o `requestValidator` exige provedor. Não existe agregação "todos os modelos que este gateway atende".
- Não há `context_length`, `max_output_tokens`, `supported_parameters`, esforços suportados nem preço no gateway.
- `src/data/models.json` (cada item é só `{id, object, provider.id, name}`, ex.: `axon`, `jamba-1.5-large`) **não é lido por nenhum arquivo `.ts` do `src/` ou `plugins/`** (busca por `models.json`). É dado solto, sem metadado útil. `src/data/providers.json` idem.
- Não há modelo virtual, alias nem `auto`: o "modelo" que o cliente pede é o do provedor, escolhido pela config (`targets`).

**O que a documentação do Portkey sugere e eu não li:** o `/v2/models` hospedado provavelmente lista modelos por chave virtual/integração do workspace. Sem código para citar; **Pendente**.

**Thinker hoje** (`routing/proxy/model-list-facts.ts`, ADR 0004 seção 7 e emendas de 2026-11-28): lista `auto`, virtuais ativos e modelos reais; reais publicam `context_length`, `max_output_tokens`, `top_provider`, `supported_parameters` e `reasoning.supported_efforts` (com `default_effort`); `auto` e virtuais publicam a **união** do que qualquer rota alcançável oferece (a menor janela de contexto continua sendo o mínimo); clientes Anthropic recebem `ModelInfo` com `capabilities`. Nada disso existe no Portkey de código aberto.

**Lacuna do Thinker frente ao Portkey:** nenhuma neste tema.

## (b) `default_params`, `override_params`, `drop_params` e precedência

**`override_params` (existe, verificado):**

- Vem na config do alvo (`override_params` no JSON, convertido para `overrideParams` por `convertKeysToCamelCase`, `src/handlers/handlerUtils.ts:1131`, que **preserva as chaves internas** de `override_params` e `params` para não renomear campos do corpo).
- Herança em `tryTargetsRecursively` (`handlerUtils.ts:493-496`): `overrideParams = { ...herdado, ...doAlvoAtual }`. O alvo mais interno vence o pai, chave a chave (merge **raso**, sem merge profundo de objetos como `thinking`).
- Aplicação em `src/handlers/services/requestContext.ts:59`: `params = { ...requestBody, ...overrideParams }`. **O override vence o corpo do cliente.** É a única precedência: não há "padrão que o cliente pode trocar".
- Efeito prático: para pinar `temperature: 0.2` num alvo do `fallback`, o operador coloca em `override_params` do alvo; o cliente não consegue contornar. Não há nada por modelo nem por harness fora da config do alvo.

**`default_params` (não existe):** não há como dizer "preencha se o cliente não mandou". O único "padrão" é o `default` da tabela do provedor (abaixo), e ele vale **só quando `required: true`** e o campo está ausente (`src/services/transformToProviderRequest.ts:108-122`). Fora disso, o `default` só serve de valor quando o cliente manda a string mágica `'portkey-default'` (`transformToProviderRequest.ts:46-53`).

**`drop_params` (não existe):** não há lista de campos a remover. O descarte é efeito colateral da tabela: `transformUsingProviderConfig` percorre `providerConfig` e só copia o que está na tabela (`transformToProviderRequest.ts:83-107`). Campo que o provedor não declara some. Não há aviso, log nem cabeçalho de resposta dizendo o que sumiu.

**Piso e teto numéricos:** `getValue` corta valor numérico para `min`/`max` da entrada (`transformToProviderRequest.ts:55-72`). Ex.: Anthropic `temperature` com `min: 0, max: 1` (`src/providers/anthropic/chatComplete.ts:442-447`). É um clamp **fixo no código do adaptador**, igual para todos os modelos do provedor, silencioso.

**Outras entradas relacionadas na config** (`src/middlewares/requestValidator/schema/config.ts`): `strict_open_ai_compliance` (liga a normalização estrita da resposta, ex.: `finish_reason`, `src/providers/utils.ts:69-80`), `forward_headers`, `request_timeout`, `custom_host`.

**Thinker hoje:** parâmetros por modelo em escopos (`tier:*`, `virtual:<id>`, `header tier`, especificidade; ADR 0004 seção 9, `ParamMergeContext.scopeFor(route)`), editáveis por API e MCP, mais `applyParamPolicy` (`routing/proxy/param-policy.ts`, regras por família de provedor/modelo, registradas nos dossiês `docs/externos/`). O escopo é **por rota**, não por alvo herdado. Falta ao Thinker uma lista explícita "remover estes campos" por escopo; o que existe é a sanitização/encaixe automáticos (ver (c)). Isso não é lacuna a copiar do Portkey, que também não tem.

## (c) Tradução de `reasoning_effort` / `thinking` e descarte do que a rota não aceita

**Como o Portkey trata** (mapa por adaptador, tudo em `src/providers/*/chatComplete.ts`; entrada é o corpo no formato OpenAI Chat Completions, mais o campo `thinking` da Anthropic):

| Provedor | `reasoning_effort` | `thinking` | Fonte |
|---|---|---|---|
| OpenAI e Azure OpenAI | repassa igual (`reasoning_effort`) | não mapeia (some) | `openai/chatComplete.ts:118`, `azure-openai/chatComplete.ts:103` |
| Groq | repassa igual | não mapeia | `groq/index.ts:18` |
| OpenRouter | vira `reasoning.effort` (`transformReasoningParams`) | não mapeia direto; aceita `reasoning` bruto | `openrouter/chatComplete.ts:50-60`, `openrouter/utils.ts:21-27` |
| Google (Gemini) | `thinkingConfig.thinkingLevel = <o mesmo valor>` se diferente de `none` | `thinking_config` com `include_thoughts` (só se `type==='enabled'` e há `budget_tokens`) e `thinking_budget` | `google/chatComplete.ts:82-99` e `487-502` |
| Vertex | idem Google via `transformGenerationConfig` | idem | `google-vertex-ai/chatComplete.ts:355-370` |
| Anthropic | **não está na tabela: descartado em silêncio** | repassa `thinking` cru, `required: false` | `anthropic/chatComplete.ts:466-471` (sem `reasoning_effort` na tabela; busca no diretório confirma) |
| Bedrock (Anthropic via Converse) | não mapeia nesta busca | `additionalModelRequestFields` via `transformAnthropicAdditionalModelRequestFields` | `bedrock/chatComplete.ts:760-768` |

Pontos críticos verificados:

1. **Não há tradução entre níveis nem entre famílias.** Um `reasoning_effort: "high"` para Anthropic some; para Gemini vira `thinkingLevel: "high"` sem conferir se o modelo conhece esse nível (Gemini 2.5 usa orçamento em tokens, não nível); `"xhigh"` ou `"minimal"` vão adiante sem validação. Um `thinking` enviado a OpenAI some.
2. **Sem catálogo de modelos**, nada decide que Opus 4.7 usa `adaptive` e Sonnet 4 usa `enabled` com `budget_tokens`; o corpo `thinking` vai como o cliente mandou.
3. **Descarte silencioso, sem rastro**: nem log estruturado, nem cabeçalho de resposta. O operador só descobre pelo comportamento.
4. **`max_tokens`**: a Anthropic exige (`required: true`, `anthropic/chatComplete.ts:435-438`) e o `default` fixo do adaptador entra se o cliente não mandar; `max_completion_tokens` mapeia para o mesmo campo. Nenhum corte por teto do modelo.
5. `strict_open_ai_compliance: false` é o contrário de descarte: deixa o campo específico do provedor passar na resposta (`finish_reason` do provedor em vez do mapa OpenAI).

**Thinker v0.47.0** (`routing/proxy/param-fit.ts`, depois do `applyParamPolicy`): cada tentativa ajusta o corpo final ao catálogo (MPS) **da rota que a atende**:

- esforço fora dos níveis da rota vai para um nível suportado (`effort_fit`: `nearest` com empate para baixo, `down`, `up`);
- rota sem esforço no catálogo não recebe campo de esforço; sem parâmetro de raciocínio, também não recebe `thinking`;
- `thinking.type` não aceito troca entre `enabled` e `adaptive` ou sai;
- `max_tokens` acima do máximo da rota é cortado; amostragem não listada sai;
- rota sem entrada no catálogo (local, custom, modelo novo) segue como estava;
- tudo registrado em `agent_messages.param_adjustments`, no detalhe da tentativa e em `X-Thinker-Params-Adjusted`; `capability_mode` (`adapt`/`require`) pula rotas sabidamente sem imagem, ferramentas, raciocínio ou JSON schema, com `X-Thinker-Capability-Skipped`.

**Comparação.**

| Aspecto | Portkey | Thinker v0.47.0 |
|---|---|---|
| Fonte da decisão | tabela estática por provedor, igual para todos os modelos | catálogo MPS por modelo/rota + models.dev |
| Nível de esforço | repassa ou some | mapeia para o vocabulário e para o nível mais próximo da rota |
| `thinking` enabled/adaptive | cru | converte conforme a rota |
| `max_tokens` | `default` fixo, sem teto por modelo | teto por rota |
| Campo não suportado | some em silêncio | removido, **registrado e exposto em cabeçalho** |
| Modelo que não sabe raciocinar | recebe o campo, o provedor decide | não recebe (se o catálogo conhece) |
| Pular rota sem capacidade | não existe | `capability_mode=require` |
| `override_params` por alvo | sim, vence o cliente | escopos por tier/virtual/especificidade; o `explicit_model_override` desliga os parâmetros |
| `/v1/models` com fatos | não | sim |

**Ideias que valeria olhar (nenhuma é urgente):**

- Um `override_params` **por alvo de uma cadeia**, em vez de por escopo: no Thinker o escopo `virtual:<id>` vale para toda a cadeia do virtual, com a mesma tabela por modelo. Os parâmetros por modelo já são escopados por rota e cobrem o caso; **não é lacuna**.
- Cabeçalho que diga o que foi descartado já existe (`X-Thinker-Params-Adjusted`); o Portkey não tem equivalente.
- Piso/teto declarativo (`min`/`max` na tabela do adaptador) é redundante com o catálogo MPS, mas serve de **rede de segurança para rota sem entrada no catálogo** (hoje "segue como antes", ADR 0004 seção 7). Valor baixo, esforço P; só vale se houver caso real de rota fora do catálogo falhando por `temperature` acima de 1 (Anthropic).

## Não verificado

- Conteúdo e formato de `/v2/models` do plano de controle hospedado (sem código aberto).
- Se o Portkey valida valores de `reasoning_effort` na entrada: `requestValidator` não foi lido para esse campo; a leitura da tabela mostra repasse sem checagem.
- Documentação em <https://portkey.ai/docs> (não consultada nesta rodada); pode descrever `default_params` do lado hospedado. Se existir, é do plano de controle, não do gateway.
