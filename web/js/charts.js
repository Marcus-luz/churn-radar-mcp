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
    const maxPct = Math.max(40, ...weeks.map((x) => Number(x.webhook_failure_rate_pct || 0)) * 1.15);
    const slot = innerW / weeks.length;
    const barW = Math.min(54, slot * 0.44);

    // Linhas de grade sutis (3 níveis)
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
      points.push({ x: cx, y: py, pct, barY, barH });

      // Posiciona o número de pedidos dentro da barra quando há altura suficiente, evitando colisão com a linha vermelha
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

        <!-- Legenda superior -->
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

  global.RadarCharts = { renderWeeklySvg };
})(window);