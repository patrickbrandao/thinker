---
projeto: BerriAI/litellm
revisado_em: 2026-12-09
---

# Comunidade do LiteLLM

Primeira rodada (corte de 90 dias: 2026-09-10 a 2026-12-09). Código do LiteLLM em `5ef2d361` (2026-12-09); Thinker comparado em `main` (`b35136e5`). O volume é altíssimo (cerca de 2.041 issues e 14.282 PRs criados no período, 7.810 PRs mesclados), então a leitura foi **por sinal de demanda**: ordenei issues por reações e por comentários, PRs por comentários e por reações (mesclados com `feat`), e li as 50 Discussions mais recentes. O que ficou de fora do topo dessas listas não foi lido; "não achei" no Thinker é busca textual, não prova de ausência.

## Fontes e corte

| Fonte | Último item visto | Itens lidos nesta rodada | Ignorados (motivo: n) |
|---|---|---|---|
| Discussions | #57300 (2026-12-08) | 50 (titulo e demanda); 5 com corpo lido | Show and tell de ferramentas de terceiros: ~28; anúncios/Day 0: 7; spam/retirada: 2 |
| Pull requests | #57251 (2026-12-08) | ~90 (top por comentários e `feat` mesclados), 6 com corpo lido | Okta/agentes/MCP OAuth/plano de controle/auditoria OCSF (enterprise ou hospedado): ~35; Helm/Terraform/UI de equipes: ~12; linhas de custo de modelos e provedores exóticos (fal, Volcengine, Runway): ~8 |
| Issues | #57300 (2026-12-08) | ~110 (top por reações e por comentários), 14 com corpo lido | Bugs de MCP OAuth, SSO, JWT, UI de equipes e SDK Python: ~45; segurança de supply chain interna: 2 |

