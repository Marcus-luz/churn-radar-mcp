# ADR 0005: Hardening Operacional - Rate Limit Duplo e Logs Estruturados

- **Status:** Proposta (em implementação na v2)
- **Data:** 2026-12

## Contexto
Clientes remotos e proxies compartilham IPs de saída (como conectores hospedados), fazendo com que um limite apenas por IP bloqueie usuários legítimos ou deixe a cota global desprotegida contra rajadas de agentes em loop.

## Decisão
- Embutir controles diretamente no servidor/função Python sem exigir um *Agent Gateway* externo nesta etapa:
  - **Rate limit duplo** (por origem e teto global) com resposta padronizada ao exceder a janela.
  - **Teto de parâmetros** na entrada de cada ferramenta e no chat demonstrativo.
  - **Logs estruturados em JSON** com timestamp, sessão, ferramenta, latência e hash de resposta, sem PII.

## Consequências
- **Positivas:** proteção contra abuso de cota gratuita e trilha auditável mantendo arquitetura enxuta.
- **Trade-offs:** contadores em memória atendem instâncias únicas; em escala horizontal futura, migram para armazenamento compartilhado (ex.: Redis).