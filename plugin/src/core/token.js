/**
 * Tokengrammatica en encoding-varianten. Puur: geen imports, geen host.
 *
 * Grammatica: [[REDACTED:<kind>:<id>[~<enc>]]]
 *   kind = [a-z0-9_]{2,24}, id = 8/12/16 hex, enc = b64|b64u|url|hex|json
 */

/** @typedef {{ kind: string, id: string, enc: string|null, start: number, end: number, raw: string }} TokenMatch */

const KIND = "[a-z0-9_]{2,24}";
const ID = "[0-9a-f]{8}(?:[0-9a-f]{4}){0,2}";
const ENC = "(?:b64|b64u|url|hex|json)";
export const TOKEN_SOURCE = `\\[\\[REDACTED:${KIND}:${ID}(?:~${ENC})?\\]\\]`;
export const TOKEN_RE = new RegExp(TOKEN_SOURCE, "g");
export const TOKEN_EXACT_RE = new RegExp(`^${TOKEN_SOURCE}$`);
export const VALID_ENCODINGS = Object.freeze(["b64", "b64u", "url", "hex", "json"]);

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64U = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** @param {string} kind @param {string} id @param {string|null|undefined} enc */
export function formatToken(kind, id, enc = null) {
  if (!/^[a-z0-9_]{2,24}$/.test(kind)) throw new TypeError("invalid token kind");
  if (!/^(?:[0-9a-f]{8}|[0-9a-f]{12}|[0-9a-f]{16})$/.test(id)) throw new TypeError("invalid token id");
  if (enc && !VALID_ENCODINGS.includes(enc)) throw new TypeError("invalid token encoding");
  return `[[REDACTED:${kind}:${id}${enc ? "~" + enc : ""}]]`;
}

/** @param {string} text */
export function parseToken(text) {
  if (!TOKEN_EXACT_RE.test(text)) return null;
  const body = text.slice(2, -2).replace(/^REDACTED:/, "");
  const [head, enc] = body.split("~");
  const split = head.lastIndexOf(":");
  return { kind: head.slice(0, split), id: head.slice(split + 1), enc: enc || null };
}

/** @param {string} text @returns {TokenMatch[]} */
export function findTokens(text) {
  TOKEN_RE.lastIndex = 0;
  const out = [];
  let m;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    out.push({ kind: parseToken(m[0]).kind, id: parseToken(m[0]).id, enc: parseToken(m[0]).enc, start: m.index, end: m.index + m[0].length, raw: m[0] });
  }
  return out;
}

/** @param {string} text @param {number} start @param {number} end */
export function overlapsToken(text, start, end) {
  for (const token of findTokens(text)) {
    if (start < token.end && token.start < end) return true;
  }
  return false;
}

/** @param {Uint8Array} bytes @param {string} alphabet */
function toBase64(bytes, alphabet = B64) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? alphabet[n & 63] : "=";
  }
  return out;
}

/** @param {string} text @param {string} alphabet */
function fromBase64(text, alphabet) {
  const clean = text.replace(/=+$/, "");
  const bytes = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (alphabet.indexOf(clean[i]) << 18) |
      ((alphabet.indexOf(clean[i + 1] || "A") << 12)) |
      ((alphabet.indexOf(clean[i + 2] || "A") << 6)) |
      alphabet.indexOf(clean[i + 3] || "A");
    bytes.push((n >> 16) & 255);
    if (i + 2 < clean.length) bytes.push((n >> 8) & 255);
    if (i + 3 < clean.length) bytes.push(n & 255);
  }
  return Uint8Array.from(bytes);
}

/** @param {Uint8Array} bytes */
function toHex(bytes) {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/**
 * Alle gecodeerde vormen van een waarde, inclusief de ruwe waarde.
 * @param {string} value
 * @returns {Array<{enc: string|null, value: string}>}
 */
export function variants(value) {
  if (typeof value !== "string" || value.length === 0) return [];
  const bytes = encoder.encode(value);
  const plain = toBase64(bytes, B64);
  const urlSafe = plain.replace(/\+/g, "-").replace(/\//g, "_");
  const forms = [
    { enc: null, value },
    { enc: "b64", value: plain },
    { enc: "b64", value: plain.replace(/=+$/, "") },
    { enc: "b64u", value: urlSafe },
    { enc: "b64u", value: urlSafe.replace(/=+$/, "") },
    { enc: "url", value: encodeURIComponent(value) },
    { enc: "hex", value: toHex(bytes) },
    { enc: "json", value: JSON.stringify(value).slice(1, -1) },
  ];
  const seen = new Set();
  return forms.filter((form) => {
    if (!form.value || seen.has(form.value)) return false;
    seen.add(form.value);
    return true;
  });
}

/** @param {string|null} enc @param {string} value */
export function decodeVariant(enc, value) {
  if (!enc) return value;
  if (enc === "b64") return decoder.decode(fromBase64(value, B64));
  if (enc === "b64u") return decoder.decode(fromBase64(value, B64U));
  if (enc === "url") return decodeURIComponent(value);
  if (enc === "hex") {
    const bytes = new Uint8Array(value.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
    return decoder.decode(bytes);
  }
  if (enc === "json") return JSON.parse('"' + value + '"');
  throw new TypeError("invalid token encoding");
}

/**
 * Gesleutelde id. hmacFn(keyBytes, valueBytes) -> Uint8Array|Buffer.
 * @param {string} value
 * @param {Uint8Array} key
 * @param {(key: Uint8Array, data: Uint8Array) => Uint8Array} hmacFn
 * @param {number} length 8, 12 of 16
 * @param {number} attempt
 */
export function computeId(value, key, hmacFn, length = 8, attempt = 0) {
  if (![8, 12, 16].includes(length)) throw new TypeError("invalid id length");
  const data = attempt === 0 ? encoder.encode(value) : encoder.encode(value + "\u0000" + attempt);
  const digest = hmacFn(key, data);
  return toHex(Uint8Array.from(digest)).slice(0, length);
}
