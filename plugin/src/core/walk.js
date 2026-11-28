/**
 * Deep walk over strings in JSON-achtige waarden. Puur, met cycle- en
 * groottedetectie (redactie mag nooit de sessie laten crashen).
 */

const MAX_NODES = 200_000;
const MAX_DEPTH = 64;

function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Maak een nieuwe waarde waarin elke string door fn is vervangen.
 * @template T
 * @param {T} value
 * @param {(s:string)=>string} fn
 * @returns {T}
 */
export function mapStrings(value, fn) {
  const seen = new WeakSet();
  let nodes = 0;
  function visit(v, depth) {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) return v;
    if (typeof v === "string") return fn(v);
    if (v === null || typeof v !== "object") return v;
    if (seen.has(v)) return v;
    seen.add(v);
    if (Array.isArray(v)) return v.map((item) => visit(item, depth + 1));
    if (v instanceof Uint8Array || v instanceof Date || v instanceof Request || v instanceof Response) return v;
    if (!isPlainObject(v)) return v;
    const out = {};
    for (const key of Object.keys(v)) out[key] = visit(v[key], depth + 1);
    return out;
  }
  return visit(value, 0);
}

/**
 * Vervang strings in-place (voor OpenCode Message-instanties en tool-resultaten).
 * @template T
 * @param {T} value
 * @param {(s:string)=>string} fn
 * @returns {{changed:number}}
 */
export function walkMutate(value, fn) {
  const seen = new WeakSet();
  let nodes = 0;
  let changed = 0;
  function visit(v, depth) {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) return;
    if (v === null || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        if (typeof v[i] === "string") {
          const next = fn(v[i]);
          if (next !== v[i]) {
            v[i] = next;
            changed++;
          }
        } else visit(v[i], depth + 1);
      }
      return;
    }
    if (v instanceof Uint8Array || v instanceof Date || v instanceof Request || v instanceof Response) return;
    for (const key of Object.keys(v)) {
      const item = v[key];
      if (typeof item === "string") {
        const next = fn(item);
        if (next !== item) {
          try {
            v[key] = next;
            changed++;
          } catch {
            /* readonly veld: overslaan */
          }
        }
      } else visit(item, depth + 1);
    }
  }
  visit(value, 0);
  return { changed };
}
