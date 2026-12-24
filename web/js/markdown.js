(function (global) {
  "use strict";

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&" + "amp;")
      .replace(/</g, "&" + "lt;")
      .replace(/>/g, "&" + "gt;")
      .replace(/"/g, "&" + "quot;");
  }

  function renderMarkdown(md) {
    const lines = String(md || "").split(/\r?\n/);
    let html = "";
    let i = 0;

    const inline = (txt) =>
      esc(txt)
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");

    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line) {
        i++;
        continue;
      }
      if (
        line.startsWith("|") &&
        i + 1 < lines.length &&
        /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())
      ) {
        const headers = line.split("|").slice(1, -1).map((c) => c.trim());
        html +=
          '<table class="clean-table"><thead><tr>' +
          headers.map((h) => `<th>${inline(h)}</th>`).join("") +
          "</tr></thead><tbody>";
        i += 2;
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          const cells = lines[i].trim().split("|").slice(1, -1).map((c) => c.trim());
          html += "<tr>" + cells.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>";
          i++;
        }
        html += "</tbody></table>";
        continue;
      }
      if (line.startsWith("### ")) {
        html += `<h4>${inline(line.slice(4))}</h4>`;
        i++;
        continue;
      }
      if (line.startsWith("## ")) {
        html += `<h3>${inline(line.slice(3))}</h3>`;
        i++;
        continue;
      }
      if (line === "---") {
        html += "<hr style='border:none;border-top:1px solid var(--border);margin:10px 0;' />";
        i++;
        continue;
      }
      if (line.startsWith("- ") || line.startsWith("* ")) {
        html += "<ul style='margin:6px 0;padding-left:20px;'>";
        while (
          i < lines.length &&
          (lines[i].trim().startsWith("- ") || lines[i].trim().startsWith("* "))
        ) {
          html += `<li>${inline(lines[i].trim().slice(2))}</li>`;
          i++;
        }
        html += "</ul>";
        continue;
      }
      html += `<p style="margin:6px 0;">${inline(line)}</p>`;
      i++;
    }
    return html;
  }

  global.RadarMarkdown = { esc, renderMarkdown };
})(window);