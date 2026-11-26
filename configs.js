(function () {
  "use strict";

  const data = window.AUGUSTUS_CONFIGS;
  const $ = (id) => document.getElementById(id);
  const nav = $("cat-nav"), list = $("list"), title = $("list-title"), sub = $("list-sub");

  if (!data || !Array.isArray(data.configs)) {
    list.innerHTML = '<div class="error">configs/manifest.js is missing or invalid.</div>';
    return;
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const KIND_LABEL = { server: "Servers", anticheat: "Anticheats" };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtBytes = (n) => n < 1024 * 1024 ? (n / 1024).toFixed(1) + " KB" : (n / 1024 / 1024).toFixed(2) + " MB";
  const fmtDate = (iso, raw) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    return m ? MONTHS[+m[2] - 1] + " " + +m[3] + ", " + m[1] : raw || "unknown";
  };

  const cats = data.categories.map((c) => ({ ...c, configs: data.configs.filter((x) => x.category === c.id) }))
    .filter((c) => c.configs.length);
  const byId = Object.fromEntries(cats.map((c) => [c.id, c]));

  // ---- sidebar ----------------------------------------------------------------
  function renderNav() {
    let html = '<a class="cat-link" href="#all" data-cat="all"><span>All</span><span class="count">' + data.configs.length + "</span></a>";
    for (const kind of ["server", "anticheat"]) {
      const group = cats.filter((c) => c.kind === kind);
      if (!group.length) continue;
      html += '<div class="category">' + KIND_LABEL[kind] + "</div>";
      html += group.map((c) =>
        '<a class="cat-link" href="#' + c.id + '" data-cat="' + c.id + '"><span>' + esc(c.name) + '</span><span class="count">' + c.configs.length + "</span></a>"
      ).join("");
    }
    nav.innerHTML = html;
  }

  // ---- list -------------------------------------------------------------------
  function card(cfg) {
    const mods = cfg.enabled.slice().sort((a, b) => a.localeCompare(b));
    const file = cfg.file.split("/").pop();
    return (
      '<article class="cfg" id="cfg-' + esc(cfg.id) + '">' +
        '<div class="cfg-top">' +
          '<div class="cfg-name">' +
            "<h4>" + esc(cfg.title) + "</h4>" +
          "</div>" +
          '<a class="btn primary small" href="' + esc(cfg.file) + '" download="' + esc(file) + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
            "Download</a>" +
        "</div>" +
        '<dl class="cfg-meta">' +
          "<div><dt>File</dt><dd>" + esc(file) + "</dd></div>" +
          "<div><dt>Saved</dt><dd>" + esc(fmtDate(cfg.saved, cfg.savedRaw)) + "</dd></div>" +
          "<div><dt>Modules</dt><dd>" + cfg.enabled.length + " / " + cfg.modules + " on</dd></div>" +
          "<div><dt>Size</dt><dd>" + fmtBytes(cfg.bytes) + "</dd></div>" +
          "<div><dt>Author</dt><dd>" + esc(data.author) + "</dd></div>" +
        "</dl>" +
        '<details class="cfg-mods">' +
          "<summary>Enabled modules</summary>" +
          '<ul class="chips">' + mods.map((m) => "<li>" + esc(m) + "</li>").join("") + "</ul>" +
        "</details>" +
      "</article>"
    );
  }

  function section(c) {
    return (
      '<section class="cat-section" aria-labelledby="sec-' + c.id + '">' +
        '<div class="cat-head">' +
          '<h3 id="sec-' + c.id + '">' + esc(c.name) + "</h3>" +
          '<span class="tag ' + (c.kind === "server" ? "info" : "warn") + '">' + (c.kind === "server" ? "server" : "anticheat") + "</span>" +
          (c.note ? '<span class="cat-note">' + esc(c.note) + "</span>" : "") +
        "</div>" +
        '<div class="cfg-grid">' + c.configs.map(card).join("") + "</div>" +
      "</section>"
    );
  }

  function show(catId) {
    const cat = byId[catId];
    const shown = cat ? [cat] : cats;
    const n = shown.reduce((s, c) => s + c.configs.length, 0);
    title.textContent = cat ? cat.name : "All configs";
    sub.textContent = n + " config" + (n === 1 ? "" : "s") +
      (cat ? " · " + (cat.kind === "server" ? "server" : "anticheat") : " · " + cats.length + " categories") +
      " · decrypted & editable";
    list.innerHTML = shown.map(section).join("");
    for (const a of nav.querySelectorAll(".cat-link")) {
      const active = a.dataset.cat === (cat ? cat.id : "all");
      a.classList.toggle("active", active);
      if (active) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    }
  }

  const route = () => show(decodeURIComponent(location.hash.slice(1)));
  renderNav();
  window.addEventListener("hashchange", route);
  route();
})();
