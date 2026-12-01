# ADR 0016: modelos gratuitos do OpenCode só para o próprio OpenCode

- Status: aceita (atualizada em 2026-12-01: exceção explícita para modelos de decisão gratuitos como `jev-1.13-free`, que respondem HTTP 200 sem restrição de app)
- Data: 2026-11-30
- Altera: [ADR 0009](0009-opencode-catalogo-proprio-e-modelos-gratuitos.md), itens 4 e 5 e o risco "Identidade de cliente"

## Contexto

O ADR 0009 apostava que, enviando os headers do cliente OpenCode (`User-Agent: opencode/...`, `x-opencode-client`, `x-opencode-session`), o Thinker conseguiria usar a chave `public` dos modelos gratuitos a partir de qualquer harness. Na prática nenhum modelo gratuito respondeu pelo Thinker. A pesquisa de 2026-11-30 ([api-opencode](../externos/api/api-opencode.md), lacuna G7, issue #573) mostrou:

- Os headers não decidem. Com todos os headers do cliente 2.4.3, ou sem nenhum, o servidor devolve o mesmo 429 `FreeUsageLimitError` ("Free models work in OpenCode").
- O servidor reconhece o app pelo corpo do pedido, pelo prompt de sistema e pelo conjunto de ferramentas do OpenCode (relato da comunidade, não confirmado no código, que é privado). Fazer outro harness passar exigiria forjar esse prompt e essas ferramentas, o que altera o pedido do usuário e contraria os termos do OpenCode.
- O catálogo ainda listava 44 modelos aposentados com preço zero, que inflavam a lista "grátis" (corrigido na v0.47.6, issue #574).

## Decisão

1. **A chave `public` só é usada em pedidos de chat/geração que vêm do app OpenCode**, reconhecidos pelo `User-Agent: opencode/<canal>/<versão>/<nome>` que o OpenCode envia ao Thinker (`routing/proxy/opencode-free-caller.ts`). **Exceção (2026-12-01):** modelos de decisão gratuitos (`output_modality: 'decisions'`, ex.: `jev-1.13-free`) respondem HTTP 200 com a chave `public` para qualquer harness e ficam liberados nas rotas de decisão.
2. **Nesses pedidos o Thinker envia a identidade real do chamador**: `User-Agent`, `x-opencode-client` e os headers de sessão e projeto que vieram do OpenCode substituem os sintéticos do Thinker. O corpo segue como em qualquer rota no mesmo formato: prompt de sistema e ferramentas não mudam.
3. **Pedidos de outros harnesses pulam a rota localmente**, sem chamar o OpenCode e sem gastar a cota gratuita compartilhada: a tentativa vira 403 local ("uses the free public key, which OpenCode serves only to the OpenCode app") e a cadeia segue para a próxima rota.
4. **O formulário da conta avisa** que a conta com `public` atende só pedidos do OpenCode e que uma chave de API libera todos os modelos para qualquer harness.
5. Contas com chave real (paga ou Go) não mudam: continuam usando a identidade do cliente OpenCode do ADR 0009 item 5, para qualquer harness.

## Consequências

- Uma rota ou modelo virtual que use um modelo gratuito do OpenCode passa a ser útil só para o OpenCode; para os outros harnesses ela é pulada como se estivesse fora de serviço. Quem quer gratuitos para outros harnesses precisa de outro provedor.
- O Playground e chamadas de outros clientes com a conta `public` recebem o 403 local quando ela é a única rota.
- Um 429 `FreeUsageLimitError` que ainda chegue (agora só em pedidos do OpenCode) continua tratado como cota esgotada, como no ADR 0009 item 7.
