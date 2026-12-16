# Índice de ADRs

Registro das decisões de arquitetura (Architecture Decision Records) do Thinker, com seu status atual e ligações recíprocas de emenda ou substituição.

> Ao adicionar um ADR que altere ou substitua outro, atualize o `Status` do ADR alvo, registre `Altera:` ou `Substitui:` no cabeçalho do novo ADR e inclua a linha abaixo. O teste [`scripts/adr-index.test.js`](../../scripts/adr-index.test.js) valida a consistência na CI.

| ADR | Título | Data | Status | Alterado / substituído por |
| --- | --- | --- | --- | --- |
| [0001](0001-fundacao-do-thinker.md) | Fundação do Thinker | 2026-10-10 | Aceito (emendado) | [0003](0003-excecao-catalogos-publicos.md), [0009](0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) |
| [0002](0002-politica-de-merge.md) | Política de merge autônomo | 2026-10-10 | Substituído | [0005](0005-modo-autonomo.md) |
| [0003](0003-excecao-catalogos-publicos.md) | Exceção para catálogos públicos de modelos e preços | 2026-10-10 | Aceito (alterado) | [0009](0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) |
| [0004](0004-modelos-virtuais-por-harness.md) | Modelos virtuais por harness | 2026-10-25 | Aceito (alterado) | [0008](0008-descontinuar-tiers-por-cabecalho.md), [0011](0011-status-de-rota-e-fora-de-servico.md), [0014](0014-cadeias-com-ate-10-modelos.md) |
| [0005](0005-modo-autonomo.md) | Modo autônomo | 2026-10-26 | Aceito | — |
| [0006](0006-organizacoes-e-papeis.md) | Organizações, papéis e contas | 2026-10-27 | Aceito (alterado) | [0010](0010-contas-so-pelo-super-usuario.md) |
| [0007](0007-console-react.md) | Dashboard em React, Tailwind 4 e React Flow | 2026-10-27 | Aceito | — |
| [0008](0008-descontinuar-tiers-por-cabecalho.md) | Descontinuar os tiers por cabeçalho | 2026-10-28 | Aceito | — |
| [0009](0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) | OpenCode: fim do nome Zen, catálogo próprio e modelos gratuitos | 2026-11-02 | Aceito (alterado) | [0016](0016-opencode-gratis-so-para-o-opencode.md) |
| [0010](0010-contas-so-pelo-super-usuario.md) | Contas criadas só pelo super usuário | 2026-11-11 | Aceito | — |
| [0011](0011-status-de-rota-e-fora-de-servico.md) | Status de rota: ativo, desativado e fora de serviço | 2026-11-14 | Aceito | — |
| [0012](0012-urls-editaveis-por-conta.md) | Todas as URLs de um provedor editáveis por conta | 2026-11-15 | Aceito | — |
| [0013](0013-gravacoes-no-postgres.md) | Gravações no PostgreSQL como padrão | 2026-11-18 | Aceito | — |
| [0014](0014-cadeias-com-ate-10-modelos.md) | Cadeias com até 10 modelos | 2026-11-15 | Aceito | — |
| [0015](0015-janelas-flutuantes.md) | Janelas flutuantes, não modais | 2026-11-21 | Aceito | — |
| [0016](0016-opencode-gratis-so-para-o-opencode.md) | Modelos gratuitos do OpenCode só para o próprio OpenCode | 2026-11-30 | Aceito | — |
| [0017](0017-consulta-de-cota-no-provedor.md) | Consulta de cota no host do provedor não é phone-home | 2026-12-07 | Aceito | — |
| [0018](0018-remover-roteamento-por-complexidade-e-tarefa.md) | Remover o roteamento por complexidade e o roteamento por tarefa | 2026-12-09 | Aceito | — |
| [0019](0019-modelos-virtuais-globais.md) | Modelos virtuais globais | 2026-12-11 | Aceito | — |
| [0020](0020-embeddings-e-transcricao-roteadas.md) | Embeddings e transcrição roteadas | 2026-12-13 | Aceito | — |
| [0021](0021-estado-no-gateway.md) | Estado no gateway: Responses, conversas, segundo plano e arquivos | 2026-12-13 | Aceito | — |
