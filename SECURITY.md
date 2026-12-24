# Política de Segurança — YouShop Radar MCP

## Modelo de Segurança

- **Somente leitura (Read-Only):** todas as ferramentas MCP são declaradas com `readOnlyHint=true` e `destructiveHint=false`. Nenhuma ferramenta altera contas ou envia mensagens externas; toda ação exige revisão humana (Human-in-the-Loop).
- **Isolamento por carteira e anti-enumeração:** consultas filtram estritamente pelo gerente autenticado. Produtores inexistentes ou de outra carteira retornam a mesma recusa padronizada (`PRODUCER_UNAVAILABLE`).
- **Minimização de dados (LGPD / PII):** e-mail, CPF/CNPJ, telefone e segredos de webhook nunca saem da camada de dados nem entram no contexto enviado ao LLM.
- **Zero credenciais no frontend:** a interface em `web/` não expõe chaves de API. Qualquer chamada ao vivo em nuvem passa por função serverless com variável de ambiente protegida e limites de taxa.
- **Auditoria anti-alucinação:** validação tipada impede publicar respostas com números, prazos ou jargões fora dos payloads MCP.

## Transporte e Autenticação

- **Modo local (`stdio`):** segue a isenção prevista na especificação MCP para processos filhos locais, obtendo `SESSION_MANAGER_ID` via variável de ambiente (fail-closed).
- **Modo remoto (`Streamable HTTP` — v2):** opera como **OAuth 2.1 Resource Server** (RFC 9728, RFC 8414 e RFC 8707), validando cabeçalho `Origin`, recurso/audiência do token e escopos granulares (`mcp.read`, `mcp.analytics`).

## Limites Declarados

- A base incluída neste repositório é 100% sintética (`seed=42`, 9 produtores, data fixa `2026-11-19`).
- A API externa (Groq) destina-se exclusivamente aos dados sintéticos de demonstração; uso com dados reais exige contrato de proteção de dados (DPA) ou inferência controlada.

## Reporte de Vulnerabilidades

Caso identifique falha de segurança ou vazamento de escopo, abra uma *Security Advisory* privada neste repositório antes de divulgação pública.