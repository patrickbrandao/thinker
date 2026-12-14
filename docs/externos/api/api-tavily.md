---
id: api-tavily
categoria: api
entidade: Tavily
agente: api-tavily
thinker_ids: [tavily]
revisado_em: 2026-12-13
versao_observada: docs 2026-12-13 (referências de `/search`, `/extract` e `/usage`, créditos e preços, limites)
---

# Tavily (acesso por API)

Especificação mantida pelo agente `api-tavily` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: só o que o Thinker usa, isto é, busca na web (`POST /search`) e extração de páginas (`POST /extract`). Crawl, map e research ficam de fora.

## Resumo

- Base `https://api.tavily.com`, `Authorization: Bearer tvly-...`. Nenhuma superfície segue um protocolo base.
- **Não há modelos nem listagem**: o que muda o preço é `search_depth` e `extract_depth`. O Thinker publica cada profundidade como um modelo.
- Cobrança em **créditos**; com `include_usage: true` a resposta traz `usage.credits`.
- `/extract` pode responder **200 com `results` vazio** quando nenhuma página foi lida.
- Erros vêm em `{"detail": {"error": "..."}}`, com os códigos próprios 432 e 433 para limite do plano e de gasto.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Referência: search | <https://docs.tavily.com/documentation/api-reference/endpoint/search> | 2026-12-13 |
| Referência: extract | <https://docs.tavily.com/documentation/api-reference/endpoint/extract> | 2026-12-13 |
| Referência: usage | <https://docs.tavily.com/documentation/api-reference/endpoint/usage> | 2026-12-13 |
| Créditos e preços | <https://docs.tavily.com/documentation/api-credits> | 2026-12-13 |
| Limites | <https://docs.tavily.com/documentation/rate-limits> | 2026-12-13 |

Sem chave de teste: ao vivo só foi visto o 401.

## Contrato

### Uso e cobrança

| Chamada | Créditos |
|---|---|
| `/search` com `search_depth` `basic`, `fast` ou `ultra-fast` | 1 |
| `/search` com `search_depth` `advanced` | 2 |
| `/extract` com `extract_depth` `basic` | 1 a cada 5 URLs lidas |
| `/extract` com `extract_depth` `advanced` | 2 a cada 5 URLs lidas |

US$ 0,008 por crédito no pagamento por uso; 1.000 créditos grátis por mês. `GET /usage` informa o consumo da chave e da conta (10 chamadas a cada 10 minutos).

### Limites e erros

100 requisições por minuto no plano grátis, 1.000 nos pagos. Códigos: 400, 401, 422, 429 (com `Retry-After`), 432 (limite do plano), 433 (limite de gasto do pagamento por uso), 434 e 500.

### Formato na rede

#### `POST /search`

| Campo | Regra | Fonte | Ao vivo |
|---|---|---|---|
| `query` | obrigatório | docs search | não verificado em produção |
| `search_depth` | `basic` (padrão), `fast`, `ultra-fast`, `advanced` | docs search | não verificado em produção |
| `max_results` | 0 a 20 | docs search | não verificado em produção |
| `topic` | `general`, `news`, `finance` | docs search | não verificado em produção |
| `time_range` | `day`, `week`, `month`, `year`; não existe hora | docs search | não verificado em produção |
| `start_date`, `end_date` | `YYYY-MM-DD` | docs search | não verificado em produção |
| `include_domains`, `exclude_domains` | até 300 e até 150 | docs search | não verificado em produção |
| `country` | nome do país em inglês, minúsculo, numa lista fechada de 166; só com `topic: general` | docs search | não verificado em produção |
| `language`, `filter_by_language` | código do idioma e se ele filtra ou só favorece | docs search | não verificado em produção |
| `include_published_date`, `include_usage` | ligam `published_date` e `usage` na resposta | docs search | não verificado em produção |
| resposta | `results[{title, url, content, score, published_date?}]`, `usage.credits`, `request_id`, `response_time` | docs search | não verificado em produção |

A lista de países não usa códigos ISO e deixa muitos de fora (Hong Kong e Porto Rico, por exemplo). Os nomes que diferem do inglês do `Intl`: `bosnia and herzegovina`, `congo`, `czech republic`, `myanmar`, `trinidad and tobago`, `turkey`.

#### `POST /extract`

| Campo | Regra | Fonte | Ao vivo |
|---|---|---|---|
| `urls` | uma URL ou lista de até 20 | docs extract | não verificado em produção |
| `extract_depth` | `basic` (padrão) ou `advanced` | docs extract | não verificado em produção |
| `format` | `markdown` (padrão) ou `text` | docs extract | não verificado em produção |
| `query` | ordena os trechos pela pergunta | docs extract | não verificado em produção |
| resposta | `results[{url, raw_content, published_date?}]`, `failed_results[{url, error}]`, `usage.credits`, `request_id` | docs extract | não verificado em produção |

#### Erros

| Campo | Regra | Fonte | Ao vivo |
|---|---|---|---|
| corpo | `{"detail": {"error": "..."}}` | docs search | sonda 2026-12-13 (401) |

## Como o Thinker implementa hoje

- `routing/services/search-services.ts`: `POST /v1/search` (formato da Perplexity) e `POST /v1/web/fetch`.
- Modelos embutidos em `media-provider-parsers.ts` (`TAVILY_MODELS`): `search`, `search-fast`, `search-ultra-fast`, `search-advanced`, `extract`, `extract-advanced`.
- Custo: `usage.credits` × US$ 0,008. 432 e 433 tentam a próxima rota, como o 429.
- País fora da lista do Tavily é descartado, e a busca sai sem ele.

## Lacunas

- Nenhuma chamada com chave real foi feita: conferir `usage.credits` e o formato das datas.
- `GET /usage` não alimenta os cartões de cota.

## Histórico

- 2026-12-13: criação, com a entrada do Tavily no Thinker.
