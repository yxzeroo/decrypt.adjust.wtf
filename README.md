# Augustus Config Decrypt

A static, client-side page that decrypts Augustus `.json` configs and can optionally unprotect them. There's no backend. Open `index.html` directly or host the folder anywhere static (GitHub Pages, etc.).

## How it works

These details come from `net.augustus.config.ModuleConfigStorage` and `ConfigFormatV2`:

- **Encrypted file layout:** a 4-byte magic `AE 53 01 00`, followed by `AES/ECB/PKCS5Padding` of the UTF-8 JSON. The key is the client's static 32-byte `aesKey` (AES-256). A file without the magic is plain JSON, and the client loads it as-is, so the decrypted output works in the client.
- **Protection:** `Config_Header.Config_Editable`. When it is `"false"`, the ClickGUI hides module settings and disables Save/Create. **Unprotect** rewrites only that value to `"true"` and leaves every other byte of the decrypted JSON unchanged.
- **Spoof Author:** sets `Config_Header.Config_Author`, the name the config list shows as "Updated … by *author*". For protected configs, the client also uses it to decide who may share the config. If the key is missing, it is appended at the end of the header, because the client reads header values by position.
- **Advanced → Custom AES key:** for configs encrypted with a different key, for example one pushed by the server through `ConfigEncryptionKeyPacket`. The field accepts hex, base64, or a Java byte array.

## Files

- `index.html`, `app.js`: the decrypter (file handling, unprotect, preview and download).
- `configs.html`, `configs.js`: the config library, grouped by server or anticheat. It renders from `configs/manifest.js`.
- `configs/<category>/*.json`: ready-to-use configs. Each one is decrypted to plain JSON, has `Config_Editable: "true"` and `Config_Author: "esound"`, and is otherwise byte-identical to the source.
  - Servers: `hypixel/` (v1, v2), `blocksmc/`, `minemen/`
  - Anticheats: `grim/` (normal, reach), `polar/` (tuned on Mineberry)
- `configs/manifest.js`: the metadata `configs.html` uses (category, file, size, sha256, save date, enabled modules). It's a `.js` file rather than JSON so the page also works from `file://`.
- `aes.js`: a pure-JS AES block decrypt plus the Augustus container format. WebCrypto has no ECB mode, which is why it's needed.
- `style.css`: shared styles in the ClickGUI palette.
- `assets/`: the Augustus logo and favicon, plus Rubik (OFL), all taken from the client resources.

To use a config, put it in `augustus/configs/` inside your game folder, then click **Load** in the ClickGUI config tab.
