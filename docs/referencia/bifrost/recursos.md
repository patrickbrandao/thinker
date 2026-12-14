# Recursos do Bifrost que o Thinker não tem

Revisão: Bifrost `5f338ade` (2026-12-08, release `transports/v2.9.0`), Thinker `ee8669e6`, 2026-12-09 (anterior: `5ca2ca36`, v2.7.0). Escala de **valor** (alto/médio/baixo) para um gateway de uso pessoal/pequeno time, hospedado por conta própria, com harnesses de agentes de código; **esforço** P (até ~1 dia), M (alguns dias), G (semanas ou mudança de arquitetura).

Os caminhos citados são da árvore do Bifrost, salvo os que começam com `packages/` ou `docs/` (Thinker).

Leitura honesta: o Bifrost é um gateway **de infraestrutura** (Go, foco em baixa sobrecarga, 23+ provedores por API-key, governança com chaves virtuais). O Thinker cobre sozinho o que mais pesa para harnesses de agentes: assinaturas por OAuth (quase todas), modelos virtuais por harness, fatos de modelo na listagem, encaixe de parâmetros por rota. O que sobra de útil no Bifrost são **poucos acabamentos de resiliência e de parâmetros**. O catálogo de parâmetros e a listagem de modelos do Thinker v0.47.0 estão **à frente** (ver [`parametros-e-modelos.md`](parametros-e-modelos.md)).

## Critérios

- **Já existe no Thinker** (fora do ranking): fallback em cadeia, modelos virtuais (ADR 0004), roteamento por complexidade e por especificidade, rotação de chaves e cooldown de credencial (`routing/proxy/credential-rejection-cooldown.ts`), afinidade de sessão (`harness-session.ts`, `codex-session-affinity.ts`), injeção de `cache_control` (`routing/proxy/cache-injection.ts`, equivale ao "Auto Prompt Caching" do Bifrost), encaixe de parâmetros por rota, janela de contexto no roteamento, passthrough, limites por harness, gatilhos, MCP de administração, multi-organização.
- **Sem phone-home (ADR 0003, `CLAUDE.md`):** o Bifrost sincroniza preço e parâmetros de `getbifrost.ai` a cada 24 h por padrão. Qualquer destino fixo embutido exigiria ADR novo.
- Itens **(enterprise)** vêm só da documentação (`docs/enterprise/`); não li código.
- Itens do Thinker marcados "não verifiquei" são onde eu só li o nome do arquivo.

## Resumo (ordem de valor/esforço)

| # | Recurso | Valor | Esforço | ADR |
|---|---|---|---|---|
| 1 | ~~Encaixe do orçamento de `thinking`~~ (já existe, ver nota no item) | baixo | P | ok |
| 2 | Corte por tempo até o primeiro token (TTFT) com fallback | médio | P/M | ok |
| 3 | Classe de falha por tentativa (`failure_class`) e rastro (`attempt_trail`) | médio | M | ok |
| 4 | Editor de datasheet: edições que sobrevivem ao sync, com detecção de deriva | médio | M | ok |
| 5 | `GET /v1/models/{model}` e `shutdown_date`/`is_deprecated` na listagem | baixo | P | ok |
| 6 | Opt-out do ajuste automático por pedido (`x-bf-compat`) | baixo | P | ok |
| 7 | Raciocínio com ferramentas: trocar para a Responses API quando o modelo não combina os dois | baixo | M | ok |
| 8 | Inferência assíncrona com webhook assinado | baixo | M/G | ok |
| 9 | Cache de resposta exato (hash) e semântico (embeddings) | baixo | M / G | ok, com ressalva de dados |
| 10 | Repositório de skills publicado como marketplace | baixo | M | fora de escopo |
| 11 | Plugin `mocker` (respostas simuladas para teste) | baixo | P | ok |
| 12 | Disjuntor por rota, roteamento adaptativo, guardrails, clustering, RBAC **(enterprise)** | médio | G | ok, sem código |
| 13 | Sincronização de datasheet remoto próprio | baixo | M | **conflita** (ADR 0003) |
| 14 | Limite de taxa que ignora tokens de leitura de cache (`exclude_cached_read_tokens`) | médio | P | ok |
| 15 | Repetir uma vez sem o bloco de thinking recusado por "binding" (`thinking.block_binding: drop_block`) | médio | P/M | ok |
| 16 | Captura de corpo bruto só em falha do provedor | baixo | P | ok, regras de gravação de corpos |
| 17 | Revisão de chamadas de ferramenta por classificadores em dois estágios (`safeguards.go`) | baixo | G | ok, escopo grande |
| 18 | Chave virtual com acesso por rota de relay (`relay_configs`); chave virtual padrão para chamadas sem identidade (Warp) | baixo | M | ok |
| 19 | Agente de perguntas sobre logs e gasto no painel (Warp, alpha) | baixo | G | ok (modelo configurado), fora do núcleo |
| 20 | Rankings por modelo agrupando provedores (`model_group_by=model`) e ordenação de listas de governança | baixo | P | ok |

