---
projeto: maximhq/bifrost
revisado_em: 2026-12-09
---

# Comunidade do Bifrost

Primeira rodada (corte de 90 dias: 2026-09-10 a 2026-12-09). Código do Bifrost em `5f338ade` (clone raso `~/.cache/thinker/bifrost`). Thinker comparado em `main` (`b35136e5`). Tudo aqui é relatório; nada é decisão.

Observação sobre o sinal de demanda: o Bifrost tem pouca reação em issues (o máximo é 18 reações, a maioria tem 0 a 3) e a maior parte das PRs vem da própria equipe da Maxim em pilhas de PRs pequenas. O sinal real é fraco; ele foi pesado junto com relevância para o Thinker.

## Fontes e corte

| Fonte | Último item visto | Itens lidos nesta rodada | Ignorados (motivo: n) |
|---|---|---|---|
| Discussions | #10417 (2026-12-09) | 50 (lista completa por atualização; corpos lidos só dos relevantes) | Show and tell/anúncios/patrocínio/spam: 14; enterprise ou sem equivalente: 5 |
| Pull requests | #11072 (2026-12-09) | 3409 criadas no período; ~300 títulos triados, ~40 lidos com mais atenção | bots: n/d; pilhas internas de UI/Helm/Terraform/docs/Warp/relays/agent-gateway/guardrails (enterprise ou específicos do produto hospedado): ~2900; i18n da UI: 12; provedores de nicho abertos por terceiros: 9 |
| Issues | #10776 (2026-12-02) | 793 atualizadas desde o corte; 90 ordenadas por reação e comentário, ~20 corpos lidos | bots: 4; enterprise/relays/guardrails/Warp/MCP OAuth: ~35; pedidos de provedor de nicho: ~10 |

Limite: a API não deu reações de PRs nem de comentários de discussões; só `reactions` de issues e `upvoteCount` de discussions.

## Propostas para o Thinker

