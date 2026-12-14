---
id: local-searxng
categoria: local
entidade: SearXNG
agente: local-searxng
thinker_ids: [searxng]
revisado_em: 2026-12-13
versao_observada: 2026.12.12+24d2ed53d (imagem `searxng/searxng:latest` em contêiner descartável)
---

# SearXNG (buscador auto-hospedado)

Especificação mantida pelo agente `local-searxng` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Não é um runtime de modelos: é um metabuscador. O Thinker o cadastra como servidor local porque a forma é a mesma (endereço próprio, sem custo, teste de conexão).

## Resumo

- `POST /search` com formulário (`q`, `format=json`, ...). Sem autenticação própria.
- **O JSON vem desligado**: sem `json` em `search.formats` do `settings.yml`, a resposta é 403 (página HTML).
- Não há filtro de domínio, de datas nem número de resultados.
- Motor fora do ar **não é erro HTTP**: a resposta é 200 com `results` vazio e os nomes em `unresponsive_engines`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| API de busca | <https://docs.searxng.org/dev/search_api.html> | 2026-12-13 |
| `settings.yml`, seção `search` | <https://docs.searxng.org/admin/settings/settings_search.html> | 2026-12-13 |
| Limitador | <https://docs.searxng.org/admin/searx.limiter.html> | não lido nesta revisão |
| Código | <https://github.com/searxng/searxng> | 2026.12.12 |

## Contrato

### Rede e Docker

`docker run -p 8080:8080 searxng/searxng`. O contêiner escuta na 8080; a instalação comum, na 8888. Para ligar o JSON:

```yaml
use_default_settings: true
search:
  formats:
    - html
    - json
```

### Formato na rede

#### `GET /config`

| Campo | Regra | Fonte | Ao vivo |
|---|---|---|---|
| `version`, `instance_name`, `engines[]`, `categories`, `locales`, `limiter` | JSON, responde mesmo com o formato JSON desligado | contêiner | sonda 2026-12-13 |

#### `GET` ou `POST /search`

| Campo | Regra | Fonte | Ao vivo |
|---|---|---|---|
| `q` | obrigatório; vazio com JSON ligado dá 400 `{"error": "No query"}` sem consultar motor algum | contêiner | sonda 2026-12-13 |
| `format` | `json`; desligado dá 403, com ou sem `q` | docs, contêiner | sonda 2026-12-13 |
| `time_range` | `day`, `week`, `month`, `year`; a documentação não cita `week`, mas ele é aceito; `hour` dá 400 | contêiner | sonda 2026-12-13 |
| `language` | `pt`, `pt-BR`, `all`; código inválido dá 400 | contêiner | sonda 2026-12-13 |
| `categories` | `general`, `news`, ... | docs | sonda 2026-12-13 |
| `pageno`, `safesearch` | página e 0 a 2 | docs | não verificado em produção |
| resposta | `query`, `results[]`, `answers[]`, `suggestions[]`, `corrections[]`, `infoboxes[]`, `unresponsive_engines[]` | contêiner | sonda 2026-12-13 |
| `results[]` | `title`, `url`, `content`, `publishedDate` (null ou ISO), `engine`, `engines[]`, `score`, `category` | contêiner | sonda 2026-12-13 (só `publishedDate: null` foi visto) |
| `unresponsive_engines[]` | pares `[nome, motivo]` | contêiner | sonda 2026-12-13 |

## Como o Thinker implementa hoje

- Tipo local `searxng` (`common/constants/local-servers.ts`): porta 8080, `THINKER_SEARXNG_BASE_URL`, um modelo `searxng` com saída `search`.
- Teste de conexão (`local-server-probe.ts`): `/config` e depois `/search?format=json` sem `q`; 403 vira a instrução de ligar o JSON, 429 a de afrouxar o limitador.
- `routing/services/search-services.ts`: domínios entram na consulta (`site:`, `-site:`) e são conferidos na resposta, assim como as datas e o número de resultados. Com filtro de data, resultado sem data é descartado.
- Zero resultados com motor fora do ar falha a rota e passa para a próxima.

## Lacunas

- `POST /v1/web/fetch` não tem equivalente no SearXNG.
- Chave de API por proxy reverso só sai como `Authorization: Bearer`.

## Histórico

- 2026-12-13: criação, com a entrada do SearXNG no Thinker.