## Detalhe

### 1. Encaixe do orçamento de `thinking` ao teto e à faixa do modelo

> **Atualização 2026-12-09:** `fitThinkingBudget` já existe em `packages/backend/src/routing/proxy/param-fit.ts` (reescala `budget_tokens` junto com o corte de `max_tokens`, mantém abaixo do teto, piso 1024 e vira `adaptive` ou remove). Só falta a faixa `[min,max]` por modelo vindo do catálogo, o que é marginal. Item rebaixado para baixo.

- **O que é:** `FitOutputTokens` (`core/providers/utils/modelcapabilities.go:108`), chamado pelo plugin `compat` a cada tentativa (`plugins/compat/convertparams.go:13`). Corta `max_tokens` ao teto, sobe ao piso e **reescala `reasoning.max_tokens`** na mesma proporção quando o teto baixou, prende o orçamento à faixa `[min,max]` do modelo (`reasoning_budget` no datasheet) e garante `orçamento < max_tokens`. Cada mudança vira uma linha `"param: de -> para"`.
- **Valor:** médio. Um `thinking.budget_tokens` maior que o `max_tokens` cortado gera 400 na Anthropic. Hoje o `fitMaxTokens` do Thinker corta o teto, mas pelo que li de `param-fit.ts` não toca no orçamento (só o remove ao trocar para `adaptive`, linha 155). Confirmar antes de agir.
- **Esforço:** P, se o MPS já guarda a faixa de orçamento; M se for preciso acrescentá-la ao catálogo.
- **Encaixe:** ok. Entra na lista `param_adjustments` e em `X-Thinker-Params-Adjusted`.
- **Onde:** `packages/backend/src/routing/proxy/param-fit.ts` (novo `fitThinkingBudget` depois de `fitMaxTokens`); faixa no catálogo MPS em `packages/shared`.

### 2. Corte por tempo até o primeiro token (TTFT) com fallback

- **O que é:** `ttft_timeout_ms` numa regra de roteamento (`docs/providers/routing-rules.mdx:821`). Num pedido em streaming, cada tentativa que ainda tem fallback depois dela recebe esse prazo; se não houver primeiro token, a conexão fecha e a próxima rota assume. O cliente não vê a tentativa lenta, porque nada é enviado antes do primeiro token. A falha entra como `failure_class: timeout` (`docs/features/retries-and-fallbacks.mdx`).
- **Valor:** médio. Provedores de assinatura e modelos "free" às vezes aceitam o pedido e travam; hoje a rota só cai no fallback por erro ou por prazo total.
- **Esforço:** P/M. O Thinker já guarda a resposta em buffer até o primeiro dado em alguns adaptadores (`STREAM_WARMUP_MS` para runners locais); falta tornar o prazo configurável por rota/virtual e aplicá-lo a APIs remotas.
- **Encaixe:** ok. Campo novo em `virtual_models` (como `capability_mode`), mesma migração.
- **Onde:** `routing/proxy/proxy-fallback.service.ts`, `routing/virtual-models/`.

### 3. Classe de falha por tentativa (`failure_class`) e rastro

