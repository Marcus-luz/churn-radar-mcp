(function () {
  "use strict";

  const { esc, renderMarkdown } = window.RadarMarkdown;
  const { renderWeeklySvg } = window.RadarCharts;

  let dashboardData = null;
  let replayData = null;
  let currentManagerId = "mgr_ana";
  let selectedProducerId = null;
  let currentSceneIdx = 0;

  const LEVEL_LABELS = {
    alto: "Risco alto",
    medio: "Risco médio",
    alerta_tecnico_precoce: "Alerta técnico precoce",
    falso_alarme_tecnico: "Falso alarme técnico",
    baixo_sazonalidade: "Baixo (sazonalidade)",
    sem_baseline: "Sem baseline",
    baixo: "Baixo / saudável",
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

  // Tabs + deep links (#painel, #simulador, #replay, #diagnostico)
  function activateTab(tabName) {
    const targetBtn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    const targetPanel = document.getElementById("tab-" + tabName);
    if (!targetBtn || !targetPanel) return;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    targetBtn.classList.add("active");
    targetPanel.classList.add("active");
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

  function renderPortfolio() {
    const portfolio = dashboardData.portfolios[currentManagerId];
    const producers = portfolio.summary.producers;
    const listEl = document.getElementById("portfolioList");

    if (!selectedProducerId || !portfolio.details[selectedProducerId]) {
      selectedProducerId = producers[0] ? producers[0].producer_id : null;
    }

    listEl.innerHTML = producers
      .map((p) => {
        const sel = p.producer_id === selectedProducerId ? "selected" : "";
        return `
          <div class="producer-row ${sel}" data-pid="${esc(p.producer_id)}">
            <div>
              <div class="prod-title">${esc(p.producer_name)} <span style="font-weight:400;font-size:0.8rem;color:var(--muted);">(${esc(p.category)})</span></div>
              <div class="prod-reason">${esc(p.main_signal)}</div>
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
          `<button class="btn-sm danger" data-try="${esc(d.producer_name)}">Tentar abrir: ${esc(d.producer_name)}</button>`
      )
      .join("");

    crossEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => attemptLookup(btn.dataset.try));
    });

    document.getElementById("refusalBox").style.display = "none";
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
        <div class="k">Creators & Sazonalidade</div>
        <div class="v">${sig.active_creators_count} creators</div>
        <div class="s">Flag sazonal simulada: ${s7.known_seasonal_pattern ? "sim" : "não"}</div>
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

  function runParityCheckInBrowser() {
    const badge = document.getElementById("parityBadge");
    const cases = dashboardData.parity_cases || [];
    let passed = 0;
    for (const c of cases) {
      const out = window.RadarScoring.evaluateRisk(c, dashboardData.scoring_config);
      if (out.risk_score === c.expected_risk_score && out.risk_level === c.expected_risk_level) {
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

  function updateSimulator() {
    const whRate = parseFloat(document.getElementById("simWebhookRate").value);
    const errType = document.getElementById("simErrorType").value;
    const noBaseline = document.getElementById("simNoBaseline").checked;
    const salesSlider = document.getElementById("simSalesVar");
    salesSlider.disabled = noBaseline;
    const salesVar = noBaseline ? null : parseFloat(salesSlider.value);
    const tickets = parseInt(document.getElementById("simTickets").value, 10);
    const seasonal = document.getElementById("simSeasonal").checked;

    document.getElementById("simWebhookRateVal").textContent = `${whRate.toFixed(1)}%`;
    document.getElementById("simSalesVarVal").textContent = noBaseline
      ? "Sem baseline"
      : `${salesVar > 0 ? "+" : ""}${salesVar.toFixed(1)}%`;
    document.getElementById("simTicketsVal").textContent = String(tickets);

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
      },
      dashboardData.scoring_config
    );

    document.getElementById("simScoreOut").textContent = `${res.risk_score}`;
    document.getElementById("simLevelOut").innerHTML = badgeHtml(res.risk_level);
    document.getElementById("simReasonOut").textContent = res.rule_reason;
    document.getElementById("subWh").textContent = `${res.subscores.webhook}/100`;
    document.getElementById("subSales").textContent = `${res.subscores.sales}/100`;
    document.getElementById("subTkt").textContent = `${res.subscores.tickets}/100`;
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
    document.getElementById("simSeasonal").checked = Boolean(c.seasonal_pattern);
    updateSimulator();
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
          `<button class="scene-btn ${idx === currentSceneIdx ? "active" : ""}" data-sidx="${idx}">${esc(s.title)}</button>`
      )
      .join("");

    btnWrap.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        currentSceneIdx = parseInt(b.dataset.sidx, 10);
        renderReplay();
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
      <details class="xray">
        <summary>Raio-X MCP — Inspecionar chamadas de Tools, Prompt e JSON auditado (${(step.mcp_tool_calls || []).length} chamada(s))</summary>
        <pre class="json-pre">${esc(JSON.stringify(xrayPayload, null, 2))}</pre>
      </details>
    `;
  }

  async function init() {
    const [dashRes, repRes] = await Promise.all([
      fetch("./data/dashboard_data.json"),
      fetch("./data/replay_data.json"),
    ]);
    dashboardData = await dashRes.json();
    replayData = await repRes.json();

    document.getElementById("refDateLabel").textContent = dashboardData.metadata.reference_date;

    const mgrSelect = document.getElementById("managerSelect");
    mgrSelect.innerHTML = dashboardData.managers
      .map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.id)}) — ${esc(m.role)}</option>`)
      .join("");
    mgrSelect.value = currentManagerId;
    mgrSelect.addEventListener("change", () => {
      currentManagerId = mgrSelect.value;
      selectedProducerId = null;
      renderPortfolio();
    });

    document.getElementById("customLookupBtn").addEventListener("click", () => {
      attemptLookup(document.getElementById("customLookupInput").value);
    });
    document.getElementById("customLookupInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") attemptLookup(e.target.value);
    });

    [
      "simWebhookRate",
      "simErrorType",
      "simSalesVar",
      "simNoBaseline",
      "simTickets",
      "simSeasonal",
    ].forEach((id) => {
      document.getElementById(id).addEventListener("input", updateSimulator);
      document.getElementById(id).addEventListener("change", updateSimulator);
    });
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
    });

    renderPortfolio();
    runParityCheckInBrowser();
    updateSimulator();
    renderReplay();
  }

  init().catch((err) => {
    document.querySelector("main").innerHTML = `<div class="card"><h2>Erro ao carregar dados</h2><p>${esc(err.message)}</p><p class="subtext">Abra via servidor HTTP local (<code>uv run python -m http.server 8000 --bind 127.0.0.1 --directory web</code>) ou pela Vercel.</p></div>`;
  });
})();