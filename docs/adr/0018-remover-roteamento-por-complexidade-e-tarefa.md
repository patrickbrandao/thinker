# ADR 0018 — Remover o roteamento por complexidade e o roteamento por tarefa

- **Status:** aceito
- **Data:** 2026-12-09
- **Relacionado:** [ADR 0004](0004-modelos-virtuais-por-harness.md) (modelos virtuais e precedência do proxy), [ADR 0008](0008-descontinuar-tiers-por-cabecalho.md) (tiers por cabeçalho), [ADR 0011](0011-status-de-rota-e-fora-de-servico.md) (status de rota)

## Contexto

O Thinker herdou do Manifest duas formas de escolher o modelo de um pedido `auto` pelo conteúdo:

- **Roteamento por complexidade:** uma opção por harness (`agents.complexity_routing_enabled`) que pontuava cada pedido (`scoring/`) e o mandava a um de quatro tiers: `simple`, `standard`, `complex` ou `reasoning`. Tinha ainda o "momentum" de sessão e o desvio de heartbeats para o tier `simple`.
- **Roteamento por tarefa (especificidade):** nove categorias (programação, navegação, e-mail, trading…) detectadas por palavras-chave e nomes de ferramentas, cada uma com cadeia própria (`specificity_assignments`), além da marcação de "categoria errada" nos logs e do cabeçalho `X-Thinker-Specificity`.

O Manifest descontinuou os dois e o dashboard herdado os escondia de todo harness que nunca os tinha configurado, com um aviso de prazo em 1º de setembro de 2026. No Thinker, os dois recursos ficaram escondidos sem decisão própria. Em produção, nenhum harness os usava: nenhum com a opção ligada, nenhuma categoria ativa e nenhum pedido roteado por eles em 90 dias.

O caminho que o Thinker mantém para mandar trabalhos diferentes a modelos diferentes é o dos modelos virtuais (ADR 0004): nomes fixos por harness, com cadeia explícita, previsível e visível no dashboard.

## Decisão

1. **O roteamento por complexidade e o roteamento por tarefa saem do produto**: backend, dashboard, CLI, MCP e documentação. `auto` passa a usar sempre o tier `default`.
2. **Heartbeats deixam de ter caminho próprio:** um pedido `auto` com `HEARTBEAT_OK` segue o tier `default` como qualquer outro.
3. **A precedência do proxy (ADR 0004, seção 5) fica:** modelo virtual → `auto` (tier `default`) → ID real (rota explícita) → `M302`.
4. **A migração `RemoveComplexityAndSpecificityRouting1807100000000` apaga os dados:**
   - as linhas de `tier_assignments` que não são `default`;
   - a tabela `specificity_assignments`;
   - a coluna `agents.complexity_routing_enabled`;
   - as colunas `agent_messages.specificity_category` e `specificity_miscategorized`;
   - os `agent_model_params` com escopo `specificity:*` ou com os tiers removidos.

   Não há volta: o `down` só recria as colunas vazias.
5. **O que fica:**
   - `routing_tier` de mensagens antigas pode trazer `simple`, `standard`, `complex` ou `reasoning`, e os logs mostram o valor como está;
   - os valores de `X-Thinker-Reason` passam a ser só `default`, `virtual-model` e `direct`, além dos motivos de erro;
   - `X-Thinker-Specificity` deixa de existir.

## Alternativas consideradas

- **Reexibir os dois recursos para todos e documentá-los.** Recusada: são heurísticas de palavras-chave difíceis de prever, que concorrem com os modelos virtuais e que ninguém usava.
- **Manter o código escondido.** Recusada: custo de manutenção no caminho quente do proxy (pontuação a cada pedido `auto` com a opção ligada) e numa dúzia de serviços, sem uso.

## Consequências

- O caminho `auto` fica mais curto: não há pontuação, detecção de categoria nem consulta de momentum.
- Quem quiser um modelo barato para tarefas simples cria um modelo virtual e aponta o harness para ele.
- Clientes que mandavam `X-Thinker-Specificity` ou chamavam `POST /api/v1/routing/resolve` com `recentTiers`/`specificity` continuam aceitos: os campos são ignorados, e a resposta é sempre a do tier `default`.
