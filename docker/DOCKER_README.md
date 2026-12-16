# Thinker

<p>
  <a href="https://hub.docker.com/r/tmsoftbrasil/thinker"><img src="https://img.shields.io/docker/pulls/tmsoftbrasil/thinker?color=2496ED&label=docker%20pulls" alt="Docker pulls" /></a>
  &nbsp;
  <a href="https://github.com/patrickbrandao/thinker/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="Licença MIT" /></a>
</p>

Gateway de LLM open source e auto-hospedado. O Thinker fica entre os seus agentes (Claude Code, Codex, OpenCode, OpenClaw, Hermes, aplicações com SDK) e os provedores de inferência (chaves de API, assinaturas, modelos locais, endpoints customizados), roteia cada requisição para o modelo certo e registra custo, tokens e o corpo completo das chamadas.

O projeto nasceu de um snapshot de [mnfst/llm-gateway](https://github.com/mnfst/llm-gateway) (licença MIT) e evolui de forma independente. A imagem inclui `/app/LICENSE` e `/app/THIRD_PARTY_NOTICES`.

Imagem multi-arquitetura (`linux/amd64` e `linux/arm64`), executada como usuário não-root. Porta padrão: `2099`.

## Instalação rápida

```bash
bash <(curl -sSL https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/install.sh)
```

O instalador baixa o compose, gera os segredos e sobe a stack em `~/thinker`. Flags: `--dir`, `--port`, `--dry-run`, `--yes`, `--upgrade`.

Manualmente, com Compose:

```bash
curl -O https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/docker-compose.yml
curl -O https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/.env.example
cp .env.example .env     # defina BETTER_AUTH_SECRET e THINKER_ENCRYPTION_KEY (openssl rand -hex 32, dois valores diferentes)
docker compose up -d
```

### Primeiro acesso

O cadastro público é fechado. O primeiro administrador precisa do **token de setup** de uso único, impresso no log:

```bash
docker compose logs thinker | grep 'setup token'
```

Abra [http://localhost:2099/setup](http://localhost:2099/setup), informe o token e crie o administrador. Com várias réplicas, cada processo tem o seu token: faça o primeiro setup na réplica cujo log o imprimiu. Para não depender do log, defina o token antes de subir com `THINKER_SETUP_TOKEN` (16+ caracteres). `THINKER_ALLOW_SIGNUP=true` reabre o cadastro depois que o administrador existe.

### Teste

```bash
curl -X POST http://localhost:2099/v1/chat/completions \
  -H "Authorization: Bearer thk_SUA_CHAVE" \
  -H "Content-Type: application/json" \
  -d '{"model": "auto", "messages": [{"role": "user", "content": "Olá"}]}'
```

Conecte um provedor e crie um harness no dashboard para obter a chave `thk_`. O tier `default` do harness precisa de um modelo para o `auto` funcionar.

## Docker Run (com seu PostgreSQL)

```bash
docker run -d \
  -p 2099:2099 \
  -e DATABASE_URL=postgresql://usuario:senha@host:5432/thinker \
  -e BETTER_AUTH_SECRET=$(openssl rand -hex 32) \
  -e THINKER_ENCRYPTION_KEY=$(openssl rand -hex 32) \
  -e BETTER_AUTH_URL=http://localhost:2099 \
  tmsoftbrasil/thinker
```

`THINKER_ENCRYPTION_KEY` é obrigatória, tem 32 caracteres ou mais e precisa ser diferente de `BETTER_AUTH_SECRET`; não há fallback. Guarde-a: sem ela as credenciais armazenadas não podem ser lidas. As migrações rodam a cada boot.

## Tags

- `X.Y.Z`: versão fixa (por exemplo `0.1.0`).
- `X.Y`: último patch da minor (só versões estáveis).
- `latest`: última versão estável.
- `sha-<curto>`: commit exato, para rollback.
- `X.Y.Z-rc.N`: candidatas a release; nunca movem `X.Y` nem `latest`.

## Atualização

```bash
docker compose pull
docker compose up -d
```

Fixe `THINKER_VERSION=<X.Y em uso>` (por exemplo, a versão minor atual em vez de `latest`) no `.env` para controlar quando atualizar. **Atenção:** não faça downgrade para uma versão mais antiga sobre um banco já migrado sem restaurar o backup do PostgreSQL antes. Leia as [notas de release](https://github.com/patrickbrandao/thinker/tree/main/docs/releases) antes de subir de versão.

### Trocar a chave de cifragem (rotação)

Vale para uma rotação e para quem atualiza uma instalação que dependia do antigo fallback para `BETTER_AUTH_SECRET`:

1. Defina a chave nova em `THINKER_ENCRYPTION_KEY`.
2. Defina `THINKER_ENCRYPTION_KEY_PREVIOUS` com a chave antiga (no caso do fallback antigo, o valor de `BETTER_AUTH_SECRET`).
3. Suba e espere no log a mensagem `Secret re-encryption complete` e a linha `Nothing left under an older secret`.
4. Remova `THINKER_ENCRYPTION_KEY_PREVIOUS`.

Chaves de provedores e tokens OAuth são regravados; gravações antigas armazenadas em disco ou S3 não são regravadas e ficam ilegíveis até a retenção apagá-las (no modo padrão `postgres`, ADR 0013, as gravações ficam em JSON legível no banco e não dependem da chave).

## Backup

Os dados ficam no volume `thinker_pgdata` (PostgreSQL, que por padrão também guarda as gravações) e em `thinker_request_recordings` (gravações de versões antigas, movidas para o banco no boot, ou de `THINKER_RECORDING_STORAGE=filesystem`). Guarde também o `.env`.

```bash
docker compose exec -T postgres pg_dump -U thinker thinker > thinker-backup-$(date +%F).sql
```

`docker compose down -v` apaga tudo.

O PostgreSQL é o 18: o volume `thinker_pgdata` é montado em `/var/lib/postgresql` e os dados ficam em `/var/lib/postgresql/18/docker`. Não há migração de um volume PostgreSQL 16 (não existem instalações anteriores); com um volume antigo o PostgreSQL 18 recusa subir. Nesse caso, faça dump, `down -v`, suba de novo e restaure.

## Acesso pela rede e proxy reverso

O compose publica a porta só em `127.0.0.1`. Para exposição direta na LAN (sem proxy reverso), ponha `HOST_BIND_ADDRESS=0.0.0.0`, `TRUSTED_PROXIES=none` e `BETTER_AUTH_URL` com a URL exata do navegador no `.env` (sem `TRUSTED_PROXIES`, clientes em faixas privadas podem forjar `X-Forwarded-For` e contornar ACLs IP). Atrás de proxy reverso, defina `TRUSTED_PROXIES` com o IP exato do proxy e uma `BETTER_AUTH_URL` HTTPS. `BETTER_AUTH_URL` precisa ser alcançável de dentro do container (o MCP busca o JWKS nela). Detalhes: [instalação com Docker](https://github.com/patrickbrandao/thinker/blob/main/docs/usuario/instalacao-docker.md).

## Modelos locais

Em Providers, **Local**, cada tipo (Ollama, LM Studio, llama.cpp, vLLM, SGLang, OpenAI-compatible, SearXNG) aceita vários servidores, cada um com nome, host, porta, prefixo, chave e timeouts próprios. Servidores do host ficam em `host.docker.internal:<porta>`: Ollama 11434, LM Studio 1234, llama.cpp 9931 (8080 em builds antigos), vLLM 8000, SGLang 30000. `OLLAMA_HOST`, `THINKER_LMSTUDIO_BASE_URL`, `THINKER_LLAMACPP_BASE_URL`, `THINKER_VLLM_BASE_URL`, `THINKER_SGLANG_BASE_URL` e `THINKER_LOCAL_OPENAI_BASE_URL` só pré-preenchem um servidor novo. Ligue o servidor em `0.0.0.0`.

## Variáveis de ambiente

As principais:

| Variável | Obrigatória | Padrão | Descrição |
| --- | --- | --- | --- |
| `DATABASE_URL` | Sim | -- | Conexão PostgreSQL (o compose já define). |
| `BETTER_AUTH_SECRET` | Sim | -- | Assinatura de sessões, 32+ caracteres. |
| `THINKER_ENCRYPTION_KEY` | Sim | -- | Cifra credenciais e gravações, 32+ caracteres, diferente de `BETTER_AUTH_SECRET`. |
| `THINKER_ENCRYPTION_KEY_PREVIOUS` | Não | -- | Chave antiga, só durante a rotação. |
| `THINKER_SETUP_TOKEN` | Não | aleatório no log | Token do primeiro setup definido pelo operador (16+ caracteres). Não aparece no log. |
| `THINKER_ALLOW_SIGNUP` | Não | `false` | `true` reabre o cadastro depois do primeiro administrador. |
| `BETTER_AUTH_URL` | Não | `http://localhost:${PORT}` | URL pública, igual à do navegador. |
| `PORT` | Não | `2099` | Porta do servidor e do compose. |
| `THINKER_RECORDING_RETENTION_DAYS` | Não | `30` | Retenção das gravações, em dias. |
| `THINKER_CATALOG_SYNC` | Não | `true` | `false` desliga a busca dos catálogos públicos. |

A referência completa está em [configuração](https://github.com/patrickbrandao/thinker/blob/main/docs/usuario/configuracao.md) e no [`.env.example`](https://github.com/patrickbrandao/thinker/blob/main/docker/.env.example). `NODE_ENV` e `SEED_DATA` são fixos pelo compose.

## Sem telemetria

O container não faz nenhuma chamada de saída por conta própria: sem telemetria de uso, sem verificação de atualização, sem relatório de erros. Ele só contata os provedores que você configurou e os destinos abaixo:

| Destino | Quando |
| --- | --- |
| `openrouter.ai` (`/api/v1/models`) | No boot e uma vez por dia |
| `models.dev` (`/api.json`) | No boot e uma vez por dia |
| `models.opencode.ai` (catálogo do OpenCode e do OpenCode Go) | Só enquanto existe uma conta OpenCode ou OpenCode Go ativa: no boot e a cada 5 minutos (busca condicional) |
| URL de metadados do cliente MCP (CIMD) | Quando um cliente MCP faz login por OAuth: o servidor busca o documento na URL HTTPS que o cliente informa como `client_id`. Só endereços públicos, salvo `THINKER_CIMD_ALLOW_PRIVATE=true`. Desligue o MCP com `MCP_ENABLED=false`. |

`THINKER_CATALOG_SYNC=false` desliga as buscas nos três primeiros destinos (indicado para hosts isolados da internet): os custos passam a vir do snapshot de preços embutido na imagem (OpenRouter e models.dev capturados no dia do build), e o catálogo do OpenCode/OpenCode Go vem do host de inferência do próprio provedor no primeiro uso. Lista completa em [privacidade](https://github.com/patrickbrandao/thinker/blob/main/docs/usuario/privacidade.md).

## Links

- [GitHub](https://github.com/patrickbrandao/thinker)
- [Documentação (PT-BR)](https://github.com/patrickbrandao/thinker/tree/main/docs)
- [Issues](https://github.com/patrickbrandao/thinker/issues)

## Licença

[MIT](https://github.com/patrickbrandao/thinker/blob/main/LICENSE)
