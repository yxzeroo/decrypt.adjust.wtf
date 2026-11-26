(function () {
  "use strict";

  const C = window.AugustusCrypto;
  const { esc, fmtBytes, highlight, prettyJson, toast, copyText, onFileDrop } = window.AugustusUI;
  const $ = (id) => document.getElementById(id);

  const els = {
    paste: $("paste"), pasteBox: $("paste-box"), pasteFoot: $("paste-foot"),
    fromClipboard: $("from-clipboard"), file: $("file-input"), clear: $("clear"),
    pretty: $("pretty-toggle"), key: $("key-input"), howtoName: $("howto-name"),
    error: $("error"), result: $("result"), info: $("info"),
    arraylist: $("arraylist"), arraylistLabel: $("arraylist-label"),
    download: $("download"), copy: $("copy"), outName: $("out-name"),
    preview: $("preview"), previewNote: $("preview-note"),
  };

  const PREVIEW_LINES = 200;
  const DEFAULT_FOOT = els.pasteFoot.textContent;
  const state = { decoded: null, pretty: false, key: null, url: null, source: null };

  try { state.pretty = localStorage.getItem("augustus-decrypt.pretty") === "1"; } catch (e) { /* ignore */ }
  const savePretty = () => { try { localStorage.setItem("augustus-decrypt.pretty", state.pretty ? "1" : "0"); } catch (e) { /* ignore */ } };

  // ---- decode -----------------------------------------------------------------
  // What kind of export is this? (ClipboardConfigCodec.exportCategory / exportModule / encodeSettingGroup)
  function classify(name, values) {
    if (!name) return { kind: "export", label: "Unknown" };
    if (C.CATEGORIES.includes(name)) return { kind: "category", label: "Category" };
    const keys = values && typeof values === "object" ? Object.keys(values) : [];
    if (keys.length === 1 && keys[0] === name) return { kind: "module", label: "Module" };
    if (keys.length === 1) return { kind: "setting", label: "Setting group", parent: keys[0] };
    return { kind: "export", label: "Export" };
  }

  function decode(text) {
    const t0 = performance.now();
    const raw = String(text);
    const head = raw.trimStart();
    if (head.startsWith("®S") || /"Config_Header"\s*:/.test(head.slice(0, 400))) {
      const err = new Error("This is a config file, not a clipboard export.");
      err.html = 'This looks like a full config file, not a category export. Use the <a href="index.html">config Decrypt page</a>.';
      throw err;
    }
    const res = C.decodeClipboardText(raw, state.key || undefined);
    const json = new TextDecoder("utf-8").decode(res.plain);
    let obj;
    try {
      obj = JSON.parse(json);
    } catch (e) {
      throw new Error(res.encrypted
        ? "Decrypted, but the result isn't JSON — wrong key?"
        : res.wrapped ? "The payload isn't encrypted JSON." : "Not an Augustus export: expected Name_<name>_<base64> or JSON.");
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("Export JSON must be an object.");

    const wrappedObj = typeof obj.ModuleOrCategoryName === "string" && obj.Values && typeof obj.Values === "object";
    const name = wrappedObj ? obj.ModuleOrCategoryName : res.name;
    const values = wrappedObj ? obj.Values : obj;
    state.decoded = {
      ...res, json, obj, name, values,
      inner: wrappedObj ? obj.ModuleOrCategoryName : null,
      type: classify(name, values),
      inputChars: raw.trim().length,
      ms: Math.round(performance.now() - t0),
    };
  }

  function process(announce) {
    hideError();
    const text = els.paste.value;
    els.clear.hidden = !text;
    if (!text.trim()) {
      state.decoded = null;
      els.result.hidden = true;
      return;
    }
    try {
      decode(text);
    } catch (e) {
      state.decoded = null;
      els.result.hidden = true;
      showError(e.message, e.html);
      if (announce) toast("Clipboard", "Failed to decrypt export", true);
      return;
    }
    render();
    if (announce) {
      const d = state.decoded;
      toast("Clipboard", "Decrypted <em>" + esc(d.name || "export") + "</em> successfully (" + d.ms + "ms)");
    }
  }

  // ---- render -----------------------------------------------------------------
  function render() {
    const d = state.decoded;
    const out = state.pretty ? prettyJson(d.json) : d.json;
    const arrow = '<span class="arrow">→</span>';

    const modules = Object.keys(d.values).filter((k) => d.values[k] && typeof d.values[k] === "object" && !Array.isArray(d.values[k]));
    const hasToggles = modules.some((k) => "M_T" in d.values[k]);
    const enabled = modules.filter((k) => d.values[k].M_T === true);

    const rows = [];
    rows.push(["Type", '<span class="tag info">' + esc(d.type.label) + "</span>" +
      (d.type.parent ? ' <span class="arrow">in</span> ' + esc(d.type.parent) : "")]);
    if (d.name) rows.push(["Name", esc(d.name)]);
    if (d.name && d.inner && d.inner !== d.name) {
      rows.push(["Note", '<span class="tag off">wrapper says ' + esc(d.name) + ", JSON says " + esc(d.inner) + "</span>"]);
    }
    rows.push(["Format", d.encrypted
      ? '<span class="tag info">' + (d.wrapped ? "Name_ + " : "") + "AES-" + ((state.key || C.DEFAULT_KEY).length * 8) + "-CBC</span>" + arrow + '<span class="tag on">decrypted</span>'
      : '<span class="tag info">' + (d.wrapped ? "Name_ + Base64 (unencrypted)" : "plain JSON") + "</span>"]);
    rows.push(["Input", d.inputChars.toLocaleString() + " chars"]);
    if (d.type.kind === "category" || hasToggles) {
      rows.push(["Modules", modules.length + ' <span class="arrow">·</span>' + enabled.length + " enabled"]);
    } else if (d.type.kind === "module") {
      rows.push(["Settings", Object.keys(d.values[d.name] || {}).length + " values"]);
    }
    els.info.innerHTML = rows.map(([k, v]) => "<dt>" + k + "</dt><dd>" + v + "</dd>").join("");

    // ArrayList: enabled modules for category exports, otherwise what's inside
    let list, label;
    if (hasToggles) {
      list = enabled.slice().sort((a, b) => b.length - a.length || a.localeCompare(b));
      label = "Enabled modules";
    } else {
      const inner = d.type.kind === "module" ? d.values[d.name] : d.values;
      list = Object.keys(inner || {}).sort((a, b) => b.length - a.length || a.localeCompare(b));
      label = d.type.kind === "module" ? "Settings" : "Contents";
    }
    els.arraylistLabel.textContent = label;
    els.arraylist.innerHTML = list.length ? list.map((m) => "<li>" + esc(m) + "</li>").join("") : '<li class="empty">none</li>';
    els.howtoName.textContent = d.type.kind === "category" ? d.name + " category"
      : d.type.kind === "module" ? d.name + " module"
      : d.type.kind === "setting" ? d.name + " setting group" : "category / module";

    // Download
    const base = (d.name || "augustus").toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
    const name = base + "-" + d.type.kind + ".json";
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(new Blob([out], { type: "application/json" }));
    els.download.href = state.url;
    els.download.download = name;
    els.outName.textContent = name + " · " + fmtBytes(new Blob([out]).size) + (state.pretty ? " · pretty" : " · compact");
    state.output = out;

    // Preview (always indented so it's readable; the file keeps your choice)
    const view = state.pretty ? out : prettyJson(d.json);
    const lines = view.split("\n");
    let marked = false;
    els.preview.innerHTML = lines.slice(0, PREVIEW_LINES).map((line) => {
      const html = highlight(line);
      if (!marked && line.includes('"ModuleOrCategoryName"')) { marked = true; return "<mark>" + html + "</mark>"; }
      return html;
    }).join("\n");
    els.previewNote.textContent = (lines.length > PREVIEW_LINES
      ? "first " + PREVIEW_LINES + " of " + lines.length.toLocaleString() + " lines"
      : lines.length.toLocaleString() + " lines") + (state.pretty ? "" : " · indented for display");

    els.result.hidden = false;
  }

  // ---- helpers ------------------------------------------------------------------
  function showError(msg, html) {
    if (html) els.error.innerHTML = html; else els.error.textContent = msg;
    els.error.hidden = false;
  }
  function hideError() { els.error.hidden = true; }
  function setFoot(text) { els.pasteFoot.textContent = text || DEFAULT_FOOT; }

  function syncPretty() { els.pretty.setAttribute("aria-checked", state.pretty ? "true" : "false"); }

  async function loadFile(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (C.hasMagic(bytes)) {
        els.paste.value = "";
        els.result.hidden = true;
        els.clear.hidden = true;
        showError("", 'That\'s an encrypted config file. Use the <a href="index.html">config Decrypt page</a> for <code>.json</code> configs.');
        return;
      }
      els.paste.value = new TextDecoder("utf-8").decode(bytes);
      setFoot(file.name + " · " + fmtBytes(bytes.length));
      process(true);
    } catch (e) {
      showError("Couldn't read file: " + e.message);
    }
  }

  // ---- events -------------------------------------------------------------------
  let pasteTimer = 0;
  els.paste.addEventListener("input", () => {
    setFoot(null);
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(() => process(false), 200);
  });
  els.paste.addEventListener("paste", () => {
    clearTimeout(pasteTimer);
    setTimeout(() => { setFoot("pasted · " + els.paste.value.trim().length.toLocaleString() + " chars"); process(true); }, 0);
  });

  els.fromClipboard.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { toast("Clipboard", "Your clipboard is empty", true); return; }
      els.paste.value = text;
      setFoot("from clipboard · " + text.trim().length.toLocaleString() + " chars");
      process(true);
    } catch (e) {
      els.paste.focus();
      toast("Clipboard", "Clipboard access was blocked. Press <em>Ctrl+V</em> in the box instead", true);
    }
  });

  els.file.addEventListener("change", () => { loadFile(els.file.files[0]); els.file.value = ""; });
  onFileDrop(loadFile, els.pasteBox);

  els.clear.addEventListener("click", () => {
    els.paste.value = "";
    setFoot(null);
    process(false);
    els.paste.focus();
  });

  els.pretty.addEventListener("click", () => {
    state.pretty = !state.pretty;
    syncPretty(); savePretty();
    if (state.decoded) render();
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
      if (els.paste.value.trim()) process(false);
    }, 300);
  });

  els.copy.addEventListener("click", async () => {
    if (!state.output) return;
    if (!(await copyText(state.output))) { toast("Clipboard", "Copy failed — use Download instead", true); return; }
    toast("Clipboard", "Copied <em>" + fmtBytes(state.output.length) + "</em> of JSON — now Import Settings in game");
  });

  syncPretty();
})();
