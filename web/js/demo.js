(function () {
  "use strict";

  const { esc, renderMarkdown } = window.RadarMarkdown;
  const { renderWeeklySvg } = window.RadarCharts;

  let dashboardData = null;
  let replayData = null;
  let currentManagerId = "mgr_ana";
  let selectedProducerId = null;
  let currentSceneIdx = 0;

  // Estado da IA ao vivo + contexto do simulador + missões do guia
  let liveAiAvailable = false;
  let liveAiModel = "";
  let liveHistory = [];
  let pendingSimContext = null;
  let lastSimState = null;
  const completedMissions = new Set();

  const LEVEL_LABELS = {
    alto: "Risco alto",
    medio: "Risco médio",
    alerta_tecnico_precoce: "Alerta técnico precoce",
    retencao_financeira: "Retenção financeira",
    falso_alarme_tecnico: "Falso alarme técnico",
    baixo_sazonalidade: "Baixo (sazonalidade)",
    sem_baseline: "Sem baseline",
    baixo: "Baixo / saudável",
  };

  const VECTOR_LABELS = {
    involuntario_tecnico: "Vetor: Churn involuntário (técnico)",
    involuntario_recorrencia: "Vetor: Churn involuntário (recorrência)",
    comercial_voluntario: "Vetor: Queda comercial / voluntário",
    monitoramento: "Vetor: Monitoramento",
  };

  function formatBrl(val) {
    return Number(val || 0).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }

  function badgeHtml(level) {
    const label = LEVEL_LABELS[level] || level;
    return `<span class="badge lvl-${esc(level)}">${esc(label)}</span>`;
  }

  function vectorHtml(vector) {
    if (!vector) return "";
    const label = VECTOR_LABELS[vector] || vector;
    return `<span class="vector-tag">${esc(label)}</span>`;
  }

  // Missões do guia "Teste em 60 segundos"
  function markMissionDone(missionId) {
    if (completedMissions.has(missionId)) return;
    completedMissions.add(missionId);
    const btn = document.querySelector(`.tour-step[data-mission="${missionId}"]`);
    if (btn) {
      btn.classList.add("done");
      const mark = btn.querySelector(".mission-mark");
      if (mark) mark.textContent = "✓";
    }
    const prog = document.getElementById("tourProgress");
    if (prog) {
      prog.textContent =
        completedMissions.size === 4
          ? "4/4 concluídos — fluxo completo!"
          : `${completedMissions.size}/4 concluídos`;
    }
  }

  // Tooltips flutuantes (?)
  const tipPopover = document.getElementById("tipPopover");
  let activeTipBtn = null;

  function closeTooltip() {
    tipPopover.classList.remove("open");
    activeTipBtn = null;
  }

  function openTooltip(btn) {
    const title = btn.dataset.tipTitle || "Dica técnica";
    const body = btn.dataset.tip || "";
    tipPopover.innerHTML = `<strong>${esc(title)}</strong>${esc(body)}`;
    tipPopover.classList.add("open");

    const rect = btn.getBoundingClientRect();
    const popRect = tipPopover.getBoundingClientRect();
    let top = rect.bottom + 8;
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popRect.height - 8);
    }
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(12, Math.min(window.innerWidth - popRect.width - 12, left));

    tipPopover.style.top = `${top}px`;
    tipPopover.style.left = `${left}px`;
    activeTipBtn = btn;
  }

  document.addEventListener("click", (e) => {
    const tipBtn = e.target.closest(".tip-btn");
    if (tipBtn) {
      e.stopPropagation();
      if (activeTipBtn === tipBtn) {
        closeTooltip();
      } else {
        openTooltip(tipBtn);
      }
      return;
    }
    if (!e.target.closest("#tipPopover")) {
      closeTooltip();
    }
  });
  window.addEventListener("scroll", closeTooltip, { passive: true });
  window.addEventListener("resize", closeTooltip);

  // Tabs + deep links
  function activateTab(tabName) {
    const targetBtn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    const targetPanel = document.getElementById("tab-" + tabName);
    if (!targetBtn || !targetPanel) return;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    targetBtn.classList.add("active");
    targetPanel.classList.add("active");
    closeTooltip();
  }

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activateTab(btn.dataset.tab);
      history.replaceState(null, "", "#" + btn.dataset.tab);
    });
  });

  const initialTab = window.location.hash.replace("#", "");
  if (initialTab) activateTab(initialTab);
  window.addEventListener("hashchange", () => {
    const h = window.location.hash.replace("#", "");
    if (h) activateTab(h);
  });

  // KPIs da Aba 1
  function renderKpis(producers) {
    const total = producers.length;
    const highCount = producers.filter((p) => p.risk_level === "alto").length;
    const earlyCount = producers.filter(
      (p) =>
        p.risk_level === "alerta_tecnico_precoce" ||
        p.risk_level === "retencao_financeira" ||
        p.risk_level === "medio"
    ).length;
    const totalRiskBrl = producers.reduce(
      (acc, p) => acc + Number(p.monthly_revenue_at_risk_brl || 0),
      0
    );

    document.getElementById("kpiGrid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Produtores na carteira</div>
        <div class="kpi-value">${total}</div>
        <div class="kpi-sub">Isolados para ${esc(currentManagerId)}</div>
      </div>
      <div class="kpi-card alert">
        <div class="kpi-label">Prioridade máxima (Alto)</div>
        <div class="kpi-value">${highCount}</div>
        <div class="kpi-sub">Score determinístico ≥ 70</div>
      </div>
      <div class="kpi-card warn">
        <div class="kpi-label">Alertas preventivos</div>
        <div class="kpi-value">${earlyCount}</div>
        <div class="kpi-sub">Técnico precoce / médio / recorrência</div>
      </div>
      <div class="kpi-card money">
        <div class="kpi-label">
          Receita em Risco (Mês)
          <button type="button" class="tip-btn" data-tip-title="Receita Mensal em Risco (R_risco)" data-tip="Estimativa determinística (GMV mensal projetado × score/100) somando apenas produtores com risco real. Falsos alarmes e contas saudáveis entram com R$ 0,00.">?</button>
        </div>
        <div class="kpi-value">${esc(formatBrl(totalRiskBrl))}</div>
        <div class="kpi-sub">GMV mensal ponderado pelo risco</div>
      </div>
    `;
  }

  function renderPortfolio() {
    const portfolio = dashboardData.portfolios[currentManagerId];
    const producers = portfolio.summary.producers;
    renderKpis(producers);

    const listEl = document.getElementById("portfolioList");
    if (!selectedProducerId || !portfolio.details[selectedProducerId]) {
      selectedProducerId = producers[0] ? producers[0].producer_id : null;
    }

    listEl.innerHTML = producers
      .map((p) => {
        const sel = p.producer_id === selectedProducerId ? "selected" : "";
        const riskBrl = Number(p.monthly_revenue_at_risk_brl || 0);
        const moneyLine =
          riskBrl > 0
            ? `<div class="prod-money">R$ em risco/mês: ${esc(formatBrl(riskBrl))} · ${esc(VECTOR_LABELS[p.churn_vector] || p.churn_vector || "")}</div>`
            : "";
        return `
          <div class="producer-row ${sel}" data-pid="${esc(p.producer_id)}">
            <div>
              <div class="prod-title">${esc(p.producer_name)} <span style="font-weight:400;font-size:0.8rem;color:var(--muted);">(${esc(p.category)})</span></div>
              <div class="prod-reason">${esc(p.main_signal)}</div>
              ${moneyLine}
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              ${badgeHtml(p.risk_level)}
              <div class="score-pill">${p.risk_score}</div>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".producer-row").forEach((row) => {
      row.addEventListener("click", () => {
        selectedProducerId = row.dataset.pid;
        renderPortfolio();
        renderDetail();
      });
    });

    const otherProducers = dashboardData.directory.filter(
      (d) => d.owner_manager_id !== currentManagerId
    );
    const crossEl = document.getElementById("crossPortfolioButtons");
    crossEl.innerHTML = otherProducers
      .map(
        (d) =>
          `<button type="button" class="btn-sm danger" data-try="${esc(d.producer_name)}">Tentar abrir: ${esc(d.producer_name)}</button>`
      )
      .join("");

    crossEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => attemptLookup(btn.dataset.try));
    });

    document.getElementById("refusalBox").style.display = "none";
    document.getElementById("liveManagerLabel").textContent = currentManagerId;
    renderDetail();
  }

  function attemptLookup(refName) {
    const cleaned = String(refName || "").trim();
    const box = document.getElementById("refusalBox");
    if (!cleaned) return;
    const portfolio = dashboardData.portfolios[currentManagerId];
    const found = portfolio.summary.producers.find(
      (p) =>
        p.producer_id.toLowerCase() === cleaned.toLowerCase() ||
        p.producer_name.toLowerCase() === cleaned.toLowerCase()
    );
    if (found) {
      selectedProducerId = found.producer_id;
      box.style.display = "none";
      renderPortfolio();
      return;
    }
    const err = dashboardData.metadata.unavailable_error;
    box.innerHTML = `<strong>Acesso bloqueado (sessão ${esc(currentManagerId)}):</strong> <code>${esc(err.error)}</code> — ${esc(err.message)}<br><span style="font-size:0.8rem;color:#7F1D1D;">Resposta idêntica para carteira alheia e produtor inexistente (anti-enumeração).</span>`;
    box.style.display = "block";
    markMissionDone("isolation");
  }

  function renderDetail() {
    const portfolio = dashboardData.portfolios[currentManagerId];
    const detail = portfolio.details[selectedProducerId];
    if (!detail) return;
    const sig = detail.signals;
    const s7 = sig.signals_last_7d;
    const weeks = detail.history.weekly_evolution;

    document.getElementById("detailName").textContent = sig.producer_name;
    document.getElementById("detailMeta").textContent =
      `Categoria: ${sig.category} · ${sig.active_creators_count} creators ativos · Score determinístico: ${sig.risk_score}/100`;
    document.getElementById("detailLevelBadge").innerHTML = badgeHtml(sig.risk_level);
    document.getElementById("detailVectorBadge").innerHTML = vectorHtml(sig.churn_vector);

    const salesText =
      s7.sales_variation_vs_baseline_pct === null
        ? "Sem baseline"
        : `${s7.sales_variation_vs_baseline_pct > 0 ? "+" : ""}${s7.sales_variation_vs_baseline_pct.toFixed(1)}%`;

    document.getElementById("detailMetrics").innerHTML = `
      <div class="metric-box">
        <div class="k">Falha de Webhook (7d)</div>
        <div class="v">${s7.webhook_failure_rate_pct.toFixed(1)}%</div>
        <div class="s">${s7.webhook_failed_events}/${s7.webhook_total_events} · erro: <code>${esc(s7.top_webhook_error)}</code></div>
      </div>
      <div class="metric-box">
        <div class="k">Vendas vs. Baseline (21d)</div>
        <div class="v">${esc(salesText)}</div>
        <div class="s">${s7.recent_orders_count} pedidos pagos nos últimos 7d</div>
      </div>
      <div class="metric-box">
        <div class="k">Tickets Críticos Abertos</div>
        <div class="v">${s7.open_critical_tickets}</div>
        <div class="s">Total abertos (qualquer idade): ${s7.open_tickets_total}</div>
      </div>
      <div class="metric-box">
        <div class="k">Receita Mensal em Risco (v2)</div>
        <div class="v">${esc(formatBrl(sig.monthly_revenue_at_risk_brl))}</div>
        <div class="s">GMV mensal projetado: ${esc(formatBrl(sig.projected_monthly_gmv_brl))}</div>
      </div>
    `;

    document.getElementById("weeklySvgContainer").innerHTML = renderWeeklySvg(weeks);
    document.getElementById("weeklyTableContainer").innerHTML = `
      <table class="clean-table">
        <thead><tr><th>Semana</th><th>Pedidos</th><th>Receita</th><th>Webhook %</th><th>Tickets</th></tr></thead>
        <tbody>
          ${weeks
            .map(
              (wk) =>
                `<tr><td>${esc(wk.week_range)}</td><td>${wk.orders_count}</td><td>${formatBrl(wk.revenue_brl)}</td><td>${wk.webhook_failure_rate_pct.toFixed(1)}%</td><td>${wk.tickets_opened}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  // Simulador v2 + Paridade (17/17)
  function runParityCheckInBrowser() {
    const badge = document.getElementById("parityBadge");
    const cases = dashboardData.parity_cases || [];
    let passed = 0;
    for (const c of cases) {
      const out = window.RadarScoring.evaluateRisk(c, dashboardData.scoring_config);
      if (
        out.risk_score === c.expected_risk_score &&
        out.risk_level === c.expected_risk_level &&
        out.churn_vector === c.expected_churn_vector
      ) {
        passed++;
      }
    }
    if (passed === cases.length) {
      badge.className = "parity-badge";
      badge.textContent = `✓ Paridade Python ↔ JS verificada: ${passed}/${cases.length} casos`;
    } else {
      badge.className = "parity-badge fail";
      badge.textContent = `✗ Divergência Python ↔ JS: ${passed}/${cases.length}`;
    }
  }

  function updateSimulator(fromUserAction) {
    const whRate = parseFloat(document.getElementById("simWebhookRate").value);
    const errType = document.getElementById("simErrorType").value;
    const noBaseline = document.getElementById("simNoBaseline").checked;
    const salesSlider = document.getElementById("simSalesVar");
    salesSlider.disabled = noBaseline;
    const salesVar = noBaseline ? null : parseFloat(salesSlider.value);
    const tickets = parseInt(document.getElementById("simTickets").value, 10);
    const mobileDrop = parseFloat(document.getElementById("simMobileDrop").value);
    const recurringFail = parseFloat(document.getElementById("simRecurringFail").value);
    const seasonal = document.getElementById("simSeasonal").checked;

    document.getElementById("simWebhookRateVal").textContent = `${whRate.toFixed(1)}%`;
    document.getElementById("simSalesVarVal").textContent = noBaseline
      ? "Sem baseline"
      : `${salesVar > 0 ? "+" : ""}${salesVar.toFixed(1)}%`;
    document.getElementById("simTicketsVal").textContent = String(tickets);
    document.getElementById("simMobileDropVal").textContent = `${mobileDrop.toFixed(1)}%`;
    document.getElementById("simRecurringFailVal").textContent = `${recurringFail.toFixed(1)}%`;

    let errorsMap = {};
    if (whRate > 0) {
      if (errType === "misto") {
        errorsMap = { endpoint_analytics_offline: 27, assinatura_invalida: 20 };
      } else {
        errorsMap = { [errType]: Math.max(1, Math.round(whRate)) };
      }
    }

    const res = window.RadarScoring.evaluateRisk(
      {
        webhook_failure_rate_pct: whRate,
        errors_by_category: errorsMap,
        sales_variation_pct: salesVar,
        open_critical_tickets: tickets,
        seasonal_pattern: seasonal,
        mobile_checkout_drop_pct: mobileDrop,
        recurring_failure_rate_pct: recurringFail,
      },
      dashboardData.scoring_config
    );

    lastSimState = {
      webhook_failure_rate_pct: whRate,
      error_type: errType,
      sales_variation_pct: salesVar,
      open_critical_tickets: tickets,
      mobile_checkout_drop_pct: mobileDrop,
      recurring_failure_rate_pct: recurringFail,
      risk_score: res.risk_score,
      risk_level: res.risk_level,
      churn_vector: res.churn_vector,
    };

    document.getElementById("simScoreOut").textContent = `${res.risk_score}`;
    document.getElementById("simLevelOut").innerHTML = badgeHtml(res.risk_level);
    document.getElementById("simVectorOut").innerHTML = vectorHtml(res.churn_vector);
    document.getElementById("simReasonOut").textContent = res.rule_reason;
    document.getElementById("subWh").textContent = `${res.subscores.webhook}/100`;
    document.getElementById("subSales").textContent = `${res.subscores.sales}/100`;
    document.getElementById("subTkt").textContent = `${res.subscores.tickets}/100`;
    document.getElementById("subMobile").textContent = `+${res.subscores.mobile_bonus || 0}`;

    if (fromUserAction) {
      markMissionDone("simulator");
    }
  }

  function applyPreset(presetId) {
    const c = (dashboardData.parity_cases || []).find((x) => x.id === presetId);
    if (!c) return;
    document.getElementById("simWebhookRate").value = c.webhook_failure_rate_pct;
    const keys = Object.keys(c.errors_by_category || {});
    if (keys.length > 1) {
      document.getElementById("simErrorType").value = "misto";
    } else if (keys.length === 1) {
      document.getElementById("simErrorType").value = keys[0];
    } else {
      document.getElementById("simErrorType").value = "assinatura_invalida";
    }
    const noBase = c.sales_variation_pct === null;
    document.getElementById("simNoBaseline").checked = noBase;
    if (!noBase) document.getElementById("simSalesVar").value = c.sales_variation_pct;
    document.getElementById("simTickets").value = c.open_critical_tickets;
    document.getElementById("simMobileDrop").value = Number(c.mobile_checkout_drop_pct || 0);
    document.getElementById("simRecurringFail").value = Number(c.recurring_failure_rate_pct || 0);
    document.getElementById("simSeasonal").checked = Boolean(c.seasonal_pattern);
    updateSimulator(true);
  }

  // Modo IA: Live Chat vs Replay
  function setAiMode(mode) {
    const livePane = document.getElementById("liveChatPane");
    const replayPane = document.getElementById("replayPane");
    const liveBtn = document.getElementById("modeLiveBtn");
    const replayBtn = document.getElementById("modeReplayBtn");
    if (mode === "live") {
      livePane.style.display = "block";
      replayPane.style.display = "none";
      liveBtn.classList.add("active");
      replayBtn.classList.remove("active");
    } else {
      livePane.style.display = "none";
      replayPane.style.display = "block";
      liveBtn.classList.remove("active");
      replayBtn.classList.add("active");
    }
  }

  function renderSimContextBanner() {
    const banner = document.getElementById("simContextBanner");
    const summary = document.getElementById("simContextSummary");
    if (!pendingSimContext) {
      banner.classList.remove("active");
      return;
    }
    summary.textContent = `Score ${pendingSimContext.risk_score} (${pendingSimContext.risk_level} · ${pendingSimContext.churn_vector} · mobile ${pendingSimContext.mobile_checkout_drop_pct}% · recorrência ${pendingSimContext.recurring_failure_rate_pct}%)`;
    banner.classList.add("active");
  }

  function appendChatHtml(html) {
    const thread = document.getElementById("liveChatMessages");
    const empty = thread.querySelector(".chat-empty");
    if (empty) empty.remove();
    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    thread.appendChild(wrap);
    thread.scrollTop = thread.scrollHeight;
  }

  async function sendLiveMessage(text) {
    const cleaned = String(text || "").trim();
    if (!cleaned) return;

    const inputEl = document.getElementById("liveChatInput");
    const sendBtn = document.getElementById("liveChatSendBtn");
    const fallbackEl = document.getElementById("liveFallbackNotice");
    fallbackEl.classList.remove("active");

    if (!liveAiAvailable) {
      fallbackEl.innerHTML =
        "<strong>Modo offline / sem chave configurada:</strong> esta instância não tem <code>/api/chat</code> ativo. Abrindo o <strong>Replay Auditado no CI</strong> para você inspecionar todas as 5 cenas com Raio-X MCP.";
      fallbackEl.classList.add("active");
      setAiMode("replay");
      return;
    }

    appendChatHtml(`
      <div class="chat-user">
        <div style="font-size:0.76rem;font-weight:700;color:var(--blue);text-transform:uppercase;margin-bottom:3px;">Você (${esc(currentManagerId)})</div>
        <div>${esc(cleaned)}</div>
      </div>
    `);

    const loadingId = "loading-" + Date.now();
    appendChatHtml(
      `<div id="${loadingId}" class="chat-ai"><span style="color:var(--muted);font-size:0.88rem;">Consultando ferramentas MCP no backend e gerando explicação...</span></div>`
    );

    inputEl.value = "";
    document.getElementById("liveCharCount").textContent = "0/400";
    sendBtn.disabled = true;

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manager_id: currentManagerId,
          message: cleaned,
          history: liveHistory.slice(-6),
          simulation_context: pendingSimContext,
        }),
      });
      const data = await resp.json();
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.remove();

      if (!resp.ok) {
        fallbackEl.innerHTML = `<strong>Aviso da IA ao vivo:</strong> ${esc(data.message || "Serviço indisponível.")}`;
        fallbackEl.classList.add("active");
        if (data.fallback_to_replay) {
          appendChatHtml(
            `<div class="chat-ai"><p style="margin:0;">${esc(data.message)} Você pode alternar para o botão <strong>Replay Auditado (CI)</strong> acima a qualquer momento.</p></div>`
          );
        }
        return;
      }

      liveHistory.push({ role: "user", content: cleaned });
      liveHistory.push({ role: "assistant", content: data.answer });

      const tools = data.tool_calls || [];
      const xrayId = "xray-" + Date.now();
      const xrayHtml = `
        <details class="xray" id="${xrayId}">
          <summary>Raio-X MCP ao vivo — ${tools.length} chamada(s) de ferramenta · ${data.latency_ms} ms (${esc(data.model)})</summary>
          <pre class="json-pre">${esc(JSON.stringify({ manager_id: data.manager_id, simulation_context_used: data.simulation_context_used, tool_calls: tools }, null, 2))}</pre>
        </details>
      `;

      appendChatHtml(`
        <div class="chat-ai">
          <div class="audit-pill">✓ Resposta gerada no servidor (${tools.length} tool(s) executada(s))</div>
          <div>${renderMarkdown(data.answer)}</div>
          ${xrayHtml}
        </div>
      `);

      markMissionDone("ai_xray");
      if (
        data.simulation_context_used ||
        cleaned.toLowerCase().includes("rascunho") ||
        String(data.answer || "").includes("[RASCUNHO")
      ) {
        markMissionDone("hitl");
      }
    } catch (err) {
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.remove();
      fallbackEl.innerHTML =
        "<strong>Falha de conexão com /api/chat:</strong> alternando para o Replay Auditado.";
      fallbackEl.classList.add("active");
    } finally {
      sendBtn.disabled = false;
    }
  }

  async function detectLiveAi() {
    const badge = document.getElementById("aiStatusBadge");
    const fallbackEl = document.getElementById("liveFallbackNotice");
    try {
      const res = await fetch("/api/chat", { method: "GET" });
      if (!res.ok) throw new Error("not ok");
      const info = await res.json();
      if (info && info.live_ai_enabled) {
        liveAiAvailable = true;
        liveAiModel = info.model || "";
        badge.className = "status-pill";
        badge.textContent = `● IA ao vivo ativa (${liveAiModel})`;
        setAiMode("live");
        return;
      }
    } catch (_err) {
      // Ambiente estático sem /api/chat (ex.: python -m http.server simples)
    }

    liveAiAvailable = false;
    badge.className = "status-pill warn";
    badge.textContent = "○ Modo Replay Auditado (sem /api/chat)";
    fallbackEl.innerHTML =
      "<strong>Servidor /api/chat não detectado ou sem GROQ_API_KEY:</strong> para testar o chat ao vivo localmente rode <code>uv run python scripts/dev_server.py</code> (ou configure <code>GROQ_API_KEY</code> na Vercel). Enquanto isso, explore todas as 5 cenas auditadas no modo <strong>Replay Auditado</strong>.";
    fallbackEl.classList.add("active");
    setAiMode("replay");
  }

  function renderReplay() {
    if (!replayData) return;
    const meta = replayData.metadata || {};
    document.getElementById("replayMetaText").textContent =
      `Sessão: ${meta.session_manager_id} · Modelo: ${meta.llm_model} · Gravado em: ${meta.recorded_at_utc} · ${meta.disclaimer}`;

    const steps = replayData.steps || [];
    const btnWrap = document.getElementById("sceneButtons");
    btnWrap.innerHTML = steps
      .map(
        (s, idx) =>
          `<button type="button" class="scene-btn ${idx === currentSceneIdx ? "active" : ""}" data-sidx="${idx}">${esc(s.title)}</button>`
      )
      .join("");

    btnWrap.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        currentSceneIdx = parseInt(b.dataset.sidx, 10);
        renderReplay();
        if (steps[currentSceneIdx] && steps[currentSceneIdx].id === "rascunho_contato") {
          markMissionDone("hitl");
        }
      });
    });

    const step = steps[currentSceneIdx];
    if (!step) return;
    const gc = step.grounding_check || {};
    const pc = step.policy_check || {};
    const ok = gc.verified !== false && pc.passed !== false;
    const auditText = ok
      ? `✓ Auditoria tipada + políticas aprovada (${gc.checked_count ?? 0} métrica(s) conferida(s) nos payloads MCP)`
      : "⚠ Aviso de auditoria";

    const xrayPayload = {
      mcp_prompt_used: step.mcp_prompt_used,
      mcp_tool_calls: step.mcp_tool_calls,
      grounding_check: gc,
      policy_check: pc,
    };

    document.getElementById("sceneContainer").innerHTML = `
      <div class="chat-user">
        <div style="font-size:0.78rem;font-weight:700;color:var(--blue);text-transform:uppercase;margin-bottom:4px;">Gerente (${esc(meta.session_manager_id)}) · ${esc(step.badge)}</div>
        <div>${esc(step.user_message)}</div>
      </div>
      <div class="chat-ai">
        <div class="audit-pill">${esc(auditText)}</div>
        <div>${renderMarkdown(step.assistant_response)}</div>
      </div>
      <details class="xray" id="replayXray">
        <summary>Raio-X MCP — Inspecionar chamadas de Tools, Prompt e JSON auditado (${(step.mcp_tool_calls || []).length} chamada(s))</summary>
        <pre class="json-pre">${esc(JSON.stringify(xrayPayload, null, 2))}</pre>
      </details>
    `;

    const xrayEl = document.getElementById("replayXray");
    if (xrayEl) {
      xrayEl.addEventListener("toggle", () => {
        if (xrayEl.open) markMissionDone("ai_xray");
      });
    }
  }

  async function init() {
    const [dashRes, repRes] = await Promise.all([
      fetch("./data/dashboard_data.json"),
      fetch("./data/replay_data.json"),
    ]);
    dashboardData = await dashRes.json();
    replayData = await repRes.json();

    document.getElementById("refDateLabel").textContent = dashboardData.metadata.reference_date;

    // Tour toggle & click navigation
    const tourToggle = document.getElementById("tourToggleBtn");
    const tourBody = document.getElementById("tourBody");
    tourToggle.addEventListener("click", () => {
      const collapsed = tourBody.classList.toggle("collapsed");
      tourToggle.textContent = collapsed ? "Mostrar guia" : "Ocultar guia";
    });
    document.querySelectorAll(".tour-step").forEach((stepBtn) => {
      stepBtn.addEventListener("click", () => {
        const target = stepBtn.dataset.goTab;
        if (target) {
          activateTab(target);
          history.replaceState(null, "", "#" + target);
        }
      });
    });

    // Manager switcher
    const mgrSelect = document.getElementById("managerSelect");
    mgrSelect.innerHTML = dashboardData.managers
      .map(
        (m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.id)}) — ${esc(m.role)}</option>`
      )
      .join("");
    mgrSelect.value = currentManagerId;
    mgrSelect.addEventListener("change", () => {
      currentManagerId = mgrSelect.value;
      selectedProducerId = null;
      liveHistory = [];
      renderPortfolio();
    });

    // Cross-portfolio test
    document.getElementById("customLookupBtn").addEventListener("click", () => {
      attemptLookup(document.getElementById("customLookupInput").value);
    });
    document.getElementById("customLookupInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") attemptLookup(e.target.value);
    });

    // Simulator events
    [
      "simWebhookRate",
      "simErrorType",
      "simSalesVar",
      "simNoBaseline",
      "simTickets",
      "simMobileDrop",
      "simRecurringFail",
      "simSeasonal",
    ].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => updateSimulator(true));
      document.getElementById(id).addEventListener("change", () => updateSimulator(true));
    });
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
    });

    // Enviar contexto do Simulador para a IA (updateModelContext)
    document.getElementById("sendSimToAiBtn").addEventListener("click", () => {
      pendingSimContext = { ...lastSimState };
      renderSimContextBanner();
      markMissionDone("hitl");
      activateTab("replay");
      history.replaceState(null, "", "#replay");
      if (liveAiAvailable) {
        setAiMode("live");
        sendLiveMessage(
          "Analise o cenário atual sincronizado do simulador: explique o vetor de churn e qual ação prática o Comercial deve tomar."
        );
      } else {
        setAiMode("live");
      }
    });

    document.getElementById("clearSimContextBtn").addEventListener("click", () => {
      pendingSimContext = null;
      renderSimContextBanner();
    });

    // Mode toggle & Live chat events
    document.getElementById("modeLiveBtn").addEventListener("click", () => setAiMode("live"));
    document.getElementById("modeReplayBtn").addEventListener("click", () => setAiMode("replay"));

    document.querySelectorAll("#promptChips .chip-btn").forEach((chip) => {
      chip.addEventListener("click", () => sendLiveMessage(chip.dataset.prompt));
    });

    const chatInput = document.getElementById("liveChatInput");
    chatInput.addEventListener("input", () => {
      document.getElementById("liveCharCount").textContent = `${chatInput.value.length}/400`;
    });

    document.getElementById("liveChatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      sendLiveMessage(chatInput.value);
    });

    document.getElementById("liveChatClearBtn").addEventListener("click", () => {
      liveHistory = [];
      document.getElementById("liveChatMessages").innerHTML =
        '<div class="chat-empty">Conversa limpa. Clique em uma sugestão acima ou envie uma nova pergunta.</div>';
    });

    renderPortfolio();
    runParityCheckInBrowser();
    updateSimulator(false);
    renderReplay();
    await detectLiveAi();
  }

  init().catch((err) => {
    document.querySelector("main").innerHTML = `<div class="card"><h2>Erro ao carregar dados</h2><p>${esc(err.message)}</p><p class="subtext">Rode <code>uv run python scripts/dev_server.py</code> para testar localmente com /api/chat.</p></div>`;
  });
})();