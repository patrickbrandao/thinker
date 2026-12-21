# Instalação com Docker

A instalação oficial do Thinker é Docker/Compose: a imagem `tmsoftbrasil/thinker` (`linux/amd64` e `linux/arm64`) e um PostgreSQL 18. Não há instalação via npm.

## Requisitos

- Docker Engine 20.10 ou mais novo (Docker Desktop serve) com o plugin `docker compose`.
- `bash`, `curl` e `openssl` para o instalador.
- A porta `2099` livre no host (ou outra, veja [Porta](#porta-e-acesso-pela-rede)).

## Opção 1: instalador (recomendado)

```bash
bash <(curl -sSL https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/install.sh)
```

O script baixa o `docker-compose.yml` e o `.env.example`, gera `BETTER_AUTH_SECRET` e `THINKER_ENCRYPTION_KEY` (dois valores diferentes) num `.env`, e sobe a stack. A primeira subida baixa a imagem e o PostgreSQL; dê alguns minutos.

Para revisar o script antes de rodar:

```bash
curl -sSLO https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/install.sh
less install.sh
bash install.sh
```

Flags úteis: `--dir <caminho>` (padrão `$HOME/thinker`), `--port <n>`, `--dry-run`, `--yes` (sem confirmação) e `--upgrade` (veja [Atualização](#atualização)). Rodar o instalador de novo num diretório já instalado retoma a instalação sem tocar no compose nem nos segredos.

## Opção 2: Compose manual

```bash
mkdir thinker && cd thinker
curl -O https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/docker-compose.yml
curl -O https://raw.githubusercontent.com/patrickbrandao/thinker/main/docker/.env.example
cp .env.example .env
```

Edite o `.env` e defina duas variáveis obrigatórias, com valores **diferentes**:

```bash
openssl rand -hex 32   # BETTER_AUTH_SECRET
openssl rand -hex 32   # THINKER_ENCRYPTION_KEY
```

- `BETTER_AUTH_SECRET` assina as sessões (mínimo de 32 caracteres).
- `THINKER_ENCRYPTION_KEY` cifra em repouso as chaves de provedores, os tokens OAuth e as gravações de requisições. É obrigatória, tem no mínimo 32 caracteres, deve ser diferente de `BETTER_AUTH_SECRET` e **não há fallback**: sem ela o servidor se recusa a iniciar.

Suba a stack:

```bash
docker compose up -d
docker compose logs -f thinker
```

As migrações rodam sozinhas a cada boot.

## Primeiro acesso: o token de setup

O cadastro público é fechado. Enquanto não existe nenhum usuário, o Thinker gera um **token de setup de uso único** e o imprime no log do servidor. Para achá-lo:

```bash
docker compose logs thinker | grep 'setup token'
```

A linha tem o formato `No admin account exists yet. Open /setup and enter this one-time setup token: <token>`. Abra [http://localhost:2099/setup](http://localhost:2099/setup), informe o token e crie a conta de administrador. O token deixa de valer assim que o primeiro administrador existe.

Para escolher o token em vez de procurá-lo no log, defina `THINKER_SETUP_TOKEN` no `.env` antes de subir (mínimo de 16 caracteres; gere com `openssl rand -hex 24`). O log então só avisa que o token vem dessa variável, sem imprimi-lo, e ele vale em todas as réplicas.

Sem `THINKER_SETUP_TOKEN`, se o container reiniciar antes do setup, um token novo é impresso (o token fica só na memória do processo). Depois do primeiro administrador, o cadastro público continua fechado e o admin da instância cria contas em **Usuários** (veja [Organizações](organizacoes.md)). Se precisar reabrir o cadastro público por e-mail e login social temporariamente, defina `THINKER_ALLOW_SIGNUP=true` e desligue depois (veja [Configuração](configuracao.md)).

> **Várias réplicas:** cada processo guarda o seu próprio token. Num deploy com mais de uma réplica, faça o primeiro setup na réplica cujo log imprimiu o token, ou defina `THINKER_SETUP_TOKEN` (que vale em todas as réplicas), ou rode com uma única réplica até o administrador existir. Em deploys assim, desligue as migrações nas demais com `RUN_MIGRATIONS_ON_BOOT=false`; por padrão as gravações já ficam no PostgreSQL compartilhado (ADR 0013), ou use `THINKER_RECORDING_STORAGE=s3` se preferir armazenamento de objetos.

Depois do setup, siga [Primeiros passos](primeiros-passos.md).

## Porta e acesso pela rede

Por padrão o compose publica a porta só em `127.0.0.1`. Para mudar:

```env
# .env
PORT=8080                  # muda a porta publicada e a interna (o instalador faz isso com --port)
HOST_BIND_ADDRESS=0.0.0.0  # expõe na LAN
BETTER_AUTH_URL=http://192.168.1.20:8080
```

`BETTER_AUTH_URL` precisa ser exatamente a URL que você digita no navegador (host e porta); se não for, o login falha com "Invalid origin". Se a mesma instância responde em mais de um domínio, liste os extras em `BETTER_AUTH_ALLOWED_HOSTS`.

**`BETTER_AUTH_URL` deve ser alcançável de dentro do container.** A verificação de token do servidor MCP busca o JWKS nessa URL. Se ela não resolve de dentro do container (porta do host diferente da interna sem `PORT` correspondente, ou URL pública que o container não alcança), as chamadas MCP respondem `401 no token payload`. Atrás de um proxy reverso, garanta a resolução do nome ou o hairpin NAT.

## Proxy reverso com HTTPS

1. Aponte o proxy para `127.0.0.1:2099` (ou a porta escolhida).
2. No `.env`, ponha a URL pública em `BETTER_AUTH_URL` (por exemplo `https://thinker.exemplo.com`).
3. Confira de onde vem o IP do cliente. O Thinker só lê `X-Forwarded-For` (percorrido da direita para a esquerda, pulando proxies confiáveis) e, na falta dele, `X-Real-IP` quando a conexão TCP chega de um proxy confiável; de qualquer outro endereço, esses cabeçalhos são ignorados e vale o IP da conexão. Sem `TRUSTED_PROXIES`, são confiáveis as faixas privadas e reservadas (RFC 1918, CGNAT `100.64.0.0/10`, loopback, link-local, ULA IPv6 etc.).

   **Responsabilidade do administrador:** se clientes reais podem chegar ao Thinker com IP dentro dessas faixas (VPN, Tailscale, CGNAT, LAN corporativa, outros contêineres na mesma rede, ou a porta publicada pelo Docker, que entrega a conexão pelo gateway da bridge), defina `TRUSTED_PROXIES` com o IP exato do proxy reverso, por exemplo `TRUSTED_PROXIES=172.30.0.2`. Com valor, a lista padrão é desconsiderada por completo. O ideal é o contêiner não publicar porta e só o proxy alcançá-lo.

   Cada requisição registra os dois endereços: `client_ip` (o deduzido), `client_ip_source` (`x-forwarded-for`, `x-real-ip` ou `tcp`) e `peer_ip` (a conexão TCP, isto é, o proxy). Eles aparecem nos logs de erro e de limite de taxa, na atribuição de cada requisição do gateway e, nas sessões de login, em `ipAddress`, `ipAddressSource` e `peerIpAddress`. O boot informa no log qual lista está em uso.
4. Para streaming (SSE), desligue o buffering de resposta no proxy.

Sem HTTPS o servidor avisa no boot que não pode enviar HSTS. Numa LAN só com HTTP, `THINKER_DISABLE_HSTS=1` silencia o aviso. O servidor MCP exige `BETTER_AUTH_URL` em HTTPS (ou localhost); com uma URL HTTP de LAN ele se desliga sozinho.

## Atualização

Não há aviso de nova versão (o produto não consulta a internet por conta própria). Acompanhe as [notas de release](../releases/).

```bash
cd ~/thinker
docker compose pull
docker compose up -d
```

Ou, para também substituir o compose gerenciado com backup (incluindo `pg_dump` automático; use `--no-backup` para pular) e rollback da imagem em caso de falha: `bash install.sh --upgrade` (com `--dir` se não for `~/thinker`). Para controlar quando atualizar, fixe `THINKER_VERSION=<X.Y em uso>` no `.env` (nunca volte para uma versão anterior sobre um banco já migrado sem restaurar o backup). Tags publicadas: `X.Y.Z`, `X.Y`, `latest` e `sha-<curto>`; versões `-rc.N` nunca movem `X.Y` nem `latest`.

Veja as notas de cada versão para mudanças que pedem ação, em especial [0.1.0](../releases/0.1.0.md).

## Rotação da chave de cifragem

Para trocar `THINKER_ENCRYPTION_KEY`, o mesmo procedimento vale para uma rotação comum e para instalações antigas que dependiam do fallback para `BETTER_AUTH_SECRET`:

1. Gere a chave nova (`openssl rand -hex 32`) e ponha em `THINKER_ENCRYPTION_KEY`.
2. Ponha a chave antiga em `THINKER_ENCRYPTION_KEY_PREVIOUS`. Se a instalação usava o fallback, a chave antiga é o valor de `BETTER_AUTH_SECRET`.
3. Reinicie (`docker compose up -d`) e espere o log `Secret re-encryption complete` e a linha `Nothing left under an older secret — THINKER_ENCRYPTION_KEY_PREVIOUS can be removed.` (`docker compose logs thinker | grep -i 're-encryption\|Nothing left'`).
4. Remova `THINKER_ENCRYPTION_KEY_PREVIOUS` do `.env` e reinicie.

Chaves de provedores e tokens OAuth são regravados com a chave nova. **Gravações em disco ou S3 não são regravadas:** nesse modo, o que foi gravado sob a chave antiga fica ilegível (o dashboard mostra como indisponível) até a retenção apagá-lo. No modo padrão (`postgres`, ADR 0013), as gravações ficam no PostgreSQL em JSON legível e não dependem da chave de cifragem.

## Backup

Por padrão (ADR 0013), todo o estado — incluindo as gravações de requisições (`provider_attempt_recordings`, em JSON legível **com os prompts completos**) — fica no volume `thinker_pgdata` e **entra no `pg_dump` do PostgreSQL**. Trate o dump como dado sensível antes de compartilhá-lo. O volume `thinker_request_recordings` só guarda gravações de versões anteriores (movidas automaticamente para o banco no boot) ou quando `THINKER_RECORDING_STORAGE=filesystem` é escolhido explicitamente. Guarde também o `.env`: sem a `THINKER_ENCRYPTION_KEY` as credenciais armazenadas não podem ser lidas.

```bash
cd ~/thinker
docker compose exec -T postgres pg_dump -U thinker thinker > thinker-backup-$(date +%F).sql
```

Restauração numa stack nova:

```bash
docker compose up -d postgres
cat thinker-backup-AAAA-MM-DD.sql | docker compose exec -T postgres psql -U thinker thinker
docker compose up -d
```

`docker compose down` mantém os dados; `docker compose down -v` **apaga tudo**.

## PostgreSQL 18

A stack usa o PostgreSQL 18 (`postgres:18-alpine`, fixado por digest). A partir do 18, a imagem oficial guarda os dados em `/var/lib/postgresql/18/docker` e o volume `thinker_pgdata` é montado em `/var/lib/postgresql` (antes era `/var/lib/postgresql/data`). Os volumes novos já nascem com checksums de dados ligados.

**Não há migração de dados de um volume PostgreSQL 16**: o Thinker não tem instalações anteriores com o 16. Se um volume antigo for montado, o contêiner do PostgreSQL 18 recusa subir (mensagem `there appears to be PostgreSQL data in: /var/lib/postgresql`) em vez de apagar ou ignorar os dados. Para quem testou uma versão anterior: faça o dump com a stack antiga, apague o volume (`docker compose down -v`), suba a stack nova e restaure o dump (veja [Backup](#backup)).

## Quem vem do Manifest

O 0.1 só suporta instalação nova. O projeto Compose, o usuário e o banco do PostgreSQL agora se chamam `thinker`, então os volumes são novos e os dados antigos não aparecem. Detalhes em [Notas de release 0.1.0](../releases/0.1.0.md).

## Modelos locais

O container alcança servidores no host por `host.docker.internal:<porta>`. Veja [Provedores e roteamento](provedores-e-roteamento.md#modelos-locais).