- **O que é:** cada tentativa falha recebe uma classe (`credential`, `quota`, `model_access`, `model_gone`, `region_blocked`, `rate_limit`, `transient`, `caller_fault`, `unknown`, `timeout`, `cancelled`), gravada em `attempt_trail` com o `status_code`. A classe decide a ação: rotacionar chave, esperar com recuo exponencial e jitter, ou parar sem fallback (`caller_fault`). Lê `Retry-After` e cabeçalhos do provedor e os grava em `extra_fields.retry_after_ms`. `docs/features/retries-and-fallbacks.mdx`.
- **Valor:** médio. Dá mensagem de erro precisa ("a chave está sem crédito", "o modelo foi aposentado") e evita tentar fallback para erro do próprio cliente.
- **Esforço:** M. O Thinker já tem `fallback-status-codes.ts` e `credential-rejection-cooldown.ts`; a diferença é a taxonomia única e o rastro por tentativa. Não verifiquei quanto do `attempt_trail` já existe em `agent_messages`.
- **Encaixe:** ok.
- **Onde:** `routing/proxy/proxy-fallback.service.ts`, `fallback-status-codes.ts`, `proxy/attempt-recording*.ts`, `docs/erros.md`.

### 4. Editor de datasheet com edições que sobrevivem ao sync

- **O que é:** o operador edita limites, flags e preços de um (provedor, modelo, modo) e as edições são guardadas à parte como merge patch (RFC 7386, `pricing_patch` e `params_patch`), reaplicadas em memória a cada sync. Se o upstream mudar um valor editado, a entrada é marcada "Upstream changed" com o valor que tinha ao salvar. Também cadastra modelo que o catálogo não lista (um fine-tune, um modelo local). `docs/providers/datasheet-editor.mdx`, `framework/modelcatalog/datasheet/overrides.go`.
- **Valor:** médio, **se** o catálogo MPS do Thinker não tiver override persistente por modelo. Não verifiquei; o Thinker tem parâmetros por escopo, mas isso muda o **valor** enviado, não o **fato** do modelo (o que ele aceita).
- **Esforço:** M (tabela de patches, merge na carga, tela).
- **Encaixe:** ok. Sem rede nova.
- **Onde:** `packages/backend/src/routing/model-params/` e o carregador do MPS; tela em `packages/frontend`.

### 5. `GET /v1/models/{model}` e depreciação na listagem

- **O que é:** retrieve de um modelo com o mesmo enriquecimento da listagem (`handlers/inference.go`, `modelRetrieve`); `shutdown_date` e `is_deprecated` no `Model` (`core/schemas/models.go:174-175`), preenchidos do catálogo.
- **Valor:** baixo. Clientes que pedem um modelo só (alguns SDKs fazem isso para validar o nome) precisam do retrieve; a data de aposentadoria ajuda a avisar o operador.
- **Esforço:** P. Não verifiquei se o Thinker já responde o retrieve.
- **Encaixe:** ok.
- **Onde:** `routing/proxy/model-list-facts.ts` e o controller de modelos.

### 6. Opt-out do ajuste automático por pedido

- **O que é:** `x-bf-compat: true | ["*"] | [lista]` liga ou desliga, só naquele pedido, o descarte e a conversão de parâmetros e as conversões de API (`docs/features/compat-plugin.mdx:270-280`, `core/schemas/bifrost.go:505`).
- **Valor:** baixo. Serve para depurar "o que o modelo faria sem o ajuste". No Thinker o `X-Thinker-Params-Adjusted` já mostra o que mudou.
- **Esforço:** P (cabeçalho lido no proxy, pular `fitParamsToRoute`).
- **Encaixe:** ok.
- **Onde:** `routing/proxy/param-fit.ts` e o ponto onde é chamado.

### 7. Raciocínio com ferramentas: trocar de API quando o modelo não combina os dois

- **O que é:** modelo cujo datasheet diz `supports_reasoning_with_tool_calls:false` (vários GPT-5) tem o pedido de Chat Completions **redirecionado para a Responses API**, onde raciocínio e ferramentas coexistem, e a resposta volta convertida (`force_reasoning_only_models_to_responses`, padrão ligado; `docs/features/compat-plugin.mdx`, seção 3). Com a opção desligada, o raciocínio é zerado quando há ferramentas.
- **Valor:** baixo. O Thinker já fala Responses com assinaturas OpenAI; o ganho é só nos provedores de API-key.
- **Esforço:** M (decidir por capacidade do catálogo e converter a resposta).
- **Encaixe:** ok.
- **Onde:** `routing/proxy/provider-client.ts`, `chatgpt-adapter.ts`.

