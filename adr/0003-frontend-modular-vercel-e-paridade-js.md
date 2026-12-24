# ADR 0003: Frontend Modular em `web/` (Vercel) com Paridade Python ↔ JS

- **Status:** Aceita
- **Data:** 2026-12

## Contexto
O projeto precisa ser testável no navegador sem setup local, com apresentação profissional (landing page + demonstração em URLs limpas) e sem inflar um repositório focado em Python/MCP com um pipeline pesado de build Node/Next.js.

## Decisão
- Organizar a camada web em `web/` (`index.html`, `demo.html`, `styles/`, `js/`, `data/`, `assets/`) publicada na Vercel via `vercel.json` com `cleanUrls` e headers de segurança.
- Manter o simulador em `web/js/scoring.js` sincronizado com `domain/scoring.py` sob validação contínua no CI (`tests/test_web_parity.py`).
- Nunca expor chaves de API no navegador; o replay pré-auditado serve de baseline e fallback para chamadas serverless.

## Consequências
- **Positivas:** deploy instantâneo a custo zero, código limpo e paridade garantida automaticamente no CI.
- **Trade-offs:** toda evolução de regra em `scoring.py` exige espelhamento imediato em `web/js/scoring.js`.