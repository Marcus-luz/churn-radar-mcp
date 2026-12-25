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

## [2.0.0] - 2026-12-24

### Adicionado
- **Motor determinístico v2:** vetor de churn (técnico, recorrência ou comercial), cálculo de Receita Mensal em Risco (GMV em risco em R$), sinal de atrito em checkout mobile (`+15` pontos) e piso de retenção financeira (`55` pontos / `retencao_financeira`) para falhas em cobranças recorrentes.
- **Chat ao vivo Serverless (`/api/chat`):** função Python na Vercel (biblioteca padrão, cold start mínimo) integrada à API Groq (`openai/gpt-oss-120b`) com Tool Calling somente leitura, isolamento rígido de carteira, rate limit duplo (por origem e global), logs estruturados sem PII e degradação automática para Replay Auditado.
- **Transporte Streamable HTTP *stateless* + MCP Apps (`src/youshop_radar/transport/streamable_http.py`):** endpoint `POST /mcp` (JSON-RPC 2.0) com validação estrita do cabeçalho `Origin`, sessão local *fail-closed* (`SESSION_MANAGER_ID`), anotações `readOnlyHint: true` e metadados `_meta.ui.resourceUri` (`ui://youshop-radar/dashboard`).
- **Interface Web v2 (`web/`):** KPIs de carteira no topo, guia interativo *"Teste em 60 segundos"*, tooltips contextuais (`?`), envio de cenários do Simulador direto para a IA (`updateModelContext`) e deploy público em `https://youshop-radar.vercel.app/demo`.
- **Testes automatizados:** expansão da suíte para **50 testes** no Pytest (incluindo paridade Python ↔ JS em 17/17 cenários, guardrails da API serverless e transporte Streamable HTTP/MCP Apps).

### Alterado
- `scripts/dev_server.py` unificado para servir `web/` e `/api/chat` localmente sem cache e com proteção contra colisão de porta no Windows.
- `vercel.json` e `.vercelignore` configurados com cabeçalhos de segurança (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Cache-Control: no-store` em `/api/chat`) e URLs limpas (`/` e `/demo`).

### Fora de escopo neste protótipo
- Autenticação OAuth 2.1 / JWT remoto (documentada em `SECURITY.md` e nos ADRs como requisito obrigatório apenas para ambiente de produção com dados reais).