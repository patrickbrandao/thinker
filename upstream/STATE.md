# Estado do acompanhamento do upstream

Mantido pelo agente `manifest-tracker`. Cada revisão parte daqui e atualiza este arquivo via PR.

Os cortes são timestamps ISO-8601 em UTC. A seleção usa `updated_at >= corte` (inclusivo; a deduplicação absorve a sobreposição) e o novo corte é o horário de **início** da execução.

## Último ponto revisado

| Campo | Valor |
|---|---|
| Commits | `2598da6ebb8f78604ac6fa012f2b9108b3c8d20f` |
| Releases | `manifest@6.30.0` |
| Issues e PRs | `2026-11-30T12:09:40Z` |
| Discussions | `2026-11-12T17:18:55Z` |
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
| 2026-11-23 | 9 novos (`6e4b2f4`..`34bb5b5`) | 2 novas (6.29.2, 6.29.3) | 4 (#556 adotar, #557 adotar, #558 adotar, #559 adotar) | #3130 (completion vazia passa a 200; Thinker não adotou o fallback por vazio, ver #129), #3128, #3126/#3114 (Fable 5.1, já na #497), #3085 (dist vazio da imagem upstream), #3103 (aberta, Fable/Terra, coberta pela #497), Dependabot (#3011, #3015, #3100, #3124), Version Packages (#3123, #3134, #3135) | Commits: git local; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: GraphQL não tentado | Corte de Discussions **não avançado** (mantido). PR #3136 (tool_use input) ainda aberto no upstream. |
| 2026-11-30 | 33 novos (`34bb5b5`..`2598da6`) | 3 novas (6.29.4, 6.30.0; 6.29.3 já vista) | 6 (#576-#581: 3 adotar, 3 adaptar; #581 `prioridade:alta`) | #3151, #3155, #3144, #3136, #3148 (já cobertos por #558/#559/#556 ou já presentes no Thinker; cache entre instâncias não se aplica a instância única), #3145 (DCR do MCP), #3154 (UA Claude Code, Thinker já em 2.1.318), #3139 (CrowLLM, PR aberto), #3156 (Nix flake), #3140 (billing), #3179 e CI, correções de UI de conexões (#3163-#3171), Dependabot | Commits: git local; Releases: `gh api`; Issues e PRs: `gh api` (REST); Discussions: GraphQL bloqueado | Corte de Discussions **não avançado** (mantido). PRs abertos #3150, #3178 e #3181 podem mudar. |
