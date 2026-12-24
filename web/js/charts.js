(function (global) {
  "use strict";

  function renderWeeklySvg(weeks) {
    if (!weeks || !weeks.length) {
      return "<p class='subtext'>Sem histórico semanal.</p>";
    }

    const esc = global.RadarMarkdown.esc;
    const w = 520;
    const h = 200;
    const padL = 42;
    const padR = 46;
    const padT = 22;
    const padB = 38;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxOrders = Math.max(10, ...weeks.map((x) => x.orders_count)) * 1.15;
    const maxPct = Math.max(40, ...weeks.map((x) => x.webhook_failure_rate_pct));
    const slot = innerW / weeks.length;
    const barW = Math.min(48, slot * 0.48);

    let bars = "";
    const points = [];
    let labels = "";

    weeks.forEach((wk, idx) => {
      const cx = padL + slot * idx + slot / 2;
      const barH = (wk.orders_count / maxOrders) * innerH;
      const barY = padT + innerH - barH;
      const isLast = idx === weeks.length - 1;
      const barFill = isLast && wk.webhook_failure_rate_pct >= 15 ? "#FCA5A5" : "#BFDBFE";
      const barStroke = isLast && wk.webhook_failure_rate_pct >= 15 ? "#B91C1C" : "#1D4ED8";

      bars += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" fill="${barFill}" stroke="${barStroke}" stroke-width="1.5" />`;
      bars += `<text x="${cx.toFixed(1)}" y="${(barY - 5).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0B2545">${wk.orders_count}</text>`;

      const py = padT + innerH - (wk.webhook_failure_rate_pct / maxPct) * innerH;
      points.push({ x: cx, y: py, pct: wk.webhook_failure_rate_pct });

      const shortWeek = wk.week_range
        .split(" a ")
        .map((d) => d.slice(5).split("-").reverse().join("/"))
        .join("–");
      labels += `<text x="${cx.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="10" fill="#5A6B84">${esc(shortWeek)}</text>`;
    });

    const polyStr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const dots = points
      .map(
        (p) =>
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#B91C1C" stroke="#fff" stroke-width="1.5" />` +
          `<text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#B91C1C">${p.pct.toFixed(1)}%</text>`
      )
      .join("");

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Evolução semanal de pedidos e falhas de webhook">
        <line x1="${padL}" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" stroke="#CBD5E1" stroke-width="1.2" />
        <text x="6" y="${padT + 8}" font-size="10" fill="#1D4ED8" font-weight="700">Pedidos</text>
        <text x="${w - 6}" y="${padT + 8}" text-anchor="end" font-size="10" fill="#B91C1C" font-weight="700">WH %</text>
        ${bars}
        <polyline fill="none" stroke="#B91C1C" stroke-width="2.2" points="${polyStr}" />
        ${dots}
        ${labels}
      </svg>
    `;
  }

  global.RadarCharts = { renderWeeklySvg };
})(window);