| ID | Título | Tipo | Valor | Esforço | Recomendação | Status |
|---|---|---|---|---|---|---|
| P1 | Custo calculado da requisição na resposta (cabeçalhos `X-Thinker-*`) | recurso | médio | P | implementar | adiada (2026-12-09, sem stream só; nenhum harness lê os cabeçalhos) |
| P2 | Endpoint `/v1/rerank` | recurso | médio | M | considerar | aceita (2026-12-09, issue #768) |
| P3 | Campos extras do corpo chegam ao provedor custom OpenAI-compatível | bug/melhoria | alto | P | implementar (após teste de confirmação) | recusada (2026-12-09, já coberto: o proxy repassa campos extras) |
| P4 | Listagem `/v1/models` não deve esperar um provedor fora do ar | bug | médio | P | considerar | recusada (2026-12-09, já coberto: /v1/models vem do catálogo salvo) |
| P5 | Pedidos multimodais: resultado de ferramenta com imagem/documento não pode ser achatado em texto | bug | médio | M | considerar | aceita (2026-12-09, issue #762) |
| P6 | Contagem de tokens de cache em fluxos Anthropic-compatíveis (Kimi) | bug | médio | P | considerar | recusada (2026-12-09, já coberto: message_delta substitui, não soma) |
| P7 | Preço não calculado para modelo hospedado em outro provedor (Azure/DeepSeek) | bug | médio | P | considerar | aceita (2026-12-09, issue #763) |
| P8 | Seleção ponderada de alvo com afinidade de sessão | recurso | baixo | M | não implementar | recusada (2026-12-09, recomendação do relatório) |
| P9 | Esquema de ferramenta: preservar `required: []` e palavras-chave do tipo no round trip | bug | baixo | P | considerar | aceita (2026-12-09, issue #770) |
| P10 | Resiliência do cliente HTTP de saída a cabeçalhos grandes de resposta | bug | baixo | P | considerar | aceita (2026-12-09, issue #770) |
| P11 | Preço com acréscimo por processamento regional | funcionalidade | baixo | M | não implementar | recusada (2026-12-09, recomendação do relatório) |

### P1: Custo calculado da requisição na resposta

- **Tipo**: recurso. **Fontes**: issue [#5307](https://github.com/maximhq/bifrost/issues/5307) (2026-07-16, 3 reações, 7 comentários, aberta): o custo é calculado no pós-processamento e só vai para métricas e logs; quem quer o valor precisa chamar `/api/logs` com o id da requisição.
- **Thinker hoje**: calcula custo por mensagem (`agent_messages`, `database/seed-messages.ts`), mas a resposta do proxy só leva `X-Thinker-Virtual-Model`, `X-Thinker-Fallback-*`, `X-Thinker-Context-Skipped` e `X-Thinker-Capability-Skipped` (`packages/backend/src/routing/proxy/proxy-response-handler.ts:141-158`). Não há cabeçalho de custo (busca `x-thinker-cost` sem resultado em `docs/` e `packages/`).
- **Mudança**: em respostas não-stream, `X-Thinker-Cost-Usd` e contagem de tokens; em stream o custo só é conhecido no fim, então cabeçalho não serve (usar trailer/evento final ou deixar de fora).
- **Valor** médio (harnesses e apps SDK mostram custo por turno sem consultar o painel). **Esforço** P para não-stream. **Impacto**: caminho quente do proxy (cálculo de custo precisa estar pronto antes de enviar cabeçalhos; hoje é gravado depois), sem migração, sem conflito com ADR. Risco: expor preço de assinatura/zero-cost com semântica confusa.
- **Recomendação**: implementar só o caso não-stream, se o custo já estiver disponível antes da resposta; caso contrário, adiar.

### P2: Endpoint `/v1/rerank`

- **Tipo**: recurso. **Fontes**: discussion [#1076 "Any plan to support rerank"](https://github.com/maximhq/bifrost/discussions) (2025-12, 2 upvotes, 2 comentários, atualizada 2026-02); issue [#5258](https://github.com/maximhq/bifrost/issues/5258) (documentos como lista de strings rejeitados, 3 reações); PR aberta de terceiro [#10038](https://github.com/maximhq/bifrost/pull/10038) (Voyage AI embeddings e rerank); discussion sobre 403 de rerank no Bedrock (SigV4 com serviço errado).
- **Thinker hoje**: só há leitura de "rerank" no sondador de modelos locais e no buscador de modelos (`packages/backend/src/routing/custom-provider/local-server-probe.ts`, `model-discovery/provider-model-fetcher.service.ts`); não existe rota `/v1/rerank` nem roteamento para ela.
- **Mudança**: rota compatível com Cohere/Jina (`query`, `documents`, `top_n`), repasse a provedores que a expõem, registro de custo por busca.
- **Valor** médio (RAG; agentes de código quase não usam). **Esforço** M. **Impacto**: nova rota, tipo de modelo novo no catálogo (hoje o roteamento assume chat), UI de custo. Sem conflito com ADR.
- **Recomendação**: considerar; só vale se o mantenedor usa RAG pelo gateway.

### P3: Campos extras do corpo chegam ao provedor custom OpenAI-compatível

- **Tipo**: bug/melhoria. **Fontes**: issues [#4272](https://github.com/maximhq/bifrost/issues/4272) (2026-06-10, 11 comentários: `thinking` do DeepSeek V4 ignorado), [#5764](https://github.com/maximhq/bifrost/issues/5764) (2026-08-02, `enable_thinking` do DashScope descartado, cita #5606 para `max_tokens`); discussions #7669 (injetar parâmetro por modelo, ex. `reasoning_effort`) e [#1731](https://github.com/maximhq/bifrost/discussions) (`extra_params` em todas as rotas de integração). Tema recorrente: quatro itens independentes.
- **Thinker hoje**: há tratamento explícito de `extra_body.chat_template_kwargs.enable_thinking` para runtimes locais (`routing/proxy/provider-client-converters.ts:170`) e parâmetros por rota/modelo (`routing/model-params/`, `route-model-params.service.ts`). **Não verifiquei** se campos desconhecidos do corpo de entrada atravessam para um provedor custom; `provider-client.ts` e `model-list-facts.ts:46` (`PASSTHROUGH_PARAMS`) sugerem lista de permissão em parte do fluxo.
- **Mudança**: teste de confirmação com provedor custom e corpo com campo desconhecido (`enable_thinking`, `thinking`); se descartar, repassar campos desconhecidos em provedores `custom` (mantendo a lista de permissão para provedores nativos).
- **Valor** alto (provedores chineses OpenAI-compatíveis dependem desses campos). **Esforço** P. **Impacto**: caminho quente do proxy, risco de repassar campo que o provedor rejeita (mitigar com opção por conexão).
- **Recomendação**: implementar após o teste. Agente `backend-dev`; ver também `api-*` dos provedores custom citados.

### P4: `/v1/models` não deve esperar um provedor fora do ar

- **Tipo**: bug. **Fonte**: issue [#6612](https://github.com/maximhq/bifrost/issues/6612) (2026-08-27, 2 reações, fechada): a listagem agregada consulta cada provedor ao vivo a cada chamada; um provedor fora do ar trava tudo até o timeout compartilhado com a inferência, e clientes como Open WebUI mostram lista vazia.
- **Thinker hoje**: a listagem sai do catálogo no banco; só a descoberta de contexto ao vivo tem timeout próprio (`model-discovery/live-context.ts:26`, 1500 ms). Não verifiquei se `/v1/models` do proxy faz chamada ao vivo; provável que não.
- **Mudança**: se houver chamada ao vivo, timeout curto e cache negativo por provedor.
- **Valor** médio, **esforço** P, **impacto** pequeno. **Recomendação**: considerar, depois de confirmar o caminho.

### P5: Resultado de ferramenta multimodal não pode ser achatado

- **Tipo**: bug. **Fontes**: issues [#9516](https://github.com/maximhq/bifrost/issues/9516) (rotas `/bedrock` reduzem `tool_result` ao primeiro bloco; 5 reações, fechada), [#9308](https://github.com/maximhq/bifrost/issues/9308) (blocos `document` descartados), [#9456](https://github.com/maximhq/bifrost/issues/9456) (imagens em resultado de ferramenta perdidas ao traduzir Responses para Chat Completions); PRs abertas [#11049](https://github.com/maximhq/bifrost/pull/11049), [#10947](https://github.com/maximhq/bifrost/pull/10947).
- **Thinker hoje**: o adaptador Anthropic mapeia partes de conteúdo para blocos `tool_result` em vez de texto (`routing/proxy/anthropic-adapter.ts:273-286`). Não verifiquei a tradução Responses para Chat Completions com imagem em saída de ferramenta nem Bedrock.
- **Valor** médio (Claude Code envia imagens/PDF em resultado de ferramenta). **Esforço** M (auditoria por adaptador). **Recomendação**: considerar; auditar `provider-client-converters.ts` e o caminho Bedrock com um teste por adaptador. Pista para `api-bedrock`.

### P6: Contagem de tokens de cache em fluxos Anthropic-compatíveis

- **Tipo**: bug. **Fonte**: issue [#5510](https://github.com/maximhq/bifrost/issues/5510) (2026-07-24, fechada): em Kimi/Moonshot, `message_start.usage.input_tokens` já inclui o cache lido e `message_delta.usage.input_tokens` só o não cacheado; somar as duas contagens de cache duplica.
- **Thinker hoje**: `routing/proxy/anthropic-adapter.ts:901-919` guarda `input_tokens` do `message_start` e o sobrescreve se o `message_delta` trouxer o campo; `:781-786` então soma `cache_read` ao total. Se um provedor compatível mandar o total em `message_start` e **não** repetir `input_tokens` no delta, o cache é contado duas vezes. O dossiê de Moonshot/Kimi deve ser conferido (`api-moonshot`, se existir).
- **Valor** médio (custo e limites). **Esforço** P. **Recomendação**: considerar, depois de uma captura real do fluxo Kimi.

### P7: Preço não calculado para modelo hospedado em outro provedor

- **Tipo**: bug. **Fonte**: issue [#8210](https://github.com/maximhq/bifrost/issues/8210) (2026-10-09, 17 comentários, fechada): DeepSeek no Azure aparecia no catálogo com preço, mas o custo não entrava no painel (a busca do preço falhava para o par provedor/modelo).
- **Thinker hoje**: preço por modelo vem de `model-prices/` e do sync de models.dev/OpenRouter (ADR 0003); o risco análogo é o mesmo modelo em Azure/Bedrock/Vertex sem preço no catálogo e custo zerado em silêncio.
- **Valor** médio, **esforço** P (alerta de "custo desconhecido" no painel ou preço herdado do modelo base). **Recomendação**: considerar; checar quantas mensagens têm custo nulo por provedor.

### P8: Seleção ponderada de alvo com afinidade de sessão

- **Tipo**: recurso. **Fonte**: issue [#5409](https://github.com/maximhq/bifrost/issues/5409) (2026-07-21, 5 reações, aberta): no Bifrost cada requisição sorteia o alvo por peso, então turnos da mesma conversa vão a provedores diferentes (perde-se cache de prompt, contexto de raciocínio).
- **Thinker hoje**: não há divisão ponderada de tráfego; a rota segue tier e cadeia de fallback, e há identidade de sessão por harness (`routing/proxy/harness-session.ts`, `codex-session-affinity.ts`).
- **Valor** baixo (uso pessoal, sem necessidade de A/B de provedores). **Esforço** M. **Recomendação**: não implementar; se um dia houver divisão ponderada, começar já com afinidade por `harness-session`.

### P9: Esquema de ferramenta no round trip

- **Tipo**: bug. **Fontes**: issue [#6404](https://github.com/maximhq/bifrost/issues/6404) (`required: []` explícito é removido, 2 reações, fechada); PR aberta [#10946](https://github.com/maximhq/bifrost/pull/10946) (palavras-chave específicas de tipo dentro de `anyOf` no Anthropic).
- **Thinker hoje**: conversão de ferramentas em `routing/function-tools.ts` e adaptadores; não verifiquei o tratamento de `required: []`.
- **Valor** baixo, **esforço** P. **Recomendação**: considerar; um teste unitário por adaptador basta.

### P10: Cabeçalhos grandes na resposta do provedor

- **Tipo**: bug. **Fonte**: issue [#4264](https://github.com/maximhq/bifrost/issues/4264) (2026-06-10, 2 reações, aberta): `fasthttp` com buffer de leitura pequeno falha em respostas do OpenRouter com cookies/CSP grandes.
- **Thinker hoje**: cliente HTTP do Node (undici), limite padrão de cabeçalho de 16 KB; nenhuma configuração de `maxHeaderSize` em `packages/backend/src` (busca vazia). O risco é bem menor que no Bifrost, mas existe.
- **Valor** baixo, **esforço** P. **Recomendação**: considerar só se aparecer o erro `UND_ERR_HEADERS_OVERFLOW` nos logs.

### P11: Preço com acréscimo regional

- **Tipo**: funcionalidade. **Fontes**: PRs abertas [#11037](https://github.com/maximhq/bifrost/pull/11037), [#11038](https://github.com/maximhq/bifrost/pull/11038), [#11039](https://github.com/maximhq/bifrost/pull/11039) (multiplicador de preço para processamento em endpoint regional, registro da região nos logs).
- **Thinker hoje**: há tratamento de região por provedor (`routing/bedrock-region.ts`, `qwen-region.ts`, `zai-region.ts`), mas não de acréscimo de preço.
- **Valor** baixo (poucos provedores cobram). **Esforço** M. **Recomendação**: não implementar agora; reavaliar se OpenAI/Anthropic ampliarem o acréscimo.

## Catálogo da última rodada

### recurso
- [#2028](https://github.com/maximhq/bifrost/issues/2028) GitHub Copilot como provedor (18 reações, 2026-03): sem proposta: Thinker já tem `copilot` (`common/constants/providers.spec.ts:69`, dossiê `sub-copilot`).
- [#1390](https://github.com/maximhq/bifrost/issues/1390) OAuth do Claude Code (7 reações): sem proposta: Thinker já oferece assinatura Claude.
- [#6815](https://github.com/maximhq/bifrost/issues/6815) repassar `x-opencode-session` (8 reações, 23 comentários, 2026-09): sem proposta: Thinker já envia `x-opencode-session` e `-id` (`routing/proxy/provider-hooks.ts:59-65`).
- [#3502](https://github.com/maximhq/bifrost/issues/3502) várias instâncias do mesmo provedor (6 reações): sem proposta: Thinker tem conexões múltiplas.
- [#2551](https://github.com/maximhq/bifrost/issues/2551) sobrescrita de parâmetros por modelo (4 reações) e discussion #7669: sem proposta própria; coberto por `routing/model-params/` (alimenta P3).
- [#2318](https://github.com/maximhq/bifrost/issues/2318) proxy por chave (6 reações): sem proposta: Thinker tem `entities/proxy-server.entity.ts` e `common/outbound/outbound-proxy.ts`; granularidade por conta não verificada.
- [#5307](https://github.com/maximhq/bifrost/issues/5307) custo na resposta: P1. [#5409](https://github.com/maximhq/bifrost/issues/5409) afinidade de sessão: P8. Rerank: P2.
- [#7278](https://github.com/maximhq/bifrost/issues/7278), [#5016](https://github.com/maximhq/bifrost/issues/5016) roteador de classificação / modelo virtual "auto" (5 e 7 reações): sem proposta: Thinker já tem modelos virtuais e decisões (`routing/virtual-models/`, `routing/decisions/`; ver `recursos.md`).
- [#1269](https://github.com/maximhq/bifrost/issues/1269) Gemini Interactions (4 reações): sem proposta: nicho; ver dossiê `api-gemini`.
- [#2317](https://github.com/maximhq/bifrost/issues/2317) gráficos por chave virtual/time/cliente (3 reações): sem proposta: o painel do Thinker já filtra por chave/agente.
- [#624](https://github.com/maximhq/bifrost/issues/624), [#2330](https://github.com/maximhq/bifrost/issues/2330) desligar o sistema de preços (1 e 3 reações): sem proposta: `THINKER_CATALOG_SYNC=false` já existe (ADR 0003).
- Discussions de cache semântico (#10417, #1747, #1301 Pinecone): sem proposta: já em `recursos.md` item 9.
- Discussions "mTLS para servidores MCP / vector store", "Skills fora da governança de chave virtual", guardrails externos: sem proposta: enterprise ou sem equivalente.

### melhoria
- [#3261](https://github.com/maximhq/bifrost/issues/3261) fallback de regra de roteamento não acionado em 4xx: sem proposta: Thinker já aciona fallback para qualquer status >= 400 (`routing/proxy/fallback-status-codes.ts:1-3`).
- [#1406](https://github.com/maximhq/bifrost/issues/1406) respeitar timeout do contexto da requisição: sem proposta: ver `recursos.md` item 2 (TTFT).
- Discussion "Model alias" (8 upvotes, 8 comentários) e #3278/#3663 (alias duplo): sem proposta: Thinker usa modelos virtuais.
- Discussion "Limit budget per user via header" e "disable reset durations in budgets" / PR [#10924](https://github.com/maximhq/bifrost/pull/10924) (`never` para orçamento vitalício): sem proposta: não verifiquei o equivalente em `limits/`; pista baixa para o Principal.
- [#8774](https://github.com/maximhq/bifrost/issues/8774) ocultar seções enterprise: sem proposta: específico do Bifrost.

### funcionalidade
- PRs [#8518](https://github.com/maximhq/bifrost/pull/8518)-[#8524](https://github.com/maximhq/bifrost/pull/8524) (mescladas, 2026-10) passthrough registrado como conversa tipada no log: sem proposta: o Thinker já registra o corpo da requisição.
- PRs [#9066](https://github.com/maximhq/bifrost/pull/9066)-[#9071](https://github.com/maximhq/bifrost/pull/9071) (mescladas) MCP: prompts, recursos, saída estruturada: sem proposta: o MCP do Thinker é outro recorte (`packages/backend/src/mcp/`).
- PRs [#8504](https://github.com/maximhq/bifrost/pull/8504)/[#8505](https://github.com/maximhq/bifrost/pull/8505) (mescladas) busca de ferramentas no gateway para modelos sem ela: sem proposta: nicho; reavaliar se agentes com muitas ferramentas pesarem.
- PRs [#8475](https://github.com/maximhq/bifrost/pull/8475) log em Parquet no S3, [#7350](https://github.com/maximhq/bifrost/pull/7350)-[#7353](https://github.com/maximhq/bifrost/pull/7353) agregados horários arquivados: sem proposta: Thinker usa Postgres/SQLite próprio.
- PRs [#8678](https://github.com/maximhq/bifrost/pull/8678)/[#8677](https://github.com/maximhq/bifrost/pull/8677) (mescladas) login por device flow do Copilot e rota Claude no `/v1/messages`: sem proposta: já coberto por `sub-copilot`.
- PRs [#8967](https://github.com/maximhq/bifrost/pull/8967) (aberta) repetir erros 520-523 da Cloudflare: sem proposta: `THINKER_UPSTREAM_RETRY_STATUSES` já aceita qualquer 4xx/5xx (`routing/proxy/upstream-retry.ts:5-9`; padrão 500,502,503).
- PRs de provedores de terceiros abertas (Voyage #10038, Rapid-MLX #10033, Inference.net #11044, SCX.ai #10821, Wally #9720, CloudWise #11053, Gnani #11028-#11032, Perplexity Agent #7238): sem proposta: nicho; Rapid-MLX é runtime local (`local-*`).
- PRs mescladas de BytePlus, MiniMax, SageMaker, Azure Live/STT/TTS, Nova Sonic realtime: sem proposta: provedores específicos; sinal de demanda fraco para o Thinker.
- PRs [#10142](https://github.com/maximhq/bifrost/pull/10142), [#10082](https://github.com/maximhq/bifrost/pull/10082) (mescladas): regras de roteamento por cliente/time: enterprise/governança; sem proposta.

### bug
- [#9516](https://github.com/maximhq/bifrost/issues/9516), [#9308](https://github.com/maximhq/bifrost/issues/9308), [#9456](https://github.com/maximhq/bifrost/issues/9456): P5. [#5510](https://github.com/maximhq/bifrost/issues/5510): P6. [#8210](https://github.com/maximhq/bifrost/issues/8210): P7. [#6612](https://github.com/maximhq/bifrost/issues/6612): P4. [#4272](https://github.com/maximhq/bifrost/issues/4272), [#5764](https://github.com/maximhq/bifrost/issues/5764): P3. [#6404](https://github.com/maximhq/bifrost/issues/6404): P9. [#4264](https://github.com/maximhq/bifrost/issues/4264): P10.
- [#10637](https://github.com/maximhq/bifrost/issues/10637) `thinking.block_binding` removido em Azure/Vertex/Bedrock (2026-11-30): sem proposta: recurso beta específico da Anthropic; ver `recursos.md` item 15.
- [#5820](https://github.com/maximhq/bifrost/issues/5820) e [#7064](https://github.com/maximhq/bifrost/issues/7064) assinatura de thinking do Gemini/Claude Code OAuth removida ou emitida como `redacted_thinking`: pista para `api-gemini` e `sub-claude-code` (ver abaixo).
- [#5274](https://github.com/maximhq/bifrost/issues/5274) `reasoning_details` descartado na entrada, [#9490](https://github.com/maximhq/bifrost/issues/9490) esforço de raciocínio perdido em base Anthropic custom, [#5185](https://github.com/maximhq/bifrost/issues/5185) `thinking.display` forçado: sem proposta própria; ver `parametros-e-modelos.md`.
- [#6620](https://github.com/maximhq/bifrost/issues/6620) `allowed_models` de chave virtual quebra a inferência: sem proposta: bug de governança do Bifrost.
- [#4965](https://github.com/maximhq/bifrost/issues/4965) Bedrock não ativa `fine-grained-tool-streaming`; [#1804](https://github.com/maximhq/bifrost/issues/1804) e [#2786](https://github.com/maximhq/bifrost/issues/2786) streaming de ferramenta com Roo/Kilo e `input_json_delta` parado: pistas para o `backend-dev` (tradução de stream).
- [#3547](https://github.com/maximhq/bifrost/issues/3547) orçamento por réplica: sem proposta: Thinker roda em uma instância.
- [#5128](https://github.com/maximhq/bifrost/issues/5128) Claude Code emite chamadas duplicadas depois da tradução OpenAI para Anthropic: pista para `harness-claude-code`.
- PR [#10949](https://github.com/maximhq/bifrost/pull/10949) `serviceTier` no Bedrock Converse; PR [#11055](https://github.com/maximhq/bifrost/pull/11055) e [#8567](https://github.com/maximhq/bifrost/pull/8567) arrays de thinking no Mistral: pistas para `api-bedrock` e `api-mistral`.

## Pistas para outros agentes

| Pista | Item | Agente |
|---|---|---|
| Moonshot/Kimi usa semântica diferente de `input_tokens` entre `message_start` e `message_delta` | #5510 | `api-moonshot` (e `backend-dev` para P6) |
| Assinatura de thinking e `thoughtSignature` do Gemini emitida como `redacted_thinking` na saída Anthropic | #5820 | `api-gemini` |
| Passthrough OAuth do Claude Code remove blocos de thinking assinados e vazios | #7064 | `sub-claude-code` |
| Bedrock: `tool_result`, `document`, `safeguard_results` (#9197) e `serviceTier` perdidos nas rotas nativas; `fine-grained-tool-streaming` não ativado | #9516, #9308, #9197, #4965 | `api-bedrock` |
| Mistral: `thinking` em arrays de conteúdo, em fluxo e não-fluxo | #8567, #11055 | `api-mistral` |
| Cloudflare 520-523 como falha transitória em OpenRouter | #8967 | `api-openrouter` |
| DashScope/Qwen exige `enable_thinking`; DeepSeek V4 pelo OpenCode Zen aceita `thinking` no corpo | #5764, #4272 | `api-alibaba`/`api-qwen`, `api-deepseek`, `api-opencode` |
| OpenCode Go exige `x-opencode-session` | #6815 | `api-opencode`: Thinker já envia |
| Rapid-MLX, vLLM com nome servido, llama-swap, LM Studio: descoberta de modelos | PR #10033, PR #10845, #969, #1321 | `local-*` |

## Histórico

- 2026-12-09: primeira rodada, corte de 90 dias. 50 discussions, 793 issues e 3409 PRs no período (triagem como na tabela de fontes). Propostas criadas: P1 a P11. Nenhuma reaberta.
