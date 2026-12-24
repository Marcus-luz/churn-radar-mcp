# Changelog

Todas as mudanças relevantes deste projeto seguem o padrão [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

## [Unreleased] — v2-evolucao

### Added
- Landing page dedicada (`web/index.html`) e separação modular do frontend em `web/` (`styles/`, `js/`, `data/`, `assets/favicon.svg`) pronto para deploy na Vercel (`vercel.json` com `cleanUrls` e headers de segurança).
- Suporte a *deep links* por aba em `web/demo.html` (`#painel`, `#simulador`, `#replay`, `#diagnostico`) e navegação de retorno para a visão geral.
- Contratos de domínio em `src/youshop_radar/domain/ports.py` (`ProducerRepository`, `SessionProvider`, `SessionContext`) e testes de fronteira arquitetural em `tests/test_architecture.py`.
- Anotações MCP explícitas (`readOnlyHint=True`, `destructiveHint=False`) nas ferramentas de leitura do servidor.
- Documentação de governança (`SECURITY.md`, `CHANGELOG.md`), 5 ADRs em `adr/` e exemplo de integração em `examples/claude_desktop_config.example.json`.

## [1.0.0] — 2026-11 (Entrega do Desafio de Inovação YouShop 2027)

### Added
- Servidor MCP somente leitura em Python (`stdio`) com 3 ferramentas, 1 resource de playbook e 1 prompt de rascunho consultivo.
- Motor determinístico de score de risco (0–100) com filtragem de erros auxiliares, piso para sinais fortes isolados e tratamento de `sem_baseline`.
- Isolamento rígido por carteira com recusa anti-enumeração (`PRODUCER_UNAVAILABLE`) e filtro de PII na fonte.
- Interface web estática com painel por gerente, gráfico SVG semanal, simulador com paridade Python ↔ JS (14/14) e replay MCP auditado no CI (33 testes).