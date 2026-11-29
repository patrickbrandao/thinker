# Recursos do gateway Portkey que o Thinker não tem

Revisão: Portkey `669825cb` (2026-05-25, branch padrão), Thinker `d78f0a75` (v0.47.0), 2026-11-28. Escala de **valor** (alto/médio/baixo) para um gateway de uso pessoal/pequeno time, hospedado por conta própria, com harnesses de agentes de código; **esforço** P (até ~1 dia), M (alguns dias), G (semanas ou mudança de arquitetura).

Leitura honesta: o gateway de código aberto da Portkey é **menor** que o Thinker em quase tudo (sem persistência, sem painel, sem catálogo de modelos, sem OAuth de assinaturas, sem custo). O que sobra de útil são poucas ideias de configuração de roteamento. Os recursos mais caros da Portkey são **hospedados** e ficam só no fim.

## Critérios

- **Já existe no Thinker** (fora do ranking): fallback em cadeia, modelos virtuais (ADR 0004), roteamento por complexidade e por especificidade, rotação de chaves e cooldown de credencial, encaixe de parâmetros por rota (v0.47.0), roteamento ciente de janela de contexto, passthrough de embeddings/áudio/count_tokens, limites por harness, gatilhos, proxies de saída, gravação de corpos, custos, MCP de administração, multi-organização.
- **Sem phone-home (ADR 0003, `CLAUDE.md`):** destino fixo embutido no produto exige ADR novo. Plugins de guardrail de terceiros da Portkey chamam serviços externos e entram nessa regra.
- Itens **(hospedado)** vêm de leitura de documentação/ganchos do código; não há código de implementação lido.

## Resumo (ordem de valor/esforço)

| # | Recurso | Valor | Esforço | ADR |
|---|---|---|---|---|
| 1 | Retry na mesma rota, com `on_status_codes` e `Retry-After` | médio | P | ok |
| 2 | Balanceamento por peso entre rotas equivalentes (`loadbalance`) | médio | M | ok |
| 3 | `request_timeout` por rota | médio | P | ok |
| 4 | Metadados da requisição (`x-portkey-metadata`) para filtrar e rotear | médio | P/M | ok |
| 5 | Roteamento condicional por metadados/parâmetros (DSL de condições) | médio | M | ok |
| 6 | Guardrails locais determinísticos (hooks antes/depois) | médio | M | ok (só locais) |
| 7 | `forward_headers` configurável por rota | baixo | P | ok |
| 8 | Normalização estrita OpenAI da resposta (`strict_open_ai_compliance`) | baixo | P | ok |
| 9 | Cache simples de resposta (exato, não-stream) | baixo | M | ok (atenção a dados) |
| 10 | Endpoints de lote, arquivos, ajuste fino, imagens, fala | baixo | P a M cada | ok |
| 11 | Guardrails de terceiros (plugins `plugins/*`) | baixo | M | **conflita** (ADR 0003) |
| 12 | Circuit breaker por rota **(hospedado)** | médio | M | ok |
| 13 | Chaves virtuais, orçamento e limites por chave **(hospedado)** | baixo | G | já coberto |
| 14 | Biblioteca de prompts `/v1/prompts` **(hospedado)** | baixo | G | fora de escopo |
| 15 | Cache semântico **(hospedado)** | baixo | G | ressalva |

## Detalhe

### 1. Retry na mesma rota com `on_status_codes` e `Retry-After`

- **O que é:** `retry: { attempts, on_status_codes?, use_retry_after_header? }` na config do alvo (`src/middlewares/requestValidator/schema/config.ts:67-76`; lógica em `src/handlers/retryHandler.ts`). Tenta de novo o **mesmo alvo** antes de passar ao próximo do `fallback`; a política é herdada pelos alvos filhos (`handlerUtils.ts:497+`).
- **Valor:** médio. Falhas transitórias (429, 5xx, rede) em provedores de assinatura hoje caem direto para o próximo fallback, que pode ser mais caro.
- **Esforço:** P.
- **Encaixe:** nenhum conflito. O Thinker já tem `fallback-status-codes.ts` e `credential-rejection-cooldown.ts`; falta tentar a mesma rota de novo com recuo.
- **Onde:** `packages/backend/src/routing/proxy/proxy-fallback.service.ts` e `fallback-status-codes.ts`; configuração por escopo em `routing/model-params/` ou na rota.

### 2. Balanceamento por peso (`loadbalance`)

- **O que é:** `strategy.mode = "loadbalance"` com `weight` por alvo; sorteio proporcional por requisição (`handlerUtils.ts:693-722`, `Math.random() * totalWeight`). Sem estado, sem saúde, sem afinidade.
- **Valor:** médio, para dividir cota entre duas chaves/contas equivalentes. O Thinker já tem rotação de chaves; o peso por rota na cadeia é outra coisa.
- **Esforço:** M (precisa conviver com afinidade de sessão e momentum).
- **Encaixe:** ok.
- **Onde:** `routing/virtual-models/` (cadeia) e `routing/resolve/`.

### 3. `request_timeout` por rota

- **O que é:** `request_timeout` (ms) por alvo na config (`config.ts`, linha do esquema). Corta a tentativa lenta e passa ao fallback.
- **Valor:** médio; evita esperar um provedor pendurado antes do fallback. O Thinker tem warm-up de stream (`STREAM_WARMUP_MS`) mas não um timeout total por rota configurável.
- **Esforço:** P. **Encaixe:** ok. **Onde:** `routing/proxy/proxy.service.ts`, `provider-client.ts`.

### 4. Metadados da requisição

