(function () {
  "use strict";

  const { esc, renderMarkdown } = window.RadarMarkdown;
  const { renderWeeklySvg, renderRiskMatrixSvg, renderVectorBreakdownSvg } = window.RadarCharts;

  let dashboardData = null;
  let replayData = null;
  let currentManagerId = "mgr_ana";
  let selectedProducerId = null;
  let currentSceneIdx = 0;
  let portfolioFilter = "all";
  let portfolioSearchTerm = "";

  // Estado da IA ao vivo, especialistas, simulador, anexos e memória
  let liveAiAvailable = false;
  let liveAiModel = "";
  let liveHistory = [];
  let selectedSpecialist = "auto";
  let pendingSimContext = null;
  let pendingAttachment = null;
  let lastSimState = null;
  let lastAiAnalysisByProducer = {};
  const completedMissions = new Set();

  const MAX_ATTACHMENT_CHARS = 4500;
  const ALLOWED_EXTS = [".csv", ".json", ".txt", ".md", ".log"];
  const MEMORY_STORAGE_KEY = "youshop_radar_memory_v1";

  const TAB_META = {
    painel: {
      title: "Carteira de Produtores",
      subtitle: "Priorização preventiva por risco e receita mensal exposta",
    },
    simulador: {
      title: "Simulador de Cenários",
      subtitle: "Teste regras de risco, atrito mobile, recorrência e recuperação financeira",
    },
    replay: {
      title: "Assistente IA",
      subtitle: "Especialistas coordenados, widgets interativos e Escudo LGPD",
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

  const REDACTION_LABELS = {
    email: "e-mail(s)",
    cpf: "CPF(s)",
    cnpj: "CNPJ(s)",
    documento: "documento(s)",
    telefone: "telefone(s)",
    cartao: "cartão(ões)",
    token: "token(s)/segredo(s)",
  };

  const SAMPLE_LOG_FILENAME = "webhook_erros_aurora.csv";
  const SAMPLE_LOG_CONTENT = [
    "timestamp,produtor,endpoint,http_status,erro,contato_tecnico,documento,telefone,chave_webhook",
    "2026-11-16T09:14:22Z,Aurora Cosméticos,/webhooks/orders,401,assinatura_invalida,ti@auroracosmeticos.com.br,12.345.678/0001-99,(11) 98765-4321,whsec_9a8b7c6d5e4f3a2b1c",
    "2026-11-17T14:02:10Z,Aurora Cosméticos,/webhooks/orders,401,assinatura_invalida,financeiro@auroracosmeticos.com.br,123.456.789-00,(11) 98765-4321,whsec_9a8b7c6d5e4f3a2b1c",
    "2026-11-18T19:41:05Z,Aurora Cosméticos,/webhooks/checkout-pix,504,timeout_checkout_pix,ti@auroracosmeticos.com.br,12.345.678/0001-99,+55 11 98765-4321,whsec_9a8b7c6d5e4f3a2b1c",
    "2026-11-19T10:15:44Z,Aurora Cosméticos,/webhooks/orders,401,assinatura_invalida,suporte@auroracosmeticos.com.br,123.456.789-00,98765-4321,whsec_9a8b7c6d5e4f3a2b1c",
  ].join("\n");

  // Toast rápido
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // Escudo LGPD no navegador (espelho do api/chat.py)
  function scrubPiiInBrowser(text) {
    const rules = [
      ["token", /(?:gsk_|sk_live_|sk_test_|whsec_|ghp_|Bearer\s+)[A-Za-z0-9_\-.]{10,}/g, "[TOKEN_OCULTADO]"],
      ["email", /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL_OCULTADO]"],
      ["cnpj", /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "[CNPJ_OCULTADO]"],
      ["cpf", /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "[CPF_OCULTADO]"],
      ["documento", /\b(cpf|cnpj)(\s*[:=]\s*)\d{11,14}\b/gi, "$1$2[DOCUMENTO_OCULTADO]"],
      ["cartao", /\b(?:\d{4}[-\s]){3}\d{3,4}\b/g, "[CARTAO_OCULTADO]"],
      ["telefone", /(?:\+?55\s*)?(?:\(\d{2}\)\s*|\b\d{2}\s+)(?:9\d{4}|\d{4})-?\d{4}\b|\b9\d{4}-\d{4}\b/g, "[TELEFONE_OCULTADO]"],
    ];

    let cleaned = String(text || "");
    const counts = {};
    for (const [label, regex, replacement] of rules) {
      const matches = cleaned.match(regex);
      if (matches && matches.length > 0) {
        counts[label] = (counts[label] || 0) + matches.length;
        cleaned = cleaned.replace(regex, replacement);
      }
    }
    return { cleaned, counts };
  }

  // Memória de tratativas (localStorage isolada por gerente)
  function loadAllMemory() {
    try {
      const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_err) {
      return {};
    }
  }

  function saveAllMemory(store) {
    try {
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(store));
    } catch (_err) {
      // Navegação privada sem storage
    }
  }

  function getManagerNotes(managerId) {
    const store = loadAllMemory();
    return Array.isArray(store[managerId]) ? store[managerId] : [];
  }

  function addAccountNote(producerId, producerName, rawNote) {
    const cleaned = String(rawNote || "").trim().slice(0, 220);
    if (!cleaned) return false;
    const { cleaned: safeNote } = scrubPiiInBrowser(cleaned);
    const store = loadAllMemory();
    const list = Array.isArray(store[currentManagerId]) ? store[currentManagerId] : [];
    const nowLabel = new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    list.push({
      id: "note-" + Date.now(),
      producer_id: producerId || "",
      producer_name: producerName || "Carteira",
      date: nowLabel,
      note: safeNote,
    });
    store[currentManagerId] = list.slice(-20);
    saveAllMemory(store);
    renderMemoryBox();
    return true;
  }

  function clearProducerNotes(producerId) {
    const store = loadAllMemory();
    const list = Array.isArray(store[currentManagerId]) ? store[currentManagerId] : [];
    store[currentManagerId] = list.filter((n) => n.producer_id !== producerId);
    saveAllMemory(store);
    renderMemoryBox();
  }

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

  function specialistBadgeHtml(specId, label, routing) {
    const safeId = ["radar", "payments", "outreach"].includes(specId) ? specId : "radar";
    const suffix = routing === "auto" ? " (auto)" : "";
    return `<span class="spec-badge spec-${safeId}">${esc(label || `#${safeId}`)}${esc(suffix)}</span>`;
  }

  // Roteiro guiado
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
    if (!tipPopover) return;
    tipPopover.classList.remove("open");
    activeTipBtn = null;
  }

  function openTooltip(btn) {
    if (!tipPopover) return;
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

  function renderAnalytics(allProducers) {
    const matrixEl = document.getElementById("riskMatrixContainer");
    const donutEl = document.getElementById("vectorDonutContainer");
    if (matrixEl) {
      matrixEl.innerHTML = renderRiskMatrixSvg(allProducers, selectedProducerId);
      matrixEl.querySelectorAll(".matrix-point[data-pid]").forEach((node) => {
        const selectFromChart = () => {
          selectedProducerId = node.dataset.pid;
          renderPortfolio();
          renderDetail();
        };
        node.addEventListener("click", selectFromChart);
        node.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectFromChart();
          }
        });
      });
    }
    if (donutEl) {
      donutEl.innerHTML = renderVectorBreakdownSvg(allProducers);
    }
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

    renderAnalytics(allProducers);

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

  function renderMemoryBox() {
    const listEl = document.getElementById("memoryList");
    const clearBtn = document.getElementById("memoryClearBtn");
    if (!listEl || !selectedProducerId) return;

    const notes = getManagerNotes(currentManagerId).filter(
      (n) => n.producer_id === selectedProducerId
    );

    if (clearBtn) {
      clearBtn.style.display = notes.length > 0 ? "inline-flex" : "none";
    }

    if (notes.length === 0) {
      listEl.innerHTML =
        '<div class="memory-empty">Nenhuma tratativa registrada para esta conta. As notas salvas aqui dão continuidade às análises do Assistente IA.</div>';
      return;
    }

    listEl.innerHTML = notes
      .slice()
      .reverse()
      .map(
        (n) => `
          <div class="memory-item">
            <div class="memory-item-meta">
              <span>${esc(n.producer_name)}</span>
              <span>${esc(n.date)}</span>
            </div>
            <div>${esc(n.note)}</div>
          </div>
        `
      )
      .join("");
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
    renderMemoryBox();
  }

  // Exportação de Dossiê Executivo (PDF nativo via @media print, sem pop-up)
  function exportProducerDossier() {
    if (!dashboardData || !selectedProducerId) {
      showToast("Selecione um produtor antes de exportar o dossiê.");
      return;
    }

    const portfolio = dashboardData.portfolios[currentManagerId];
    const detail = portfolio && portfolio.details[selectedProducerId];
    if (!detail) {
      showToast("Não foi possível carregar os dados deste produtor.");
      return;
    }

    const current = getManagerById(currentManagerId);
    const sig = detail.signals;
    const s7 = sig.signals_last_7d;
    const weeks = detail.history.weekly_evolution;
    const notes = getManagerNotes(currentManagerId).filter(
      (n) => n.producer_id === selectedProducerId
    );
    const aiMemo = lastAiAnalysisByProducer[selectedProducerId] || "";
    const salesText =
      s7.sales_variation_vs_baseline_pct === null
        ? "Sem histórico"
        : `${s7.sales_variation_vs_baseline_pct > 0 ? "+" : ""}${s7.sales_variation_vs_baseline_pct.toFixed(1)}%`;

    // IDs únicos de gradiente para o SVG imprimir colorido mesmo com o painel principal oculto
    const svgChart = renderWeeklySvg(weeks)
      .replace(/barNormalGrad/g, "dossierBarNormalGrad")
      .replace(/barAlertGrad/g, "dossierBarAlertGrad");

    const rowsHtml = weeks
      .map(
        (wk) =>
          `<tr><td>${esc(wk.week_range)}</td><td>${wk.orders_count}</td><td>${esc(formatBrl(wk.revenue_brl))}</td><td>${wk.webhook_failure_rate_pct.toFixed(1)}%</td><td>${wk.tickets_opened}</td></tr>`
      )
      .join("");

    const notesHtml = notes.length
      ? `<ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;">${notes
          .map((n) => `<li><strong>${esc(n.date)}:</strong> ${esc(n.note)}</li>`)
          .join("")}</ul>`
      : "<p class='dossier-muted'>Nenhuma tratativa registrada nesta sessão.</p>";

    const aiSection = aiMemo
      ? `<section class="dossier-box"><h2>Última análise do Assistente IA</h2><div style="font-size:12.5px;">${renderMarkdown(aiMemo)}</div></section>`
      : "";

    let printArea = document.getElementById("dossierPrintArea");
    if (!printArea) {
      printArea = document.createElement("div");
      printArea.id = "dossierPrintArea";
      printArea.className = "dossier-print-only";
      document.body.appendChild(printArea);
    }

    printArea.innerHTML = `
      <div class="dossier-head">
        <div>
          <div class="dossier-brand">YouShop Radar · Dossiê Preventivo de Conta</div>
          <h1>${esc(sig.producer_name)}</h1>
          <p class="dossier-muted">${esc(sig.category)} · ${sig.active_creators_count} creators ativos · Gerente: ${esc(current.name)} · Ref.: ${esc(formatDatePtBr(dashboardData.metadata.reference_date))}</p>
        </div>
        <div style="text-align:right;">
          <div class="dossier-score">${sig.risk_score}/100</div>
          <div class="dossier-muted">${esc(LEVEL_LABELS[sig.risk_level] || sig.risk_level)}</div>
          <div class="dossier-muted">${esc(VECTOR_LABELS[sig.churn_vector] || sig.churn_vector || "")}</div>
        </div>
      </div>

      <div class="dossier-kpis">
        <div class="dossier-kpi"><span>Falha Webhook (7d)</span><strong>${s7.webhook_failure_rate_pct.toFixed(1)}%</strong><p class="dossier-muted">${esc(formatErrorLabel(s7.top_webhook_error))}</p></div>
        <div class="dossier-kpi"><span>Vendas vs. Média</span><strong>${esc(salesText)}</strong><p class="dossier-muted">${s7.recent_orders_count} pedidos (7d)</p></div>
        <div class="dossier-kpi"><span>Tickets Críticos</span><strong>${s7.open_critical_tickets}</strong><p class="dossier-muted">${s7.open_tickets_total} abertos no total</p></div>
        <div class="dossier-kpi"><span>Receita em Risco</span><strong>${esc(formatBrl(sig.monthly_revenue_at_risk_brl))}</strong><p class="dossier-muted">GMV: ${esc(formatBrl(sig.projected_monthly_gmv_brl))}</p></div>
      </div>

      <section class="dossier-box">
        <h2>Evolução semanal (últimas 4 semanas)</h2>
        ${svgChart}
        <table>
          <thead><tr><th>Período</th><th>Pedidos</th><th>Receita</th><th>Webhook</th><th>Tickets</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </section>

      ${aiSection}

      <section class="dossier-box">
        <h2>Memória de tratativas registradas</h2>
        ${notesHtml}
      </section>

      <div class="dossier-foot">
        Relatório gerado pelo YouShop Radar (modo somente leitura · dados sintéticos de demonstração · revisão humana obrigatória antes de qualquer envio externo).
      </div>
    `;

    const originalTitle = document.title;
    const safeFileTitle = String(sig.producer_name || "Produtor")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_");

    document.title = `Dossie_${safeFileTitle}`;
    document.body.classList.add("printing-dossier");

    const cleanup = () => {
      document.title = originalTitle;
      document.body.classList.remove("printing-dossier");
    };
    window.addEventListener("afterprint", cleanup, { once: true });

    markMissionDone("hitl");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  }

  // Simulador + Paridade (17/17) + Projeção Financeira R_risco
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
    const monthlyGmv = parseFloat(document.getElementById("simMonthlyGmv").value);
    const recoveryRate = parseFloat(document.getElementById("simRecoveryRate").value);

    document.getElementById("simWebhookRateVal").textContent = `${whRate.toFixed(1)}%`;
    document.getElementById("simSalesVarVal").textContent = noBaseline
      ? "Sem histórico"
      : `${salesVar > 0 ? "+" : ""}${salesVar.toFixed(1)}%`;
    document.getElementById("simTicketsVal").textContent = String(tickets);
    document.getElementById("simMobileDropVal").textContent = `${mobileDrop.toFixed(1)}%`;
    document.getElementById("simRecurringFailVal").textContent = `${recurringFail.toFixed(1)}%`;
    document.getElementById("simMonthlyGmvVal").textContent = formatBrl(monthlyGmv).replace(",00", "");
    document.getElementById("simRecoveryRateVal").textContent = `${recoveryRate.toFixed(0)}%`;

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

    const nonRiskLevels = ["falso_alarme_tecnico", "baixo", "baixo_sazonalidade", "sem_baseline"];
    const exposureFactor = nonRiskLevels.includes(res.risk_level) ? 0 : res.risk_score / 100;
    const grossRiskBrl = monthlyGmv * exposureFactor;
    const recoverableBrl = grossRiskBrl * (recoveryRate / 100);
    const netRiskBrl = grossRiskBrl - recoverableBrl;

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
      monthly_gmv_brl: monthlyGmv,
      recovery_rate_pct: recoveryRate,
      recoverable_brl: Math.round(recoverableBrl * 100) / 100,
      net_risk_brl: Math.round(netRiskBrl * 100) / 100,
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

    document.getElementById("simGrossRiskOut").textContent = formatBrl(grossRiskBrl);
    document.getElementById("simRecoverableOut").textContent = formatBrl(recoverableBrl);
    document.getElementById("simNetRiskOut").textContent = formatBrl(netRiskBrl);
    document.getElementById("simRecoveryFormula").textContent =
      exposureFactor === 0
        ? "Sem exposição financeira ativa neste cenário (classificação de baixo risco ou falso alarme)."
        : `Fator de risco ${(exposureFactor * 100).toFixed(0)}% sobre ${formatBrl(monthlyGmv)} com ${recoveryRate.toFixed(0)}% de recuperação projetada.`;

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

  // Anexos + Escudo LGPD
  function renderAttachmentBanner() {
    const banner = document.getElementById("attachmentBanner");
    const metaEl = document.getElementById("attachmentMeta");
    const badgesEl = document.getElementById("attachmentBadges");
    const previewEl = document.getElementById("attachmentPreviewContent");

    if (!pendingAttachment) {
      banner.classList.remove("active");
      return;
    }

    const totalMasked = Object.values(pendingAttachment.redactions || {}).reduce(
      (acc, n) => acc + n,
      0
    );
    const truncNote = pendingAttachment.truncated ? " · leitura truncada em 4.500 caracteres" : "";
    metaEl.innerHTML = `<strong>${esc(pendingAttachment.filename)}</strong> · ${totalMasked} dado(s) sensível(is) mascarado(s) antes do envio${esc(truncNote)}`;

    const entries = Object.entries(pendingAttachment.redactions || {});
    badgesEl.innerHTML =
      entries.length > 0
        ? entries
            .map(
              ([key, qty]) =>
                `<span class="redaction-chip">${qty} ${esc(REDACTION_LABELS[key] || key)} ocultado(s)</span>`
            )
            .join("")
        : `<span class="redaction-chip">Nenhum dado pessoal detectado no arquivo</span>`;

    previewEl.textContent = pendingAttachment.sanitizedContent;
    banner.classList.add("active");
  }

  function attachTextDocument(filename, rawText) {
    const fallbackEl = document.getElementById("liveFallbackNotice");
    fallbackEl.classList.remove("active");

    const lower = String(filename || "").toLowerCase();
    const validExt = ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
    if (!validExt) {
      fallbackEl.innerHTML = `<strong>Formato não suportado:</strong> anexe arquivos ${ALLOWED_EXTS.join(", ")}.`;
      fallbackEl.classList.add("active");
      return;
    }

    const trimmed = String(rawText || "").trim();
    if (!trimmed) {
      fallbackEl.innerHTML = "<strong>Arquivo vazio:</strong> selecione um arquivo com conteúdo textual.";
      fallbackEl.classList.add("active");
      return;
    }

    const truncated = trimmed.length > MAX_ATTACHMENT_CHARS;
    const sliced = trimmed.slice(0, MAX_ATTACHMENT_CHARS);
    const { cleaned, counts } = scrubPiiInBrowser(sliced);

    pendingAttachment = {
      filename: String(filename).slice(0, 80),
      sanitizedContent: cleaned,
      redactions: counts,
      truncated,
    };
    renderAttachmentBanner();
  }

  // Widgets MCP Apps embutidos na resposta do chat (Etapa 3)
  function renderMcpWidgetHtml(widget) {
    if (!widget || !widget.type) return "";

    if (widget.type === "producer_card") {
      const sig = widget.signals || {};
      const s7 = sig.signals_last_7d || {};
      const pid = widget.producer_id || sig.producer_id || "";
      const pname = widget.producer_name || sig.producer_name || "Produtor";
      const weeks = widget.weekly_evolution;
      const chartHtml =
        weeks && weeks.length
          ? `<div class="svg-wrap" style="margin-top:8px;">${renderWeeklySvg(weeks)}</div>`
          : "";

      const kpisHtml =
        sig.risk_score !== undefined
          ? `
            <div class="mcp-widget-kpis">
              <div class="mcp-kpi"><span>Score de Risco</span><strong>${sig.risk_score}/100</strong></div>
              <div class="mcp-kpi"><span>Webhook (7d)</span><strong>${Number(s7.webhook_failure_rate_pct || 0).toFixed(1)}%</strong></div>
              <div class="mcp-kpi"><span>Receita em Risco</span><strong>${esc(formatBrl(sig.monthly_revenue_at_risk_brl))}</strong></div>
            </div>
          `
          : "";

      return `
        <div class="mcp-widget">
          <div class="mcp-widget-head">
            <div class="mcp-widget-title">
              <span class="mcp-app-tag">MCP App</span>
              <span>${esc(pname)}</span>
            </div>
            ${sig.risk_level ? badgeHtml(sig.risk_level) : ""}
          </div>
          ${kpisHtml}
          ${chartHtml}
          ${
            pid
              ? `
                <div class="mcp-widget-actions">
                  <button type="button" class="btn sm" data-open-producer="${esc(pid)}">Abrir no Painel</button>
                  <button type="button" class="btn sm" data-draft-producer="${esc(pname)}">Gerar rascunho WhatsApp</button>
                </div>
              `
              : ""
          }
        </div>
      `;
    }

    if (widget.type === "portfolio_overview") {
      const producers = widget.producers || [];
      const rows = producers
        .map(
          (p) => `
            <div class="mcp-mini-row">
              <div><strong>${esc(p.producer_name)}</strong> · ${esc(VECTOR_LABELS[p.churn_vector] || p.churn_vector || "")}</div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${badgeHtml(p.risk_level)}
                <strong>${p.risk_score}</strong>
                <button type="button" class="btn sm" data-open-producer="${esc(p.producer_id)}">Abrir</button>
              </div>
            </div>
          `
        )
        .join("");

      const donutHtml = producers.length
        ? `<div class="svg-wrap" style="margin-bottom:10px;">${renderVectorBreakdownSvg(producers)}</div>`
        : "";

      return `
        <div class="mcp-widget">
          <div class="mcp-widget-head">
            <div class="mcp-widget-title">
              <span class="mcp-app-tag">MCP App</span>
              <span>Resumo interativo da carteira (${widget.flagged_count || producers.length} priorizado(s))</span>
            </div>
            <strong>${esc(formatBrl(widget.flagged_monthly_revenue_at_risk_brl))}/mês</strong>
          </div>
          ${donutHtml}
          <div class="mcp-mini-list">${rows}</div>
        </div>
      `;
    }

    if (widget.type === "simulation_recovery" && widget.simulation) {
      const sim = widget.simulation;
      return `
        <div class="mcp-widget">
          <div class="mcp-widget-head">
            <div class="mcp-widget-title">
              <span class="mcp-app-tag">MCP App</span>
              <span>Projeção financeira sincronizada do Simulador</span>
            </div>
            ${sim.risk_level ? badgeHtml(sim.risk_level) : ""}
          </div>
          <div class="mcp-widget-kpis">
            <div class="mcp-kpi"><span>Score Simulado</span><strong>${sim.risk_score ?? "--"}/100</strong></div>
            <div class="mcp-kpi"><span>Recuperável/Mês</span><strong style="color:var(--green);">${esc(formatBrl(sim.recoverable_brl))}</strong></div>
            <div class="mcp-kpi"><span>Risco Líquido</span><strong style="color:var(--red);">${esc(formatBrl(sim.net_risk_brl))}</strong></div>
          </div>
        </div>
      `;
    }

    return "";
  }

  function deriveWidgetFromReplayCalls(toolCalls) {
    if (!Array.isArray(toolCalls) || !toolCalls.length) return null;
    let signals = null;
    let history = null;
    let portfolio = null;

    for (const tc of toolCalls) {
      const name = tc.tool || tc.name;
      const res = tc.result || tc.output;
      if (!res || typeof res !== "object" || res.error) continue;
      if (name === "get_producer_signals") signals = res;
      if (name === "get_signal_history") history = res;
      if (name === "list_at_risk_producers") portfolio = res;
    }

    if (signals || history) {
      return {
        type: "producer_card",
        producer_id: (signals || history).producer_id,
        producer_name: (signals || history).producer_name,
        signals,
        weekly_evolution: history ? history.weekly_evolution : null,
      };
    }
    if (portfolio) {
      return {
        type: "portfolio_overview",
        flagged_count: portfolio.flagged_count,
        flagged_monthly_revenue_at_risk_brl: portfolio.flagged_monthly_revenue_at_risk_brl || 0,
        producers: (portfolio.producers || []).slice(0, 5),
      };
    }
    return null;
  }

  function wireWidgetAndMessageActions(container, answerText, widget) {
    container.querySelectorAll("[data-open-producer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.openProducer;
        const portfolio = dashboardData.portfolios[currentManagerId];
        if (pid && portfolio.details[pid]) {
          selectedProducerId = pid;
          activateTab("painel");
          history.replaceState(null, "", "#painel");
          renderPortfolio();
          renderDetail();
        }
      });
    });

    container.querySelectorAll("[data-draft-producer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pname = btn.dataset.draftProducer;
        setSpecialist("outreach");
        sendLiveMessage(
          `Gere um rascunho consultivo de WhatsApp para ${pname} sem jargões técnicos e sem enviar.`
        );
      });
    });

    const copyBtn = container.querySelector("[data-copy-answer]");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(answerText);
          showToast("Resposta copiada para a área de transferência.");
        } catch (_err) {
          showToast("Não foi possível copiar automaticamente.");
        }
      });
    }

    const saveNoteBtn = container.querySelector("[data-save-memory]");
    if (saveNoteBtn) {
      saveNoteBtn.addEventListener("click", () => {
        const pid = (widget && widget.producer_id) || selectedProducerId;
        const portfolio = dashboardData.portfolios[currentManagerId];
        const detail = portfolio.details[pid];
        const pname =
          (widget && widget.producer_name) ||
          (detail && detail.signals.producer_name) ||
          "Carteira";
        const snippet = String(answerText || "")
          .replace(/[#*_`>\n]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 175);
        if (addAccountNote(pid, pname, `IA: ${snippet}...`)) {
          markMissionDone("hitl");
          showToast(`Tratativa salva na memória de ${pname}.`);
        }
      });
    }
  }

  // Especialistas
  function setSpecialist(specId) {
    selectedSpecialist = specId;
    document.querySelectorAll("#specialistBar .specialist-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.spec === specId);
    });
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
    const recText =
      pendingSimContext.recoverable_brl > 0
        ? `, recuperável ${formatBrl(pendingSimContext.recoverable_brl)}/mês`
        : "";
    summary.textContent = `Score ${pendingSimContext.risk_score} (${lvl}, ${vec}${recText})`;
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
    return wrap;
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
        "<strong>Chat ao vivo indisponível neste ambiente:</strong> abrindo as <strong>Sessões Auditadas</strong> com widgets MCP Apps para você inspecionar os 5 cenários gravados.";
      fallbackEl.classList.add("active");
      setAiMode("replay");
      return;
    }

    const activeAttachment = pendingAttachment ? { ...pendingAttachment } : null;
    const attachTagHtml = activeAttachment
      ? `<div class="msg-attach-tag">Anexo protegido: ${esc(activeAttachment.filename)}</div>`
      : "";

    appendChatNode(`
      <div class="chat-msg-user">
        <div class="msg-author">${esc(current.name)}</div>
        <div>${esc(cleaned)}</div>
        ${attachTagHtml}
      </div>
    `);

    const loadingId = "loading-" + Date.now();
    appendChatNode(
      `<div id="${loadingId}" class="chat-msg-ai"><span style="color:var(--muted);font-size:0.85rem;">Acionando especialista e consultando ferramentas da carteira...</span></div>`
    );

    inputEl.value = "";
    document.getElementById("liveCharCount").textContent = "0/400";
    sendBtn.disabled = true;

    const recentNotes = getManagerNotes(currentManagerId).slice(-5);

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manager_id: currentManagerId,
          specialist: selectedSpecialist,
          message: cleaned,
          history: liveHistory.slice(-6),
          simulation_context: pendingSimContext,
          account_memory: recentNotes,
          attachment: activeAttachment
            ? {
                filename: activeAttachment.filename,
                content: activeAttachment.sanitizedContent,
              }
            : null,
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

      if (data.ui_widget && data.ui_widget.producer_id) {
        lastAiAnalysisByProducer[data.ui_widget.producer_id] = data.answer;
      } else if (selectedProducerId) {
        lastAiAnalysisByProducer[selectedProducerId] = data.answer;
      }

      const tools = data.tool_calls || [];
      const specBadge = specialistBadgeHtml(
        data.specialist,
        data.specialist_label || data.specialist_tag,
        data.specialist_routing
      );
      const shieldPill = data.attachment_used
        ? `<span class="audit-pill shield">Anexo higienizado (${esc(data.attachment_filename || "arquivo")})</span>`
        : "";
      const memPill =
        data.account_memory_used > 0
          ? `<span class="audit-pill shield">Memória: ${data.account_memory_used} nota(s)</span>`
          : "";
      const widgetHtml = renderMcpWidgetHtml(data.ui_widget);

      const xrayHtml = `
        <details class="xray">
          <summary>Inspecionar fontes e auditoria (${tools.length} consulta(s) · ${data.latency_ms} ms)</summary>
          <pre class="json-pre">${esc(
            JSON.stringify(
              {
                model: data.model,
                specialist: data.specialist,
                specialist_routing: data.specialist_routing,
                widget_type: data.ui_widget ? data.ui_widget.type : null,
                account_memory_used: data.account_memory_used,
                attachment_used: data.attachment_used,
                pii_redactions_server: data.pii_redactions,
                tool_calls: tools,
              },
              null,
              2
            )
          )}</pre>
        </details>
      `;

      const node = appendChatNode(`
        <div class="chat-msg-ai">
          <div class="audit-pill-row">
            ${specBadge}
            <span class="audit-pill">${tools.length} consulta(s) na carteira</span>
            ${shieldPill}
            ${memPill}
          </div>
          <div>${renderMarkdown(data.answer)}</div>
          ${widgetHtml}
          <div class="chat-msg-actions">
            <button type="button" class="btn sm" data-copy-answer="1">Copiar texto</button>
            <button type="button" class="btn sm" data-save-memory="1">Registrar como tratativa</button>
          </div>
          ${xrayHtml}
        </div>
      `);

      wireWidgetAndMessageActions(node, data.answer, data.ui_widget);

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

    const replayWidget = deriveWidgetFromReplayCalls(step.mcp_tool_calls);
    const widgetHtml = renderMcpWidgetHtml(replayWidget);

    const xrayPayload = {
      mcp_prompt_used: step.mcp_prompt_used,
      mcp_tool_calls: step.mcp_tool_calls,
      grounding_check: gc,
      policy_check: pc,
    };

    const sceneEl = document.getElementById("sceneContainer");
    sceneEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="chat-msg-user">
          <div class="msg-author">${esc(mgr.name)} · ${esc(step.badge)}</div>
          <div>${esc(step.user_message)}</div>
        </div>
        <div class="chat-msg-ai">
          <div class="audit-pill-row">
            <span class="audit-pill">${esc(auditText)}</span>
          </div>
          <div>${renderMarkdown(step.assistant_response)}</div>
          ${widgetHtml}
          <div class="chat-msg-actions">
            <button type="button" class="btn sm" data-copy-answer="1">Copiar texto</button>
          </div>
          <details class="xray" id="replayXray">
            <summary>Inspecionar chamadas técnicas e JSON auditado (${(step.mcp_tool_calls || []).length} consulta(s))</summary>
            <pre class="json-pre">${esc(JSON.stringify(xrayPayload, null, 2))}</pre>
          </details>
        </div>
      </div>
    `;

    wireWidgetAndMessageActions(sceneEl, step.assistant_response, replayWidget);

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

    // Exportar Dossiê (PDF) e Analisar na IA direto do detalhe do produtor
    const exportBtn = document.getElementById("exportDossierBtn");
    if (exportBtn) {
      exportBtn.addEventListener("click", exportProducerDossier);
    }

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

    // Memória de tratativas no detalhe
    const memoryForm = document.getElementById("memoryForm");
    if (memoryForm) {
      memoryForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = document.getElementById("memoryInput");
        const portfolio = dashboardData.portfolios[currentManagerId];
        const detail = portfolio.details[selectedProducerId];
        if (!detail) return;
        if (addAccountNote(selectedProducerId, detail.signals.producer_name, input.value)) {
          input.value = "";
          markMissionDone("hitl");
          showToast("Tratativa registrada na memória da conta.");
        }
      });
    }

    const memoryClearBtn = document.getElementById("memoryClearBtn");
    if (memoryClearBtn) {
      memoryClearBtn.addEventListener("click", () => {
        if (selectedProducerId) {
          clearProducerNotes(selectedProducerId);
          showToast("Notas desta conta removidas.");
        }
      });
    }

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
      "simMonthlyGmv",
      "simRecoveryRate",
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
          `Analise o cenário atual do simulador (GMV ${formatBrl(lastSimState.monthly_gmv_brl)}, recuperação projetada de ${formatBrl(lastSimState.recoverable_brl)}/mês e risco líquido de ${formatBrl(lastSimState.net_risk_brl)}/mês): explique a causa provável e a melhor ação comercial.`
        );
      } else {
        setAiMode("live");
      }
    });

    document.getElementById("clearSimContextBtn").addEventListener("click", () => {
      pendingSimContext = null;
      renderSimContextBanner();
    });

    // Seletor de Especialista
    document.querySelectorAll("#specialistBar .specialist-pill").forEach((pill) => {
      pill.addEventListener("click", () => setSpecialist(pill.dataset.spec));
    });

    // Eventos de Anexo + Escudo LGPD
    const fileInput = document.getElementById("attachFileInput");
    document.getElementById("attachFileBtn").addEventListener("click", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const text = await file.text();
      attachTextDocument(file.name, text);
    });

    document.getElementById("loadSampleAttachBtn").addEventListener("click", () => {
      attachTextDocument(SAMPLE_LOG_FILENAME, SAMPLE_LOG_CONTENT);
      const chatInput = document.getElementById("liveChatInput");
      if (!chatInput.value.trim()) {
        chatInput.value =
          "Cruze o log anexado com os sinais recentes da Aurora Cosméticos e indique os próximos passos para o Comercial.";
        document.getElementById("liveCharCount").textContent = `${chatInput.value.length}/400`;
      }
    });

    document.getElementById("clearAttachmentBtn").addEventListener("click", () => {
      pendingAttachment = null;
      renderAttachmentBanner();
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
        '<div class="chat-empty"><strong>Conversa limpa</strong>Escolha uma sugestão acima, anexe um log operacional ou envie uma nova pergunta.</div>';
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