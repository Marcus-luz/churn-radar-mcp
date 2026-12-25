(function (global) {
  "use strict";

  function formatShortWeek(rangeStr) {
    const parts = String(rangeStr || "").split(" a ");
    return parts
      .map((d) => {
        const segs = d.trim().split("-");
        if (segs.length !== 3) return d.trim();
        return `${segs[2]}/${segs[1]}`;
      })
      .join(" a ");
  }

  function formatCompactBrl(val) {
    const num = Number(val || 0);
    if (num >= 1000000) return `R$ ${(num / 1000000).toFixed(1).replace(".", ",")}M`;
    if (num >= 1000) return `R$ ${(num / 1000).toFixed(1).replace(".", ",")}k`;
    return `R$ ${Math.round(num)}`;
  }

  function renderWeeklySvg(weeks) {
    if (!weeks || !weeks.length) {
      return "<p class='subtext'>Sem histórico semanal disponível.</p>";
    }

    const esc = global.RadarMarkdown.esc;
    const w = 540;
    const h = 224;
    const padL = 34;
    const padR = 34;
    const padT = 36;
    const padB = 34;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    const maxOrders = Math.max(10, ...weeks.map((x) => Number(x.orders_count || 0))) * 1.22;
    const maxPct = Math.max(40, ...weeks.map((x) => Number(x.webhook_failure_rate_pct || 0) * 1.15));
    const slot = innerW / weeks.length;
    const barW = Math.min(54, slot * 0.44);

    let gridLines = "";
    for (let i = 1; i <= 3; i++) {
      const gy = padT + (innerH * i) / 4;
      gridLines += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3" />`;
    }

    let bars = "";
    let barLabels = "";
    const points = [];
    let xLabels = "";

    weeks.forEach((wk, idx) => {
      const orders = Number(wk.orders_count || 0);
      const pct = Number(wk.webhook_failure_rate_pct || 0);
      const cx = padL + slot * idx + slot / 2;
      const barH = Math.max(4, (orders / maxOrders) * innerH);
      const barY = padT + innerH - barH;
      const isAlertWeek = idx === weeks.length - 1 && pct >= 15;
      const fillRef = isAlertWeek ? "url(#barAlertGrad)" : "url(#barNormalGrad)";
      const strokeCol = isAlertWeek ? "#DC2626" : "#2563EB";

      bars += `
        <rect
          x="${(cx - barW / 2).toFixed(1)}"
          y="${barY.toFixed(1)}"
          width="${barW.toFixed(1)}"
          height="${barH.toFixed(1)}"
          rx="6"
          fill="${fillRef}"
          stroke="${strokeCol}"
          stroke-opacity="0.35"
          stroke-width="1"
        >
          <title>${esc(wk.week_range)}: ${orders} pedidos pagos · ${pct.toFixed(1)}% de falha</title>
        </rect>
      `;

      const py = padT + innerH - (pct / maxPct) * innerH;
      points.push({ x: cx, y: py, pct });

      const insideBar = barH >= 24;
      const orderLabelY = insideBar ? barY + 15 : Math.max(padT + 10, barY - 6);
      const orderLabelFill = insideBar
        ? (isAlertWeek ? "#7F1D1D" : "#1E3A8A")
        : "#0B2545";

      barLabels += `<text x="${cx.toFixed(1)}" y="${orderLabelY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${orderLabelFill}">${orders}</text>`;

      const shortWeek = formatShortWeek(wk.week_range);
      xLabels += `<text x="${cx.toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5" font-weight="500" fill="#64748B">${esc(shortWeek)}</text>`;
    });

    const polyStr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

    const dots = points
      .map((p) => {
        const labelAbove = p.y > padT + 22;
        const badgeY = labelAbove ? p.y - 23 : p.y + 9;
        const textY = badgeY + 11.5;
        return `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#DC2626" stroke="#FFFFFF" stroke-width="2" />
          <rect x="${(p.x - 21).toFixed(1)}" y="${badgeY.toFixed(1)}" width="42" height="16" rx="4" fill="#FFFFFF" fill-opacity="0.92" stroke="#FECACA" stroke-width="1" />
          <text x="${p.x.toFixed(1)}" y="${textY.toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#B91C1C">${p.pct.toFixed(1)}%</text>
        `;
      })
      .join("");

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Evolução semanal de pedidos pagos e taxa de falha de webhook">
        <defs>
          <linearGradient id="barNormalGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#93C5FD" />
            <stop offset="100%" stop-color="#DBEAFE" />
          </linearGradient>
          <linearGradient id="barAlertGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FCA5A5" />
            <stop offset="100%" stop-color="#FEE2E2" />
          </linearGradient>
        </defs>

        <rect x="${padL}" y="9" width="10" height="10" rx="3" fill="#93C5FD" stroke="#2563EB" stroke-opacity="0.4" />
        <text x="${padL + 15}" y="18" font-size="10.5" font-weight="600" fill="#475569">Pedidos pagos</text>

        <line x1="${w - padR - 134}" y1="14" x2="${w - padR - 118}" y2="14" stroke="#DC2626" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="${w - padR - 126}" cy="14" r="3" fill="#DC2626" />
        <text x="${w - padR - 112}" y="18" font-size="10.5" font-weight="600" fill="#475569">Falha webhook (%)</text>

        ${gridLines}
        <line x1="${padL}" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" stroke="#CBD5E1" stroke-width="1.2" />

        ${bars}
        ${barLabels}
        <polyline fill="none" stroke="#DC2626" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${polyStr}" />
        ${dots}
        ${xLabels}
      </svg>
    `;
  }

  function renderRiskMatrixSvg(producers, selectedId) {
    if (!producers || !producers.length) {
      return "<p class='subtext'>Sem produtores para exibir na matriz.</p>";
    }

    const esc = global.RadarMarkdown.esc;
    const w = 540;
    const h = 232;
    const padL = 64;
    const padR = 24;
    const padT = 22;
    const padB = 36;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    const maxRisk = Math.max(
      25000,
      ...producers.map((p) => Number(p.monthly_revenue_at_risk_brl || 0) * 1.2)
    );

    const LEVEL_COLORS = {
      alto: "#DC2626",
      alerta_tecnico_precoce: "#EA580C",
      retencao_financeira: "#BE185D",
      medio: "#D97706",
      falso_alarme_tecnico: "#2563EB",
      baixo_sazonalidade: "#7C3AED",
      sem_baseline: "#64748B",
      baixo: "#16A34A",
    };

    const x50 = padL + innerW * 0.5;
    const x70 = padL + innerW * 0.7;

    // Linhas horizontais de GMV em risco
    let yTicks = "";
    [0, 0.5, 1].forEach((ratio) => {
      const y = padT + innerH - ratio * innerH;
      const val = maxRisk * ratio;
      yTicks += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="${ratio === 0 ? "0" : "3 3"}" />
        <text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#64748B">${esc(formatCompactBrl(val))}</text>
      `;
    });

    // Eixo X (Score 0 a 100)
    let xTicks = "";
    [0, 25, 50, 70, 100].forEach((sc) => {
      const x = padL + (sc / 100) * innerW;
      xTicks += `<text x="${x.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="10" fill="#64748B">${sc}</text>`;
    });

    // Ordena para desenhar o selecionado por cima
    const ordered = [...producers].sort((a, b) =>
      a.producer_id === selectedId ? 1 : b.producer_id === selectedId ? -1 : 0
    );

    const nodes = ordered
      .map((p) => {
        const score = Math.max(0, Math.min(100, Number(p.risk_score || 0)));
        const risk = Math.max(0, Number(p.monthly_revenue_at_risk_brl || 0));
        const cx = padL + (score / 100) * innerW;
        const cy = padT + innerH - (risk / maxRisk) * innerH;
        const radius = risk > 0 ? 7 + Math.min(6, (risk / maxRisk) * 6) : 5.5;
        const fill = LEVEL_COLORS[p.risk_level] || "#16A34A";
        const isSel = p.producer_id === selectedId;
        const showLabel = isSel || risk > 0 || score >= 50;
        const shortName = String(p.producer_name || "").split(" ")[0];
        const alignLeft = score > 76;
        const labelX = alignLeft ? cx - radius - 6 : cx + radius + 6;
        const anchor = alignLeft ? "end" : "start";

        return `
          <g class="matrix-point ${isSel ? "selected" : ""}" data-pid="${esc(p.producer_id)}" tabindex="0" role="button" aria-label="${esc(p.producer_name)}, score ${score}, risco ${esc(formatCompactBrl(risk))}">
            ${isSel ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(radius + 4.5).toFixed(1)}" fill="none" stroke="#0B2545" stroke-width="2" />` : ""}
            <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius.toFixed(1)}" fill="${fill}" fill-opacity="0.88" stroke="#FFFFFF" stroke-width="1.8">
              <title>${esc(p.producer_name)} · Score ${score}/100 · Risco mensal: ${esc(formatCompactBrl(risk))}</title>
            </circle>
            ${showLabel ? `<text x="${labelX.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="${anchor}" font-size="10.5" font-weight="${isSel ? "700" : "600"}" fill="#0F172A">${esc(shortName)}</text>` : ""}
          </g>
        `;
      })
      .join("");

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Matriz de score de risco por receita mensal exposta">
        <!-- Zona de prioridade (Score >= 50) -->
        <rect x="${x50.toFixed(1)}" y="${padT}" width="${(w - padR - x50).toFixed(1)}" height="${innerH}" fill="#FEF2F2" fill-opacity="0.55" rx="4" />
        <line x1="${x50.toFixed(1)}" y1="${padT}" x2="${x50.toFixed(1)}" y2="${padT + innerH}" stroke="#FCA5A5" stroke-width="1" stroke-dasharray="4 3" />
        <line x1="${x70.toFixed(1)}" y1="${padT}" x2="${x70.toFixed(1)}" y2="${padT + innerH}" stroke="#EF4444" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="4 3" />
        <text x="${(w - padR - 6).toFixed(1)}" y="${padT + 13}" text-anchor="end" font-size="9.5" font-weight="700" fill="#B91C1C">ZONA PRIORITÁRIA (SCORE ≥ 50)</text>

        ${yTicks}
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + innerH}" stroke="#CBD5E1" stroke-width="1.2" />
        <text x="${(padL + innerW / 2).toFixed(1)}" y="${h - 2}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#64748B">Score de risco determinístico (0 a 100)</text>
        ${xTicks}
        ${nodes}
      </svg>
    `;
  }

  function renderVectorBreakdownSvg(producers) {
    const esc = global.RadarMarkdown.esc;
    const META = {
      involuntario_tecnico: { label: "Churn involuntário técnico", color: "#DC2626" },
      involuntario_recorrencia: { label: "Inadimplência recorrente", color: "#BE185D" },
      comercial_voluntario: { label: "Queda comercial", color: "#D97706" },
      monitoramento: { label: "Monitoramento", color: "#2563EB" },
    };

    const totals = {};
    let grandTotal = 0;
    (producers || []).forEach((p) => {
      const risk = Math.max(0, Number(p.monthly_revenue_at_risk_brl || 0));
      if (risk <= 0) return;
      const key = p.churn_vector || "monitoramento";
      totals[key] = (totals[key] || 0) + risk;
      grandTotal += risk;
    });

    const w = 460;
    const h = 210;
    const cx = 96;
    const cy = 105;
    const r = 62;
    const circ = 2 * Math.PI * r;

    if (grandTotal <= 0) {
      return `
        <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Carteira sem receita em risco">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#BBF7D0" stroke-width="22" />
          <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="800" fill="#15803D">R$ 0</text>
          <text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="10" fill="#64748B">em risco/mês</text>
          <text x="195" y="100" font-size="13" font-weight="700" fill="#0B2545">Carteira saudável</text>
          <text x="195" y="120" font-size="11.5" fill="#64748B">Nenhum produtor com exposição financeira ativa.</text>
        </svg>
      `;
    }

    const entries = Object.entries(totals)
      .map(([key, value]) => ({
        key,
        value,
        pct: (value / grandTotal) * 100,
        label: (META[key] && META[key].label) || key,
        color: (META[key] && META[key].color) || "#475569",
      }))
      .sort((a, b) => b.value - a.value);

    let offset = 0;
    const arcs = entries
      .map((item) => {
        const dash = (item.value / grandTotal) * circ;
        const seg = `
          <circle
            cx="${cx}"
            cy="${cy}"
            r="${r}"
            fill="none"
            stroke="${item.color}"
            stroke-width="22"
            stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}"
            stroke-dashoffset="${(-offset).toFixed(2)}"
            transform="rotate(-90 ${cx} ${cy})"
          >
            <title>${esc(item.label)}: ${esc(formatCompactBrl(item.value))} (${item.pct.toFixed(1)}%)</title>
          </circle>
        `;
        offset += dash;
        return seg;
      })
      .join("");

    const legendStartY = Math.max(48, 105 - (entries.length * 36) / 2 + 12);
    const legend = entries
      .map((item, idx) => {
        const y = legendStartY + idx * 42;
        return `
          <rect x="194" y="${y - 9}" width="11" height="11" rx="3" fill="${item.color}" />
          <text x="212" y="${y}" font-size="11.5" font-weight="700" fill="#0F172A">${esc(item.label)}</text>
          <text x="212" y="${y + 16}" font-size="11" fill="#64748B">${esc(formatCompactBrl(item.value))}/mês (${item.pct.toFixed(1)}%)</text>
        `;
      })
      .join("");

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Distribuição da receita em risco por vetor de churn">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="22" />
        ${arcs}
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="15" font-weight="800" fill="#0B2545">${esc(formatCompactBrl(grandTotal))}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#64748B">expostos/mês</text>
        ${legend}
      </svg>
    `;
  }

  global.RadarCharts = {
    renderWeeklySvg,
    renderRiskMatrixSvg,
    renderVectorBreakdownSvg,
  };
})(window);