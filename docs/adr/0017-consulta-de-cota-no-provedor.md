# ADR 0017 — Consulta de cota no host do provedor não é phone-home

- **Status:** aceito
- **Data:** 2026-12-07
- **Relacionado:** [ADR 0003](0003-excecao-catalogos-publicos.md) (lista de destinos fora dos provedores), [ADR 0009](0009-opencode-catalogo-proprio-e-modelos-gratuitos.md), [ADR 0012](0012-urls-editaveis-por-conta.md)

## Contexto

A regra "sem phone-home" diz que o Thinker não faz chamadas de saída próprias: o tráfego vai só para os provedores que o operador configurou, mais a exceção do ADR 0003. Até aqui o Thinker só sabia que uma conta estava sem cota quando uma requisição de inferência falhava. Vários provedores expõem a cota, os créditos ou o saldo da conta em uma rota própria, lida com a mesma credencial da inferência: `GET /inference/go/v1/usage` (OpenCode Go), `GET /api/balance` (Ollama Cloud), `GET /user/balance` (DeepSeek), `GET /api/v1/key` (OpenRouter), `GET /api/oauth/usage` (Claude), `GET /wham/usage` (ChatGPT/Codex) e outras. A pesquisa está em `docs/externos/` (seção "Cotas, créditos e saldo" de cada dossiê).

Consultar essas rotas é uma chamada que o usuário não pediu de forma direta, então cabe decidir se ela fere a regra.

## Decisão

1. **Consultar a cota de uma conexão no host do próprio provedor, com a credencial que a conexão já guarda, é tráfego do provedor, não phone-home.** Fica na mesma categoria da descoberta de modelos e da renovação de token: só existe enquanto a conexão existe, vai para quem o operador já escolheu como destino e não leva nenhum dado além da credencial que aquele host já recebe na inferência. Não entra na lista de destinos do ADR 0003 e não precisa de novo ADR por provedor.
2. **Limites que mantêm a decisão válida:**
   - Só rotas de leitura de uso, cota, créditos ou saldo. **Nunca uma sonda de inferência** (por exemplo `max_tokens: 1`) para medir cota.
   - Só o host do provedor da conexão (o de inferência ou o host de conta do mesmo provedor que o cliente oficial usa, como `ollama.com`, `api.github.com` para o Copilot ou `huggingface.co`). Nenhum terceiro.
   - Só a credencial da própria conexão. Rotas que exigem outra credencial (chave de administração, AK/SK, IAM, cookie de sessão web) ficam fora.
   - Com URL de inferência sobrescrita ([ADR 0012](0012-urls-editaveis-por-conta.md)), a credencial pertence àquele destino: a consulta é reescrita para o mesmo host quando a rota mora no host de inferência, e não é feita quando moraria em outro host.
   - A consulta sai pela mesma cadeia de Servidores Proxy da conexão e, nas rotas não documentadas lidas dos clientes oficiais, com a mesma identidade de cliente que o Thinker já envia na inferência.
3. **Quando consulta:** sob demanda (painel **Quota** da conexão e botão Refresh), periodicamente só para conexões que o proxy usou nas últimas 24 h (padrão 10 min, `THINKER_QUOTA_POLL_INTERVAL_MINUTES`, respeitando o intervalo mínimo de cada provedor) e alguns segundos depois de um erro de cota, para saber quando a conta volta. Falha é silenciosa, com backoff exponencial; 401/403 marcam a consulta como indisponível para aquela credencial e ela só é tentada de novo horas depois.
4. **Chave geral:** `THINKER_QUOTA_POLLING=false` desliga todas as consultas (periódicas, sob demanda e após erro). A leitura passiva de cabeçalhos e corpos das respostas de inferência continua, porque não gera tráfego.

## Alternativas consideradas

- **Só leitura passiva** (cabeçalhos e erros). Não gera tráfego, mas cobre poucos provedores e nunca diz quando uma conta esgotada voltou sem gastar uma requisição do usuário.
- **Desligado por padrão.** Mais conservador, mas o painel ficaria vazio na maioria das instalações e o cooldown de cota continuaria cego. Como o destino é o mesmo da inferência, o custo de privacidade é nulo.
- **Sonda de inferência mínima.** Rejeitada: gasta cota, pode custar dinheiro e é indistinguível de uso real para o provedor.

## Consequências

- Uma instalação padrão passa a fazer, por conexão em uso, uma consulta de cota a cada 10 minutos no host do provedor. Quem não quer isso define `THINKER_QUOTA_POLLING=false`.
- O `reviewer` e o teste de egresso tratam esses destinos como tráfego de provedor: aparecem só com uma conexão daquele provedor cadastrada e em uso, ou quando o usuário abre o painel.
- Um adaptador novo precisa caber nos limites do item 2; se não couber (outro host, outra credencial), exige ADR próprio.
- As rotas não documentadas (lidas dos clientes oficiais de assinatura) entram pela mesma regra: mesmo host, mesma credencial, mesma identidade de cliente da inferência. Como podem mudar sem aviso, os parsers são tolerantes e uma resposta inesperada só deixa o painel sem aquele número.
- A fase que usaria credenciais extras de administração ou de nuvem (chaves admin, AK/SK, IAM) não está coberta por esta decisão e não foi implementada.