Sinal de demanda no LiteLLM é fraco em valores absolutos (quase nada passa de 10 reações; exceções: #47826 incidente de segurança com 32, #25762 SSO ilimitado com 56, enterprise). Por isso as recomendações pesam mais a relevância para o Thinker do que o número de reações.

## Propostas para o Thinker

| ID | Título | Tipo | Valor | Esforço | Recomendação | Status |
|---|---|---|---|---|---|---|
| P1 | `tool_result.is_error` perdido na tradução Anthropic para OpenAI | bug | médio | P | implementar | aceita (2026-12-09, issue #752) |
| P2 | `max_tokens` padrão de 4096 para Anthropic corta a saída | bug | médio | P | implementar | aceita (2026-12-09, issue #753) |
| P3 | Erro em banda (`event: error`) num stream 200 deve contar como falha | bug | médio | P | considerar | aceita (2026-12-09, issue #754) |
| P4 | Limite bloqueante não deve barrar rotas gratuitas ou locais | melhoria | médio | P | considerar | aceita (2026-12-09, issue #761) |
| P5 | Tokens por segundo e latência por modelo/conexão | recurso | médio | P | considerar | aceita (2026-12-09, issue #756) |
| P6 | Retry na mesma rota respeitando `Retry-After`, com backoff e jitter | funcionalidade | médio | P | considerar | aceita (2026-12-09, issue #764) |
| P7 | Métricas por tentativa de rota (primária, fallback, resultado) | recurso | médio | P | considerar | adiada (2026-12-09, depois do TTFT/tok/s, #756) |
| P8 | Cache de resposta: política por modelo e economia estimada | recurso | médio | M | considerar | recusada (2026-12-09, pouco acerto para agentes e risco no caminho quente) |
| P9 | Alertas de limite em percentuais e resumo de orçamento | melhoria | médio | P | considerar | aceita (2026-12-09, issue #765) |
| P10 | Orçamento por modelo com fallback preventivo | funcionalidade | médio | M | considerar | adiada (2026-12-09, decidir após os alertas percentuais, #765) |
| P11 | Roteador automático: classificador por LLM, ciência de cache e escalada por travamento | recurso | médio | G | considerar | adiada (2026-12-09, decisão do mantenedor) |
| P12 | Relay de assinatura Google (Antigravity) e outros logins de assinatura | funcionalidade | médio | M | considerar | recusada (2026-12-09, risco de termos e ban; backend instável) |
| P13 | Falhas de autenticação não devem gravar linhas ilimitadas | bug | baixo | P | considerar | aceita (2026-12-09, issue #769) |
| P14 | Imagem Docker assinada (cosign sem chave) e política de dependências | recurso | baixo | P | considerar | adiada (2026-12-09, cosign keyless pede login a cada release local) |
| P15 | Exportação de uso com metadados (CSV/FOCUS) | recurso | médio | P | implementar | aceita (2026-12-09, issue #758) |

### P1: `tool_result.is_error` perdido na tradução Anthropic para OpenAI
- **Tipo:** bug. **Fontes:** issues [#44979](https://github.com/BerriAI/litellm/issues/44979) (2026-10-07, 6 comentários; `/v1/messages` descarta `tool_result.is_error` ao traduzir para mensagens de ferramenta OpenAI) e [#49359](https://github.com/BerriAI/litellm/issues/49359) (2026-10-30, 6 comentários; falha de ferramenta MCP perde o `is_error` ao voltar como `tool_result`).
- **Thinker hoje:** o mesmo defeito existe. `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts:263-271` converte `tool_result` em `{role:'tool', tool_call_id, content}` sem ler `block.is_error`, e a volta (`anthropic-adapter.ts:273-291`) emite `tool_result` sem `is_error`. Um harness Claude Code que roda em modelo OpenAI-compatível e volta para Anthropic em fallback perde a marca de erro; o modelo não distingue saída de erro de saída normal.
- **Mudança:** preservar o sinal (campo extra tolerado pelo formato interno, ou prefixo textual quando o destino não aceita) e devolver `is_error: true` na conversão para Anthropic.
- **Valor:** médio (qualidade de agentes de código em rotas cruzadas). **Esforço:** P. **Impacto:** caminho quente do proxy (conversão de mensagens), sem migração; cobrir com teste de ida e volta.
- **Recomendação:** implementar; correção pequena e já provada por usuários do LiteLLM.

### P2: `max_tokens` padrão de 4096 para Anthropic corta a saída
- **Tipo:** bug. **Fonte:** issue [#41529](https://github.com/BerriAI/litellm/issues/41529) (2026-09-17, Bedrock Converse limita silenciosamente a saída Anthropic a 4096 quando `max_tokens` é omitido).
- **Thinker hoje:** `anthropic-adapter.ts:712-715` (`resolveAnthropicMaxTokens`) usa `|| 4096` fixo; a documentação em `anthropic-adapter.ts:589` confirma. Pedido OpenAI sem `max_tokens` roteado para Anthropic termina com `length` em respostas longas (código, modelos com raciocínio). Há catálogo de limites por modelo (`routing/proxy/model-facts.service.ts`, `model-prices/`).
- **Mudança:** quando o cliente omite, usar o `max_output_tokens` conhecido do modelo (com teto sensato e respeitando a janela de contexto já tratada em `context-window-fit.ts`), mantendo 4096 só como último recurso.
- **Valor:** médio. **Esforço:** P. **Impacto:** caminho quente; muda custo máximo potencial por pedido (usar teto moderado). **Recomendação:** implementar.

### P3: Erro em banda num stream 200 deve contar como falha
- **Tipo:** bug. **Fonte:** issue [#44027](https://github.com/BerriAI/litellm/issues/44027) (2026-10-01): um stream Anthropic que devolve 200 e emite `event: error` e fecha limpo foi registrado como sucesso (span OK, sem callbacks de falha).
- **Thinker hoje:** para o provedor Responses/ChatGPT há detecção (`routing/proxy/chatgpt-response-qualifier.ts:294` trata `error` e `response.failed`). Para o caminho de streaming Anthropic e para passthrough não encontrei equivalente; `proxy.controller.ts:1368` só emite erros do próprio Thinker. Não verifiquei na prática; vale um teste com um stream sintético.
- **Mudança:** tratar frame `error` em banda como falha da tentativa (gravação, cooldown, fallback quando ainda não houve bytes ao cliente).
- **Valor:** médio (custo e analytics errados, fallback não disparado). **Esforço:** P. **Impacto:** hot path de streaming; risco médio. **Recomendação:** considerar, começando por reproduzir.

### P4: Limite bloqueante não deve barrar rotas gratuitas ou locais
- **Tipo:** melhoria. **Fonte:** issue [#52071](https://github.com/BerriAI/litellm/issues/52071) (2026-11-16, 3 comentários): chave acima do teto de gasto não consegue usar o modelo local de custo zero.
- **Thinker hoje:** `notifications/services/limit-check.service.ts:36-80` avalia as regras de bloqueio por harness antes de escolher a rota (`routing/proxy/proxy.service.ts:1369`), então uma regra de custo estourada bloqueia também modelos gratuitos e locais (custo conhecido `0`, `common/utils/cost-calculator.ts:43`).
- **Mudança:** para regras com métrica de custo, não bloquear quando a rota resolvida tem custo conhecido zero (ou oferecer um interruptor na regra: "permitir rotas gratuitas"); idealmente o fallback pula para a rota gratuita em vez de recusar.
- **Valor:** médio (casa com ADR 0016, gratuitos do OpenCode, e com modelos locais). **Esforço:** P. **Impacto:** ordem de avaliação no proxy (limite antes da resolução hoje); pequeno risco de contornar limite de tokens, que continua valendo. **Recomendação:** considerar.

### P5: Tokens por segundo e latência por modelo/conexão
- **Tipo:** recurso. **Fonte:** issue [#43203](https://github.com/BerriAI/litellm/issues/43203) (2026-09-25, 3 reações): gráfico de tokens por segundo ao longo do tempo por modelo e provedor.
- **Thinker hoje:** o recorder grava duração e tempo até o primeiro token (`live-session/`, `proxy-message-recorder.ts`), mas não achei visão de tokens/s por modelo e conexão em `analytics/` nem no frontend. É o tipo de dado que ajuda a decidir a ordem das cadeias.
- **Mudança:** série e ranking de tokens/s e TTFT por modelo e conexão em `analytics/` e numa aba existente do console.
- **Valor:** médio. **Esforço:** P (dados já gravados; falta agregação e gráfico). **Impacto:** só leitura; sem ADR. **Recomendação:** considerar.

### P6: Retry na mesma rota respeitando `Retry-After`, com backoff e jitter
- **Tipo:** funcionalidade (PR aberto). **Fonte:** PR [#46730](https://github.com/BerriAI/litellm/pull/46730) (2026-10-15, 78 comentários, aberto, mudança incompatível): espera o `Retry-After` do provedor (até 60 s), backoff exponencial com jitter, e para de repetir 4xx exceto 408/409/429. Reforça o item 4 de [`recursos.md`](recursos.md).
- **Thinker hoje:** usa o `Retry-After` só para definir cooldown da rota (`proxy-fallback.service.ts:202-210`) e vai para a próxima rota; não há retry na mesma rota com espera.
- **Valor:** médio (provedores de assinatura com limite curto se beneficiam mais de esperar 2 s do que de trocar de modelo, e trocar de modelo perde cache de prompt). **Esforço:** P. **Impacto:** hot path e latência; limite de espera pequeno e configurável. **Recomendação:** considerar, atrelado ao item 4.

### P7: Métricas por tentativa de rota
- **Tipo:** recurso. **Fontes:** issue [#53040](https://github.com/BerriAI/litellm/issues/53040) (2026-11-20, 7 comentários: contador de tentativas com `phase` primária/fallback, `attempt_kind` e `result`); discussão [#56221](https://github.com/BerriAI/litellm/discussions/56221) (2026-12-04: um fallback bem-sucedido parece um 200 normal; cabeçalhos dizem qual modelo respondeu). Liga ao item 5 de [`recursos.md`](recursos.md).
- **Thinker hoje:** já devolve `X-Thinker-Fallback-From` e `X-Thinker-Fallback-Index` (`proxy-response-handler.ts:144-145`) e tem análise de tentativas (`analytics/controllers/attempt-analytics.controller.ts`). Não há `/metrics` (item 5).
- **Mudança:** quando o `/metrics` existir, incluir o contador por tentativa (fase, tipo, resultado, conexão). Sem o `/metrics`, nada a fazer além do que já existe.
- **Valor:** médio; **Esforço:** P dado o item 5. **Impacto:** nenhum no hot path além de contadores. **Recomendação:** considerar junto do item 5; não separado.

### P8: Cache de resposta, política por modelo e economia estimada
- **Tipo:** recurso. **Fontes:** issues [#52061](https://github.com/BerriAI/litellm/issues/52061) (2026-11-16, 9 reações; ligar/desligar e TTL por modelo, admin pode impedir o cliente de reativar), [#52905](https://github.com/BerriAI/litellm/issues/52905) (2026-11-19, 7 reações; "custo de provedor evitado" por acertos de cache), [#49209](https://github.com/BerriAI/litellm/issues/49209) (cache semântico que embute só a última mensagem do usuário). Reforça o item 14 de [`recursos.md`](recursos.md); o Thinker não tem cache de resposta.
- **Valor:** médio. **Esforço:** M. **Impacto:** dados sensíveis em cache (respostas de agentes de código) e tabela nova; o desenho certo é política por modelo virtual desde o começo, desligada por padrão, e métrica de economia calculada com o preço do modelo (`model-prices/`).
- **Recomendação:** considerar; o sinal confirma que política por modelo é o recorte útil. Cache semântico continua fora (item 32).

### P9: Alertas de limite em percentuais e resumo de orçamento
- **Tipo:** melhoria. **Fontes:** issue [#44358](https://github.com/BerriAI/litellm/issues/44358) (2026-10-03, 8 reações: percentuais comuns de aviso de orçamento e filtro por apelido de chave); discussão [#56730](https://github.com/BerriAI/litellm/discussions/56730) (2026-12-06: orçamento único e alerta antes do estouro para Claude Code, Codex e Cursor). Liga à N5 de [`recursos.md`](recursos.md).
- **Thinker hoje:** regras com limiar absoluto e período, alerta e bloqueio (`notifications/services/notification-cron.service.ts`, `limit-check.service.ts`), entregues por gatilhos. Não achei limiares em percentual do limite (por exemplo 50/80/100%).
- **Valor:** médio. **Esforço:** P. **Impacto:** `notifications/` e UI de regras; sem migração pesada. **Recomendação:** considerar.

### P10: Orçamento por modelo com fallback preventivo
- **Tipo:** funcionalidade. **Fontes:** PRs [#43887](https://github.com/BerriAI/litellm/pull/43887) (mesclado 2026-10-10, orçamento por modelo e por membro com fallback quando estoura), [#51439](https://github.com/BerriAI/litellm/pull/51439) (mesclado 2026-11-12, `fallback_on_saturation` percorre os fallbacks antes de o modelo saturar), issue [#50877](https://github.com/BerriAI/litellm/issues/50877) (2026-11-10, orçamento por modelo com reinício próprio). Reforça o item 13 de [`recursos.md`](recursos.md).
- **Thinker hoje:** regras por harness (tokens ou custo), sem recorte por modelo ou conexão e sem desvio automático para a rota seguinte quando o orçamento de uma rota acaba.
- **Mudança:** regra com escopo opcional de modelo/conexão; rota que estourou sai da cadeia (como o cooldown), em vez de bloquear o harness.
- **Valor:** médio (assinaturas com cota diária e API paga na mesma cadeia). **Esforço:** M. **Impacto:** `notifications/`, `routing/proxy/proxy-fallback.service.ts`, consulta de consumo por modelo; relaciona-se com a consulta de cota do ADR 0017. **Recomendação:** considerar.

### P11: Roteador automático, classificador por LLM, ciência de cache e escalada por travamento
- **Tipo:** recurso. **Fonte:** discussão [#32168](https://github.com/BerriAI/litellm/discussions/32168) (aberta 2026-07-05, 9 votos, 33 comentários, a mais ativa). A equipe lista três direções: classificar com um modelo barato, rotear ciente de cache de prompt (não trocar de modelo se o cache está quente) e escalar para um modelo maior quando o modelo mais fraco "trava" no meio da tarefa. Também apresenta "fusion models" (painel de modelos mais um condutor). Liga ao item 26 e à N3 de [`recursos.md`](recursos.md).
- **Thinker hoje:** `scoring/` heurístico por complexidade, afinidade de sessão e momentum; não há escalada no meio da tarefa nem classificador por LLM. A ideia de **não trocar de modelo quando o cache de prompt está quente** é barata e conversa com o momentum existente.
- **Valor:** médio; **Esforço:** G no conjunto, mas a ciência de cache sozinha é P/M. **Impacto:** `scoring/`, `routing/resolve/`. **Recomendação:** considerar fatiar: primeiro a ciência de cache, depois escalada por travamento (detectar repetição de chamadas de ferramenta sem progresso).

### P12: Relay de assinatura Google (Antigravity) e outros logins de assinatura
- **Tipo:** funcionalidade. **Fontes:** PR [#56092](https://github.com/BerriAI/litellm/pull/56092) (mesclado 2026-12-03, relay do tráfego de assinatura Google com dupla autenticação); issues [#43925](https://github.com/BerriAI/litellm/issues/43925) (2026-09-30, login de assinatura ChatGPT), [#54409](https://github.com/BerriAI/litellm/issues/54409) (2026-11-25, Copilot só-Responses falha na ponte de chat com credencial de GitHub App), [#49829](https://github.com/BerriAI/litellm/issues/49829) (publicar provedor `opencode_go`).
- **Thinker hoje:** não achei Antigravity no código (`grep` vazio); ChatGPT, Copilot (`routing/proxy/copilot-token.service.ts`) e OpenCode já existem.
- **Valor:** médio, só se o mantenedor usa essa assinatura. **Esforço:** M. **Impacto:** novo provedor de assinatura (OAuth, termos de uso, risco de bloqueio de conta); depende do dossiê do pesquisador `sub-*` correspondente, que deve ser criado antes de qualquer código. **Recomendação:** considerar; decidir se há interesse antes de pesquisar.

### P13: Falhas de autenticação não devem gravar linhas ilimitadas
- **Tipo:** bug. **Fonte:** issue [#42689](https://github.com/BerriAI/litellm/issues/42689) (2026-09-23, 7 comentários): um scanner com 91 mil bearers inválidos gerou 91 mil linhas em três tabelas de gasto.
- **Thinker hoje:** não verifiquei o caminho de 401. As chaves ficam em `auth/` e o guard do proxy em `routing/proxy/proxy.controller.ts`; conferir se uma chave `thk_` desconhecida grava alguma coisa (log de requisição, alerta de auth em `auth/auth-alerts.ts`) e se o limitador por IP (`proxy-rate-limiter.ts`) cobre o caso.
- **Valor:** baixo (instância pessoal, mas pública em `api.tmsoft.com.br`). **Esforço:** P (verificação). **Recomendação:** considerar a verificação; implementar só se achar gravação por tentativa.

### P14: Imagem Docker assinada e política de dependências
- **Tipo:** recurso. **Fontes:** issue [#47826](https://github.com/BerriAI/litellm/issues/47826) (2026-10-21, 32 reações, 34 comentários: versão comprometida na PyPI com roubo de credenciais; imagens `latest` retiradas), [#52837](https://github.com/BerriAI/litellm/issues/52837) (2026-11-19, assinatura de imagem sem chave) e discussão [#48242](https://github.com/BerriAI/litellm/discussions/48242). É o item de maior reação do período e mostra que a confiança na cadeia de suprimentos virou critério para quem hospeda gateways.
- **Thinker hoje:** `scripts/ship.sh` publica `tmsoftbrasil/thinker:latest` do Docker local, sem assinatura ou atestado; lockfile npm presente. Sem ADR sobre isso.
- **Mudança:** assinar a imagem (cosign) e publicar SBOM no passo de publicação; fixar digests.
- **Valor:** baixo para uso pessoal, médio se outras pessoas passarem a usar a imagem. **Esforço:** P. **Impacto:** `scripts/ship.sh`, devops; o modo "sem chave" do cosign chama serviços externos (Sigstore) só em tempo de publicação, não do produto, sem conflito com ADR 0003, mas confirmar. **Recomendação:** considerar (adiar até haver outros usuários).

### P15: Exportação de uso com metadados (CSV/FOCUS)
- **Tipo:** recurso. **Fontes:** PR [#49360](https://github.com/BerriAI/litellm/pull/49360) (mesclado 2026-10-31, 43 comentários: objetos de metadados de chave e usuário nas linhas da exportação diária). Reforça o item 8 e a N7 de [`recursos.md`](recursos.md); não achei exportação CSV no Thinker.
- **Valor:** médio (prestação de contas por harness e conexão). **Esforço:** P. **Impacto:** só leitura em `analytics/`, sem migração. **Recomendação:** implementar junto do item 8.

## Catálogo da última rodada

### recurso
- [#52061](https://github.com/BerriAI/litellm/issues/52061) (2026-11-16, 9 reações) cache de resposta por endpoint de modelo: P8.
- [#52905](https://github.com/BerriAI/litellm/issues/52905) (2026-11-19, 7 reações) economia estimada do cache de resposta: P8.
- [#49209](https://github.com/BerriAI/litellm/issues/49209) (2026-10-30, 2) cache semântico só com a última mensagem: P8 (cache semântico segue em recursos 32).
- [#44358](https://github.com/BerriAI/litellm/issues/44358) (2026-10-03, 8) percentuais de alerta de orçamento: P9.
- [#43203](https://github.com/BerriAI/litellm/issues/43203) (2026-09-25, 3) tokens por segundo por modelo: P5.
- [#53040](https://github.com/BerriAI/litellm/issues/53040) (2026-11-20, 7 comentários) métricas Prometheus por tentativa: P7.
- [#40888](https://github.com/BerriAI/litellm/issues/40888) (2026-09-12, 8 reações) API GPT-Live (realtime) no proxy: sem proposta: Realtime é o item 34 (baixo, G).
- [#45009](https://github.com/BerriAI/litellm/issues/45009) e [#49127](https://github.com/BerriAI/litellm/issues/49127) (2026-10, 6 e 2 reações) "OpenAI Decisions API": sem proposta: o Thinker já tem `routing/decisions/` com conceito próprio; não é o mesmo formato, mas não há demanda local.
- [#47270](https://github.com/BerriAI/litellm/issues/47270) (2026-10-18, 3) prefixo de chave virtual configurável: sem proposta: o Thinker fixa `thk_` por decisão de marca (CLAUDE.md).
- [#43670](https://github.com/BerriAI/litellm/issues/43670) (2026-09-29, 3) flag `--providers`: sem proposta: o Thinker só registra provedores configurados.
- [#51074](https://github.com/BerriAI/litellm/issues/51074) (2026-11-11, 2) modelos parceiros Vertex via Responses: sem proposta: específico de Vertex (pesquisador `api-*` de Vertex).
- [#25762](https://github.com/BerriAI/litellm/issues/25762) (2026-04-15, 56 reações; atualizado no período) SSO ilimitado: sem proposta: é restrição de licença do LiteLLM; o Thinker não limita SSO.
- Discussão [#32172](https://github.com/BerriAI/litellm/discussions/32172) (8 votos, 20 comentários) otimização de custo: corpo genérico, sem pedido concreto lido: sem proposta.
- Discussão [#53818](https://github.com/BerriAI/litellm/discussions/53818) (2026-11-23, 6 votos) rastreio de usuário final virou "legado" e a alternativa limita a 125 usuários sem licença: sem proposta: reforça que o item 31 (gasto por `user`) é um recurso que os usuários valorizam; o Thinker já grava `user_id` (`proxy.controller.ts:855`), falta agregação.

### melhoria
- [#52071](https://github.com/BerriAI/litellm/issues/52071) (2026-11-16, 3 comentários) modelos gratuitos bloqueados por teto de gasto: P4.
- PR [#46730](https://github.com/BerriAI/litellm/pull/46730) (aberto, 78 comentários) Retry-After, backoff e jitter: P6.
- [#44869](https://github.com/BerriAI/litellm/issues/44869) (2026-10-06, 8 comentários) roteador por complexidade substitui `max_tokens` menor do chamador pelo teto da camada: sem proposta: verificar no `scoring/` se algum caminho sobrescreve `max_tokens` do cliente (pista simples, sem evidência).
- [#31831](https://github.com/BerriAI/litellm/issues/31831) (aberto) fuso horário configurável dos relatórios: sem proposta: baixa demanda (4 reações).
- [#28168](https://github.com/BerriAI/litellm/issues/28168) (4 reações) exportar o estado gerido pela UI para arquivo declarativo: sem proposta: já é o item 19 de `recursos.md`.
- [#50714](https://github.com/BerriAI/litellm/issues/50714) (2026-11-09, 3) ocultar a aba de atualizações: sem proposta: específico do produto deles.

### funcionalidade
- PR [#43887](https://github.com/BerriAI/litellm/pull/43887) (mesclado) orçamento por modelo e membro com fallback: P10.
- PR [#51439](https://github.com/BerriAI/litellm/pull/51439) (mesclado) `fallback_on_saturation`: P10.
- PR [#49360](https://github.com/BerriAI/litellm/pull/49360) (mesclado) exportação de uso com metadados: P15.
- PR [#56092](https://github.com/BerriAI/litellm/pull/56092) (mesclado) relay Antigravity: P12.
- PR [#55376](https://github.com/BerriAI/litellm/pull/55376) (mesclado 2026-12-01, 71 comentários) `scheduled_pricing`, preços por data: sem proposta: o Thinker já resolve preço por horário (`common/utils/cost-calculator.ts:47`); troca de preço por data de vigência é refinamento.
- PR [#49856](https://github.com/BerriAI/litellm/pull/49856) (mesclado) livro-razão opcional de gasto: sem proposta: tratado em [`armazenamento-requisicoes.md`](armazenamento-requisicoes.md).
- PR [#43043](https://github.com/BerriAI/litellm/pull/43043) (mesclado) divisão de PTU do Azure entre equipes: sem proposta: enterprise/multiequipe.
- PR [#43904](https://github.com/BerriAI/litellm/pull/43904) (mesclado) limitar modelos que um usuário final pode chamar: sem proposta: o Thinker não modela usuário final.
- PR [#55450](https://github.com/BerriAI/litellm/pull/55450) (mesclado) falhas cobradas contam para limites de tokens do roteador: sem proposta: o Thinker não tem limite de tokens por roteador.
- PR [#41691](https://github.com/BerriAI/litellm/pull/41691) (fechado, 163 comentários) gravar corpo de cada linha de batch em S3/GCS: sem proposta: Batches é o item 34.
- PR [#53469](https://github.com/BerriAI/litellm/pull/53469) (aberto) Gemini 4+ via Interactions API: pista para `api-*` do Gemini.
- PR [#51866](https://github.com/BerriAI/litellm/pull/51866) (aberto, 137 comentários) encaminhar `anthropic-user-profile-id` mapeado de chave ou equipe: sem proposta: identidade por usuário final de Anthropic, sem equivalente.
- PR [#57047](https://github.com/BerriAI/litellm/pull/57047) (aberto) WebSocket realtime do Soniox: sem proposta: Realtime (item 34).

### bug
- [#44979](https://github.com/BerriAI/litellm/issues/44979), [#49359](https://github.com/BerriAI/litellm/issues/49359) `is_error` perdido: P1.
- [#41529](https://github.com/BerriAI/litellm/issues/41529) (2026-09-17, 3) teto silencioso de 4096: P2.
- [#44027](https://github.com/BerriAI/litellm/issues/44027) (2026-10-01) erro em banda registrado como sucesso: P3.
- [#42689](https://github.com/BerriAI/litellm/issues/42689) (2026-09-23, 7 comentários, 2 reações) linhas por bearer inválido: P13.
- [#43165](https://github.com/BerriAI/litellm/issues/43165) (2026-09-25, 15 comentários) fallback por timeout devolve corpo `null` com 200 em não-streaming: sem proposta: verificar `proxy-fallback.service.ts` (tentativas não-stream após timeout); sem evidência de que o Thinker tenha o defeito.
- [#44154](https://github.com/BerriAI/litellm/issues/44154) (2026-10-02, 8) health check atribuído a todos os deployments com o mesmo modelo: sem proposta: o Thinker não tem health check ativo por rota; ao implementar (recursos 11), chavear por conexão, não por nome de modelo.
- [#47062](https://github.com/BerriAI/litellm/issues/47062) (2026-10-17, 6 reações) contador de gasto frio dobrado: sem proposta: o Thinker soma o consumo no banco a cada requisição (`limit-check.service.ts:36-60`), sem contador em Redis.
- [#49179](https://github.com/BerriAI/litellm/issues/49179) (2026-10-30) `/key/update` durante requisição em voo perde o custo: sem proposta: mesma razão (custo sai das linhas gravadas).
- [#47340](https://github.com/BerriAI/litellm/issues/47340) (2026-10-19) `tpm_limit` não rola com cache em memória: sem proposta: sem TPM no Thinker.
- [#42161](https://github.com/BerriAI/litellm/issues/42161) e [#47675](https://github.com/BerriAI/litellm/issues/47675) (2026-09/10, 9 e 10 comentários) custo zero quando o slug do modelo da resposta não está no mapa de preços: sem proposta: o Thinker distingue custo desconhecido (`null`) de gratuito (`0`) (`cost-calculator.ts:43`, `:185`), que é a correção aplicada lá.
- [#43157](https://github.com/BerriAI/litellm/issues/43157) (2026-09-25, 8) saneamento de schema para Anthropic perde `anyOf`/`$ref` na raiz: sem proposta: `closeAnthropicObjectSchemas` (`anthropic-adapter.ts:400-436`) preserva as palavras-chave de lista e só adiciona `additionalProperties`; não cobre `$ref` externo, mas não achei defeito igual.
- [#55461](https://github.com/BerriAI/litellm/issues/55461) (2026-12-01, 5 reações) Bedrock Converse descarta `null` em schemas de ferramenta; [#42725](https://github.com/BerriAI/litellm/issues/42725) (3) Bedrock descarta ferramentas e rejeita `temperature`: sem proposta: Bedrock não é conector nativo do Thinker; pista abaixo.
- [#47924](https://github.com/BerriAI/litellm/issues/47924) (2026-10-22, 7) `reasoning_effort="none"` omite o `thinking` em vez de desativá-lo em modelos Claude com raciocínio ligado por padrão: sem proposta: verificar `anthropic-adapter.ts` (não achei tratamento de `none` para `thinking`; `anthropic-messages-adapter.ts:419` converte `thinking: disabled` em `none` no sentido inverso).
- [#42172](https://github.com/BerriAI/litellm/issues/42172) (2026-09-20, 8) `anthropic/<modelo>` com `api_base` de terceiros recebe o token OAuth de assinatura do cliente: sem proposta: o Thinker usa credenciais cadastradas por conexão; `passthrough.ts` não repassa `Authorization` do cliente (busca textual vazia).
- [#45348](https://github.com/BerriAI/litellm/issues/45348) e [#49046](https://github.com/BerriAI/litellm/issues/49046) (2026-10) provedor `chatgpt/` perde argumentos de chamadas paralelas e raciocínio cifrado em `/v1/messages`: sem proposta: o Thinker indexa por `output_index` (`chatgpt-adapter.ts:259-267`); pista para `sub-chatgpt`.
- [#42005](https://github.com/BerriAI/litellm/issues/42005) (2026-09-19, 7) ponte Responses para Chat perde chamadas nativas em replay multi-turno e vaza raciocínio: sem proposta: pista para `sub-chatgpt`.
- [#45033](https://github.com/BerriAI/litellm/issues/45033) (2026-10-07) chamadas Azure Responses ignoram o roteador e vão ao `api.openai.com`: sem proposta: o Thinker não usa SDK intermediário.

## Pistas para outros agentes

- **`sub-chatgpt` (assinatura ChatGPT/Codex):** [#45348](https://github.com/BerriAI/litellm/issues/45348) (argumentos de ferramentas paralelas perdidos em streaming), [#49046](https://github.com/BerriAI/litellm/issues/49046) (raciocínio cifrado não reaplicado entre chamadas), [#42005](https://github.com/BerriAI/litellm/issues/42005) (replay multi-turno). Conferir `routing/proxy/chatgpt-adapter.ts` e `chatgpt-response-qualifier.ts`.
- **`sub-copilot`:** [#54409](https://github.com/BerriAI/litellm/issues/54409): modelos só-Responses falham em `/v1/chat/completions` com credencial de GitHub App.
- **`api-anthropic`:** [#47924](https://github.com/BerriAI/litellm/issues/47924) (`reasoning_effort none` vs `thinking`), [#41529](https://github.com/BerriAI/litellm/issues/41529) (`max_tokens` padrão), [#44979](https://github.com/BerriAI/litellm/issues/44979) (`is_error`).
- **`api-bedrock` ou equivalente, se existir:** [#55461](https://github.com/BerriAI/litellm/issues/55461), [#42725](https://github.com/BerriAI/litellm/issues/42725), [#41792](https://github.com/BerriAI/litellm/issues/41792) (raciocínio cifrado rejeitado após troca intencional de modelo; relevante a qualquer troca de modelo no meio de uma sessão, como o fallback do Thinker, que já tem `thinking-block-cache`).
- **`api-gemini`/Vertex:** [#53469](https://github.com/BerriAI/litellm/pull/53469) (Gemini 4+ passa a exigir a Interactions API no LiteLLM), [#50434](https://github.com/BerriAI/litellm/issues/50434) (503 intermitentes), [#55999](https://github.com/BerriAI/litellm/issues/55999) (mapa de custo de DeepSeek no Vertex com `max_output_tokens` igual à janela inteira).

## Histórico

- 2026-12-09: primeira rodada, corte 90 dias. Discussions 50 lidas; PRs ~90 vistos; issues ~110 vistos. Propostas criadas: P1 a P15 (todas `pendente`). Não consegui ler tudo (volume de ~2 mil issues e ~14 mil PRs); a seleção foi por demanda e relevância.
