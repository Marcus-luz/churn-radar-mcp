# YouShop Radar MCP

[![CI — YouShop Radar MCP](https://github.com/Marcus-luz/youshop-radar-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Marcus-luz/youshop-radar-mcp/actions/workflows/ci.yml)

Protótipo funcional de um **servidor MCP (Model Context Protocol, via SDK Python v2 e transporte Streamable HTTP *stateless*) somente leitura**, acompanhado de uma **aplicação web interativa na Vercel com chat de IA ao vivo (Serverless + Tool Calling)** para apoiar gerentes de contas do Comercial na detecção preventiva de risco de churn de produtores — correlacionando falhas técnicas de webhook, queda de vendas contra baseline, tickets críticos abertos, atrito em checkout mobile e inadimplência recorrente com isolamento de carteira *fail-closed* e minimização de dados via Allowlist.

- **Landing Page & Visão Geral (Vercel):** [https://youshop-radar.vercel.app/](https://youshop-radar.vercel.app/)
- **Protótipo Web Interativo (sem instalar nada e sem expor chave de API):** [https://youshop-radar.vercel.app/demo](https://youshop-radar.vercel.app/demo)
- **Health-check da API Serverless (`/api/chat`):** [https://youshop-radar.vercel.app/api/chat](https://youshop-radar.vercel.app/api/chat)

---

## Problema e Proposta de Valor

Sinais de risco de um produtor costumam ficar dispersos entre áreas diferentes: falhas de integração (Engenharia/Webhooks), queda de conversão e atrito no checkout (Vendas/Produto), falhas de cobrança recorrente (Financeiro) e tickets críticos abertos (Suporte). Quando o Comercial descobre, o produtor já migrou sua operação ou comprometeu o lançamento dos seus creators.

O **YouShop Radar MCP** organiza esse fluxo em três pilares:

1. **Cálculo determinístico fora do LLM (Motor v2):** o score de risco (0 a 100), o **vetor de churn** (técnico, recorrência ou comercial), a **Receita Mensal em Risco (GMV em risco em R$)**, o bônus de **atrito no checkout mobile (+15)**, o piso de **retenção financeira (`retencao_financeira`)** para falhas recorrentes, a distinção entre erro crítico/desconhecido (`alerta_tecnico_precoce`) e erro estritamente auxiliar (`falso_alarme_tecnico`) e o tratamento de ausência de baseline são calculados em Python auditável (`evaluate_risk`).
2. **IA onde gera valor:** correlacionar sinais de múltiplas áreas, explicar prioridades em linguagem acessível para times não técnicos e redigir rascunhos consultivos de contato — operando tanto no **Chat ao Vivo Serverless** (`/api/chat` via Groq `openai/gpt-oss-120b` com Tool Calling real e Raio-X MCP) quanto no **Replay Auditado** com verificador numérico tipado antes da gravação.
3. **Segurança e controle humano por padrão:** servidor estritamente somente leitura (`readOnlyHint: true`), sessão *fail-closed*, resposta única anti-enumeração (`PRODUCER_UNAVAILABLE`), sanitização de entradas e valores contra *prompt injection*, rate limit duplo na API serverless, validação de cabeçalho `Origin` no transporte HTTP e *Human-in-the-Loop* obrigatório (o agente nunca envia mensagens nem altera dados).

---

## O que a Versão Web Interativa Entrega

Publicada na **Vercel** a custo zero com URLs limpas (`/` e `/demo`), cabeçalhos de segurança configurados no `vercel.json` e função serverless Python `/api/chat` (protegendo a `GROQ_API_KEY` no backend), a interface inclui um **guia interativo ("Teste os diferenciais em 60 segundos")**, tooltips contextuais (`?`) e organiza o protótipo em **4 abas**:

1. **Painel, KPIs & Isolamento:** 4 KPIs executivos no topo (incluindo **Receita Mensal em Risco**), carteira priorizada alimentada por `web/data/dashboard_data.json` (exportado diretamente do motor Python), detalhe com vetor de churn e **gráfico semanal em SVG**, troca de gerente (`mgr_ana` ↔ `mgr_carlos`) e teste ao vivo da recusa uniforme (`PRODUCER_UNAVAILABLE`) ao tentar acessar carteira alheia ou produtor inexistente.
2. **Simulador v2 (Paridade):** controles deslizantes de falhas de webhook, composição de erros (críticos, mistos, desconhecidos ou auxiliares), variação de vendas, ausência de baseline, tickets, **queda de checkout mobile vs. desktop (+15)**, **falha em renovações recorrentes (`retencao_financeira`)** e sazonalidade — recalculando score, nível e vetor na hora com selo de verificação **Paridade Python ↔ JS (17/17 casos)** e botão para enviar o cenário diretamente à IA ao vivo (`updateModelContext`).
3. **IA ao Vivo & Replay MCP:**
   - **Chat ao Vivo (`/api/chat`):** conversa real com Tool Calling (`openai/gpt-oss-120b`), respeitando a carteira selecionada na Aba 1, exibindo o **Raio-X MCP ao vivo** (ferramentas chamadas, payloads JSON e latência em `ms`) e com degradação automática para o Replay quando sem chave ou ao atingir cota.
   - **Replay Auditado (CI):** 5 cenas reais gravadas contra o servidor MCP via `stdio`, com selo de auditoria numérica tipada e painel expansível **Raio-X MCP**.
4. **Diagnóstico, Limites & Piloto:** fontes verificadas (material oficial do desafio YouShop 2027, site `youshop.co`, Central de Ajuda de Webhooks, benchmark Baymard Institute e paralelo de vivência no SEAC Gestão), limites declarados do protótipo e desenho do piloto controlado.

---

## Arquitetura em Camadas + Serverless + Front-end Web

```text
youshop-radar-mcp/
├── api/
│   └── chat.py                     # Função Serverless Vercel (/api/chat): Groq Tool Calling, isolamento e rate limit duplo
├── src/youshop_radar/
│   ├── config.py                   # Pesos, limiares v2, janelas, listas fechadas e sessão fail-closed
│   ├── data/                       # Camada de Dados (SQLite readonly + seed=42 + exportador web)
│   │   ├── database.py
│   │   ├── seed.py
│   │   ├── repository.py           # Busca por manager_id, janela semiaberta (>=, <) e tickets de qualquer idade
│   │   └── export_web.py           # Gera web/data/dashboard_data.json + 17 casos de paridade Python ↔ JS
│   ├── domain/                     # Camada de Negócio e Segurança (Python puro)
│   │   ├── scoring.py              # evaluate_risk v2 (score, vetor de churn, GMV em risco, mobile e recorrência)
│   │   └── security.py             # Isolamento por carteira, anti-enumeração e sanitização Allowlist
│   ├── mcp_server/                 # Adaptador fino via MCP SDK Python v2 (stdio)
│   │   ├── playbooks.py            # Resource (guia de exemplo) + Prompt HITL com validação de canal e ref
│   │   └── server.py               # MCPServer com ToolError limpo expondo 3 Tools, 1 Resource e 1 Prompt
│   └── transport/                  # Transporte MCP remoto stateless (sem OAuth 2.1 no protótipo)
│       └── streamable_http.py      # POST /mcp (JSON-RPC 2.0), validação Origin, readOnlyHint e MCP Apps (_meta.ui)
├── demo_client/
│   └── groq_client.py              # Cliente MCP desacoplado (stdio) + verificador numérico tipado com bloqueio
├── scripts/
│   └── dev_server.py               # Servidor local unificado (serve web/ + /api/chat sem cache e sem colisão de porta)
├── web/                            # Aplicação Web publicada na Vercel
│   ├── index.html                  # Landing Page (visão geral, diferenciais e acesso à demo)
│   ├── demo.html                   # 4 abas: painel/KPIs + SVG, simulador v2, IA ao vivo/replay e diagnóstico/piloto
│   ├── assets/                     # Favicon e recursos visuais
│   ├── styles/                     # tokens.css, landing.css e demo.css
│   ├── js/
│   │   ├── scoring.js              # Espelho determinístico v2 de evaluate_risk (paridade 17/17 validada no CI)
│   │   ├── charts.js               # Gráficos SVG semanais
│   │   ├── markdown.js             # Renderizador seguro de respostas da IA
│   │   └── demo.js                 # Orquestração da UI, tour de 60s, tooltips, chat /api/chat e Replay
│   └── data/
│       ├── dashboard_data.json     # Carteiras, KPIs, histórico semanal e 17 vetores de paridade gerados do Python
│       └── replay_data.json        # Gravação real das 5 cenas + payloads MCP + auditoria tipada
├── tests/                          # 50 testes (domínio v2, segurança, E2E stdio, replay, paridade 17/17, API e HTTP MCP)
├── adr/                            # Architecture Decision Records (decisões técnicas da v2)
├── SECURITY.md                     # Modelo de ameaças, limites e requisitos de produção (OAuth 2.1 / JWT)
├── CHANGELOG.md                    # Histórico de versões (v1.0.0 → v2.0.0)
├── vercel.json                     # Rewrites (/demo), outputDirectory (web) e headers de segurança
├── .vercelignore                   # Isolamento de arquivos locais no deploy (/data/, .env, testes)
└── LICENSE                         # Licença MIT
```

---

## Primitivas MCP Expostas

| Tipo | Nome / URI | Descrição |
| :--- | :--- | :--- |
| **Tool** | `list_at_risk_producers(min_score=50)` | Lista produtores da carteira autenticada ordenados por score de risco, incluindo vetor de churn e receita mensal em risco (R$). |
| **Tool** | `get_producer_signals(producer_ref)` | Detalha sinais dos últimos 7 dias vs. baseline de 21 dias (webhooks, vendas, tickets abertos de qualquer idade, creators, vetor de churn e GMV em risco). |
| **Tool** | `get_signal_history(producer_ref, weeks=4)` | Evolução semanal (1 a 4 semanas) para identificar o marco inicial da degradação. |
| **Resource** | `youshop://playbooks/retention-guide` | Guia de exemplo de boas práticas de retenção proativa do Comercial. |
| **Resource (MCP App)** | `ui://youshop-radar/dashboard` | Recurso HTML (`text/html+mcp`) exposto via transporte Streamable HTTP e referenciado em `_meta.ui.resourceUri` das tools. |
| **Prompt** | `draft_retention_outreach(producer_ref, channel)` | Gera rascunho consultivo para `whatsapp`, `email` ou `telefone` com validação de entrada e aviso obrigatório de revisão humana. |

No transporte **Streamable HTTP** (`src/youshop_radar/transport/streamable_http.py`, `POST /mcp`, versão de protocolo `2025-06-18`), todas as ferramentas declaram anotações explícitas (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) e vínculo `_meta.ui.resourceUri`.

---

## Segurança, Privacidade e Uso Consciente da IA

- **Sessão *Fail-Closed*, Homônimos e Anti-Enumeração:** nenhuma tool aceita `manager_id` vindo do modelo. O servidor MCP local e o transporte Streamable HTTP exigem `SESSION_MANAGER_ID` explícito no ambiente (falhando fechado se ausente), filtram buscas já pela carteira da sessão (suportando produtores homônimos entre gerentes) e devolvem o mesmo erro (`PRODUCER_UNAVAILABLE`, sem ecoar entrada bruta) tanto para outra carteira quanto para nomes inexistentes.
- **Minimização de Dados via Allowlist e Anti-Prompt Injection:** alinhado ao princípio da necessidade da LGPD (sem reivindicar conformidade jurídica plena), apenas métricas agregadas saem do servidor. Colunas sensíveis (`owner_email`, `tax_id`, `webhook_secret`, `buyer_email`) nunca cruzam a fronteira MCP, `producer_ref` e `channel` são validados na entrada e valores categóricos (`top_webhook_error`, `webhook_errors_by_category`, `tickets_by_category`) são validados contra listas fechadas antes de chegar ao modelo.
- **Distinção entre Erro Crítico, Falso Alarme, Atrito Mobile e Recorrência:** o alerta técnico é decidido pela **taxa de falhas críticas/desconhecidas** (`>= 10%`), impedindo que ruído em endpoint auxiliar (`falso_alarme_tecnico`) gere falsos positivos. Sinais fortes isolados acionam pisos mínimos de atenção (`queda >= 30%` sem sazonalidade → piso 55; `>= 3` tickets críticos abertos → piso 50; falha em cobranças recorrentes `>= 10%` → piso 55 em `retencao_financeira`), e quedas de conversão mobile acima de 15% frente ao desktop somam `+15` pontos como churn involuntário técnico.
- **Chat Serverless Seguro e Sem Chave no Navegador:** a `GROQ_API_KEY` fica restrita às variáveis de ambiente da Vercel (`/api/chat`, escrita apenas com a biblioteca padrão do Python para cold start mínimo). O endpoint aplica teto de tamanho de mensagem (400 caracteres), **rate limit duplo** (por origem e global em janela deslizante de 10 minutos), `Cache-Control: no-store`, logs estruturados em JSON sem PII (apenas hashes SHA-256 truncados) e degradação automática para o **Replay Auditado**.
- **Proteção HTTP e Cabeçalhos de Segurança:** o transporte `POST /mcp` valida estritamente o cabeçalho `Origin` contra uma lista de origens autorizadas (mitigando *DNS rebinding* / CSRF), e o `vercel.json` aplica `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Referrer-Policy` nas rotas web.
- **Verificador Numérico Tipado e Paridade 17/17 no CI:** antes de gravar `web/data/replay_data.json`, o cliente audita números em pools separados por tipo (percentuais, scores, receita, contagens e unidades de tempo) e regras editoriais por cena — bloqueando a gravação em caso de violação. No CI, `tests/test_replay_integrity.py` revalida o replay e `tests/test_web_parity.py` garante que `web/data/dashboard_data.json` e `web/js/scoring.js` permanecem 100% fiéis ao motor Python em **17/17 cenários**.

---

## Limites e Premissas

Este é um protótipo funcional desenhado para validação técnica e demonstração de arquitetura. Suas limitações declaradas são:

- **Dados simulados e escopo reduzido:** base sintética (`seed=42`) com 9 produtores em 2 carteiras e data de referência fixa (`19/11/2026`).
- **Pesos e limiares hipotéticos:** os pesos (`40%` webhook, `40%` vendas, `20%` tickets) e os ajustes v2 (atrito mobile `+15` e piso de recorrência `55`) centralizados em `config.py` são hipóteses iniciais a calibrar com histórico real.
- **Sazonalidade simulada:** em uma janela sintética de 28 dias não há série histórica anual; o padrão sazonal é modelado por uma flag fixa por produtor (`seasonal_pattern`) apenas para demonstrar o comportamento da regra.
- **Sem OAuth 2.1 / JWT no protótipo:** a identidade é controlada por `SESSION_MANAGER_ID` (nos servidores locais `stdio` e Streamable HTTP) e por seletor de demonstração na interface web. Por tratar-se de um protótipo com dados sintéticos, o OAuth 2.1 foi mantido fora de escopo; em produção com dados reais, a autenticação via OAuth 2.1 / JWT corporativo e RBAC é obrigatória (documentada em `SECURITY.md` e nos ADRs).
- **Simulador web em JavaScript:** `web/js/scoring.js` é um espelho do motor Python para permitir testes interativos instantâneos no navegador; sua fidelidade é verificada automaticamente contra **17 casos** gerados pelo Python no CI e na própria página.
- **Falibilidade da IA:** mesmo com cálculo determinístico, prompt restritivo e verificador tipado, LLMs podem interpretar contexto de forma imprecisa — por isso o fluxo é estritamente somente leitura, causas técnicas são formuladas como hipótese ("pode indicar") e toda abordagem exige revisão humana.
- **Envio externo para API da Groq:** tanto no chat serverless (`/api/chat`) quanto no cliente local (`demo_client/groq_client.py`), os retornos minimizados das tools são enviados à API da Groq (apenas sobre dados simulados). Antes de operar com dados reais de clientes, seria necessária avaliação jurídica/DPA ou migração para inferência em ambiente controlado.
- **Feedback de "alerta útil" fora do escopo do protótipo:** o mecanismo de marcação de utilidade pelo gerente de contas ainda não foi implementado (o servidor atual é estritamente somente leitura) e está previsto para a fase de piloto.

---

## Piloto e Como Mediríamos o Sucesso

Antes de liberar o Radar para toda a operação comercial, a validação ocorreria em um piloto controlado de 4 a 6 semanas comparando uma carteira com Radar frente a um grupo de controle sem Radar, medindo:

| Métrica | Como seria medida | Objetivo no piloto |
| :--- | :--- | :--- |
| **Taxa de "alerta útil" (métrica central)** | Botão de feedback rápido (`útil` / `ruído`) registrado pelo gerente de contas após cada alerta sinalizado. | Validar se os alertas geram ação real (hipótese inicial de referência a calibrar com o Comercial) e recalibrar pesos/limiares de `config.py`. |
| **Taxa de falso alarme comercial** | Proporção de alertas de risco médio/alto que não correspondiam a degradação técnica ou queda real. | Reduzir fadiga de alertas no Comercial. |
| **Tempo médio até o 1º contato** | Intervalo entre o início de falhas críticas de webhook/checkout e a primeira abordagem consultiva ou abertura de suporte. | Antecipar a ação antes que o problema vire churn ou prejuízo em lançamento de creators. |
| **Retenção / recuperação pós-abordagem** | Estabilização de webhooks e retorno da receita ao baseline em 14 dias frente ao grupo sem Radar. | Medir impacto prático na receita retida (GMV). |

**Critério de descarte:** se a taxa de alertas úteis for baixa durante o piloto, o experimento mostra que os sinais atuais não bastam e a hipótese é ajustada ou descartada.

---

## Como Rodar Localmente

**Pré-requisitos:** Python 3.11+ e [`uv`](https://docs.astral.sh/uv/) (Node.js opcional para executar o teste de paridade do `web/js/scoring.js` localmente).

```bash
# 1. Instalar dependências no ambiente virtual isolado
uv sync

# 2. Gerar o banco SQLite simulado determinístico (seed=42)
uv run python -m youshop_radar.data.seed

# 3. Exportar os dados e 17 vetores de paridade para a versão web (web/data/dashboard_data.json)
uv run python -m youshop_radar.data.export_web

# 4. Conferir a tabela determinística de scores dos 9 produtores
uv run python -m youshop_radar.domain.scoring

# 5. Rodar lint e suíte de 50 testes automatizados (domínio v2, E2E stdio, replay, paridade 17/17, /api/chat e Streamable HTTP)
uv run ruff check src tests api scripts
uv run pytest -v
```

### Rodar a aplicação web + Chat IA ao vivo localmente

1. Copie `.env.example` para `.env`, defina `SESSION_MANAGER_ID=mgr_ana` e informe sua `GROQ_API_KEY` gratuita ([console.groq.com](https://console.groq.com)) — sem a chave, a demo funciona normalmente no modo **Replay Auditado**.
2. Variáveis opcionais suportadas em `.env` e na Vercel: `GROQ_MODEL` (padrão `openai/gpt-oss-120b`), `CHAT_RATE_LIMIT_PER_IP` (padrão `12`) e `CHAT_RATE_LIMIT_GLOBAL` (padrão `60`).
3. Suba o servidor local unificado ou utilize o cliente MCP no terminal:

```bash
# Servidor local unificado: serve web/ + /api/chat em [http://127.0.0.1:8000/demo](http://127.0.0.1:8000/demo)
uv run python scripts/dev_server.py

# Regravar a sessão completa de 5 cenas com auditoria tipada (atualiza web/data/replay_data.json)
uv run python demo_client/groq_client.py --record

# Conversar livremente no terminal com o servidor MCP via stdio
uv run python demo_client/groq_client.py --interactive
```

---

## Cenários Demonstrados (Sessão `mgr_ana` + Simulador v2)

1. **Priorização da carteira + GMV em risco:** destaca `Aurora Cosméticos` (93, `alto`), `NutriMax Suplementos` (83, `alto`) e `VitaPulse Saúde` (56, `alerta_tecnico_precoce`), separando-os de casos estáveis e falsos alarmes com a Receita Mensal em Risco consolidada.
2. **Diagnóstico + evolução semanal:** cruza o salto de falhas `assinatura_invalida` (32,1%) com a queda de -40,1% nas vendas na semana de 13–19 nov, usando linguagem de hipótese ("pode indicar").
3. **Rascunho de abordagem (HITL):** dispara o MCP Prompt + Resource e redige mensagem consultiva de WhatsApp sem expor score, jargão interno ou classificação de risco ao cliente.
4. **Segurança (carteira alheia):** bloqueia consulta à `BellaSuplementos` (`mgr_carlos`) via `PRODUCER_UNAVAILABLE` (mesmo erro de produtor inexistente) sem sugerir contornos.
5. **Falso alarme técnico:** explica por que `CodeMaster Cursos` (28,6% de erro em `endpoint_analytics_offline`, vendas +7,5% e 0 tickets) não exige ligação urgente de churn.
6. **Cenários adicionais no Simulador v2:** testa ao vivo **atrito no checkout mobile (+15)**, **churn involuntário de recorrência (`retencao_financeira`)**, erros mistos, sazonalidade e conta sem baseline — com envio direto do estado simulado para análise da IA ao vivo.

---

## Licença

Distribuído sob a licença MIT. Veja o arquivo [LICENSE](LICENSE) para mais detalhes.