# Referência Portkey

Documentos do agente `portkey-expert` sobre o [AI Gateway da Portkey](https://github.com/Portkey-AI/gateway) (`Portkey-AI/gateway`, TypeScript sobre Hono, MIT), lidos a partir do código-fonte atual. Servem de insumo para o agente Principal e para o mantenedor decidirem o que trazer para o Thinker. Nada aqui é decisão.

## Revisão

| Campo | Valor |
|---|---|
| SHA do Portkey revisado | `669825cbe89ee51569918b8f78a9db486fd69dd4` (HEAD da branch padrão, clone raso) |
| Tag mais recente | `v1.15.2` (`package.json` do SHA revisado diz `1.15.2`; o clone raso não traz tags, o valor veio de `git ls-remote --tags`) |
| Data do commit | 2026-05-25T19:24:51+05:30 |
| Data desta execução | 2026-12-09 (sem mudança de SHA desde 2026-11-28) |
| Clone | `~/.cache/thinker/portkey` (raso, `--depth 1 --filter=blob:none`) |
| Thinker comparado | `main` em `d78f0a75` (v0.47.0) |

Observações:

- `gh repo view` informa `pushedAt` 2026-11-20, mas o HEAD da branch padrão é de 2026-05-25. O mais provável é que o `pushedAt` venha de outras branches ou tags. Não verifiquei; trate o SHA acima como o estado da branch padrão, que pode estar defasado em relação a trabalho em outras branches.
- **Duas metades.** O gateway de código aberto (este clone) é só a camada de proxy: adaptadores por provedor, estratégias (`single`, `fallback`, `loadbalance`, `conditional`), retry, cache em memória, hooks e plugins de guardrails. Logs, analytics, chaves virtuais, biblioteca de prompts, cache semântico, limites e o circuit breaker real ficam no plano de controle **hospedado**, que o gateway só chama por ganchos (`c.get('handleCircuitBreakerResponse')`, `ALBUS_BASEPATH`). Itens que só existem lá são marcados **(hospedado)** e não têm código lido.
- Os caminhos citados são da árvore do Portkey, salvo quando começam com `packages/` ou `docs/` (Thinker).
- `docs/` do Portkey no clone só tem instalação e deploy; a documentação de produto fica em <https://portkey.ai/docs> e não foi lida nesta rodada.

## Índice

| Arquivo | Conteúdo | SHA do Portkey | Revisado em |
|---|---|---|---|
| [`recursos.md`](recursos.md) | Ranking dos recursos do gateway Portkey que o Thinker não tem, por valor/esforço, com encaixe nos ADRs e onde ficariam no Thinker. | `669825cb` | 2026-11-28 |
| [`parametros-e-modelos.md`](parametros-e-modelos.md) | Listagem `/v1/models` e seus metadados, `override_params` (e a ausência de `default_params`/`drop_params`), precedência, tradução de `reasoning_effort`/`thinking` entre provedores, descarte de parâmetros não suportados, comparado ao encaixe por rota da v0.47.0 do Thinker. | `669825cb` | 2026-11-28 |
| [`comunidade.md`](comunidade.md) | Discussions, PRs e issues do repositório (corte de 90 dias), com propostas P1 a P9 em `pendente`, catálogo da rodada e pistas para outros agentes. O repositório está praticamente parado: nenhuma PR mergeada desde 2026-05. | `669825cb` | 2026-12-09 |
