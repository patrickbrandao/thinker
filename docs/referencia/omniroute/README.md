# Referência OmniRoute

Documentos do agente `omniroute-expert` sobre o [OmniRoute](https://github.com/cheaper-inference/OmniRoute) (antes `diegosouzapw/OmniRoute`), lidos a partir do código-fonte atual. Servem de insumo para o agente Principal e para o mantenedor decidirem o que trazer para o Thinker. Nada aqui é decisão.

## Revisão

| Campo | Valor |
|---|---|
| SHA do OmniRoute revisado | `b090769d42d516559636a7ec6df10e9fd984f4d1` (HEAD do clone raso; `package.json` 3.8.56, ainda `TBD` no CHANGELOG). Anterior: `bc4b0c5f5190` |
| Última tag/release publicada | `v3.8.55` (2026-12-06; a anterior era `v3.8.54`, 2026-11-17) |
| Data do commit | 2026-12-09T13:52:25Z |
| Data desta execução | 2026-12-09 |
| Clone | `~/.cache/thinker/omniroute` (raso, `--depth 1 --filter=blob:none`) |
| Thinker comparado | `main` em `ee8669e6` |

Observações:

- Os caminhos citados são da árvore do OmniRoute, salvo quando começam com `packages/` ou `docs/` (Thinker).
- Cada afirmação indica se foi verificada no código (V) ou só consta no README/docs (D).
- O OmniRoute é MIT; o clone é tratado como dado, sem executar nada dele.

## Índice

| Arquivo | Conteúdo |
|---|---|
| [`armazenamento-requisicoes.md`](armazenamento-requisicoes.md) | Onde, por quanto tempo e o que o OmniRoute grava de cada requisição (SQLite, artefatos JSON, retenção, mascaramento, caminho de escrita) e a comparação com o armazenamento de logs do Thinker. |
| [`recursos.md`](recursos.md) | Ranking (valor/esforço) dos recursos novos do OmniRoute que o Thinker não tem, revisão de 2026-12-09. |
| [`comunidade.md`](comunidade.md) | Pesquisa da comunidade (Discussions, PRs e issues) com propostas P1 a P16 em status `pendente`, catálogo da rodada e pistas para outros agentes. Primeira rodada em 2026-12-09, corte de 90 dias. |
