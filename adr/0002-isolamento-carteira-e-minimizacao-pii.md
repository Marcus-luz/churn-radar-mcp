# ADR 0002: Isolamento Rígido por Carteira e Minimização de PII na Fonte

- **Status:** Aceita
- **Data:** 2026-11

## Contexto
Delegar controle de acesso apenas ao prompt do sistema expõe o agente a *prompt injection* e enumeração de carteiras. Além disso, eventos de webhook e pedidos carregam PII (nome, e-mail, telefone) que não deve circular para provedores externos de IA.

## Decisão
- Aplicar o filtro de `manager_id` diretamente na camada de dados/segurança antes de devolver qualquer payload ao servidor MCP.
- Devolver a mesma resposta (`PRODUCER_UNAVAILABLE`) tanto para produtores inexistentes quanto para produtores fora da carteira autenticada.
- Excluir campos sensíveis na consulta SQL de origem, garantindo que nunca entrem no contexto do modelo.

## Consequências
- **Positivas:** proteção física contra vazamento entre carteiras mesmo sob manipulação de prompt.
- **Trade-offs:** visões gerenciais consolidadas exigem escopo próprio separado do perfil de gerente de contas.