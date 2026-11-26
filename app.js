(function () {
  "use strict";

  const C = window.AugustusCrypto;
  const $ = (id) => document.getElementById(id);

  const els = {
    drop: $("dropzone"), file: $("file-input"), dropTitle: $("drop-title"), dropSub: $("drop-sub"),
    unprotect: $("unprotect-toggle"), spoof: $("author-toggle"), authorSetting: $("author-setting"), author: $("author-input"),
    key: $("key-input"),
    error: $("error"), result: $("result"), info: $("info"), arraylist: $("arraylist"),
    download: $("download"), copy: $("copy"), outName: $("out-name"),
    preview: $("preview"), previewNote: $("preview-note"), toasts: $("toasts"),
  };

  const PREVIEW_LINES = 200;
  const state = {
    file: null,      // { name, bytes: Uint8Array }
    decoded: null,   // { encrypted, text, obj, ms }
    output: null,    // { text, edits, name }
    unprotect: false,
    spoof: false,
    author: "",
    key: null,       // Uint8Array | null (null = built-in)
    url: null,
  };

  // ---- storage (per-viewer convenience only) --------------------------------
  const LS = "augustus-decrypt.";
  try {
    state.unprotect = localStorage.getItem(LS + "unprotect") === "1";
    state.spoof = localStorage.getItem(LS + "spoof") === "1";
    state.author = localStorage.getItem(LS + "author") || "";
  } catch (e) { /* ignore */ }
  const save = () => {
    try {
      localStorage.setItem(LS + "unprotect", state.unprotect ? "1" : "0");
      localStorage.setItem(LS + "spoof", state.spoof ? "1" : "0");
      localStorage.setItem(LS + "author", state.author);
    } catch (e) { /* ignore */ }
  };

  // ---- config semantics (mirrors net.augustus.config.ConfigFormatV2) --------
  // applyConfig(): editable = !has("Config_Editable") || Boolean.parseBoolean(getAsString())
  function isEditable(header) {
    if (!header || typeof header !== "object" || !("Config_Editable" in header)) return true;
    const v = header.Config_Editable;
    return v !== null && String(v).toLowerCase() === "true";
  }

  // Locate the Config_Header object's braces in the raw JSON text.
  function headerSpan(text) {
    const k = text.indexOf('"Config_Header"');
    if (k < 0) return null;
    const open = text.indexOf("{", k + 15);
    if (open < 0 || !/^\s*:\s*$/.test(text.slice(k + 15, open))) return null;
    let depth = 0, inStr = false;
    for (let i = open; i < text.length; i++) {
      const c = text[i];
      if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if ((c === "}" || c === "]") && --depth === 0) return { open, close: i };
    }
    return null;
  }

  // Set one header value by editing the text in place, so every other byte
  // (number formatting, key order, indentation) stays exactly as saved.
  // A missing key is appended at the END of the header: the client's
  // ConfigSystemPanel reads header values by position (name, date, time,
  // editable, author), so the order matters.
  function setHeaderField(text, key, value) {
    const span = headerSpan(text);
    if (!span) return null;
    const head = text.slice(span.open, span.close + 1);
    const val = JSON.stringify(value);
    const re = new RegExp('("' + key + '"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|true|false|null|-?\\d[\\d.eE+-]*)');
    const m = re.exec(head);
    let next;
    if (m) {
      next = head.slice(0, m.index) + m[1] + val + head.slice(m.index + m[0].length);
    } else {
      const body = head.slice(1, -1);
      const trimmed = body.replace(/\s+$/, "");
      const entryIndent = /\n([ \t]*)"/.exec(body);
      const closeIndent = /\n([ \t]*)$/.exec(body);
      next = "{" + trimmed + (trimmed.trim() ? "," : "") +
        "\n" + (entryIndent ? entryIndent[1] : "    ") + JSON.stringify(key) + ": " + val +
        "\n" + (closeIndent ? closeIndent[1] : "  ") + "}";
    }
    return text.slice(0, span.open) + next + text.slice(span.close + 1);
  }

  // Apply { key: value } header edits; verify, else fall back to re-serializing.
  function applyHeaderEdits(text, edits) {
    let out = text;
    for (const k of Object.keys(edits)) {
      out = setHeaderField(out, k, edits[k]);
      if (out == null) break;
    }
    if (out != null) {
      try {
        const h = JSON.parse(out).Config_Header;
        if (Object.keys(edits).every((k) => h[k] === edits[k])) return out;
      } catch (e) { /* fall through */ }
    }
    const copy = JSON.parse(text);
    Object.assign(copy.Config_Header, edits); // existing keys keep their slot, new ones go last
    return JSON.stringify(copy, null, 2);
  }

  // ---- pipeline -------------------------------------------------------------
  function decode() {
    const t0 = performance.now();
    const { encrypted, plain } = C.decodeConfigBytes(state.file.bytes, state.key || undefined);
    const text = new TextDecoder("utf-8").decode(plain);
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      throw new Error(encrypted
        ? "Decrypted, but the result isn't JSON — wrong key?"
        : "Not an Augustus config: no encryption header and not valid JSON.");
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("Config JSON must be an object.");
    state.decoded = { encrypted, text, obj, ms: Math.round(performance.now() - t0) };
  }

  function wantedAuthor() {
    return state.spoof ? state.author.trim() : "";
  }

  function buildOutput() {
    const d = state.decoded, h = d.obj.Config_Header;
    const hasHeader = h && typeof h === "object" && !Array.isArray(h);
    const edits = {};
    if (hasHeader && state.unprotect && !isEditable(h)) edits.Config_Editable = "true";
    const author = wantedAuthor();
    if (hasHeader && author && h.Config_Author !== author) edits.Config_Author = author;

    const text = Object.keys(edits).length ? applyHeaderEdits(d.text, edits) : d.text;
    const base = state.file.name.replace(/\.json$/i, "");
    const suffix = "Config_Editable" in edits ? "-unprotected" : "-decrypted";
    state.output = { text, edits, name: base + suffix + ".json" };
  }

  function process(announce) {
    hideError();
    if (!state.file) return;
    try {
      decode();
    } catch (e) {
      state.decoded = null;
      state.output = null;
      els.result.hidden = true;
      showError(e.message);
      toast("Configsystem", "Failed to decrypt config: <em>" + esc(state.file.name) + "</em>", true);
      return;
    }
    buildOutput();
    render();
    if (announce) {
      const name = (state.decoded.obj.Config_Header && state.decoded.obj.Config_Header.Config_Name) || state.file.name;
      toast("Configsystem", "Config loaded: <em>" + esc(String(name)) + "</em> (" + state.decoded.ms + "ms)");
    }
  }

  // ---- rendering --------------------------------------------------------------
  function render() {
    const d = state.decoded, out = state.output, h = d.obj.Config_Header;
    const unprotected = "Config_Editable" in out.edits;
    const authorChanged = "Config_Author" in out.edits;
    const conf = d.obj.Configuration && typeof d.obj.Configuration === "object" ? d.obj.Configuration : {};
    const modules = Object.keys(conf).filter((k) => conf[k] && typeof conf[k] === "object" && "M_T" in conf[k]);
    const enabled = modules.filter((k) => conf[k].M_T === true);
    const arrow = '<span class="arrow">→</span>';

    const rows = [];
    rows.push(["File", esc(state.file.name) + ' <span class="arrow">·</span>' + fmtBytes(state.file.bytes.length)]);
    rows.push(["Format", d.encrypted
      ? '<span class="tag info">AES-' + ((state.key || C.DEFAULT_KEY).length * 8) + '-ECB encrypted</span>' + arrow + '<span class="tag on">decrypted</span>'
      : '<span class="tag info">plain JSON</span>']);
    if (h && typeof h === "object") {
      if (h.Config_Name != null) rows.push(["Name", esc(String(h.Config_Name))]);
      if (authorChanged) {
        rows.push(["Author", (h.Config_Author != null ? '<s class="was">' + esc(String(h.Config_Author)) + "</s>" : '<span class="arrow">none</span>') +
          arrow + '<span class="tag on">' + esc(out.edits.Config_Author) + "</span>"]);
      } else if (h.Config_Author != null) {
        rows.push(["Author", esc(String(h.Config_Author))]);
      }
      const when = [h.Config_Date, h.Config_Time].filter((x) => x != null).join(" ");
      if (when) rows.push(["Saved", esc(when)]);
      if (h.Config_Version != null) rows.push(["Version", esc(String(h.Config_Version))]);
      let prot;
      if (isEditable(h)) prot = '<span class="tag on">editable</span>';
      else if (unprotected) prot = '<span class="tag off">protected</span>' + arrow + '<span class="tag on">editable</span>';
      else prot = '<span class="tag off">protected</span>' + (state.unprotect ? "" : ' <span class="arrow">· turn on Unprotect to unlock</span>');
      rows.push(["Protection", prot]);
    } else {
      rows.push(["Header", '<span class="tag off">missing Config_Header</span> <span class="arrow">· the client may not load this</span>']);
    }
    rows.push(["Modules", modules.length + ' <span class="arrow">·</span>' + enabled.length + " enabled"]);
    els.info.innerHTML = rows.map(([k, v]) => "<dt>" + k + "</dt><dd>" + v + "</dd>").join("");

    // ArrayList: sorted by rendered width, longest first, like the in-game HUD
    enabled.sort((a, b) => b.length - a.length || a.localeCompare(b));
    els.arraylist.innerHTML = enabled.length
      ? enabled.map((m) => "<li>" + esc(m) + "</li>").join("")
      : '<li class="empty">none</li>';

    // Download
    const modified = Object.keys(out.edits).length > 0;
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(new Blob([out.text], { type: "application/json" }));
    els.download.href = state.url;
    els.download.download = out.name;
    els.download.textContent = "Download " + (modified ? "modified" : "decrypted") + " config";
    els.outName.textContent = out.name + " · " + fmtBytes(new Blob([out.text]).size);

    // Preview: highlight the header lines that matter
    const lines = out.text.split("\n");
    const shown = lines.slice(0, PREVIEW_LINES);
    const outEditable = !h || isEditable(h) || unprotected;
    const marked = {};
    els.preview.innerHTML = shown.map((line) => {
      const html = highlight(line);
      if (!marked.e && line.includes('"Config_Editable"')) {
        marked.e = true;
        return '<mark class="' + (outEditable ? "" : "prot") + '">' + html + "</mark>";
      }
      if (authorChanged && !marked.a && line.includes('"Config_Author"')) {
        marked.a = true;
        return "<mark>" + html + "</mark>";
      }
      return html;
    }).join("\n");
    els.previewNote.textContent = lines.length > PREVIEW_LINES
      ? "first " + PREVIEW_LINES + " of " + lines.length.toLocaleString() + " lines"
      : lines.length.toLocaleString() + " lines";

    // Dropzone → compact "replace" state
    els.drop.classList.add("compact");
    els.dropTitle.textContent = state.file.name;
    els.dropSub.textContent = "drop or click to load another config";
    els.result.hidden = false;
  }

  function highlight(line) {
    const re = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
    let out = "", last = 0, m;
    while ((m = re.exec(line))) {
      out += esc(line.slice(last, m.index));
      if (m[1]) out += m[2] ? '<span class="k">' + esc(m[1]) + "</span>" + m[2] : '<span class="s">' + esc(m[1]) + "</span>";
      else if (m[3]) out += '<span class="b">' + m[3] + "</span>";
      else out += '<span class="n">' + m[4] + "</span>";
      last = re.lastIndex;
    }
    return out + esc(line.slice(last));
  }

  // ---- ui helpers -------------------------------------------------------------
  function esc(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmtBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(2) + " MB";
  }
  function showError(msg) { els.error.textContent = msg; els.error.hidden = false; }
  function hideError() { els.error.hidden = true; }

  // Augustus "Configsystem" notification look-alike
  function toast(title, html, isError) {
    const ms = 3200;
    const t = document.createElement("div");
    t.className = "toast" + (isError ? " error" : "");
    t.innerHTML = '<div class="toast-body"><div class="toast-title">' + esc(title) + '</div><div class="toast-msg">' + html +
      '</div></div><div class="toast-bar" style="animation-duration:' + ms + 'ms"></div>';
    els.toasts.appendChild(t);
    while (els.toasts.children.length > 4) els.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 250); }, ms);
  }

  function syncToggles() {
    els.unprotect.setAttribute("aria-checked", state.unprotect ? "true" : "false");
    els.spoof.setAttribute("aria-checked", state.spoof ? "true" : "false");
    els.authorSetting.hidden = !state.spoof;
  }

  function rebuild() {
    if (state.decoded) { buildOutput(); render(); }
  }

  // ---- events -----------------------------------------------------------------
  async function loadFile(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      state.file = { name: file.name, bytes };
      process(true);
    } catch (e) {
      showError("Couldn't read file: " + e.message);
    }
  }

  els.file.addEventListener("change", () => { loadFile(els.file.files[0]); els.file.value = ""; });

  let dragDepth = 0;
  document.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; els.drop.classList.add("drag"); });
  document.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; els.drop.classList.remove("drag"); } });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.drop.classList.remove("drag");
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadFile(f);
  });

  els.unprotect.addEventListener("click", () => {
    state.unprotect = !state.unprotect;
    syncToggles(); save(); rebuild();
  });

  els.spoof.addEventListener("click", () => {
    state.spoof = !state.spoof;
    syncToggles(); save(); rebuild();
    if (state.spoof && !state.author.trim()) els.author.focus();
  });

  let authorTimer = 0;
  els.author.addEventListener("input", () => {
    state.author = els.author.value;
    clearTimeout(authorTimer);
    authorTimer = setTimeout(() => { save(); rebuild(); }, 150);
  });

  let keyTimer = 0;
  els.key.addEventListener("input", () => {
    clearTimeout(keyTimer);
    keyTimer = setTimeout(() => {
      try {
        state.key = C.parseKey(els.key.value);
        els.key.classList.remove("invalid");
        els.key.title = "";
      } catch (e) {
        els.key.classList.add("invalid");
        els.key.title = e.message;
        return;
      }
      if (state.file) process(false);
    }, 300);
  });

  els.copy.addEventListener("click", async () => {
    if (!state.output) return;
    try {
      await navigator.clipboard.writeText(state.output.text);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = state.output.text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) { toast("Configsystem", "Copy failed — use Download instead", true); return; }
    }
    toast("Configsystem", "Copied <em>" + fmtBytes(state.output.text.length) + "</em> of JSON");
  });

  els.author.value = state.author;
  syncToggles();
})();
