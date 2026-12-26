<p align="center">
  <img src="./web/assets/churn-radar-banner.png" alt="Churn Radar: Retenção preventiva de produtores" width="100%" />
</p>

# Churn Radar MCP

[![CI: Churn Radar MCP](https://github.com/Marcus-luz/youshop-radar-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Marcus-luz/youshop-radar-mcp/actions/workflows/ci.yml)

**Churn Radar MCP** é um copiloto preventivo de retenção para equipes comerciais de plataformas de vendas e pagamentos, construído sobre um **servidor MCP (Model Context Protocol, SDK Python v2, somente leitura)** e uma **aplicação web SaaS publicada na Vercel com Assistente IA ao vivo (`/api/chat`)**.

Ele conecta sinais espalhados entre Engenharia (webhooks), Vendas/Produto (conversão e checkout mobile), Financeiro (cobranças recorrentes) e Suporte (tickets críticos) para priorizar produtores em risco de churn **antes que decidam sair**, combinando cálculo determinístico auditável em Python, visualização executiva, Escudo LGPD em dupla camada e revisão humana obrigatória (*Human-in-the-Loop*).

- **Landing Page & Visão Geral:** [Acessar página de apresentação na Vercel](https://churn-radar-mcp.vercel.app/)
- **Dashboard SaaS Interativo (sem instalação e sem expor chave de API):** [Abrir Churn Radar ao vivo](https://churn-radar-mcp.vercel.app/demo)
- **Health-check da API Serverless:** [Verificar status de `/api/chat`](https://churn-radar-mcp.vercel.app/api/chat)

---

## Problema e Proposta de Valor

Sinais de degradação de um produtor raramente aparecem em um único lugar: falhas de integração ficam nos logs técnicos, quedas de conversão no checkout aparecem nas métricas de vendas, falhas de renovação no financeiro e reclamações nos chamados de suporte. Sem visão unificada, o Comercial só descobre o problema quando o produtor já migrou sua operação ou comprometeu o lançamento dos seus creators.

O **Churn Radar MCP** resolve esse ponto cego em três pilares:

1. **Código determinístico para medir (zero alucinação matemática):** o score de risco (0 a 100), o **vetor de churn** (técnico, recorrência ou comercial), a **Receita Mensal em Risco (GMV exposto em R$)**, o agravante de **atrito mobile (+15)**, a classificação de **retenção financeira**, o filtro contra **falsos alarmes auxiliares** e a projeção de **recuperação financeira ($R_{risco}$)** rodam em regras explícitas e testadas fora do LLM.
2. **IA onde gera valor cognitivo:** correlacionar sinais de múltiplas áreas, cruzar logs externos anexados pelo gerente, explicar causas técnicas como hipótese em linguagem comercial acessível e redigir rascunhos consultivos, com **especialistas coordenados (`#radar`, `#payments`, `#outreach`)** e **widgets interativos estilo MCP Apps** renderizados dentro da conversa.
3. **Segurança, privacidade e controle humano por padrão:** servidor estritamente somente leitura (`readOnlyHint: true`), isolamento de carteira *fail-closed*, proteção anti-enumeração (`PRODUCER_UNAVAILABLE`), **Escudo LGPD** mascarando dados pessoais antes da IA, rate limit duplo no backend serverless e *Human-in-the-Loop* obrigatório (o agente nunca envia mensagens nem altera contas).

---

## Evolução do Projeto (Blocos e Etapas)

O projeto evoluiu de um servidor MCP local de prova de conceito para uma aplicação SaaS completa em nuvem, organizada em **4 blocos de evolução**:

| Bloco / Versão | O que é | O que faz na prática |
| :--- | :--- | :--- |
| **Bloco 1 · Núcleo MCP & Motor Base (`v1`)** | Servidor MCP local (`stdio`) + motor determinístico em Python + replay auditado. | Lê base SQLite sintética (`seed=42`) em modo somente leitura, calcula score de 0 a 100, separa falhas críticas de ruído auxiliar (`falso_alarme_tecnico`), aplica pisos para quedas severas/tickets, bloqueia PII via Allowlist e grava 5 cenas com verificador numérico tipado (**33 testes**). |
| **Bloco 2 · Motor v2, Serverless & HTTP (`v2`)** | Evolução analítica do motor + API Serverless na Vercel + transporte remoto MCP. | Adiciona vetor de churn, GMV em risco (R$), atrito mobile (+15) e recorrência (`retencao_financeira`); expõe transporte **Streamable HTTP** (`POST /mcp` com validação de `Origin` e metadados MCP Apps); ativa chat ao vivo via `/api/chat` (Groq `openai/gpt-oss-120b`) com rate limit duplo e paridade **17/17** (**50 testes**). |
| **Bloco 3 · Redesign SaaS (App Shell)** | Reestruturação completa de UX/UI da aplicação web e da landing page. | Transforma a interface técnica em um dashboard SaaS com sidebar fixa responsiva, topbar enxuta, seletor de perfil no rodapé, busca e filtros na carteira, roteiro guiado sob demanda (`Roteiro 0/4`) e microcopy comercial limpa sem jargões ou IDs internos expostos. |
| **Bloco 4 · IA Robusta & Analytics (`v3`)** | Expansão funcional executada em **3 etapas** sobre o dashboard SaaS e `/api/chat`. | **Etapa 1:** Matriz Risco × Receita Exposta (SVG clicável), Donut por Vetor de Churn e Simulador Financeiro de Recuperação ($R_{risco}$).<br>**Etapa 2:** Anexo de logs/relatórios (`.csv`, `.json`, `.txt`, `.md`, `.log`) com **Escudo LGPD** em dupla camada (front + servidor) e arquivo de exemplo em 1 clique (**55 testes**).<br>**Etapa 3:** **Especialistas coordenados** (`#radar`, `#payments`, `#outreach`), **Widgets MCP Apps** renderizados no chat, **Memória de tratativas** persistente por conta e **Exportação de Dossiê Executivo em PDF** (**60 testes**). |

---

## O que a Aplicação Web Entrega (5 Telas SaaS)

Publicada na **Vercel** (`/` e `/demo`) com cabeçalhos de segurança no `vercel.json` e backend serverless protegendo a `GROQ_API_KEY`, a aplicação organiza o fluxo comercial em **5 telas dedicadas**:

1. **Carteira:**
   - 4 KPIs executivos no topo (produtores ativos, prioridade máxima, alertas preventivos e **Receita em Risco**).
   - **Matriz Risco × Receita Exposta** (gráfico SVG interativo: clique em qualquer ponto para abrir a conta) e **Donut de Receita em Risco por Vetor**.
   - Busca por nome/categoria, filtros rápidos (`Todos`, `Críticos`, `Preventivos`, `Saudáveis`), gráfico semanal em SVG, botão **Analisar na IA**, **Memória de tratativas** por conta e botão **Exportar Dossiê (PDF)** (impressão A4 nativa via `@media print`, sem pop-ups).
2. **Simulador:**
   - Controles deslizantes de falhas de webhook, composição de erros (crítico, misto, desconhecido ou auxiliar), variação de vendas, conta sem histórico, sazonalidade, tickets críticos, **atrito mobile (+15)** e **falha em renovações recorrentes**.
   - **Projeção Financeira de Recuperação ($R_{risco}$):** sliders de GMV mensal e taxa de recuperação preventiva calculando **Exposição Bruta**, **Receita Recuperável** e **Risco Líquido** em tempo real.
   - Selo de verificação **Paridade Python / JS (17/17)** no próprio navegador e botão para sincronizar o cenário diretamente no Assistente IA (`updateModelContext`).
3. **Assistente IA:**
   - **Especialistas coordenados:** roteamento automático por intenção ou seleção manual entre **`#radar`** (triagem), **`#payments`** (webhooks, checkout mobile e cobrança) e **`#outreach`** (rascunhos consultivos HITL).
   - **Anexo de documentos + Escudo LGPD:** upload de `.csv`, `.json`, `.txt`, `.md` ou `.log` (ou carregamento de um log de exemplo com PII fictício em 1 clique), mascarando automaticamente e-mails, CPFs, CNPJs, telefones, cartões e tokens antes do envio, com prévia auditável.
   - **Widgets MCP Apps na conversa:** renderiza cartões de produtor com gráfico semanal SVG, resumo de carteira com donut ou card de projeção financeira direto na resposta, com ações rápidas (*Abrir no Painel*, *Gerar rascunho WhatsApp*, *Copiar texto*, *Registrar como tratativa*) e painel expansível de auditoria.
   - **Sessões Auditadas (fallback):** alternância automática ou manual para 5 cenas pré-gravadas e auditadas no CI quando o ambiente está sem chave da API.
4. **Segurança e Acesso:**
   - Painel dedicado para testar ao vivo o isolamento entre carteiras (alternando o perfil no rodapé da sidebar) e confirmar a recusa uniforme (`PRODUCER_UNAVAILABLE`) para contas de outros gerentes e nomes inexistentes.
5. **Governança e Piloto:**
   - Separação explícita entre o que opera em tempo real e o escopo simulado, benchmarks de mercado sobre abandono de carrinho e webhooks (como Baymard Institute e estudos de operações digitais), limites declarados e desenho do piloto controlado.

---

## Arquitetura do Projeto

```text
churn-radar-mcp/
├── api/
│   └── chat.py                           # Serverless Vercel (/api/chat): Tool Calling, Escudo LGPD, especialistas e widgets MCP Apps
├── src/youshop_radar/                    # Pacote Python principal do motor determinístico e servidor MCP
│   ├── config.py                         # Pesos, limiares v2, janelas, listas fechadas e sessão fail-closed
│   ├── data/                             # Camada de Dados (SQLite readonly + seed=42 + exportador web)
│   │   ├── database.py
│   │   ├── seed.py
│   │   ├── repository.py                 # Busca por manager_id, janela semiaberta (>=, <) e tickets de qualquer idade
│   │   └── export_web.py                 # Gera web/data/dashboard_data.json + 17 casos de paridade Python ↔ JS
│   ├── domain/                           # Camada de Negócio e Segurança (Python puro)
│   │   ├── scoring.py                    # evaluate_risk v2 (score, vetor de churn, GMV em risco, mobile e recorrência)
│   │   └── security.py                   # Isolamento por carteira, anti-enumeração e sanitização Allowlist
│   ├── mcp_server/                       # Adaptador fino via MCP SDK Python v2 (stdio)
│   │   ├── playbooks.py                  # Resource (guia de retenção) + Prompt HITL com validação de canal e ref
│   │   └── server.py                     # MCPServer com ToolError limpo expondo 3 Tools, 1 Resource e 1 Prompt
│   └── transport/                        # Transporte MCP remoto stateless (sem OAuth 2.1 no protótipo)
│       └── streamable_http.py            # POST /mcp (JSON-RPC 2.0), validação Origin, readOnlyHint e MCP Apps (_meta.ui)
├── demo_client/
│   └── groq_client.py                    # Cliente MCP desacoplado (stdio) + verificador numérico tipado com bloqueio
├── scripts/
│   └── dev_server.py                     # Servidor local unificado (serve web/ + /api/chat sem cache)
├── web/                                  # Aplicação Web SaaS publicada na Vercel
│   ├── index.html                        # Landing Page alinhada ao design system SaaS
│   ├── demo.html                         # App Shell SaaS com 5 telas, Escudo LGPD, especialistas, memória e Dossiê PDF
│   ├── assets/                           # Banner, favicon SVG e recursos visuais
│   ├── styles/                           # tokens.css, landing.css e demo.css (inclui layout @media print do Dossiê PDF)
│   ├── js/
│   │   ├── scoring.js                    # Espelho determinístico v2 de evaluate_risk (paridade 17/17 validada no CI)
│   │   ├── charts.js                     # Gráficos SVG: semanal, Matriz Risco × Receita Exposta e Donut por Vetor
│   │   ├── markdown.js                   # Renderizador seguro de respostas da IA
│   │   └── demo.js                       # Controller SaaS: telas, R_risco, Escudo LGPD, widgets MCP Apps, memória e PDF
│   └── data/
│       ├── dashboard_data.json           # Carteiras, KPIs, histórico semanal e 17 vetores de paridade gerados do Python
│       └── replay_data.json              # Gravação real das 5 cenas + payloads MCP + auditoria tipada
├── tests/                                # 60 testes automatizados no CI
│   ├── test_scoring.py                   # Motor determinístico v2, pisos, falso alarme, mobile e recorrência
│   ├── test_security.py                  # Isolamento fail-closed, homônimos, anti-enumeração e Allowlist
│   ├── test_mcp_e2e.py                   # Integração ponta a ponta contra o servidor MCP via stdio
│   ├── test_replay_integrity.py          # Auditoria numérica tipada e políticas do replay gravado
│   ├── test_web_parity.py                # Paridade 17/17 entre Python e web/js/scoring.js
│   ├── test_api_chat.py                  # /api/chat: tool calling, isolamento, rate limit duplo e fallback
│   ├── test_streamable_http.py           # Transporte POST /mcp, validação Origin e metadados MCP Apps
│   ├── test_pii_scrubber.py              # Escudo LGPD em anexos/mensagens, validação de extensão e campos R_risco
│   └── test_specialists_and_widgets.py   # Roteamento #radar/#payments/#outreach, widgets MCP Apps e memória higienizada
├── adr/                                  # Architecture Decision Records
├── SECURITY.md                           # Modelo de ameaças, limites e requisitos de produção (OAuth 2.1 / JWT)
├── CHANGELOG.md                          # Histórico de versões
├── vercel.json                           # Rewrites (/demo), outputDirectory (web) e headers de segurança
├── .vercelignore                         # Exclusão de arquivos locais do deploy (/data/, .env, testes)
└── LICENSE                               # Licença MIT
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

No transporte **Streamable HTTP** (`src/youshop_radar/transport/streamable_http.py`, `POST /mcp`, protocolo `2025-06-18`), todas as ferramentas declaram anotações explícitas (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) e vínculo `_meta.ui.resourceUri`.

---

## Segurança, Privacidade (Escudo LGPD) e Uso Consciente da IA

- **Sessão *Fail-Closed*, Homônimos e Anti-Enumeração:** nenhuma ferramenta aceita `manager_id` vindo do modelo. O servidor MCP local e o transporte Streamable HTTP exigem `SESSION_MANAGER_ID` explícito no ambiente, filtram buscas pela carteira da sessão (suportando produtores homônimos entre gerentes) e devolvem o mesmo erro (`PRODUCER_UNAVAILABLE`, sem ecoar entrada bruta) para carteira alheia e produtores inexistentes.
- **Minimização de Dados via Allowlist:** alinhado ao princípio da necessidade da LGPD (sem reivindicar conformidade jurídica plena), apenas métricas agregadas saem do banco. Colunas sensíveis (`owner_email`, `tax_id`, `webhook_secret`, `buyer_email`) nunca cruzam a fronteira MCP, e categorias de erro/ticket são validadas contra listas fechadas antes de chegar ao modelo.
- **Escudo LGPD em Dupla Camada (Anexos, Chat e Memória):** ao anexar logs (`.csv`, `.json`, `.txt`, `.md`, `.log`), enviar mensagens ou salvar notas na Memória de tratativas, o filtro determinístico (`scrubPiiInBrowser` no navegador + `scrub_pii` em `api/chat.py`) mascara e-mails, CPFs, CNPJs, telefones, números de cartão e tokens/chaves (`[EMAIL_OCULTADO]`, `[CPF_OCULTADO]`, `[TOKEN_OCULTADO]`, etc.). O conteúdo de anexos entra isolado em `<anexo_higienizado>` com instrução explícita anti-*prompt injection*.
- **Distinção entre Erro Crítico, Falso Alarme, Atrito Mobile e Recorrência:** a taxa de falhas críticas/desconhecidas (`>= 10%`) decide o alerta técnico, evitando que erros em endpoints auxiliares (`falso_alarme_tecnico`) gerem ruído comercial. Quedas de vendas (`>= 30%`, piso 55), tickets críticos (`>= 3`, piso 50), inadimplência recorrente (`>= 10%`, piso 55 em `retencao_financeira`) e atrito mobile (`> 15%` vs. desktop, `+15` pontos) têm regras determinísticas auditáveis.
- **Chat Serverless Seguro e Sem Chave no Navegador:** a `GROQ_API_KEY` permanece restrita ao servidor (`/api/chat`, implementado apenas com biblioteca padrão Python). O endpoint aplica teto de tamanho de pergunta (400 caracteres) e anexo (4.500 caracteres), **rate limit duplo** (por origem e global em janela deslizante de 10 minutos), `Cache-Control: no-store`, logs estruturados em JSON sem PII (apenas hashes SHA-256 truncados) e fallback automático para as **Sessões Auditadas**.
- **Proteção HTTP, Auditoria Tipada e 60 Testes no CI:** `POST /mcp` valida estritamente o cabeçalho `Origin`, o `vercel.json` aplica headers de proteção (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`), e a suíte de **60 testes** garante paridade **17/17** Python ↔ JS, integridade do replay, mascaramento LGPD, roteamento de especialistas e geração dos widgets MCP Apps.

---

## Limites e Premissas

Este é um protótipo funcional desenhado para validação técnica e demonstração de arquitetura. Suas limitações declaradas são:

- **Dados simulados e escopo reduzido:** base sintética (`seed=42`) com 9 produtores em 2 carteiras e data de referência fixa (`19/11/2026`).
- **Pesos, limiares e recuperação hipotéticos:** os pesos (`40%` webhook, `40%` vendas, `20%` tickets), os agravantes v2 (atrito mobile `+15` e piso de recorrência `55`) e a taxa de recuperação do simulador ($R_{risco}$) são hipóteses iniciais para calibração com histórico real.
- **Sazonalidade simulada:** em uma janela sintética de 28 dias não há série histórica anual; o padrão sazonal é modelado por uma flag fixa (`seasonal_pattern`) para demonstrar o comportamento da regra.
- **Autenticação e memória de protótipo:** a identidade usa `SESSION_MANAGER_ID` nos servidores locais e seletor de conta na interface web; a Memória de tratativas persiste em `localStorage` no navegador. Em produção com dados reais, são obrigatórios OAuth 2.1 / JWT corporativo, RBAC e persistência em banco auditado (documentados em `SECURITY.md` e nos ADRs).
- **Simulador web em JavaScript:** `web/js/scoring.js` espelha o motor Python para interação instantânea no navegador; sua fidelidade é validada automaticamente contra **17 casos** no CI e na própria interface.
- **Falibilidade da IA:** mesmo com cálculo determinístico, especialistas focados e auditoria, LLMs podem interpretar contexto de forma imprecisa. Por isso, o fluxo é somente leitura, causas técnicas usam linguagem de hipótese ("pode indicar") e qualquer contato externo exige revisão humana.
- **Envio externo para API da Groq:** no chat serverless (`/api/chat`) e no cliente local (`demo_client/groq_client.py`), os dados minimizados e higienizados são enviados à API da Groq apenas sobre base sintética. Em operação real, seria necessária avaliação jurídica/DPA *Zero Data Retention* ou inferência em nuvem privada.
- **Feedback de "alerta útil" previsto para o piloto:** a gravação estruturada de feedback (`útil` / `ruído`) em backend para recalibração automática de pesos está fora do escopo somente leitura do protótipo.

---

## Piloto e Como Mediríamos o Sucesso

Antes de liberar o Churn Radar para toda a operação comercial, a validação ocorreria em um piloto controlado de 4 a 6 semanas comparando uma carteira com Radar frente a um grupo de controle sem Radar:

| Métrica | Como seria medida | Objetivo no piloto |
| :--- | :--- | :--- |
| **Taxa de "alerta útil" (métrica central)** | Marcação rápida (`útil` / `ruído`) feita pelo gerente após cada alerta sinalizado. | Validar se os alertas geram ação comercial real e calibrar os pesos/limiares de `config.py`. |
| **Taxa de falso alarme comercial** | Proporção de alertas de risco médio/alto sem degradação técnica ou queda real associada. | Reduzir fadiga de notificações no time comercial. |
| **Tempo médio até o 1º contato** | Intervalo entre o início de falhas críticas de webhook/checkout e a primeira abordagem consultiva. | Antecipar a ação antes do cancelamento ou de perdas em lançamentos de creators. |
| **Retenção / recuperação pós-abordagem** | Estabilização de webhooks e retorno da receita ao baseline em 14 dias frente ao grupo controle. | Medir o impacto prático na receita retida (GMV). |

**Critério de descarte:** se a taxa de alertas úteis permanecer baixa durante o piloto, o experimento indica que os sinais atuais não bastam e a hipótese é ajustada ou descartada.

---

## Como Rodar Localmente

**Pré-requisitos:** Python 3.11+ e [`uv`](https://docs.astral.sh/uv/) (Node.js opcional para executar o teste de paridade do `web/js/scoring.js` localmente).

```bash
# 1. Instalar dependências no ambiente virtual isolado
uv sync

# 2. Gerar o banco SQLite simulado determinístico (seed=42)
uv run python -m youshop_radar.data.seed

# 3. Exportar os dados e 17 vetores de paridade para a aplicação web (web/data/dashboard_data.json)
uv run python -m youshop_radar.data.export_web

# 4. Conferir a tabela determinística de scores dos 9 produtores
uv run python -m youshop_radar.domain.scoring

# 5. Rodar lint e suíte completa de 60 testes automatizados
uv run ruff check src tests api scripts
uv run pytest -v
```

### Rodar o Dashboard SaaS + Chat IA ao vivo localmente

1. Copie `.env.example` para `.env`, defina `SESSION_MANAGER_ID=mgr_ana` e informe sua `GROQ_API_KEY` gratuita ([console.groq.com](https://console.groq.com)). Sem a chave, o painel funciona normalmente no modo **Sessões Auditadas**.
2. Variáveis opcionais suportadas em `.env` e na Vercel: `GROQ_MODEL` (padrão `openai/gpt-oss-120b`), `CHAT_RATE_LIMIT_PER_IP` (padrão `12`) e `CHAT_RATE_LIMIT_GLOBAL` (padrão `60`).
3. Suba o servidor local unificado ou utilize o cliente MCP via terminal:

```bash
# Servidor local unificado: serve web/ + /api/chat em [http://127.0.0.1:8000/demo](http://127.0.0.1:8000/demo)
uv run python scripts/dev_server.py

# Regravar a sessão completa de 5 cenas com auditoria tipada (atualiza web/data/replay_data.json)
uv run python demo_client/groq_client.py --record

# Conversar livremente no terminal com o servidor MCP via stdio
uv run python demo_client/groq_client.py --interactive
```

---

## Cenários Demonstrados

1. **Priorização da carteira + gráficos executivos:** na tela **Carteira**, destaca `Aurora Cosméticos` (93, `alto`), `NutriMax Suplementos` (83, `alto`) e `VitaPulse Saúde` (56, `alerta_tecnico_precoce`) na **Matriz Risco × Receita Exposta** e no **Donut por Vetor de Churn**.
2. **Diagnóstico, evolução semanal e Dossiê PDF:** cruza o salto de `assinatura_invalida` (32,1%) com a queda de -40,1% nas vendas, permite registrar notas na **Memória de tratativas** e exportar o **Dossiê Executivo em PDF**.
3. **Simulador v2 + Projeção $R_{risco}$:** testa ao vivo **atrito mobile (+15)**, **churn recorrente (`retencao_financeira`)**, erros mistos, sazonalidade, conta sem baseline e recuperação financeira com envio direto do cenário ao Assistente IA.
4. **Anexo de log com Escudo LGPD:** em **Assistente IA**, carrega um CSV de erros contendo e-mails, CPF, CNPJ, telefones e segredos de webhook, comprovando o mascaramento automático em dupla camada antes da análise cruzada com a carteira.
5. **Especialistas coordenados + Widgets MCP Apps + HITL:** aciona automaticamente `#radar`, `#payments` ou `#outreach`, exibe cards e gráficos interativos dentro da conversa e gera rascunhos de WhatsApp sem jargões técnicos e sem envio automático.
6. **Segurança anti-enumeração e falso alarme:** bloqueia consultas à `BellaSuplementos` (`mgr_carlos`) via `PRODUCER_UNAVAILABLE` na tela **Segurança e Acesso** e demonstra por que `CodeMaster Cursos` (erro apenas em `endpoint_analytics_offline`, vendas +7,5%) não exige ação urgente.

---

## Licença

Distribuído sob a licença MIT. Veja o arquivo [LICENSE](LICENSE) para mais detalhes.