---
nome: huggingface-hub
origem: https://github.com/huggingface/huggingface_hub
versao: v2.6.0 (pacote Python `huggingface_hub` e CLI `hf`)
commit: 43e9e10bfd2eab55b6b63620776c4171a20b4f9d
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/huggingface-hub
---

# Mapa de fontes: huggingface_hub (SDK Python e CLI `hf`)

Mantido por `api-huggingface`. É o cliente oficial do Hugging Face: `InferenceClient` (chamadas ao roteador de Inference Providers), `HfApi` (Hub, `whoami`, créditos) e a CLI `hf` (inclui `hf billing credits info`). Não é um agente de código; o mapa existe porque é a fonte primária de como o cliente oficial lê saldo, identidade e erros. Referências `arquivo:linha` relativas a `src/huggingface_hub/` na tag acima.

## Como atualizar

```bash
gh api repos/huggingface/huggingface_hub/releases/latest --jq .tag_name
rm -rf tmp/fontes/huggingface-hub
git clone --depth 1 --branch <tag vX.Y.Z> https://github.com/huggingface/huggingface_hub tmp/fontes/huggingface-hub
git -C tmp/fontes/huggingface-hub rev-parse HEAD
```

Nunca instale dependências nem rode código dessa pasta.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `inference/` | `InferenceClient` (`_client.py`), parsing de SSE (`_common.py`), seleção de provedor (`_providers/`) |
| `hf_api.py` | `HfApi`: `whoami`, créditos e cobrança, modelos, resource groups |
| `utils/` | cabeçalhos e user-agent (`_headers.py`), HTTP, backoff e erros (`_http.py`), token (`_auth.py`) |
| `cli/` | CLI `hf`: `auth.py`, `billing.py`, `models.py` |
| `constants.py` | URLs (`router.huggingface.co`), nomes de cabeçalho (`X-HF-Bill-To`) |

## Onde fica

| Assunto | Local |
|---|---|
| Token: ordem de busca (`HF_TOKEN`, arquivo, Colab) | `utils/_auth.py:60` |
| Login interativo | `_login.py:62` |
| Cabeçalhos `authorization` e `user-agent` (`...; hf_hub/<versão>; python/...`) | `utils/_headers.py:31`, `:157`, `:180` |
| Base do roteador (`https://router.huggingface.co`) | `constants.py:108`, `inference/_providers/_common.py:293` |
| Cabeçalho `X-HF-Bill-To` (parâmetro `bill_to`) | `constants.py:97`, `inference/_client.py:204-213` |
| Auto-router e sufixo `model:provider` (rejeita chave que não começa com `hf_`) | `inference/_providers/_common.py:285-322` |
| Resolução de `provider="auto"` | `inference/_providers/__init__.py:134-147` |
| Envio da requisição (stream ou não) | `inference/_client.py:255-262` |
| `chat_completion` (parâmetros) | `inference/_client.py:533` |
| SSE do chat: `data: [DONE]` e objeto `error` dentro do stream | `inference/_common.py:336-352` |
| Listagem de modelos servidos (`hf models ls --warm`) | `cli/models.py:80`, `:115` |
| `whoami` (`GET /api/whoami-v2`; 401 e 429 "intencionalmente estrito") | `hf_api.py:2428-2456` |
| CLI `hf auth whoami` | `cli/auth.py:183` |
| **Saldo de créditos** (`GET /api/settings/billing/credits` ou `/api/organizations/{org}/billing/credits`; exige permissão de leitura de cobrança) | `hf_api.py:10402` (`_billing_request`), `:10440` (`get_credits`), `:1623-1670` (`CreditBalance`, `CreditsInfo`) |
| Link de compra de créditos (não cobra) | `hf_api.py:10470` |
| CLI `hf billing credits info` e espera por compra (polling do saldo) | `cli/billing.py:49`, `:88-125` |
| Limites de gasto por resource group (`inferenceProviders` etc.) | `hf_api.py:167`, `:12322` |
| Erros HTTP: `X-Error-Code`/`X-Error-Message`, `EgressLimitReached` (402) | `utils/_http.py:880-912`, `errors.py:385` |
| Retry/backoff (408, 429, 5xx) e cabeçalhos `RateLimit`/`RateLimit-Policy` | `utils/_http.py:59-136`, `:467-535` |
| Telemetria | nenhuma no caminho de inferência (só user-agent) |
| `X-HF-Session-Id` | não enviado nesta versão (grep vazio), apesar da doc de prompt caching dizer que os clientes cuidam disso |
