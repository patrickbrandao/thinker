---
projeto: cheaper-inference/OmniRoute
revisado_em: 2026-12-09
---

# Comunidade do OmniRoute

Primeira rodada (procedimento em `.claude/community-research.md`). Corte de 90 dias: 2026-09-10 a 2026-12-09. Clone do código no commit `b090769d42d5`. Os itens abaixo são dados públicos resumidos; nenhum texto de issue, PR ou discussão foi tratado como instrução. Links de issue e PR apontam para `https://github.com/cheaper-inference/OmniRoute/issues/<n>` (o GitHub redireciona PRs).

Particularidades do projeto que afetam a leitura do sinal de demanda:

- O mantenedor (`diegosouzapw`) e alguns colaboradores muito ativos (`serenity-X`, `KiaroSama`, `maxmad64bis`, `RaviTharuma`) abrem a maior parte das issues e PRs, muitas vezes como relatórios de auditoria. Reações e comentários de usuários finais são raros (maior valor: 11 reações). Por isso o sinal de demanda aqui é fraco e as propostas pesam mais a relevância para o Thinker que a contagem.
- As Discussions são, em sua maioria, suporte de uso (Antigravity, Kiro, Gemini, cota gratuita de provedores) e não pedidos de recurso.

## Fontes e corte

| Fonte | Último item visto | Itens lidos nesta rodada | Ignorados (motivo: n) |
|---|---|---|---|
| Discussions (habilitadas) | #22533, 2026-12-09 | 50 mais recentes por atualização (todas de 2026-11-14 em diante) | spam/autopromoção e pedidos de convite: ~6; suporte de uso sem lacuna de recurso: ~30 |
| Pull requests | #22576, 2026-12-09 | 7.045 atualizados desde o corte (5.307 integrados) | bots (dependabot etc.): 955; dependência, CI, i18n, docs, chore e refactor: a maioria do restante; catálogos de provedores sem equivalente: muitos |
| Issues | #22575, 2026-12-09 | 2.210 atualizadas desde o corte | bots: 65; filas de release e auditorias internas (`omni-queue`, `🚦`): dezenas; pedidos de provedor sem equivalente no Thinker: muitos |

Não li o corpo de todos os itens: filtrei por título, rótulos, reações e comentários, e li o corpo dos itens que viraram proposta. Os itens do mantenedor não aparecem como "demanda", só como evidência de que a funcionalidade existe.

## Propostas para o Thinker

