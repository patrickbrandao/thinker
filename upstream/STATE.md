# Estado do acompanhamento do upstream

Mantido pelo agente `manifest-tracker`. Cada revisão parte daqui e atualiza este arquivo via PR.

Os cortes são timestamps ISO-8601 em UTC. A seleção usa `updated_at >= corte` (inclusivo; a deduplicação absorve a sobreposição) e o novo corte é o horário de **início** da execução.

## Último ponto revisado

| Campo | Valor |
|---|---|
| Commits | `f22ccd366bd313df7a780b9b2fe9437da57ecee0` |
| Releases | `manifest@6.31.1` |
| Issues e PRs | `2026-12-09T14:18:25Z` |
| Discussions | `2026-12-09T14:18:25Z` |
| Backlog de itens abertos anteriores ao baseline | **triado** em 2026-10-12 (57 issues/PRs abertos revisados) |

## Histórico de revisões

| Data | Commits | Releases | Issues abertas (adotar/adaptar) | Ignorados | Fonte | Observações |
|---|---|---|---|---|---|---|
| 2026-10-10 | — | — | — | Baseline do snapshot inicial | — | Ponto de partida |
| 2026-10-10 (2ª) | 0 (`main` == baseline) | 0 (último: `manifest@6.28.6`) | 0 | Nenhum; discussions mais recentes (17/09/2026) anteriores ao baseline | WebFetch | Do PR #4: `main` == baseline, verificação via WebFetch; API do upstream bloqueada. Esta execução **não avançou o corte**. |
| 2026-10-12 | 0 (`main` == baseline `45627a2`) | 0 (último: `manifest@6.28.6`) | 16 (#120 e #122-#136: 10 adotar, 6 adaptar) | Dependabot (#3010-#3016, #3043), telemetria (#2572), cadastro duplicado (#2621, Thinker não tem cadastro aberto), docs de deploy ZopDay (#3044), skeleton loaders (#2281, #2269, #2270), Claude Code pede login (#3052, sem causa confirmada), usage.cost (#2605), refatorações menores | Commits: git local + `gh api compare`; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: WebFetch (GraphQL bloqueado; sem `updated_at`) | Corte de Discussions **não avançado** (a página não mostra data de atualização; a mais recente listada é de 17/09/2026). Backlog triado. Os itens abertos são PRs não mesclados; o código pode mudar. |
| 2026-11-09 | 11 (`b0c81b0`..`e48ea50`) | 2 (6.29.0, 6.29.1) | 3 (#495 e #496: adotar; #497: adaptar). Comentário na #302 (PR #3122 mesclado) | Version Packages (#3104, #3117), remoção de recordings no Cloud (#3116), modelparams 0.0.72 (#3109, Thinker já em ^0.0.72), Dependabot (#3112, #3100, #3011, #3015), #3113/#3114/#3115 (GPT-6.1 Sol e Fable, abertos; citados na #497) | Commits: git local; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: GraphQL não tentado nesta sessão | Corte de Discussions **não avançado** (mantido em 2026-10-09T14:32:18Z). A branch de revisão não tinha histórico comum com `main`; merge feito com `--allow-unrelated-histories -X theirs`. |
| 2026-11-12 | 5 desde 2026-11-09 (`e48ea50`..`6e4b2f4`); HEAD `6e4b2f4` | `manifest@6.29.1` (6.29.0 já coberta por #497) | 2 (#510 adotar, #511 adaptar) | Re-ficha #495-#497 (já abertos), retenção de gravações (#e10162d, só Cloud), Manifest Cloud Pro only (6.29.0), bump modelparams 0.0.72 (Thinker já usa), issue #3126 (Bedrock Fable 5.1 retention mode, mesma causa de #497), Dependabot, #3044, #3123 (version packages) | Commits: `gh api`; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: `gh api graphql` (nada novo desde 17/09/2026) | Os cortes de 2026-10-12 a 2026-11-09 não foram registrados neste arquivo; o corte real anterior foi inferido pelas issues #495-#497 (09/11) e a deduplicação cobre a sobreposição. |
| 2026-11-16 | 0 novos (HEAD `6e4b2f4`) | 0 novas (último: `manifest@6.29.1`) | 2 (#538, #539: adotar) | #3128 (issue aberta: completion vazia vira 502/fallback pago no Cloud; Thinker não tem fallback por conteúdo vazio) | Commits: git local; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: GraphQL bloqueado nesta sessão | Corte de Discussions **não avançado** (mantido). Merge de `origin/main` na branch teve conflito em STATE.md, resolvido mantendo as duas linhas. PRs #3127 e #3129 ainda abertos no upstream. |
| 2026-12-09 | 71 (`6e4b2f4`..`f22ccd3`) | 6 (6.29.2, 6.29.3, 6.29.4, 6.30.0, 6.31.0, 6.31.1) | 6 novas (#686, #687, #688: adotar; #689, #690, #691: adaptar). As #556-#597 já cobriam o restante do período (tool_use object, Gemini seed/top_k/LANGUAGE, Responses reasoning, GPT-6.x, Fable 5.2, Fast mode, SGLang/llama.cpp, Node 24.22.3, paginação Gemini, effort Messages, PRs #3194/#3197/#3199) | Billing Stripe/Buddyweb (#3140, #3185), telemetria (#3198), waitlist (#3186), Autofix (#3188), MCP OAuth/docs (#3145, #3146), sync multi-instância de cache (#3148, Thinker é instância única), force-disable de provedor (#3196, modelo de conexões diferente), max_tokens GPT-6 (#3151, regex do Thinker já cobre `gpt-[5-9]`), Nix flake (#3156), novos provedores CrowLLM/IteraCompute/Atlas/Eden (#3139, #3195, #2656, #2555; ver #132), Dependabot, Version Packages, correções de UI de conexões (#3157-#3172), CI (#3153, #3158, #3179) | Commits: `gh api compare`; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: `gh api graphql` (só #3138, vaga, sem ação) | Rodada sem branch/PR própria a pedido do Principal; só STATE.md editado. |