### 8. Inferência assíncrona com webhook assinado

- **O que é:** `POST /v1/async/chat/completions` devolve `202` com `job_id`; o cliente consulta depois ou registra um webhook e envia `x-bf-async-webhook` para receber um callback assinado ao terminar. Exige o armazenamento de logs (`docs/features/async-inference.mdx`, `docs/features/webhooks.mdx`, `transports/bifrost-http/handlers/asyncinference.go`).
- **Valor:** baixo para harnesses interativos; útil para lote longo.
- **Esforço:** M (fila + tabela de jobs) a G (retomada após reinício).
- **Encaixe:** ok. O Thinker tem gatilhos (`triggers/`) com entrega assinada, que dá parte da base.
- **Onde:** módulo novo ao lado de `triggers/`.

### 9. Cache de resposta exato e semântico

- **O que é:** plugin `semanticcache` com dois caminhos: **hash exato** (pedido normalizado, sem embeddings) e **semântico** (busca por similaridade em armazenamento vetorial, com limiar). Por pedido: `x-bf-cache-key`, TTL, limiar, tipo, "não gravar" (`docs/features/semantic-caching.mdx`, `plugins/semanticcache/`).
- **Valor:** baixo. Agentes de código quase nunca repetem o pedido byte a byte, e o ganho do semântico some em conversas longas. O cache exato serve a testes e a pipelines determinísticos.
- **Esforço:** M (exato, em PostgreSQL/memória) / G (semântico, depende de embeddings e de índice vetorial).
- **Encaixe:** ok pelo ADR 0003 (embeddings iriam ao provedor configurado). **Ressalva:** guardar resposta de modelo é guardar dado do usuário; precisa seguir as regras de gravação de corpos (`docs/dev/guia.md`) e isolar por organização.
- **Onde:** novo estágio em `routing/proxy/` antes de `proxy-fallback.service.ts`.

### 10. Repositório de skills publicado como marketplace

- **O que é:** o Bifrost guarda skills (`SKILL.md` com arquivos de apoio), publica versões imutáveis com SemVer e se registra como marketplace para Claude Code e Codex (`docs/features/skills-repository.mdx`).
- **Valor:** baixo e fora do núcleo de um gateway. O mantenedor já distribui skills por outro canal.
- **Esforço:** M. **Encaixe:** fora de escopo.

### 11. Plugin `mocker`

- **O que é:** respostas simuladas por regra, para teste sem chamar provedor (`plugins/mocker/`).
- **Valor:** baixo; o Thinker testa com contêineres descartáveis e provedores locais.
- **Esforço:** P.

### 12. Disjuntor, roteamento adaptativo, guardrails, clustering, RBAC (enterprise)

- **O que é:** só na edição enterprise, pela documentação: disjuntor por rota (`docs/enterprise/circuit-breaker.mdx`), roteamento adaptativo com balanceamento por saúde (`docs/enterprise/adaptive-routing/`), guardrails (`docs/enterprise/guardrails.mdx`), clustering, RBAC, logs de auditoria, MCPs virtuais, provisão de usuários por OIDC.
- **Valor:** o **disjuntor por rota** é o único com valor médio para o Thinker (já há cooldown por credencial, não por rota). Os demais são para times grandes; o Thinker tem multi-organização.
- **Esforço:** G cada um. **Sem código lido**, só documentação.
- **Encaixe:** ok no desenho; o código do Bifrost enterprise não está no repositório aberto, então não há o que portar além da ideia.

### 13. Sincronização de datasheet remoto próprio

- **O que é:** preço e parâmetros vêm de `https://getbifrost.ai/datasheet` a cada 24 h (`framework/modelcatalog/datasheet/store.go:23-24`).
- **Conflito:** o Thinker não faz chamada fora de provedores configurados e dos catálogos públicos do ADR 0003. Copiar o desenho exigiria ADR novo. **Não é recomendado**; o que vale é o **formato** do catálogo (item 4 e `parametros-e-modelos.md`), não o serviço.

### 14. Limite de taxa sem tokens de leitura de cache

