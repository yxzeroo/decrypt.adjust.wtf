/*
 * Minimal AES block decryption (128/192/256-bit keys) + the Augustus config
 * container format. Pure JS so it works offline and from file:// — WebCrypto
 * has no ECB mode, which is what Augustus uses.
 *
 * Augustus config file layout (net.augustus.config.ModuleConfigStorage):
 *   bytes 0..3   magic  AE 53 01 00
 *   bytes 4..    AES/ECB/PKCS5Padding( UTF-8 JSON text )
 * Files without the magic are plain JSON and are loaded as-is by the client.
 */
(function (root) {
  "use strict";

  // ---- tables ---------------------------------------------------------------
  const SBOX = new Uint8Array(256);
  const INV_SBOX = new Uint8Array(256);
  const TD0 = new Uint32Array(256), TD1 = new Uint32Array(256),
        TD2 = new Uint32Array(256), TD3 = new Uint32Array(256);

  const xtime = (b) => ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 0xff;
  const gmul = (a, b) => {
    let r = 0;
    while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
    return r;
  };
  const rotl8 = (x, s) => ((x << s) | (x >>> (8 - s))) & 0xff;

  // S-box via GF(2^8) generator walk (p *= 3, q /= 3), then the affine map.
  (function buildSbox() {
    let p = 1, q = 1;
    do {
      p = p ^ xtime(p);
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      SBOX[p] = (q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4) ^ 0x63) & 0xff;
    } while (p !== 1);
    SBOX[0] = 0x63;
    for (let i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i;
  })();

  // Decryption T-tables: InvSubBytes + InvMixColumns (column word, big-endian).
  for (let x = 0; x < 256; x++) {
    const s = INV_SBOX[x];
    const t = ((gmul(s, 14) << 24) | (gmul(s, 9) << 16) | (gmul(s, 13) << 8) | gmul(s, 11)) >>> 0;
    TD0[x] = t;
    TD1[x] = ((t >>> 8) | (t << 24)) >>> 0;
    TD2[x] = ((t >>> 16) | (t << 16)) >>> 0;
    TD3[x] = ((t >>> 24) | (t << 8)) >>> 0;
  }

  // ---- key schedule -----------------------------------------------------------
  function expandDecryptKey(key) {
    const nk = key.length / 4;
    if (![4, 6, 8].includes(nk)) throw new Error("AES key must be 16, 24 or 32 bytes");
    const nr = nk + 6;
    const total = 4 * (nr + 1);
    const ek = new Uint32Array(total);
    for (let i = 0; i < nk; i++) {
      ek[i] = ((key[4 * i] << 24) | (key[4 * i + 1] << 16) | (key[4 * i + 2] << 8) | key[4 * i + 3]) >>> 0;
    }
    let rcon = 1;
    for (let i = nk; i < total; i++) {
      let t = ek[i - 1];
      if (i % nk === 0) {
        t = ((t << 8) | (t >>> 24)) >>> 0;
        t = ((SBOX[t >>> 24] << 24) | (SBOX[(t >>> 16) & 255] << 16) | (SBOX[(t >>> 8) & 255] << 8) | SBOX[t & 255]) ^ (rcon << 24);
        rcon = xtime(rcon);
      } else if (nk > 6 && i % nk === 4) {
        t = (SBOX[t >>> 24] << 24) | (SBOX[(t >>> 16) & 255] << 16) | (SBOX[(t >>> 8) & 255] << 8) | SBOX[t & 255];
      }
      ek[i] = (ek[i - nk] ^ t) >>> 0;
    }
    // Equivalent inverse cipher: reverse round order, InvMixColumns on inner rounds.
    const dk = new Uint32Array(total);
    for (let r = 0; r <= nr; r++) {
      for (let c = 0; c < 4; c++) {
        const w = ek[4 * (nr - r) + c];
        dk[4 * r + c] = (r === 0 || r === nr)
          ? w
          : (TD0[SBOX[w >>> 24]] ^ TD1[SBOX[(w >>> 16) & 255]] ^ TD2[SBOX[(w >>> 8) & 255]] ^ TD3[SBOX[w & 255]]) >>> 0;
      }
    }
    return { dk, nr };
  }

  // ---- raw AES block decryption (no mode, no padding) ------------------------
  function decryptBlocks(data, key) {
    if (data.length === 0 || data.length % 16 !== 0) {
      throw new Error("Ciphertext length is not a multiple of 16 — data is truncated or not from Augustus");
    }
    const { dk, nr } = expandDecryptKey(key);
    const out = new Uint8Array(data.length);
    const last = 4 * nr;

    for (let off = 0; off < data.length; off += 16) {
      let s0 = ((data[off] << 24) | (data[off + 1] << 16) | (data[off + 2] << 8) | data[off + 3]) ^ dk[0];
      let s1 = ((data[off + 4] << 24) | (data[off + 5] << 16) | (data[off + 6] << 8) | data[off + 7]) ^ dk[1];
      let s2 = ((data[off + 8] << 24) | (data[off + 9] << 16) | (data[off + 10] << 8) | data[off + 11]) ^ dk[2];
      let s3 = ((data[off + 12] << 24) | (data[off + 13] << 16) | (data[off + 14] << 8) | data[off + 15]) ^ dk[3];

      let k = 4;
      for (let r = 1; r < nr; r++, k += 4) {
        const t0 = TD0[s0 >>> 24] ^ TD1[(s3 >>> 16) & 255] ^ TD2[(s2 >>> 8) & 255] ^ TD3[s1 & 255] ^ dk[k];
        const t1 = TD0[s1 >>> 24] ^ TD1[(s0 >>> 16) & 255] ^ TD2[(s3 >>> 8) & 255] ^ TD3[s2 & 255] ^ dk[k + 1];
        const t2 = TD0[s2 >>> 24] ^ TD1[(s1 >>> 16) & 255] ^ TD2[(s0 >>> 8) & 255] ^ TD3[s3 & 255] ^ dk[k + 2];
        const t3 = TD0[s3 >>> 24] ^ TD1[(s2 >>> 16) & 255] ^ TD2[(s1 >>> 8) & 255] ^ TD3[s0 & 255] ^ dk[k + 3];
        s0 = t0; s1 = t1; s2 = t2; s3 = t3;
      }

      const o0 = ((INV_SBOX[s0 >>> 24] << 24) | (INV_SBOX[(s3 >>> 16) & 255] << 16) | (INV_SBOX[(s2 >>> 8) & 255] << 8) | INV_SBOX[s1 & 255]) ^ dk[last];
      const o1 = ((INV_SBOX[s1 >>> 24] << 24) | (INV_SBOX[(s0 >>> 16) & 255] << 16) | (INV_SBOX[(s3 >>> 8) & 255] << 8) | INV_SBOX[s2 & 255]) ^ dk[last + 1];
      const o2 = ((INV_SBOX[s2 >>> 24] << 24) | (INV_SBOX[(s1 >>> 16) & 255] << 16) | (INV_SBOX[(s0 >>> 8) & 255] << 8) | INV_SBOX[s3 & 255]) ^ dk[last + 2];
      const o3 = ((INV_SBOX[s3 >>> 24] << 24) | (INV_SBOX[(s2 >>> 16) & 255] << 16) | (INV_SBOX[(s1 >>> 8) & 255] << 8) | INV_SBOX[s0 & 255]) ^ dk[last + 3];

      out[off] = o0 >>> 24; out[off + 1] = o0 >>> 16; out[off + 2] = o0 >>> 8; out[off + 3] = o0;
      out[off + 4] = o1 >>> 24; out[off + 5] = o1 >>> 16; out[off + 6] = o1 >>> 8; out[off + 7] = o1;
      out[off + 8] = o2 >>> 24; out[off + 9] = o2 >>> 16; out[off + 10] = o2 >>> 8; out[off + 11] = o2;
      out[off + 12] = o3 >>> 24; out[off + 13] = o3 >>> 16; out[off + 14] = o3 >>> 8; out[off + 15] = o3;
    }
    return out;
  }

  function pkcs5Unpad(out) {
    const pad = out[out.length - 1];
    let ok = pad >= 1 && pad <= 16;
    for (let i = out.length - pad; ok && i < out.length; i++) if (out[i] !== pad) ok = false;
    if (!ok) throw new Error("Bad padding — wrong key (this data may use a different server key)");
    return out.subarray(0, out.length - pad);
  }

  // AES/ECB/PKCS5Padding — .json config files (ConfigAesCipher)
  function aesEcbDecrypt(data, key) {
    return pkcs5Unpad(decryptBlocks(data, key));
  }

  // AES/CBC/PKCS5Padding — clipboard exports (PaddedAesCipher, all-zero IV)
  function aesCbcDecrypt(data, key, iv) {
    const out = decryptBlocks(data, key);
    const prev = iv || new Uint8Array(16);
    for (let i = 0; i < 16; i++) out[i] ^= prev[i];
    for (let i = 16; i < out.length; i++) out[i] ^= data[i - 16];
    return pkcs5Unpad(out);
  }

  // ---- Augustus container ---------------------------------------------------
  const MAGIC = [0xae, 0x53, 0x01, 0x00];

  // net.augustus.config.ModuleConfigStorage.aesKey (Java signed bytes)
  const DEFAULT_KEY = Uint8Array.from([
    114, -27, 95, -64, 18, -101, 73, -38, 126, -9, 44, -87, 61, -122, 7, -55,
    89, -16, 35, -78, 103, -41, 52, -94, 67, -128, 21, -63, 98, -11, 76, -49,
  ], (b) => b & 0xff);

  function hasMagic(bytes) {
    if (bytes.length < MAGIC.length) return false;
    for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC[i]) return false;
    return true;
  }

  /** Returns { encrypted: bool, plain: Uint8Array } */
  function decodeConfigBytes(bytes, key) {
    if (!hasMagic(bytes)) return { encrypted: false, plain: bytes };
    return { encrypted: true, plain: aesEcbDecrypt(bytes.subarray(MAGIC.length), key || DEFAULT_KEY) };
  }

  // ---- clipboard exports (net.augustus.config.ClipboardConfigCodec) ----------
  // Category / module / setting-group exports look like
  //   Name_<NAME>_<base64( AE 53 01 00 || AES-CBC(json) )>
  // The client also accepts the bare JSON (or bare base64-less bytes) on import.
  const CATEGORIES = ["COMBAT", "LEGIT", "LATENCY", "MOVEMENT", "PLAYER", "RENDER", "WORLD", "MISC", "FUN"];

  function base64ToBytes(s) {
    let t = s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t)) throw new Error("Payload after the name isn't valid Base64");
    t = t.replace(/=+$/, "");
    if (t.length % 4 === 1) throw new Error("Base64 payload is truncated");
    t += "===".slice((t.length + 3) % 4);
    const bin = atob(t);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /**
   * Mirrors ClipboardConfigCodec.decodePayload().
   * Returns { name: string|null, wrapped: bool, encrypted: bool, plain: Uint8Array }
   */
  function decodeClipboardText(text, key) {
    let s = String(text).replace(/^﻿/, "").trim();
    let name = null, bytes;
    if (s.startsWith("Name_")) {
      // The client takes everything after the 2nd underscore. Base64 never
      // contains "_", so the payload is after the LAST underscore — same result
      // for normal names, and still works if a name contains an underscore.
      const cut = s.lastIndexOf("_");
      if (cut <= 4) throw new Error('Missing payload after "Name_<name>_"');
      name = s.slice(5, cut);
      bytes = base64ToBytes(s.slice(cut + 1));
    } else {
      bytes = new TextEncoder().encode(s);
    }
    if (!hasMagic(bytes)) return { name, wrapped: name !== null, encrypted: false, plain: bytes };
    return { name, wrapped: name !== null, encrypted: true, plain: aesCbcDecrypt(bytes.subarray(MAGIC.length), key || DEFAULT_KEY) };
  }

  /** Accepts hex ("72e55f…"), base64, or a Java byte array ("114, -27, 95, …"). */
  function parseKey(text) {
    const t = String(text || "").trim().replace(/^new\s+byte\s*\[\s*\]\s*/i, "").replace(/[{};]/g, "").trim();
    if (!t) return null;
    let bytes = null;
    const hex = t.replace(/^0x/i, "").replace(/[\s:]/g, "");
    if (!/,/.test(t) && /^[0-9a-f]+$/i.test(hex) && hex.length % 2 === 0) {
      const h = hex;
      bytes = new Uint8Array(h.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16);
    } else if (/,/.test(t)) {
      const parts = t.split(/[\s,]+/).filter(Boolean).map(Number);
      if (parts.some((n) => !Number.isInteger(n) || n < -128 || n > 255)) throw new Error("Key byte array has invalid values");
      bytes = Uint8Array.from(parts, (n) => n & 0xff);
    } else {
      try {
        const bin = atob(t.replace(/-/g, "+").replace(/_/g, "/"));
        bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      } catch (e) {
        throw new Error("Key isn't valid hex, base64 or a byte array");
      }
    }
    if (![16, 24, 32].includes(bytes.length)) throw new Error("Key must be 16, 24 or 32 bytes (got " + bytes.length + ")");
    return bytes;
  }

  const api = { aesEcbDecrypt, aesCbcDecrypt, decodeConfigBytes, decodeClipboardText, hasMagic, parseKey, DEFAULT_KEY, MAGIC, CATEGORIES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AugustusCrypto = api;
})(typeof window !== "undefined" ? window : globalThis);
