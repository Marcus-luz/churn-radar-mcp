# ADR 0004: Modo Duplo de Transporte - STDIO Local vs. Streamable HTTP com OAuth 2.1

- **Status:** Proposta (em implementação na v2)
- **Data:** 2026-12

## Contexto
O transporte `stdio` com `SESSION_MANAGER_ID` atende clientes desktop locais, mas não escala para integrações corporativas multiusuário. Implementar emissão própria de tokens dentro do servidor MCP introduz riscos graves de segurança.

## Decisão
- Manter `stdio` para uso local (isento de OAuth conforme a especificação MCP).
- Adicionar transporte `Streamable HTTP` *stateless* (`POST /mcp`) com validação obrigatória de `Origin`.
- Atuar exclusivamente como **OAuth 2.1 Resource Server** (RFC 9728 `/.well-known/oauth-protected-resource`, RFC 8707 e escopos `mcp.read` / `mcp.analytics`), delegando emissão de tokens a um IdP externo e controlando ativação por flag de ambiente (`MCP_AUTH_ENABLED`).

## Consequências
- **Positivas:** compatibilidade com clientes MCP modernos e separação clara entre identidade corporativa e regras de negócio.
- **Trade-offs:** exige testes com chaves JWT efêmeras na suíte Pytest para manter o CI independente de rede externa.