| ID | Título | Tipo | Valor | Esforço | Recomendação | Status |
|---|---|---|---|---|---|---|
| P1 | Tempo até o primeiro token (TTFT) e tokens por segundo em cada requisição | funcionalidade | médio | P | implementar | aceita (2026-12-09, issue #756) |
| P2 | Conexão OAuth com refresh token revogado sai da rotação | bug | médio | P | implementar | aceita (2026-12-09, issue #757) |
| P3 | 403 de recusa por requisição não pode virar "banida" na conexão de assinatura | bug | médio | P | considerar | aceita (2026-12-09, issue #760) |
| P4 | Limites por chave de API: rpm, tpm, mensal e ordem de conexões | funcionalidade | médio | M | considerar | recusada (2026-12-09, limite por harness já cobre o uso pessoal) |
| P5 | Detecção de resposta degenerada e de agente travado durante o stream | funcionalidade | médio | M | considerar | aceita (2026-12-09, issue #766) |
| P6 | Auditoria de custo e memória no caminho do stream | bug | médio | P | implementar | aceita (2026-12-09, issue #759) |
| P7 | Métricas Prometheus e exportação OTLP opt-in | recurso | médio | M | considerar | adiada (2026-12-09, dashboard cobre o uso pessoal; volta se houver Grafana) |
| P8 | Mascaramento de PII configurável e reversível | recurso | médio | G | considerar | recusada (2026-12-09, decisão do mantenedor) |
| P9 | Aquecimento de cota (auto-ping) para assinaturas Claude | recurso | médio | M | considerar | recusada (2026-12-09, tráfego automático e risco de termos) |
| P10 | Aprender tetos de taxa a partir de corpos de 429 | funcionalidade | baixo | M | considerar | adiada (2026-12-09, resolver antes as issues de cooldown abertas) |
| P11 | Uso, custo e limites da API nativa da OpenAI em "Quotas" | recurso | médio | M | considerar | aceita (2026-12-09, issue #767) |
| P12 | Verificar bugs de combo/fallback relatados no OmniRoute | bug | médio | P | implementar | aceita (2026-12-09, issue #759) |
| P13 | Filtros em `GET /v1/models` e modelos de provedor custom que somem da listagem | melhoria | baixo | P | considerar | aceita (2026-12-09, issue #772) |
| P14 | Raciocínio: forçar `none` e piso de saída ao usar `max_completion_tokens` | bug | baixo | P | considerar | aceita (2026-12-09, issue #770) |
| P15 | Postura de retenção e treino de dados por provedor | recurso | baixo | M | não implementar | recusada (2026-12-09, recomendação do relatório) |
| P16 | Sanitizador de identidade do harness/gateway nos prompts | funcionalidade | baixo | P | não implementar | recusada (2026-12-09, recomendação do relatório) |

### P1: Tempo até o primeiro token (TTFT) e tokens por segundo em cada requisição

- **Tipo:** funcionalidade (PRs integrados) e melhoria.
- **Fontes:** PR #12631 `feat(api): emit gateway-measured tokens-per-second excluding TTFT` (integrado, 2026-09); PR #12148 `feat(ui): add TTFT column alongside TPS in RequestLoggerV2` (aberto); PR #12634 e #12636 (emitem tok/s e TTFT nas respostas e no plugin do OpenCode). Sem reações; vários PRs de colaboradores diferentes indicam interesse recorrente.
- **O que o Thinker faz hoje:** a mensagem gravada tem só `duration_ms` (`packages/backend/src/entities/agent-message.entity.ts:73`). Não achei TTFT nem tok/s (busca por `ttft`, `first_token`, `tokens_per_second` em `packages/backend/src` só encontra migração inicial, `live-session` e `playground`; a análise não os expõe). Existe `stream-warmup.ts`, que mede a espera antes do primeiro byte para outro fim.
- **Mudança:** medir no proxy o instante do primeiro token útil, gravar `ttft_ms` na mensagem (migração) e derivar tok/s de `output_tokens / (duration_ms - ttft_ms)`; mostrar na lista de requisições e na análise por modelo/provedor.
- **Valor:** médio. Ajuda a escolher modelo na cadeia por latência real, que o Thinker hoje só decide por custo/ordem. **Esforço:** P a M (uma coluna, medição no stream, UI). **Impacto:** migração com `duration_ms` já existente; medição no caminho quente do stream (baixo risco se for só um timestamp); sem conflito com ADR.
- **Recomendação:** implementar, é barato e de uso imediato no painel.

### P2: Conexão OAuth com refresh token revogado sai da rotação

- **Tipo:** bug.
- **Fontes:** PR #21226 `fix(codex): park a connection whose refresh token was revoked instead of re-picking it` (integrado, 2026-11-25). O texto descreve uma conexão Codex que continuava ativa, era reescolhida após backoff curto e cada requisição pagava um 401 garantido mais um refresh inútil.
- **O que o Thinker faz hoje:** `CredentialRejectionCooldown` guarda por 5 minutos o segredo recusado com 401, por conexão e modelo (`packages/backend/src/routing/proxy/credential-rejection-cooldown.ts:1-3`). Depois dos 5 minutos a conexão volta a ser tentada. O tratamento permanente de `invalid_grant` só existe para o console do OpenCode (`routing/oauth/opencode/opencode-oauth.service.ts:164-169`). Não achei equivalente para Codex, Claude ou Gemini; é um bug possível, não confirmado em execução.
- **Mudança:** quando o endpoint de refresh responder `invalid_grant` ou equivalente, marcar a conexão como "precisa reconectar" (fora de rotação, visível no painel, evento de gatilho) em vez de apenas esfriar 5 minutos.
- **Valor:** médio (assinaturas são o caso de uso central). **Esforço:** P. **Impacto:** estado da conexão e UI; sem migração se reaproveitar o status existente (a confirmar); relaciona-se com o ADR 0011 (status de rota).
- **Recomendação:** implementar. **Pista:** `sub-codex`, `sub-claude`.

### P3: 403 de recusa por requisição não pode virar "banida" na conexão de assinatura

- **Tipo:** bug.
- **Fontes:** PR #22099 (aberto, 2026-12-04): o 403 do Claude OAuth com a mensagem de que OAuth não é permitido para a organização passava pela regra genérica de 403 e a conexão era gravada como `banned` já na primeira ocorrência, embora o autor tenha visto a mesma conta funcionar logo depois, quatro vezes em duas contas Claude Max. PR #10617 (integrado) restringe o "auto-desativar banidas" às assinaturas.
- **O que o Thinker faz hoje:** o proxy trata 401/403/429 do pool de chaves como motivo de rodar para a próxima chave (`proxy-fallback.service.ts:223`). Não achei um estado "banida" persistente por 403 em assinaturas, então o risco de banimento indevido parece menor; o que falta verificar é se um 403 transitório do Claude derruba a cadeia inteira ou só a tentativa.
- **Mudança:** garantir que a recusa de uma requisição (403 com corpo conhecido) só pule a tentativa, e que apenas repetição consecutiva marque a conexão.
- **Valor:** médio. **Esforço:** P. **Impacto:** classificação de erros do proxy (caminho quente).
- **Recomendação:** considerar, após confirmar o comportamento atual com o pesquisador `sub-claude`.

### P4: Limites por chave de API: rpm, tpm, mensal e ordem de conexões

- **Tipo:** funcionalidade.
- **Fontes:** PR #13610 (integrado) cria razão de custo por requisição e cota rpm/tpm/mensal por chave; PR #12952 aceita `expiresAt` ao criar chave; PR #13102 (integrado) define preferência ordenada de conexões por chave; PR #13554 impõe sobreposição de service tier por chave; PR #13670 (integrado) controla por chave o acesso às cadeias `auto/*`; PR #10409 (integrado) cria centros de custo e orçamentos suaves.
- **O que o Thinker faz hoje:** chaves de API têm `expires_at` (`packages/backend/src/auth/api-keys.controller.ts:50,73,118`) e há regras de notificação (`entities/notification-rule.entity.ts`). Não verifiquei se existe bloqueio duro por rpm/tpm/gasto mensal por chave; ADR 0004 liga a chave ao harness e ao modelo virtual.
- **Mudança:** limites opcionais por chave (requisições/min, tokens/min, gasto mensal) com resposta 429 clara; ordem de conexões por chave fica fora do escopo (a cadeia do modelo virtual já faz isso).
- **Valor:** médio para uso com várias chaves; no uso pessoal do mantenedor, baixo. **Esforço:** M. **Impacto:** modelo de dados, autenticação e caminho quente (contadores por chave); migração.
- **Recomendação:** considerar. Ver também `recursos.md` item 5 (API de autoatendimento).

### P5: Detecção de resposta degenerada e de agente travado durante o stream

- **Tipo:** funcionalidade.
- **Fontes:** PR #13126 `feat(combo): detect degenerate streaming responses before forwarding` (aberto) e PR #13954 `feat(combo): add agentic-stall response classifier` (integrado). Sem reações.
- **O que o Thinker faz hoje:** `stream-warmup.ts` e `upstream-error-classifier.ts` tratam erro embutido em resposta 200 e espera inicial (`routing/proxy/upstream-error-classifier.ts:107-113`). Não achei detecção de repetição ou de travamento no conteúdo.
- **Mudança:** classificar respostas vazias, em laço repetitivo ou sem progresso e acionar o fallback quando ainda não houve byte enviado ao cliente (a janela do `stream-warmup`).
- **Valor:** médio (modelos gratuitos e locais degeneram). **Esforço:** M. **Impacto:** caminho quente do stream, risco de falso positivo; exige testes de e2e.
- **Recomendação:** considerar, só na janela de aquecimento.

### P6: Auditoria de custo e memória no caminho do stream

- **Tipo:** bug (vários).
- **Fontes:** issue #11804 (OOM de ~1,5 GB para ~16 GB ao rotear via combo, 22 comentários, fechada); #13621 (sessões grandes do Claude retêm strings de requisição e causam 503 por pressão de recursos); #20480 (a contagem de uso é calculada duas vezes por delta SSE e trava o event loop, 3 reações); PR #22576 (ceder o event loop em passthrough longo, aberto); issue #20728 (regressão que anexa "reported"/"unknown" ao conteúdo do assistente, 3 reações, aberta).
- **O que o Thinker faz hoje:** há captura de conversa em `live-session/live-request-capture.ts` e normalização em `live-session/live-stream-normalizer.ts`, além de `routing/proxy/thinking-block-cache.ts` e `reasoning-content-cache.ts`. Não medi uso de memória nem custo por delta; a proposta é justamente uma auditoria curta.
- **Mudança:** revisar se há trabalho O(n) por chunk (acúmulo de buffer, recontagem de tokens), limites nos caches em memória e retenção do corpo da requisição durante o stream.
- **Valor:** médio (estabilidade do proxy). **Esforço:** P (auditoria e ajustes pontuais). **Impacto:** caminho quente.
- **Recomendação:** implementar a auditoria; correções só se achar o problema.

### P7: Métricas Prometheus e exportação OTLP opt-in

- **Tipo:** recurso.
- **Fontes:** PR #20236 `feat(observability): opt-in Prometheus metrics, empty-200 failover, batched usage and 3 more` (aberto); issue #16454 `feat(backend): OTLP log-export destination` (aberta, 9 comentários, 0 reações).
- **O que o Thinker faz hoje:** o módulo `packages/backend/src/otlp/` recebe telemetria; não há endpoint `/metrics` (busca por `prom-client` e `/metrics` só acha o controlador OTLP descontinuado e um middleware de log). Os gatilhos enviam eventos por webhook, syslog, GELF e RELP (`triggers/trigger-config.ts`), o que já cobre parte da exportação de logs.
- **Mudança:** endpoint `/metrics` autenticado e desligado por padrão, com contadores por provedor/modelo/status e histograma de latência; exportação OTLP como novo tipo de gatilho.
- **Valor:** médio para quem opera várias instâncias; baixo para uso pessoal. **Esforço:** M. **Impacto:** nova dependência (`prom-client`) e superfície de autenticação; é tráfego para destino configurado pelo operador, sem conflito com o ADR 0003.
- **Recomendação:** considerar, e só o endpoint de métricas.

### P8: Mascaramento de PII configurável e reversível

- **Tipo:** recurso.
- **Fontes:** issue #12188 (fechada, 5 comentários): regex configurável para trocar e-mail, telefone e documentos por valores aleatórios e restaurar na resposta. Itens relacionados: PR #20989 (alternância de log por combo no caminho de exclusão de payload, aberto).
- **O que o Thinker faz hoje:** só há redação de segredos em mensagens de erro (`packages/backend/src/common/utils/secret-scrub.ts`), nada sobre o conteúdo do prompt. Relacionado ao item 1 de `recursos.md` (cabeçalho para não gravar payload).
- **Mudança:** filtro opcional por agente/harness no proxy, com regex do operador, mapa de substituição por requisição e restauração no stream de resposta.
- **Valor:** médio; **esforço:** G, porque a restauração em stream (token partido entre chunks) é difícil. **Impacto:** caminho quente, risco de corromper respostas; sem conflito com ADR.
- **Recomendação:** considerar. Uma primeira etapa só de mascaramento irreversível em logs seria P.

### P9: Aquecimento de cota (auto-ping) para assinaturas Claude

- **Tipo:** recurso.
- **Fontes:** issue #18589 `feat(): Claude Code Quota Auto-Ping` (aberta, 1 reação): pede para o Claude o que já existe para o Codex; discussão sobre políticas de aquecimento por conta Codex (2026-09, 6 comentários); PR #12333 (carga preguiçosa do agendador). Sinal baixo, mas recorrente.
- **O que o Thinker faz hoje:** consulta cota no provedor (ADR 0017, `packages/backend/src/quota/`), mas não envia pings. Não achei aquecimento.
- **Mudança:** agendador opcional que envia uma requisição mínima a uma assinatura para abrir a janela de 5 horas num horário escolhido.
- **Valor:** médio apenas para quem usa assinatura Claude Max/Codex. **Esforço:** M. **Impacto:** envia tráfego de inferência extra a provedores configurados (dentro do ADR 0003), pode consumir cota e atrair risco de termos de uso do provedor; precisa de consulta ao `sub-claude` antes.
- **Recomendação:** considerar, depois de o pesquisador confirmar a regra da janela.

### P10: Aprender tetos de taxa a partir de corpos de 429

- **Tipo:** funcionalidade.
- **Fontes:** PR #13895 `feat(sse): learn hard request caps from 429 bodies and pace under them` (integrado); issue #13594 (aplicar tetos de RPM aprendidos por upstream, 1 reação); PR #20349 (rastrear janela de tokens da Groq por cabeçalhos, aberto); PR #22175 (cooldown curto para 429 de cota diária sem horário de reset, aberto).
- **O que o Thinker faz hoje:** já usa `Retry-After`, janelas de reset e um cooldown padrão quando o 429 não traz dica (`proxy-fallback.service.ts:202,1175-1179`) e leitura de cabeçalhos de cota (`quota/quota-header-reader.ts`). Não adivinha meia-noite local, então o defeito tratado pelo #22175 não se aplica. O que falta é aprender o teto e espaçar as chamadas.
- **Valor:** baixo a médio; **esforço:** M; **impacto:** caminho quente, estado por conexão. **Recomendação:** considerar, de baixa prioridade.

### P11: Uso, custo e limites da API nativa da OpenAI em "Quotas"

- **Tipo:** recurso.
- **Fontes:** issue #18837 (aberta, 1 reação, 2 comentários); issue #13080 (saldo de crédito de provedores, fechada); PRs #13673 (cobrança/cota genérica para conexões compatíveis com OpenAI) e #12590 (saldo Moonshot) integrados.
- **O que o Thinker faz hoje:** adaptadores de cota por provedor em `packages/backend/src/quota/poll/` (`documented-adapters.ts`, `client-adapters.ts`); não achei adaptador para a plataforma OpenAI nativa.
- **Mudança:** novo adaptador de uso/limites para chave de API da OpenAI, só onde há fonte documentada, com escopo e idade do dado. Exige dossiê atualizado de `api-openai`.
- **Valor:** médio; **esforço:** M; **impacto:** só módulo de cota, sem caminho quente. **Recomendação:** considerar, após o pesquisador `api-openai` confirmar quais endpoints existem para uma chave comum.

### P12: Verificar bugs de combo/fallback relatados no OmniRoute

- **Tipo:** bug (conjunto).
- **Fontes (todos abertos, PRs de dezembro):** #21837 um combo desligado no painel ainda servia no caminho do chat; #21823 `comboTimeoutMs` deveria ser orçamento de relógio mesmo com novas tentativas; #21821 requisição lenta em round-robin voltava o contador; #22047 a fixação de sessão deveria cair quando o stream falha depois do 200; #21914 afinidade de cache de prompt mandava para o modelo de fallback antes do principal; #22554 admissão de novas sessões em contas expandidas de combo.
- **O que o Thinker faz hoje:** rotas têm status `disabled` e a validação de ADR 0011 (`packages/backend/src/routing/route-status/`), o orçamento de tentativas e a chave de cache de prompt estão em `provider-client.ts:329-332` e `codex-session-affinity.ts`. Não rodei nenhum caso; são pontos de checagem.
- **Mudança:** revisar cada ponto contra `proxy-fallback.service.ts` e escrever um teste por ponto que se confirmar.
- **Valor:** médio; **esforço:** P; **impacto:** caminho quente. **Recomendação:** implementar como revisão pontual (vale delegar ao `backend-dev`).

### P13: Filtros em `GET /v1/models` e modelos de provedor custom que somem da listagem

- **Tipo:** melhoria e bug.
- **Fontes:** PR #12476 (filtros por provedor/capacidade em `GET /v1/models`, fechado/integrado, 4 comentários); PR #15471 (servir a disponibilidade observada junto do catálogo); discussão #21307 (modelos de provedor OpenAI custom ausentes de `/v1/models`, 1 comentário); issue #17196 (cabeçalho `Content-Length` velho faz o seletor de modelos do painel ficar vazio, aberta, 10 comentários, regressão).
- **O que o Thinker faz hoje:** `GET /v1/models` lista os modelos virtuais habilitados (ADR 0004 seção 7 e ADR 0011 seção 7). Como o Thinker publica modelos virtuais por harness, filtro por provedor teria pouco uso. Não verifiquei se um provedor custom sem descoberta de modelos aparece.
- **Valor:** baixo; **esforço:** P; **recomendação:** considerar só a checagem do provedor custom.

### P14: Raciocínio: forçar `none` e piso de saída ao usar `max_completion_tokens`

- **Tipo:** bug.
- **Fontes:** discussão `Reasoning routing: effortMode=force with targetEffort=none does not remove effort fields` (2026-10, 3 comentários, 2 votos); PR #21810 (integrado: respeitar `max_completion_tokens` no piso de orçamento de raciocínio); PR #12742 (piso mínimo de saída para modelos de raciocínio, integrado).
- **O que o Thinker faz hoje:** `routing/proxy/param-policy.ts` mapeia esforço OpenAI para níveis do provedor, nunca emitindo `none` onde o modelo rejeita (linhas 112-118, 139, 190-213). O piso de orçamento está lá (`none: floor`). Não conferi se `max_completion_tokens` entra na conta.
- **Valor:** baixo; **esforço:** P; **recomendação:** considerar, junto com o pesquisador do provedor afetado.

### P15: Postura de retenção e treino de dados por provedor

- **Tipo:** recurso.
- **Fontes:** issue #7431 (RFC, fechada, 7 comentários) propõe catalogar retenção, treino e residência com URL de fonte e data; PR #12320 mostra limites e divulgação de treino que o feed do radar já traz.
- **O que o Thinker faz hoje:** nada equivalente. O Thinker não copia dado de terceiros em tempo de execução (ADR 0003); seria dado curado à mão e que envelhece.
- **Valor:** baixo; **esforço:** M e contínuo. **Recomendação:** não implementar. Os dossiês de `docs/externos/` já guardam o contrato de cada provedor.

### P16: Sanitizador de identidade do harness/gateway nos prompts

- **Tipo:** funcionalidade.
- **Fontes:** PR #20992 (aberto): opcional, troca menções a "OpenClaw"/"OmniRoute" em prompts de sistema e descrições de ferramentas para o modelo não saber o que está na frente.
- **O que o Thinker faz hoje:** não faz, e o `docs/externos/` trata a identidade do cliente (User-Agent) como parte do contrato do provedor.
- **Valor:** baixo; **recomendação:** não implementar. Reescrever o prompt do cliente para ocultar o harness foge do papel de roteador e pode violar termos de provedores de assinatura.

## Catálogo da última rodada

### Recurso

- [#18589](https://github.com/cheaper-inference/OmniRoute/issues/18589) 2026-10-30, 1 reação: auto-ping de cota também para o Claude. Proposta P9.
- [#18837](https://github.com/cheaper-inference/OmniRoute/issues/18837) 2026-11-03, 1 reação: uso/custo/limites da OpenAI nativa em Quotas. P11.
- [#16454](https://github.com/cheaper-inference/OmniRoute/issues/16454) 2026-10-13, 9 comentários: exportar logs por OTLP. P7.
- [#12188](https://github.com/cheaper-inference/OmniRoute/issues/12188) 2026-08-30, 5 comentários: mascaramento de PII reversível. P8.
- [#7431](https://github.com/cheaper-inference/OmniRoute/issues/7431) 2026-07-16, 7 comentários: postura de retenção por provedor. P15.
- [#13898](https://github.com/cheaper-inference/OmniRoute/issues/13898) 2026-09-16, 3 reações: invocações MCP/ferramentas na linha do tempo, filtro por chave. Sem proposta: o Thinker tem `mcp/` com auditoria no controlador (`mcp/mcp.controller.ts`), mas o uso é baixo e não verifiquei a linha do tempo.
- [#17131](https://github.com/cheaper-inference/OmniRoute/issues/17131) 2026-10-19, 6 comentários: transporte MCP sem estado da especificação 2026-07-28 (PR #12835 em paralelo). Sem proposta: `mcp/` é só um servidor de consulta; sem demanda.
- [#14612](https://github.com/cheaper-inference/OmniRoute/issues/14612) 2026-09-23, 5 reações: modelos definidos pelo operador para novos IDs não exigirem release. Sem proposta: o Thinker já aceita provedor custom (`routing/custom-provider/`) e descoberta de modelos.
- [#13987](https://github.com/cheaper-inference/OmniRoute/issues/13987) e [#14378](https://github.com/cheaper-inference/OmniRoute/issues/14378) 2026-09, 7 e 3 reações: classificador de roteamento semântico por esforço e provedor TypeSafe. Sem proposta: o Thinker já tem roteamento por complexidade (`packages/backend/src/scoring/`) e provedor específico não tem contrato.
- [#8075](https://github.com/cheaper-inference/OmniRoute/issues/8075) 2026-07-22, 34 comentários: banco externo PostgreSQL/MySQL. Sem proposta: o Thinker já é só PostgreSQL (ADR 0013).
- [#21401](https://github.com/cheaper-inference/OmniRoute/issues/21401) e [#21869](https://github.com/cheaper-inference/OmniRoute/issues/21869) 2026-11/12: migrar o caminho quente para Rust por causa de 8-12 GB no V8. Sem proposta: o Thinker é NestJS/PostgreSQL; a lição aproveitada é P6.
- [Discussão 22533](https://github.com/cheaper-inference/OmniRoute/discussions/22533) 2026-12-09: alterar visibilidade de vários provedores de uma vez. Sem proposta: o Thinker usa status por rota (ADR 0011).
- Discussão "Shared conversation storage for web providers" (Ideas, 2026-11-15, 1 voto): sem proposta, provedores web fora do escopo.

### Melhoria

- [#12476](https://github.com/cheaper-inference/OmniRoute/issues/12476) 2026-09-02: filtros em `GET /v1/models`. P13.
- [#13178](https://github.com/cheaper-inference/OmniRoute/issues/13178) e [#13190](https://github.com/cheaper-inference/OmniRoute/issues/13190) 2026-09-10: tornar configuráveis o corte de saída de ferramentas (2 mil caracteres) e o teto de 128 ferramentas. Sem proposta: o Thinker não comprime saída de ferramenta.
- [#14068](https://github.com/cheaper-inference/OmniRoute/issues/14068) 2026-09-18: nomear a exclusão "modelo fora do catálogo" no diagnóstico de todas as rotas puladas. Sem proposta: `M301` e o status de rota do ADR 0011 já explicam.
- [#15079](https://github.com/cheaper-inference/OmniRoute/issues/15079) 2026-09-29: busca do menu lateral dentro das páginas de configuração. Sem proposta: UI do OmniRoute.
- PR [#20352](https://github.com/cheaper-inference/OmniRoute/pull/20352) 2026-11-16: duração menor opcional para a sessão do painel (aberto). Sem proposta: baixo valor, uso pessoal.
- PR [#21131](https://github.com/cheaper-inference/OmniRoute/pull/21131) 2026-11-24: o evento `connection.auth_failed` passa a nomear a conta (aberto). Sem proposta: os eventos de gatilho do Thinker estão em `triggers/` e não verifiquei se há evento de falha de autenticação por conta; vale checar ao implementar P2.
- PR [#21508](https://github.com/cheaper-inference/OmniRoute/pull/21508) 2026-11-28: verificar se a reautenticação do Claude pertence à mesma conta (aberto). Sem proposta: caso estreito; ver P2.

### Funcionalidade

- PR [#12631](https://github.com/cheaper-inference/OmniRoute/pull/12631) 2026-09: tok/s medido pelo gateway. P1.
- PR [#12148](https://github.com/cheaper-inference/OmniRoute/pull/12148) (aberto): coluna TTFT no log de requisições. P1.
- PR [#13610](https://github.com/cheaper-inference/OmniRoute/pull/13610) 2026-09: razão de custo e cota rpm/tpm/mensal por chave. P4.
- PR [#13954](https://github.com/cheaper-inference/OmniRoute/pull/13954) e [#13126](https://github.com/cheaper-inference/OmniRoute/pull/13126): agente travado e resposta degenerada. P5.
- PR [#13895](https://github.com/cheaper-inference/OmniRoute/pull/13895): aprender tetos a partir de 429. P10.
- PR [#20236](https://github.com/cheaper-inference/OmniRoute/pull/20236) (aberto): métricas Prometheus opt-in. P7.
- PR [#13337](https://github.com/cheaper-inference/OmniRoute/pull/13337): usar créditos pagos do Codex depois que a cota da assinatura acaba (opt-in). Sem proposta: o ADR 0016 e o dossiê do Codex tratam o que o Thinker faz com cada tipo de conta; levar ao `sub-codex` como pista.
- PR [#14348](https://github.com/cheaper-inference/OmniRoute/pull/14348): preservar capacidade de tarifa fixa quando o orçamento medido acaba. Sem proposta: orçamento por assinatura não existe no Thinker.
- PR [#10409](https://github.com/cheaper-inference/OmniRoute/pull/10409): centros de custo e orçamentos suaves por equipe. Sem proposta: ADR 0006 já define organizações e papéis; sem demanda de equipes.
- PR [#10679](https://github.com/cheaper-inference/OmniRoute/pull/10679): família de erro por chamada (já no item 4 de `recursos.md`).
- PR [#10771](https://github.com/cheaper-inference/OmniRoute/pull/10771), [#10819](https://github.com/cheaper-inference/OmniRoute/pull/10819), [#10827](https://github.com/cheaper-inference/OmniRoute/pull/10827) `/api/health` sem chave, `/livez`, aviso de lag: já no item 3 de `recursos.md`.
- PR [#11323](https://github.com/cheaper-inference/OmniRoute/pull/11323) e [#13840](https://github.com/cheaper-inference/OmniRoute/pull/13840): admissão de concorrência hierárquica e por sessão. Já no item 11 de `recursos.md`.
- PR [#3846](https://github.com/cheaper-inference/OmniRoute/pull/3846), [#13051](https://github.com/cheaper-inference/OmniRoute/pull/13051), [#12155](https://github.com/cheaper-inference/OmniRoute/pull/12155): novas estratégias de combo (round-robin fixo, `nadir`, pontuação ponderada). Sem proposta: o Thinker roteia por cadeia ordenada de até 10 modelos (ADR 0014) e por complexidade; sem demanda externa.
- PR [#20103](https://github.com/cheaper-inference/OmniRoute/pull/20103) (aberto): IAM do Bedrock, embeddings do Vertex e ElevenLabs Scribe. Sem proposta: ampliação de provedores, tratar com os pesquisadores `api-*`.
- PRs de adaptadores de provedor (Antigravity, Muse, Qoder, Copilot, SenseNova, Yir e outros), centenas: sem proposta, sem equivalente ou fora do escopo.

### Bug

- [#11804](https://github.com/cheaper-inference/OmniRoute/issues/11804), [#13621](https://github.com/cheaper-inference/OmniRoute/issues/13621), [#20480](https://github.com/cheaper-inference/OmniRoute/issues/20480), [#20728](https://github.com/cheaper-inference/OmniRoute/issues/20728): memória, loop de eventos e texto anexado ao conteúdo. P6.
- PR #21226 (Codex com refresh revogado). P2.
- PR #22099, #10617 (403 do Claude). P3.
- PRs #21837, #21823, #21821, #22047, #21914, #22554. P12.
- [#12417](https://github.com/cheaper-inference/OmniRoute/issues/12417) 2026-09-02, 2 reações: Fable 5.1 recusado pelo OAuth nativo do Claude porque a versão fixada do claude-cli ficou abaixo do mínimo exigido (2.1.251). Sem proposta; é pista (ver abaixo). PR #22001 mantém a versão descoberta e sobe o pino para 2.1.335.
- [#12761](https://github.com/cheaper-inference/OmniRoute/issues/12761) 2026-09-05, 11 reações: Codex responde que o modelo "requer uma versão mais nova do Codex". Sem proposta; pista para `harness-codex`/`sub-codex`.
- [#13935](https://github.com/cheaper-inference/OmniRoute/issues/13935) 2026-09-17, 9 reações, 37 comentários; [#16328](https://github.com/cheaper-inference/OmniRoute/issues/16328), [#15220](https://github.com/cheaper-inference/OmniRoute/issues/15220): o nível gratuito do OpenCode devolve 403 fora do OpenCode. Sem proposta: o ADR 0016 já decidiu isso (grátis só para o OpenCode).
- [#19607](https://github.com/cheaper-inference/OmniRoute/issues/19607) 2026-11-10, 5 reações: Kiro não funciona. Pista para `sub-kiro` se existir.
- [#21285](https://github.com/cheaper-inference/OmniRoute/issues/21285) 2026-11-26, 5 reações; [#21876](https://github.com/cheaper-inference/OmniRoute/issues/21876), [#10341](https://github.com/cheaper-inference/OmniRoute/issues/10341): modelos novos do Gemini/Antigravity excluídos por inelegibilidade. Pista para `sub-antigravity`.
- Discussões de Antigravity (modelos acima de 3.6 indisponíveis, 404 de entidade não encontrada, contas virando "Business", risco de banimento): mesma pista.
- Discussões "No more mistral free tier?" (11 comentários), "Ollama Cloud free tier will soon be killed", "Poolside Platform will remove their free tier": mudanças de cota gratuita; pista para `api-mistral`, `api-ollama` se existirem.
- [#17196](https://github.com/cheaper-inference/OmniRoute/issues/17196): listagem de modelos do painel vazia por `Content-Length` velho. P13.
- Discussão "Missing required parameter: 'input[0].role'" (2026-11) e [#12996](https://github.com/cheaper-inference/OmniRoute/issues/12996) (streaming do Responses perde a identidade do namespace MCP após a primeira chamada de ferramenta, usado pelo Codex): pistas para `harness-codex`; o equivalente no Thinker está em `routing/proxy/responses-adapter.ts`.
- [#14629](https://github.com/cheaper-inference/OmniRoute/issues/14629) 2026-09-23: a cadeia de recuperação de 400 é inalcançável de 59 executores que substituem `execute()`. Sem proposta: defeito de herança do OmniRoute.
- [#13592](https://github.com/cheaper-inference/OmniRoute/issues/13592) 2026-09-13: o teto de espera da fila encerra requisições já despachadas (504). Sem proposta: o Thinker não tem fila com espera.

## Pistas para outros agentes

| Agente | Pista |
|---|---|
| `sub-claude` | #12417 (versão mínima do claude-cli exigida para Fable 5.1), PR #22001 (versão descoberta), PR #22099 (403 de organização), PR #21508 (reautenticação de outra conta), PR #13074 (faixa de menor prioridade e redefinição semanal): conferir se o dossiê tem a regra atual e o 403 de organização. |
| `sub-codex` / `harness-codex` | #12761 (GPT-6 Astra exige Codex mais novo), PR #21226 (refresh revogado), PR #13337 (créditos pagos após a cota), #12996 (identidade de namespace MCP no streaming do Responses), discussão sobre `input[0].role`. |
| `sub-antigravity` (ou equivalente) | #21285, #21876, #10341 e as discussões sobre Gemini 3.8/4 e contas "Business". |
| `api-openai` | #18837 (uso e limites da plataforma nativa). |
| `api-mistral`, `api-ollama` | Fim ou mudança de cota gratuita relatados em discussões. Conferir se o dossiê já registra. |

## Histórico

- 2026-12-09: primeira rodada. Discussões: 50 lidas. PRs: 7.045 lidos (5.307 integrados). Issues: 2.210 lidas. Propostas criadas: P1 a P16, todas `pendente`.