- **O que é:** a regra de limite aceita `exclude_cached_read_tokens`, e o relatório de jobs traz a contagem de leituras de cache (PRs #10878-#10880; `plugins/governance`, rotas em `transports/bifrost-http`). Agentes de código reenviam contexto enorme que bate no cache; contar isso contra TPM distorce o limite.
- **Valor:** médio. Os limites por harness do Thinker contam tokens totais; não achei tratamento de cache read em `packages/backend/src/limits` nem `quota` (grep por `cache_read` vazio). Confirmar o campo de uso gravado.
- **Esforço:** P. **Encaixe:** ok. **Onde:** `limits/`, `quota/`, opção por regra de limite.

### 15. Retry sem o bloco de thinking recusado

- **O que é:** quando Anthropic/Bedrock recusam um bloco de thinking "bound to a different conversation", o núcleo repete uma vez com `thinking.block_binding: drop_block` (v2.8.0, `core/encryptedreasoning.go`, `core/bifrost.go`). Acontece ao trocar de modelo/conta no meio de uma conversa, cenário comum em fallback.
- **Valor:** médio. O Thinker tem `thinking-block-cache.ts` e conversores de thinking, mas não vi tratamento dessa recusa específica. Confirmar.
- **Esforço:** P/M. **Encaixe:** ok. **Onde:** `routing/proxy/anthropic-adapter.ts`, `proxy-fallback.service.ts`.

### 16. Captura de corpo bruto só em falha

- **O que é:** opção de gravar requisição/resposta crua do provedor apenas quando a chamada falha (PR #10790). Dá depuração sem guardar tudo.
- **Valor:** baixo/médio; **Esforço:** P. **Encaixe:** ok, respeitando as regras de gravação de corpos de `docs/dev/guia.md`.

### 17 a 20 (resumo)

- **17 Safeguards:** `transports/bifrost-http/integrations/safeguards.go`; cabeçalhos `x-bf-safeguard-classifier`, estágio 1 barato e estágio 2 revisor, tipo `dangerous_tool_use`, veredictos nos logs. Útil em teoria para agentes autônomos, mas é um subsistema grande (G); sem documentação pública em `docs/features`.
- **18 Relay/Warp VK:** chaves virtuais com permissão por rota de relay (#10587/#10588) e chave padrão para o Warp. Só faz sentido com o modelo de relay do Bifrost.
- **19 Warp:** agente do painel que responde sobre logs/gasto/latência com ferramentas somente leitura e busca semântica de logs (`docs/features/warp.mdx`, alpha). Bonito, mas o Thinker já tem MCP de administração.
- **20:** `model_group_by=model` em rankings; ordenação das listas de governança por orçamento/limite. Acabamento de UI para `analytics/`.

### Outras novidades 2026-11-28 a 2026-12-09 (sem ação)

Pgvector como vector store; Responses API para modelos OpenAI na Vertex; busca de modelos Bedrock com prefixo de região; `/anthropic/v1/models` com descrições e nomes de exibição; armazenamento de logs em objeto (S3) com pares, tags e rotas; assinatura cosign de imagens e binários; botões de deploy (Railway, Render, AWS, GCP, Fly, DO); proteção de segredos de callback; roteadores (`Routers`) substituindo o Complexity Router, que fica deprecado até a v3.0.0 (o Thinker já tem roteamento por complexidade); passthrough padrão em chaves virtuais; limites de bucket S3 por chave virtual. Nada disso muda o ranking.

## Fora do ranking: o que o Thinker já faz igual ou melhor

- **Fatos de modelo na listagem:** mais completos que os do Bifrost, que não publica `supported_parameters`/`reasoning` a partir do próprio catálogo.
- **Modelos virtuais com união de fatos e `capability_mode`:** sem equivalente no Bifrost.
- **Parâmetros por modelo e por harness:** o Bifrost não tem (apenas parâmetros de versão de prompt).
- **Assinaturas por OAuth (ChatGPT, Claude, planos de código):** o Bifrost tem só o GitHub Copilot por login de dispositivo (`core/providers/githubcopilot/`, `transports/bifrost-http/handlers/githubcopilotsignin.go`); não vi ChatGPT nem Claude por assinatura no código lido. O resto é chave de API.
