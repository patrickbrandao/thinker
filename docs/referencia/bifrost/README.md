# Referência Bifrost

Documentos do agente `bifrost-expert` sobre o [Bifrost](https://github.com/maximhq/bifrost) (`maximhq/bifrost`, Go, Apache-2.0, da Maxim AI), lidos a partir do código-fonte atual. Servem de insumo para o agente Principal e para o mantenedor decidirem o que trazer para o Thinker. Nada aqui é decisão.

## Revisão

| Campo | Valor |
|---|---|
| SHA do Bifrost revisado | `5ca2ca3690d26696f01c160d7f0b87f300a79d37` (HEAD da branch padrão, clone raso) |
| Release mais recente | `transports/v2.7.0` (gateway HTTP, 2026-11-27); a release marcada "Latest" no GitHub é `ent-v2.7.0-base` (enterprise). O clone raso não traz tags; os valores vieram de `gh release list` e `git ls-remote --tags` |
| Data do commit | 2026-11-28T15:34:29+05:30 |
| Data desta execução | 2026-11-28 |
| Clone | `~/.cache/thinker/bifrost` (raso, `--depth 1 --filter=blob:none`; o checkout buscou ~600 MB de blobs) |
| Thinker comparado | `main` em `d78f0a75` (v0.47.0) |

Observações:

- **Monorepo Go com vários módulos**: `core/` (núcleo e adaptadores em `core/providers/`), `framework/` (catálogo de modelos, armazenamento de configuração e de logs), `transports/bifrost-http/` (HTTP e rotas de integração por cliente), `plugins/` (governança, compat, cache semântico, logging, prompts, roteamento, telemetria), `ui/` e `docs/` (publicados em <https://docs.getbifrost.ai>).
- **Edição enterprise**: parte dos recursos (roteamento adaptativo, disjuntor, guardrails, clustering, RBAC, auditoria) só existe na edição paga. Nos documentos eles aparecem marcados **(enterprise)** e foram julgados pela documentação em `docs/enterprise/`, sem código lido.
- O catálogo de modelos do Bifrost (preço e parâmetros por modelo) vem de um serviço remoto próprio (`getbifrost.ai/datasheet`), sincronizado a cada 24 h por padrão. Isso é phone-home pelos critérios do ADR 0003 e é citado como conflito em `recursos.md`.

## Índice

| Arquivo | Conteúdo | SHA do Bifrost | Revisado em |
|---|---|---|---|
| [`recursos.md`](recursos.md) | Ranking dos recursos do Bifrost que o Thinker não tem, por valor/esforço, com encaixe nos ADRs e onde ficariam no Thinker. | `5ca2ca36` | 2026-11-28 |
| [`parametros-e-modelos.md`](parametros-e-modelos.md) | Listagem `/v1/models` e as listagens por cliente (Anthropic, Cursor, LiteLLM, GenAI), campos publicados e origem, padrões e overrides de parâmetro por modelo (e a ausência deles), tradução de esforço/`thinking` entre provedores e descarte de parâmetro não suportado, comparados ao encaixe por rota da v0.47.0 do Thinker. | `5ca2ca36` | 2026-11-28 |