- **O que é:** cabeçalho `x-portkey-metadata` (JSON), lido em `handlerUtils.ts:731-736`, usado para roteamento condicional e para filtrar logs no plano hospedado.
- **Valor:** médio: tags de projeto/ticket por requisição, para custo e roteamento.
- **Esforço:** P/M. **Encaixe:** ok (grava só o que o cliente manda). **Onde:** `analytics/`, coluna jsonb em `agent_messages`.

### 5. Roteamento condicional

- **O que é:** `strategy.mode = "conditional"` com `conditions` sobre `metadata`, `params` e `url.pathname`, operadores tipo `$eq`, `$in`, `$and`, `$or` (`src/services/conditionalRouter.ts`, usado em `handlerUtils.ts:725-765`). O primeiro alvo cujas condições casam responde, com alvo padrão.
- **Valor:** médio. O Thinker já roteia por complexidade, especificidade e header tier; falta uma DSL genérica sobre campos do corpo e metadados.
- **Esforço:** M. **Encaixe:** ok; pode reaproveitar `scoring/` e especificidade. **Onde:** `routing/specificity.controller.ts` e `routing/resolve/`.

### 6. Guardrails locais

- **O que é:** hooks `before_request_hooks`/`after_request_hooks` e `input_guardrails`/`output_guardrails` (`src/middlewares/hooks/`, `src/handlers/services/hooksService.ts`), com plugins determinísticos em `plugins/default/`: `regexMatch`, `contains`, `wordCount`, `sentenceCount`, `characterCount`, `jsonSchema`, `jsonKeys`, `validUrls`, `modelWhitelist`, `modelRules`, `requiredMetadataKeys`, `jwt`, `webhook`, `log`.
- **Valor:** médio. `modelWhitelist` e `requiredMetadataKeys` valem para uso em equipe; o resto é filtro de conteúdo.
- **Esforço:** M. **Encaixe:** ok se **só locais** (nada de chamar serviço externo por padrão). **Onde:** novo módulo em `packages/backend/src/routing/proxy/`, antes e depois do provedor.

### 7. `forward_headers` por rota

- **O que é:** lista de cabeçalhos do cliente repassados ao provedor, validada para não incluir o próprio `forward_headers` (`config.ts`). Útil para cabeçalhos específicos de provedores (beta flags).
- **Valor:** baixo. O Thinker já tem `extra-headers.ts` e `anthropic-beta.ts`. **Esforço:** P. **Encaixe:** ok.

### 8. `strict_open_ai_compliance`

- **O que é:** flag que escolhe entre normalizar a resposta para o vocabulário OpenAI ou deixar o campo do provedor passar (`providers/utils.ts:69-80`).
- **Valor:** baixo; o Thinker já tem adaptadores de formato. **Esforço:** P.

### 9. Cache simples de resposta

- **O que é:** `cache: { mode: "simple" | "semantic", max_age }`. No gateway, o modo `simple` é um objeto em memória do processo, chave SHA-256 de corpo+URL, sem stream e **sem limite de tamanho nem de itens** (`src/middlewares/cache/index.ts`). Só liga com `conf.cache === true`.
- **Valor:** baixo na forma atual (cresce sem teto, por processo, grava respostas em claro). Vale só como ideia de cache exato por tenant com TTL.
- **Esforço:** M. **Encaixe:** exige cuidado com isolamento de organização e retenção de corpos (ADR 0013). O `semantic` não existe no gateway aberto.
- **Onde:** `routing/proxy/` e `common/`.

### 10. Mais endpoints

- **O que é:** `src/index.ts` registra `/v1/images/generations` e `/edits`, `/v1/audio/speech`, `/v1/audio/translations`, arquivos, lotes, ajuste fino, `completions` legado, e `/v1/realtime` (WebSocket). Passthrough genérico para `/v1/*` e `/v1/proxy/*`.
- **Valor:** baixo, depende do harness. **Esforço:** P a M cada.

### 11. Guardrails de terceiros

- **O que é:** pastas `plugins/{acuvity,aporia,azure,bedrock,crowdstrike-aidr,f5-guardrails,javelin,lasso,mistral,pangea,panw-prisma-airs,patronus,pillar,portkey,promptfoo,promptsecurity,qualifire,sydelabs,walledai}`, cada uma chamando uma API externa.
- **Valor:** baixo para uso pessoal.
- **Encaixe:** **conflita com o ADR 0003** se vier embutido com destino fixo. Só como destino que o operador cadastra, no molde dos gatilhos de webhook (`ssrfSafeFetch`, proxies de saída, sem padrão).

### 12-15. Hospedado

- **Circuit breaker (12):** o gateway chama `handleCircuitBreakerResponse` por gancho (`handlerUtils.ts:646-650`, `792-800`) e lê `cb_config`; a lógica não está no clone. Ideia a copiar do conceito, não do código: cooldown de rota por falhas consecutivas, que se junta a `credential-rejection-cooldown.ts`.
- **Chaves virtuais, orçamentos e limites (13):** o Thinker já tem chaves `thk_`, regras de limite por harness e multi-organização.
- **Prompts (14):** `POST /v1/prompts/*` apenas redireciona para `chat/completions` (`src/index.ts:265-277`); a biblioteca é hospedada.
- **Cache semântico (15):** aceito no esquema (`cache.mode = "semantic"`), implementado do lado hospedado.

## Fora do ranking, só para registro

- `plugins/portkey/`: guardrails hospedados da própria Portkey (precisam de chave Portkey, phone-home).
- 70+ adaptadores de provedor em `src/providers/` (incluem nichos como `lepton`, `monsterapi`, `predibase`). O Thinker cobre os principais; a lista é útil como fonte de provedores a considerar, não como recurso.
