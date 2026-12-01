---
entidade: api-typesafe
tipo: api
provedor: typesafe
revisado_em: 2026-12-01
---

# TypeSafe AI (System One)

## Contrato

- **Base URL:** `https://api.typesafe.ai`
- **Rotas:** `POST /v1/systemone` (inferência síncrona), `GET /v1/models` (`{"models": [{"name", "description", "release_date"}]}`).
- **Autenticação:** `Authorization: Bearer <TYPESAFE_API_KEY>`.
- **Modelos conhecidos:** `jev-1.14.0` (suporta `box` + imagens), `jev-1.13.0`, aliases `jev-latest` e `jev-preview`.
- **Modalidade:** `decisions` (input-only: US\$ 0,042 / 1M `input_tokens`, `output_tokens` gratuito).
- **Contexto:** 64k por requisição / 32k por pergunta (262k com `TypeSafe-Danger-Zone-Long-Context: true`).
- **Primitivas:** `noul`, `choice` (1..255), `score` (1..10 no OpenAPI, ≥ 2 recomendado), `box` (apenas `jev-1.14.0` + `TypeSafe-Danger-Zone-Images: true` + asset).
- **Compressão e payload:** `Content-Encoding` `zstd` (janela ≤ 8 MiB), `gzip`, `x-gzip` (camada única); `application/json` e `multipart/form-data` (`request` + partes binárias PNG/JPEG); teto de 32 MiB (16 MiB/imagem).
- **Cabeçalhos:** `x-typesafe-request-id` em todas as respostas; `TypeSafe-Danger-Zone-Images: true`; `TypeSafe-Danger-Zone-Long-Context: true`; `retry-after` / `retry-after-ms`.
- **Erros:** envelope `{"detail": ...}`; `422` estilo FastAPI/Pydantic (`[{loc, msg, type}]`); `400` regras de aplicação; `413` tamanho; `415` encoding; `429` rate limit; **`529`** sobrecarga (retryable, nunca `503`).

### Formato na rede

| Aspecto | Especificação | Ao vivo |
|---|---|---|
| Inferência | `POST /v1/systemone` (OpenAPI 0.2.0) | documentado |
| Listagem | `GET /v1/models` → `{"models": [...]}` | documentado |
| Erros | `{"detail": ...}`, `422` Pydantic, `529` overload | documentado |
| Cobrança | Input-only (`4.2e-8`/token, output = `0`), faturado por `response.model` | documentado |
