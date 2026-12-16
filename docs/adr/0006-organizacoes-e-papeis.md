# ADR 0006 — Organizações, papéis e contas

- **Status:** aceito; item 6 alterado pelo [ADR 0010](0010-contas-so-pelo-super-usuario.md), que deixa só o super usuário (admin da instância) criar contas
- **Data:** 2026-10-27
- **Issues:** milestone v0.3 (#78, #102, #131); decisões em `docs/decisoes-iniciais.md` §2

## Contexto

Herdado do upstream, cada usuário do Better Auth tem no máximo um tenant (`tenants.owner_user_id`, índice único parcial). Todo recurso (agentes, provedores, roteamento, mensagens, notificações) é escopado por `tenant_id`, e a resolução usuário → tenant acontece num lugar só: `TenantCacheService.resolve()`, chamado pelo `SessionGuard`. As chaves de CLI (`api_keys`) já carregam o `tenant_id` direto. Não existe conceito de admin da instância: o primeiro usuário é criado pelo assistente `/setup` e o cadastro fica fechado (`THINKER_ALLOW_SIGNUP`).

A v0.3 precisa de organizações com membros e papéis, gestão de contas pelo admin, e de regras para quem pode apontar o gateway para a rede interna (#78) ou para os runners locais do host (#102).

## Decisão

1. **Organização = tenant.** A tabela `tenants` continua sendo a unidade de escopo; nenhuma consulta escopada muda. O nome visível é `tenants.organization_name` (o `name` interno continua único). `owner_user_id` fica como legado e deixa de ser lido na resolução.
2. **Membros:** tabela `organization_members (tenant_id, user_id, role, created_at)`, chave `(tenant_id, user_id)`. Um usuário pode estar em várias organizações. Papéis: `owner`, `admin`, `member`, `viewer`.
3. **Perfil do usuário:** tabela `user_profiles (user_id PK, is_instance_admin, must_change_password, active_tenant_id)`. A migração marca como admin da instância o usuário mais antigo e cria um membro `owner` para cada `owner_user_id` existente.
4. **Organização ativa:** o `SessionGuard` resolve `(tenantId, role)` a partir do cabeçalho `X-Thinker-Organization` (enviado pelo dashboard), senão `user_profiles.active_tenant_id`, senão a primeira associação. Pedir uma organização da qual o usuário não é membro devolve 403, exceto para o admin da instância, que entra em qualquer organização como `owner`. `TenantContext` ganha `role` e `isInstanceAdmin`. Uma chave de gestão (`api_keys`: chave admin `thk_adm_` ou token `thk_pat_` do `thinker login`) representa o usuário que a criou: nas rotas escopadas pela organização ativa, vale na organização da chave com o papel atual dele ali (sem associação, a chave é recusada); nas rotas com organização explícita (`/api/v1/organizations/:id/*`) e nas de instância (`/api/v1/admin/*`), vale o papel dele em cada organização e o seu `isInstanceAdmin`, que é o que os comandos `thinker org` e `thinker user` usam. Quem guarda uma chave guarda a conta inteira (decisão de 2026-11-07).
5. **Permissões** (um `RolesGuard` global lê o `TenantContext`):

   | Ação | viewer | member | admin | owner |
   |---|---|---|---|---|
   | Ler dashboards, analytics, logs | sim | sim | sim | sim |
   | Criar/editar agentes e chaves de agente, playground | — | sim | sim | sim |
   | Provedores, credenciais, roteamento, notificações | — | — | sim | sim |
   | Gerenciar membros e criar contas na organização | — | — | sim (não toca owners) | sim |
   | Apagar ou renomear a organização | — | — | — | sim |

   Por padrão, todo método que não é `GET`/`HEAD` exige `member`; os controllers de provedores, credenciais, roteamento e notificações exigem `admin` (`@MinRole('admin')`); os endpoints de instância exigem `isInstanceAdmin`. O MCP e a CLI passam pelos mesmos controllers e serviços. Emenda de 2026-12-16: cabeçalhos de requisição (`request_headers`) e metadados de origem de rede e cliente (`client_ip` na listagem/CSV/MCP e `clientIp`, `clientIpSource`, `peerIp`, `peerPort` e `userAgent` em `caller_attribution`) seguem o mesmo corte de visibilidade — só `admin`, `owner` e o admin da instância os recebem; `member` e `viewer` veem apenas os campos não sensíveis de atribuição (como `sdk`, `appName`) e `client_ip: null`. Esses cinco campos em `caller_attribution` também são removidos pela rotina de retenção de logs junto de `request_headers`, `request_params` e `timeline`.
6. **Contas:** sem cadastro aberto e sem convites. O admin da instância cria contas e organizações; owner/admin de uma organização cria contas dentro dela. A conta nasce com uma senha temporária gerada pelo servidor, mostrada uma única vez, e `must_change_password=true`: até a troca, só `GET /api/v1/me`, a troca de senha e o logout respondem (os demais devolvem 403 com `code: "password_change_required"`). O admin da instância pode redefinir a senha de qualquer conta (gera outra senha temporária).
7. **URLs privadas e runners locais (#78, #102):** `THINKER_PROVIDER_PRIVATE_URLS=allow|admin-only|deny`, padrão `admin-only`. Com `admin-only`, só o admin da instância e o owner da organização cadastram provedor custom com URL privada/LAN ou conectam Ollama, LM Studio e llama.cpp; os demais recebem 400 na URL privada e 403 (`private_destination_forbidden`) no runner local. Provedores já cadastrados continuam funcionando. Com `deny`, ninguém. A regra vale também na conexão, não só no cadastro (emenda de 2026-11-07): cada provedor customizado e cada base URL de conta guarda o que a política permitiu a quem a salvou (`allow_private_destination`), e uma URL salva sem essa permissão não chega a endereço privado nem depois de uma troca de DNS. As linhas anteriores à emenda ficam com permissão, para continuarem funcionando. A proteção contra metadados de nuvem continua valendo em qualquer modo. Emenda de 2026-11-21: a regra vale também para os gatilhos de eventos (webhook, GELF HTTP, syslog, RELP e GELF por UDP/TCP), que guardam a permissão em `triggers.allow_private_destination` e a aplicam a cada entrega. Emenda de 2026-12-16: em `tenant_providers`, a permissão de destino privado é gravada por slot de URL em `url_overrides_private` (`slotId -> boolean`), de modo que a edição de um slot por `owner` nunca promove para destino privado outro slot gravado anteriormente por `admin`, nem a edição de um `admin` invalida slots privados de um `owner`; slots sem entrada caem no booleano legado `allow_private_destination`. Na mesma data, a política passa a valer também para o host dos servidores proxy de saída (`proxy_servers.allow_private_destination`, padrão `true` para registros anteriores à migração; `publicOnlyLookup` na conexão quando `false`) e para a URL alvo do teste de proxy (`POST /api/v1/proxy-servers/:id/test`).

## Consequências

- Nenhuma consulta de recurso muda: o escopo continua `tenant_id`, e a troca é só na resolução e na autorização.
- O dashboard ganha seletor de organização, páginas de membros e de contas (admin da instância) e a tela de troca de senha obrigatória.
- Instalações existentes migram sem perda: cada dono vira `owner` da sua organização, e o usuário mais antigo vira admin da instância.
- Orçamentos por organização e membro ficam para a v0.4 e se apoiam em `organization_members`.
