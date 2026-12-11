# ADR 0019 — Modelos virtuais globais

- **Status:** aceito
- **Data:** 2026-12-11
- **Relacionado:** [ADR 0004](0004-modelos-virtuais-por-harness.md) (modelos virtuais por harness), [ADR 0011](0011-status-de-rota-e-fora-de-servico.md) (status de rota), [ADR 0014](0014-cadeias-com-ate-10-modelos.md) (tamanho da cadeia)

## Contexto

O [ADR 0004](0004-modelos-virtuais-por-harness.md) criou os modelos virtuais dentro de cada harness. Quem usa a mesma cadeia em vários harnesses (por exemplo um `haiku` barato) precisa recriá-la e mantê-la à mão em cada um.

As decisões abaixo foram tomadas com o mantenedor em 11/12/2026.

## Decisão

### 1. Conceito e termos

| Termo (docs)             | Na UI                | O que é                                                                   |
| ------------------------ | -------------------- | ------------------------------------------------------------------------- |
| Modelo virtual global    | Global virtual model | Cadeia definida uma vez por organização, em Modelos de IA → Modelos virtuais |
| Modelo virtual vinculado | Linked               | Apontamento de um harness para um global                                  |
| Modelo virtual local     | Local                | O modelo virtual do ADR 0004, criado no próprio harness                   |
| Apelido                  | Alias                | Nome que o vínculo publica no harness                                     |

O vínculo é uma **referência viva**, não uma cópia: editar o global muda na hora todos os harnesses vinculados. Por isso o termo "template" foi descartado.

No menu Provedores, o item "Modelos" passa a se chamar **Catálogo de modelos** e ganha abaixo o item **Modelos virtuais**.

### 2. Dados

- Tabela nova `global_virtual_models`, por organização (`tenant_id`), com as mesmas colunas de cadeia e opções de `virtual_models`, mais `all_harnesses`. Nome único por organização, sem diferenciar maiúsculas.
- `virtual_models.global_id` (nulo nos locais). A linha do vínculo guarda só o apelido (`name`), a ordem e o ligado/desligado. A cadeia e as opções vêm do global: `VirtualModelService.list` as sobrepõe na leitura, então o proxy, o `/v1/models` e as listagens continuam lendo uma linha de `virtual_models` por nome.
- Um harness tem no máximo um vínculo por global (`UNIQUE (agent_id, global_id)`). Apagar o global apaga os vínculos.

### 3. O que o harness pode mudar no vínculo

Só o apelido, a ordem e o ligado/desligado. Qualquer escrita na cadeia ou nas opções de um vínculo devolve 409. O vínculo só atende enquanto ele **e** o global estão ligados.

### 4. Provedores: o global ignora a restrição do harness

Esta é a mudança em relação ao ADR 0004, que só aceita rotas de provedores habilitados no harness.

- As rotas de um global são validadas contra **todas as conexões da organização**.
- Um vínculo ligado a um global ligado **concede ao harness as conexões que a cadeia usa** (por provedor e tipo de autenticação), mesmo que o operador não as tenha habilitado ali. A concessão é aplicada nos dois filtros de provedores habilitados (`ProviderKeyService` e `ModelDiscoveryService`, via `routing-core/global-virtual-grants.ts`).
- Consequência aceita: enquanto o vínculo existir, os outros modelos dessas conexões também ficam alcançáveis pelo harness (ID explícito e listagem `open`). Desligar ou remover o vínculo retira a concessão.

A alternativa de pular rotas de provedores não habilitados foi recusada pelo mantenedor: o objetivo é configurar a cadeia uma única vez.

### 5. "Disponível em todos os harnesses"

Com `all_harnesses`, todo harness da organização (menos o Playground) recebe o vínculo, inclusive os criados depois: o vínculo que falta é criado na primeira leitura dos modelos virtuais do harness. Nesse modo o harness pode desligar ou renomear o vínculo, mas não removê-lo nem convertê-lo em local.

Quando o nome já está em uso no harness, o vínculo nasce **desligado** com o apelido `<nome>.global`. O mesmo vale ao vincular vários harnesses de uma vez pela tela do global. Ao vincular um harness só, o conflito devolve 409 e o operador escolhe o apelido.

### 6. Promover e converter

- **Promover local a global:** cria o global com o nome e a cadeia do local e deixa um vínculo no lugar. Os parâmetros por modelo do local são apagados.
- **Converter em local:** copia a cadeia e as opções do global para a linha do harness e solta o vínculo. Rotas de provedores não habilitados no harness ficam na cadeia e aparecem como fora de serviço ([ADR 0011](0011-status-de-rota-e-fora-de-servico.md)).

### 7. Demais regras

- "Continuar no Default" fica no global e usa o tier Default de cada harness vinculado.
- A requisição grava em `agent_messages` o id do vínculo e o apelido usado no harness.
- Parâmetros por modelo definidos no global ficam fora desta versão.
- Toda escrita em um global invalida o cache de roteamento dos harnesses vinculados.

### 8. API

- `GET|POST /api/v1/global-virtual-models`, `PUT|DELETE /api/v1/global-virtual-models/:id`. O `PUT` aceita qualquer subconjunto dos campos; `agents` (nomes de harness) define o conjunto vinculado.
- `POST /api/v1/routing/:agentName/virtual-models/link` (`{ global_id, name? }`), `.../:id/promote` e `.../:id/detach`.

## Consequências

- Uma cadeia compartilhada é mantida em um só lugar.
- Habilitar provedores por harness deixa de ser uma barreira absoluta: um vínculo abre as conexões da cadeia global para aquele harness.
- A leitura dos modelos virtuais de um harness faz uma consulta a mais (falta de cache) para os vínculos de "todos os harnesses", e os filtros de provedores habilitados fazem uma consulta a mais pelas concessões; os dois resultados ficam nos caches por harness já existentes.
