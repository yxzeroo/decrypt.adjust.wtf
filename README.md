# Augustus Config Decrypt

A static, client-side site that decrypts Augustus `.json` configs, which it can also unprotect or re-author, and the category and module exports the ClickGUI copies to the clipboard. There's no backend. Open `index.html` directly or host the folder anywhere static (GitHub Pages, etc.).

## How it works

These details come from `net.augustus.config.ModuleConfigStorage` and `ConfigFormatV2`:

- **Encrypted file layout:** a 4-byte magic `AE 53 01 00`, followed by `AES/ECB/PKCS5Padding` of the UTF-8 JSON. The key is the client's static 32-byte `aesKey` (AES-256). A file without the magic is plain JSON, and the client loads it as-is, so the decrypted output works in the client.
- **Protection:** `Config_Header.Config_Editable`. When it is `"false"`, the ClickGUI hides module settings and disables Save/Create. **Unprotect** rewrites only that value to `"true"` and leaves every other byte of the decrypted JSON unchanged.
- **Spoof Author:** sets `Config_Header.Config_Author`, the name the config list shows as "Updated … by *author*". For protected configs, the client also uses it to decide who may share the config. If the key is missing, it is appended at the end of the header, because the client reads header values by position.
- **Advanced → Custom AES key:** for configs encrypted with a different key, for example one pushed by the server through `ConfigEncryptionKeyPacket`. The field accepts hex, base64, or a Java byte array.

### Category / module exports (`category.html`)

These are the strings the ClickGUI's **Export Settings** puts on the clipboard. The format comes from `net.augustus.config.ClipboardConfigCodec`:

- **Format:** `Name_<NAME>_<base64>`. The Base64 decodes to the same `AE 53 01 00` magic, followed by `AES/CBC/PKCS5Padding` with an all-zero IV (`PaddedAesCipher`) and the same built-in key. Note that this is CBC, while config files use ECB.
- **Contents:** `{"ModuleOrCategoryName": "<NAME>", "Values": {…}}` in compact Gson. `<NAME>` is a category (`COMBAT`, `LEGIT`, `LATENCY`, `MOVEMENT`, `PLAYER`, `RENDER`, `WORLD`, `MISC`, `FUN`), a module, or a setting group.
- **Importing:** the client's import also accepts the decrypted JSON directly. Copy it, right-click the matching category or module, and choose **Import Settings**. The name has to match.
- **Input:** a paste, the **Paste from clipboard** button, or a dropped or opened `.txt`/`.json` file. Line breaks in the paste are ignored.
- **Pretty Print:** re-indents the output without re-parsing it, so numbers like `1.0` keep their exact form.

## Files

- `index.html`, `app.js`: the config file decrypter (file handling, unprotect, author spoofing, preview and download).
- `category.html`, `category.js`: the clipboard export decrypter for categories, modules and setting groups.
- `ui.js`: shared UI helpers (escaping, JSON highlighting, pretty printer, toasts, copy, file drop).
- `configs.html`, `configs.js`: the config library, grouped by server or anticheat. It renders from `configs/manifest.js`.
- `configs/<category>/*.json`: ready-to-use configs. Each one is decrypted to plain JSON, has `Config_Editable: "true"` and `Config_Author: "esound"`, and is otherwise byte-identical to the source.
  - Servers: `hypixel/` (v1, v2), `blocksmc/`, `minemen/`
  - Anticheats: `grim/` (normal, reach), `polar/` (tuned on Mineberry)
- `configs/manifest.js`: the metadata `configs.html` uses (category, file, size, sha256, save date, enabled modules). It's a `.js` file rather than JSON so the page also works from `file://`.
- `aes.js`: pure-JS AES block decryption with ECB and CBC modes, plus both Augustus container formats (config files and `Name_…_` exports). WebCrypto has no ECB mode, which is why it's needed.
- `style.css`: shared styles in the ClickGUI palette.
- `assets/`: the Augustus logo and favicon, plus Rubik (OFL), all taken from the client resources.

To use a config, put it in `augustus/configs/` inside your game folder, then click **Load** in the ClickGUI config tab.
