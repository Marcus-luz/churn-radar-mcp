(function () {
  "use strict";

  const { esc, renderMarkdown } = window.RadarMarkdown;
  const { renderWeeklySvg } = window.RadarCharts;

  let dashboardData = null;
  let replayData = null;
  let currentManagerId = "mgr_ana";
  let selectedProducerId = null;
  let currentSceneIdx = 0;
  let portfolioFilter = "all";
  let portfolioSearchTerm = "";

  // Estado da IA ao vivo, contexto do simulador e missões do roteiro
  let liveAiAvailable = false;
  let liveAiModel = "";
  let liveHistory = [];
  let pendingSimContext = null;
  let lastSimState = null;
  const completedMissions = new Set();

  const TAB_META = {
    painel: {
      title: "Carteira de Produtores",
      subtitle: "Priorização preventiva por risco e receita mensal exposta",
    },
    simulador: {
      title: "Simulador de Cenários",
      subtitle: "Teste regras de risco, atrito mobile, recorrência e falsos alarmes",
    },
    replay: {
      title: "Assistente IA",
      subtitle: "Análise conversacional com consulta direta aos sinais da carteira",
    },
    seguranca: {
      title: "Segurança e Acesso",
      subtitle: "Validação de isolamento de carteira e proteção anti-enumeração",
    },
    diagnostico: {
      title: "Governança e Piloto",
      subtitle: "Transparência do escopo, fontes verificadas e plano de validação",
    },
  };

  const TAB_ALIASES = {
    carteira: "painel",
    assistente: "replay",
    governanca: "diagnostico",
  };

  const LEVEL_LABELS = {
    alto: "Risco alto",
    medio: "Risco médio",
    alerta_tecnico_precoce: "Alerta técnico precoce",
    retencao_financeira: "Retenção financeira",
    falso_alarme_tecnico: "Falso alarme técnico",
    baixo_sazonalidade: "Baixo (sazonalidade)",
    sem_baseline: "Sem histórico",
    baixo: "Saudável",
  };

  const VECTOR_LABELS = {
    involuntario_tecnico: "Churn involuntário técnico",
    involuntario_recorrencia: "Churn involuntário de recorrência",
    comercial_voluntario: "Queda comercial",
    monitoramento: "Monitoramento",
  };

  const ERROR_LABELS = {
    assinatura_invalida: "Assinatura inválida",
    timeout_checkout_pix: "Timeout no checkout Pix",
    endpoint_analytics_offline: "Analytics auxiliar offline",
    erro_nao_catalogado: "Erro não catalogado",
    nenhum: "Sem falhas críticas",
    none: "Sem falhas críticas",
  };

  function getManagerById(id) {
    if (!dashboardData || !dashboardData.managers) {
      return { id, name: "Ana Silva", role: "Carteira A" };
    }
    return (
      dashboardData.managers.find((m) => m.id === id) || {
        id,
        name: "Gerente",
        role: "Carteira",
      }
    );
  }

  function getInitials(name) {
    return String(name || "YR")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || "")
      .join("")
      .toUpperCase();
  }

  function cleanRoleLabel(role) {
    const match = String(role || "").match(/\(([^)]+)\)/);
    return match ? match[1] : String(role || "Comercial");
  }

  function formatDatePtBr(isoDate) {
    const parts = String(isoDate || "").split("-");
    if (parts.length !== 3) return isoDate || "";
    const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const mIdx = parseInt(parts[1], 10) - 1;
    const month = months[mIdx] || parts[1];
    return `${parseInt(parts[2], 10)} ${month} ${parts[0]}`;
  }

  function formatBrl(val) {
    return Number(val || 0).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }

  function formatErrorLabel(code) {
    if (!code) return "Sem falhas";
    return ERROR_LABELS[code] || String(code).replace(/_/g, " ");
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

  // Roteiro guiado (sob demanda)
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
        completedMissions.size === 4 ? "4/4 ✓" : `${completedMissions.size}/4`;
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
    const title = btn.dataset.tipTitle || "Informação";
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

  // Sidebar mobile e menu de perfil
  const sidebarEl = document.getElementById("sidebar");
  const backdropEl = document.getElementById("sidebarBackdrop");
  const profileMenuEl = document.getElementById("profileMenu");
  const profileBtnEl = document.getElementById("profileSwitcherBtn");

  function closeSidebarMobile() {
    sidebarEl.classList.remove("open");
    backdropEl.classList.remove("open");
  }

  function closeProfileMenu() {
    profileMenuEl.classList.remove("open");
    profileBtnEl.setAttribute("aria-expanded", "false");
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
    if (!e.target.closest(".sidebar-profile")) {
      closeProfileMenu();
    }
  });
  window.addEventListener("scroll", closeTooltip, { passive: true });
  window.addEventListener("resize", closeTooltip);

  // Navegação por telas
  function activateTab(rawTabName) {
    const tabName = TAB_ALIASES[rawTabName] || rawTabName;
    const targetBtn = document.querySelector(`.nav-item[data-tab="${tabName}"]`);
    const targetPanel = document.getElementById("tab-" + tabName);
    if (!targetBtn || !targetPanel) return;

    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    targetBtn.classList.add("active");
    targetPanel.classList.add("active");

    const meta = TAB_META[tabName];
    if (meta) {
      document.getElementById("pageTitle").textContent = meta.title;
      document.getElementById("pageSubtitle").textContent = meta.subtitle;
    }

    closeTooltip();
    closeSidebarMobile();
  }

  document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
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

  // Seletor de conta na Sidebar
  function renderProfileSwitcher() {
    const current = getManagerById(currentManagerId);
    const scopeLabel = cleanRoleLabel(current.role);

    document.getElementById("profileAvatar").textContent = getInitials(current.name);
    document.getElementById("profileName").textContent = current.name;
    document.getElementById("profileRole").textContent = scopeLabel;
    document.getElementById("liveManagerLabel").textContent = `${current.name} (${scopeLabel})`;
    document.getElementById("securitySessionName").textContent = current.name;
    document.getElementById("securitySessionScope").textContent = scopeLabel;

    profileMenuEl.innerHTML =
      `<div class="profile-menu-title">Alternar carteira</div>` +
      dashboardData.managers
        .map((m) => {
          const isActive = m.id === currentManagerId;
          return `
            <button type="button" class="profile-option ${isActive ? "active" : ""}" data-mgr="${esc(m.id)}">
              <div class="profile-avatar" style="width:28px;height:28px;font-size:0.7rem;">${esc(getInitials(m.name))}</div>
              <div class="profile-info">
                <div class="profile-name" style="font-size:0.81rem;">${esc(m.name)}</div>
                <div class="profile-role">${esc(cleanRoleLabel(m.role))}</div>
              </div>
              ${isActive ? '<span class="profile-option-check">✓</span>' : ""}
            </button>
          `;
        })
        .join("");

    profileMenuEl.querySelectorAll(".profile-option").forEach((opt) => {
      opt.addEventListener("click", () => {
        const nextId = opt.dataset.mgr;
        closeProfileMenu();
        if (nextId && nextId !== currentManagerId) {
          currentManagerId = nextId;
          selectedProducerId = null;
          liveHistory = [];
          renderProfileSwitcher();
          renderPortfolio();
        }
      });
    });
  }

  // KPIs da Tela Carteira
  function renderKpis(producers) {
    const current = getManagerById(currentManagerId);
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

    const badgeEl = document.getElementById("navAlertCount");
    const totalAttention = highCount + earlyCount;
    if (badgeEl) {
      badgeEl.textContent = String(totalAttention);
      badgeEl.style.display = totalAttention > 0 ? "inline-block" : "none";
    }

    document.getElementById("kpiGrid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-head"><div class="kpi-label">Produtores ativos</div></div>
        <div class="kpi-value">${total}</div>
        <div class="kpi-sub">Sob gestão de ${esc(current.name)}</div>
      </div>
      <div class="kpi-card alert">
        <div class="kpi-head"><div class="kpi-label">Prioridade máxima</div></div>
        <div class="kpi-value">${highCount}</div>
        <div class="kpi-sub">Risco alto (score a partir de 70)</div>
      </div>
      <div class="kpi-card warn">
        <div class="kpi-head"><div class="kpi-label">Alertas preventivos</div></div>
        <div class="kpi-value">${earlyCount}</div>
        <div class="kpi-sub">Técnico precoce, médio ou recorrência</div>
      </div>
      <div class="kpi-card money">
        <div class="kpi-head">
          <div class="kpi-label">Receita em risco</div>
          <button type="button" class="tip-btn" data-tip-title="Receita mensal em risco" data-tip="Estimativa determinística (GMV mensal projetado multiplicado pelo score/100) somando apenas produtores com risco real. Falsos alarmes e contas saudáveis entram zerados.">?</button>
        </div>
        <div class="kpi-value">${esc(formatBrl(totalRiskBrl))}</div>
        <div class="kpi-sub">Exposição mensal ponderada</div>
      </div>
    `;
  }

  function matchesFilter(p) {
    if (portfolioFilter === "high" && p.risk_level !== "alto") return false;
    if (
      portfolioFilter === "preventive" &&
      !["alerta_tecnico_precoce", "retencao_financeira", "medio"].includes(p.risk_level)
    ) {
      return false;
    }
    if (
      portfolioFilter === "healthy" &&
      !["baixo", "falso_alarme_tecnico", "baixo_sazonalidade", "sem_baseline"].includes(p.risk_level)
    ) {
      return false;
    }
    if (portfolioSearchTerm) {
      const q = portfolioSearchTerm.toLowerCase();
      const hay = `${p.producer_name} ${p.category} ${p.main_signal}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderPortfolio() {
    const portfolio = dashboardData.portfolios[currentManagerId];
    const allProducers = portfolio.summary.producers;
    renderKpis(allProducers);

    const filtered = allProducers.filter(matchesFilter);
    const listEl = document.getElementById("portfolioList");

    if (!selectedProducerId || !portfolio.details[selectedProducerId]) {
      selectedProducerId = allProducers[0] ? allProducers[0].producer_id : null;
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="subtext" style="padding:20px 8px;text-align:center;">Nenhum produtor encontrado com os filtros atuais.</div>`;
    } else {
      listEl.innerHTML = filtered
        .map((p) => {
          const sel = p.producer_id === selectedProducerId ? "selected" : "";
          const riskBrl = Number(p.monthly_revenue_at_risk_brl || 0);
          const moneyLine =
            riskBrl > 0
              ? `<div class="prod-money">${esc(formatBrl(riskBrl))}/mês em risco · ${esc(VECTOR_LABELS[p.churn_vector] || p.churn_vector || "")}</div>`
              : "";
          return `
            <div class="producer-row ${sel}" data-pid="${esc(p.producer_id)}">
              <div class="prod-main">
                <div class="prod-title-row">
                  <span class="prod-title">${esc(p.producer_name)}</span>
                  <span class="prod-cat">${esc(p.category)}</span>
                </div>
                <div class="prod-reason">${esc(p.main_signal)}</div>
                ${moneyLine}
              </div>
              <div class="prod-right">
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
    }

    // Atualiza os botões da tela de Segurança e Acesso
    const otherProducers = dashboardData.directory.filter(
      (d) => d.owner_manager_id !== currentManagerId
    );
    const crossEl = document.getElementById("crossPortfolioButtons");
    crossEl.innerHTML = otherProducers
      .map(
        (d) =>
          `<button type="button" class="btn danger" data-try="${esc(d.producer_name)}">Testar acesso: ${esc(d.producer_name)}</button>`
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

    const current = getManagerById(currentManagerId);
    const portfolio = dashboardData.portfolios[currentManagerId];
    const found = portfolio.summary.producers.find(
      (p) =>
        p.producer_id.toLowerCase() === cleaned.toLowerCase() ||
        p.producer_name.toLowerCase() === cleaned.toLowerCase()
    );
    if (found) {
      selectedProducerId = found.producer_id;
      box.style.display = "none";
      activateTab("painel");
      renderPortfolio();
      return;
    }

    const err = dashboardData.metadata.unavailable_error;
    box.innerHTML = `
      <strong>Acesso negado na conta de ${esc(current.name)}</strong><br>
      ${esc(err.message)} (<code>${esc(err.error)}</code>)<br>
      <span style="font-size:0.78rem;color:#7F1D1D;">O sistema devolve exatamente a mesma resposta para contas de outros gerentes e nomes inexistentes.</span>
    `;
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
      `${sig.category} · ${sig.active_creators_count} creators ativos · Score ${sig.risk_score}/100`;
    document.getElementById("detailLevelBadge").innerHTML = badgeHtml(sig.risk_level);
    document.getElementById("detailVectorBadge").innerHTML = vectorHtml(sig.churn_vector);

    const salesText =
      s7.sales_variation_vs_baseline_pct === null
        ? "Sem histórico"
        : `${s7.sales_variation_vs_baseline_pct > 0 ? "+" : ""}${s7.sales_variation_vs_baseline_pct.toFixed(1)}%`;

    document.getElementById("detailMetrics").innerHTML = `
      <div class="metric-box">
        <div class="k">Falha de Webhook (7d)</div>
        <div class="v">${s7.webhook_failure_rate_pct.toFixed(1)}%</div>
        <div class="s">${s7.webhook_failed_events} de ${s7.webhook_total_events} · ${esc(formatErrorLabel(s7.top_webhook_error))}</div>
      </div>
      <div class="metric-box">
        <div class="k">Vendas vs. Média (21d)</div>
        <div class="v">${esc(salesText)}</div>
        <div class="s">${s7.recent_orders_count} pedidos pagos nos últimos 7 dias</div>
      </div>
      <div class="metric-box">
        <div class="k">Tickets Críticos</div>
        <div class="v">${s7.open_critical_tickets}</div>
        <div class="s">Total de chamados abertos: ${s7.open_tickets_total}</div>
      </div>
      <div class="metric-box">
        <div class="k">Receita em Risco (Mês)</div>
        <div class="v">${esc(formatBrl(sig.monthly_revenue_at_risk_brl))}</div>
        <div class="s">GMV mensal projetado: ${esc(formatBrl(sig.projected_monthly_gmv_brl))}</div>
      </div>
    `;

    document.getElementById("weeklySvgContainer").innerHTML = renderWeeklySvg(weeks);
    document.getElementById("weeklyTableContainer").innerHTML = `
      <table class="clean-table">
        <thead><tr><th>Período</th><th>Pedidos</th><th>Receita</th><th>Webhook</th><th>Tickets</th></tr></thead>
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

  // Simulador + Paridade (17/17)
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
      badge.textContent = `Paridade Python / JS: ${passed}/${cases.length} verificados`;
    } else {
      badge.className = "parity-badge fail";
      badge.textContent = `Divergência detectada: ${passed}/${cases.length}`;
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
      ? "Sem histórico"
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

    const whSub = res.subscores.webhook || 0;
    const salesSub = res.subscores.sales || 0;
    const tktSub = res.subscores.tickets || 0;
    const mobBonus = res.subscores.mobile_bonus || 0;

    document.getElementById("simScoreOut").textContent = `${res.risk_score}`;
    document.getElementById("simLevelOut").innerHTML = badgeHtml(res.risk_level);
    document.getElementById("simVectorOut").innerHTML = vectorHtml(res.churn_vector);
    document.getElementById("simReasonOut").textContent = res.rule_reason;

    document.getElementById("subWh").textContent = `${whSub}/100`;
    document.getElementById("subSales").textContent = `${salesSub}/100`;
    document.getElementById("subTkt").textContent = `${tktSub}/100`;
    document.getElementById("subMobile").textContent = `+${mobBonus} pts`;

    document.getElementById("barWh").style.width = `${Math.min(100, whSub)}%`;
    document.getElementById("barSales").style.width = `${Math.min(100, salesSub)}%`;
    document.getElementById("barTkt").style.width = `${Math.min(100, tktSub)}%`;
    document.getElementById("barMobile").style.width = `${Math.min(100, (mobBonus / 15) * 100)}%`;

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

  // Modo IA: Chat ao Vivo vs Sessões Auditadas
  function setAiMode(mode) {
    const livePane = document.getElementById("liveChatPane");
    const replayPane = document.getElementById("replayPane");
    const liveBtn = document.getElementById("modeLiveBtn");
    const replayBtn = document.getElementById("modeReplayBtn");
    if (mode === "live") {
      livePane.style.display = "flex";
      replayPane.style.display = "none";
      liveBtn.classList.add("active");
      replayBtn.classList.remove("active");
    } else {
      livePane.style.display = "none";
      replayPane.style.display = "flex";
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
    const lvl = LEVEL_LABELS[pendingSimContext.risk_level] || pendingSimContext.risk_level;
    const vec = VECTOR_LABELS[pendingSimContext.churn_vector] || pendingSimContext.churn_vector;
    summary.textContent = `Score ${pendingSimContext.risk_score} (${lvl}, ${vec}, mobile ${pendingSimContext.mobile_checkout_drop_pct}%, recorrência ${pendingSimContext.recurring_failure_rate_pct}%)`;
    banner.classList.add("active");
  }

  function appendChatNode(html) {
    const thread = document.getElementById("liveChatMessages");
    const empty = thread.querySelector(".chat-empty");
    if (empty) empty.remove();
    const wrap = document.createElement("div");
    wrap.style.display = "contents";
    wrap.innerHTML = html;
    thread.appendChild(wrap);
    thread.scrollTop = thread.scrollHeight;
  }

  async function sendLiveMessage(text) {
    const cleaned = String(text || "").trim();
    if (!cleaned) return;

    const current = getManagerById(currentManagerId);
    const inputEl = document.getElementById("liveChatInput");
    const sendBtn = document.getElementById("liveChatSendBtn");
    const fallbackEl = document.getElementById("liveFallbackNotice");
    fallbackEl.classList.remove("active");

    if (!liveAiAvailable) {
      fallbackEl.innerHTML =
        "<strong>Chat ao vivo indisponível neste ambiente:</strong> abrindo as <strong>Sessões Auditadas</strong> para inspecionar os casos gravados.";
      fallbackEl.classList.add("active");
      setAiMode("replay");
      return;
    }

    appendChatNode(`
      <div class="chat-msg-user">
        <div class="msg-author">${esc(current.name)}</div>
        <div>${esc(cleaned)}</div>
      </div>
    `);

    const loadingId = "loading-" + Date.now();
    appendChatNode(
      `<div id="${loadingId}" class="chat-msg-ai"><span style="color:var(--muted);font-size:0.85rem;">Consultando dados da carteira e preparando análise...</span></div>`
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
        fallbackEl.innerHTML = `<strong>Aviso do assistente:</strong> ${esc(data.message || "Serviço indisponível no momento.")}`;
        fallbackEl.classList.add("active");
        if (data.fallback_to_replay) {
          appendChatNode(
            `<div class="chat-msg-ai"><p>${esc(data.message)} Você pode consultar as <strong>Sessões Auditadas</strong> no seletor acima.</p></div>`
          );
        }
        return;
      }

      liveHistory.push({ role: "user", content: cleaned });
      liveHistory.push({ role: "assistant", content: data.answer });

      const tools = data.tool_calls || [];
      const xrayHtml = `
        <details class="xray">
          <summary>Inspecionar fontes e auditoria (${tools.length} consulta(s) · ${data.latency_ms} ms)</summary>
          <pre class="json-pre">${esc(JSON.stringify({ model: data.model, simulation_context_used: data.simulation_context_used, tool_calls: tools }, null, 2))}</pre>
        </details>
      `;

      appendChatNode(`
        <div class="chat-msg-ai">
          <div class="audit-pill">Baseado em ${tools.length} consulta(s) da carteira</div>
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
    } catch (_err) {
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.remove();
      fallbackEl.innerHTML =
        "<strong>Falha temporária de conexão:</strong> tente novamente ou consulte as Sessões Auditadas.";
      fallbackEl.classList.add("active");
    } finally {
      sendBtn.disabled = false;
    }
  }

  async function detectLiveAi() {
    const badge = document.getElementById("aiStatusBadge");
    const navDot = document.getElementById("navAiDot");
    const fallbackEl = document.getElementById("liveFallbackNotice");
    try {
      const res = await fetch("/api/chat", { method: "GET" });
      if (!res.ok) throw new Error("not ok");
      const info = await res.json();
      if (info && info.live_ai_enabled) {
        liveAiAvailable = true;
        liveAiModel = info.model || "";
        badge.className = "status-pill";
        badge.innerHTML = `<span class="status-dot"></span>IA ativa`;
        badge.title = `Modelo ativo: ${liveAiModel}`;
        if (navDot) navDot.classList.add("live");
        setAiMode("live");
        return;
      }
    } catch (_err) {
      // Ambiente estático sem /api/chat
    }

    liveAiAvailable = false;
    badge.className = "status-pill warn";
    badge.innerHTML = `<span class="status-dot"></span>Modo Replay`;
    fallbackEl.innerHTML =
      "<strong>Modo de visualização offline:</strong> o chat ao vivo não está ativo nesta instância. Explore as 5 cenas verificadas em <strong>Sessões Auditadas</strong>.";
    fallbackEl.classList.add("active");
    setAiMode("replay");
  }

  function renderReplay() {
    if (!replayData) return;
    const meta = replayData.metadata || {};
    const mgr = getManagerById(meta.session_manager_id);
    document.getElementById("replayMetaText").textContent =
      `Carteira: ${mgr.name} · Modelo: ${meta.llm_model} · Verificação numérica e de políticas aprovada no CI.`;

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
      ? `Auditoria aprovada (${gc.checked_count ?? 0} métricas conferidas nos dados)`
      : "Aviso de auditoria";

    const xrayPayload = {
      mcp_prompt_used: step.mcp_prompt_used,
      mcp_tool_calls: step.mcp_tool_calls,
      grounding_check: gc,
      policy_check: pc,
    };

    document.getElementById("sceneContainer").innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="chat-msg-user">
          <div class="msg-author">${esc(mgr.name)} · ${esc(step.badge)}</div>
          <div>${esc(step.user_message)}</div>
        </div>
        <div class="chat-msg-ai">
          <div class="audit-pill">${esc(auditText)}</div>
          <div>${renderMarkdown(step.assistant_response)}</div>
          <details class="xray" id="replayXray">
            <summary>Inspecionar chamadas técnicas e JSON auditado (${(step.mcp_tool_calls || []).length} consulta(s))</summary>
            <pre class="json-pre">${esc(JSON.stringify(xrayPayload, null, 2))}</pre>
          </details>
        </div>
      </div>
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

    document.getElementById("refDateLabel").textContent = formatDatePtBr(
      dashboardData.metadata.reference_date
    );

    // Menu mobile e perfil
    document.getElementById("mobileMenuBtn").addEventListener("click", () => {
      sidebarEl.classList.toggle("open");
      backdropEl.classList.toggle("open");
    });
    backdropEl.addEventListener("click", closeSidebarMobile);

    profileBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = profileMenuEl.classList.toggle("open");
      profileBtnEl.setAttribute("aria-expanded", String(isOpen));
    });

    // Roteiro sob demanda
    const tourDrawer = document.getElementById("tourDrawer");
    document.getElementById("tourToggleBtn").addEventListener("click", () => {
      tourDrawer.classList.toggle("open");
    });
    document.getElementById("tourCloseBtn").addEventListener("click", () => {
      tourDrawer.classList.remove("open");
    });
    document.querySelectorAll(".tour-step").forEach((stepBtn) => {
      stepBtn.addEventListener("click", () => {
        const target = stepBtn.dataset.goTab;
        if (target) {
          activateTab(target);
          history.replaceState(null, "", "#" + target);
          tourDrawer.classList.remove("open");
        }
      });
    });

    // Busca e filtros da Carteira
    document.getElementById("portfolioSearch").addEventListener("input", (e) => {
      portfolioSearchTerm = e.target.value.trim();
      renderPortfolio();
    });
    document.querySelectorAll(".filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        portfolioFilter = pill.dataset.filter;
        renderPortfolio();
      });
    });

    // Botão "Analisar na IA" direto do detalhe do produtor
    document.getElementById("askAiProducerBtn").addEventListener("click", () => {
      const portfolio = dashboardData.portfolios[currentManagerId];
      const detail = portfolio.details[selectedProducerId];
      if (!detail) return;
      const name = detail.signals.producer_name;
      activateTab("replay");
      history.replaceState(null, "", "#replay");
      if (liveAiAvailable) {
        setAiMode("live");
        sendLiveMessage(
          `Analise os sinais recentes e a evolução semanal de ${name} e indique a ação mais recomendada para o Comercial.`
        );
      } else {
        setAiMode("replay");
      }
    });

    // Validador de isolamento
    document.getElementById("customLookupBtn").addEventListener("click", () => {
      attemptLookup(document.getElementById("customLookupInput").value);
    });
    document.getElementById("customLookupInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") attemptLookup(e.target.value);
    });

    // Eventos do Simulador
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

    // Enviar cenário do Simulador para o Assistente IA
    document.getElementById("sendSimToAiBtn").addEventListener("click", () => {
      pendingSimContext = { ...lastSimState };
      renderSimContextBanner();
      markMissionDone("hitl");
      activateTab("replay");
      history.replaceState(null, "", "#replay");
      if (liveAiAvailable) {
        setAiMode("live");
        sendLiveMessage(
          "Analise o cenário atual sincronizado do simulador: explique a causa provável e qual ação prática o Comercial deve tomar."
        );
      } else {
        setAiMode("live");
      }
    });

    document.getElementById("clearSimContextBtn").addEventListener("click", () => {
      pendingSimContext = null;
      renderSimContextBanner();
    });

    // Alternância e envio no Assistente IA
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
        '<div class="chat-empty"><strong>Conversa limpa</strong>Escolha uma sugestão acima ou envie uma nova pergunta.</div>';
    });

    renderProfileSwitcher();
    renderPortfolio();
    runParityCheckInBrowser();
    updateSimulator(false);
    renderReplay();
    await detectLiveAi();
  }

  init().catch((err) => {
    document.querySelector(".content").innerHTML = `<div class="card"><h2>Erro ao carregar dados</h2><p class="subtext">${esc(err.message)}</p></div>`;
  });
})();