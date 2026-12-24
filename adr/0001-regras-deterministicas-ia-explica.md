# ADR 0001: Código Determinístico Mede, IA Explica

- **Status:** Aceita
- **Data:** 2026-11

## Contexto
Sistemas de retenção baseados apenas em prompts de LLM geram scores inconsistentes entre execuções, confundem erros auxiliares com falhas críticas de checkout e inventam números que comprometem a confiança comercial.

## Decisão
- Calcular todo score (0–100), filtros de ruído e pisos de severidade em Python puro (`domain/scoring.py`) sem chamadas ao modelo.
- Restringir o LLM, via MCP somente leitura, à correlação de sinais, formulação de hipóteses ("pode indicar") e rascunhos de contato sob revisão humana.

## Consequências
- **Positivas:** resultados 100% reproduzíveis, auditáveis em testes unitários e imunes à temperatura do modelo.
- **Trade-offs:** pesos e limiares iniciais exigem calibração periódica em piloto com dados reais.