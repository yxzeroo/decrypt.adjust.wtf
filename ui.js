/* Small UI helpers shared by the decrypter pages. */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function fmtBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(2) + " MB";
  }

  // Syntax-highlight one line of JSON (returns HTML).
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

  // Re-indent JSON text without re-parsing it, so number literals (1.0, long
  // ids, …) and key order stay exactly as written. Output matches Gson's
  // pretty printer (2-space indent, "key": value).
  function prettyJson(text, indent) {
    const pad = indent || "  ";
    let out = "", depth = 0, inStr = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        out += c;
        if (c === "\\") out += text[++i];
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; out += c; continue; }
      if (c === " " || c === "\t" || c === "\n" || c === "\r") continue;
      if (c === "{" || c === "[") {
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j++;
        if (text[j] === (c === "{" ? "}" : "]")) { out += c + text[j]; i = j; continue; }
        depth++;
        out += c + "\n" + pad.repeat(depth);
        continue;
      }
      if (c === "}" || c === "]") { depth--; out += "\n" + pad.repeat(depth) + c; continue; }
      if (c === ",") { out += ",\n" + pad.repeat(depth); continue; }
      if (c === ":") { out += ": "; continue; }
      out += c;
    }
    return out;
  }

  // Augustus "Configsystem"-style notification
  function toast(title, html, isError) {
    const box = document.getElementById("toasts");
    if (!box) return;
    const ms = 3200;
    const t = document.createElement("div");
    t.className = "toast" + (isError ? " error" : "");
    t.innerHTML = '<div class="toast-body"><div class="toast-title">' + esc(title) + '</div><div class="toast-msg">' + html +
      '</div></div><div class="toast-bar" style="animation-duration:' + ms + 'ms"></div>';
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 250); }, ms);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  }

  // Page-wide file drop (dropzone highlight optional)
  function onFileDrop(handler, highlightEl) {
    let depth = 0;
    const set = (on) => highlightEl && highlightEl.classList.toggle("drag", on);
    document.addEventListener("dragenter", (e) => { e.preventDefault(); depth++; set(true); });
    document.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; set(false); } });
    document.addEventListener("dragover", (e) => e.preventDefault());
    document.addEventListener("drop", (e) => {
      e.preventDefault();
      depth = 0; set(false);
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handler(f);
    });
  }

  root.AugustusUI = { esc, fmtBytes, highlight, prettyJson, toast, copyText, onFileDrop };
})(window);
