/**
 * Vault: enige bewuste toestand. Closure met kleine expliciete interface.
 * De sleutel komt van buiten (keyfile.js); zonder sleutel is de vault vluchtig.
 */
import { createHmac, randomBytes } from "node:crypto";
import { computeId, formatToken } from "../core/token.js";

const LENGTHS = [8, 12, 16];

/** @param {{ key?: Uint8Array|Buffer, hmacFn?: Function }} options */
export function createVault(options = {}) {
  const key = options.key
    ? Uint8Array.from(options.key)
    : randomBytes(32);
  const hmacFn = options.hmacFn || ((k, data) => createHmac("sha256", k).update(data).digest());
  /** @type {Map<string,string>} id -> secret */
  const byId = new Map();
  /** @type {Map<string,{kind:string,enc:string|null,secret:string,matched:string}>} */
  const byToken = new Map();
  const known = new Set();

  /** @param {string} kind @param {string} secret @param {string} matched @param {string|null} enc */
  function store(kind, secret, matched = secret, enc = null) {
    if (typeof secret !== "string" || secret.length === 0) throw new TypeError("empty secret");
    if (typeof matched !== "string" || matched.length === 0) matched = secret;
    let token = null;
    for (const length of LENGTHS) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const id = computeId(secret, key, hmacFn, length, attempt);
        const owner = byId.get(id);
        if (owner && owner !== secret) break;
        byId.set(id, secret);
        token = formatToken(kind, id, enc);
        break;
      }
      if (token) break;
    }
    if (!token) throw new Error("vault id space exhausted");
    byToken.set(token, { kind, enc, secret, matched });
    known.add(secret);
    known.add(matched);
    return token;
  }

  return {
    store,
    /** @param {string} token */
    resolve(token) {
      return byToken.get(token)?.matched;
    },
    /** @param {string} token */
    resolveSecret(token) {
      return byToken.get(token)?.secret;
    },
    /** @param {string} value */
    has(value) {
      return known.has(value);
    },
    /** @param {string} token */
    hasToken(token) {
      return byToken.has(token);
    },
    get size() {
      return byToken.size;
    },
    /** Alleen metadados, geen waarden — veilig voor logging. */
    entries() {
      return [...byToken.entries()].map(([token, entry]) => ({
        token,
        kind: entry.kind,
        enc: entry.enc,
      }));
    },
  };
}
