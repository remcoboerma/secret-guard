/**
 * Exacte-waarde-registry (laag 1). Houdt per waarde ook gecodeerde varianten bij.
 * Bewuste toestand, maar geen I/O en geen host-API.
 */
import { variants } from "../core/token.js";
import { isPathLike, isPlaceholder } from "../core/validate.js";

/** @param {string} value */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * @param {{ minLength?: number, maxValues?: number }} options
 */
export function createRegistry(options = {}) {
  const minLength = options.minLength ?? 8;
  const maxValues = options.maxValues ?? 5000;
  let version = 0;
  /** @type {Array<{secret:string, forms:Array<{enc:string|null,value:string}>, meta:any}>} */
  const entries = [];
  const bySecret = new Map();
  const literals = new Map();
  let regex = null;

  function rebuild() {
    literals.clear();
    const all = [];
    for (const entry of entries) {
      for (const form of entry.forms) {
        all.push(form);
        literals.set(form.value, { secret: entry.secret, enc: form.enc, meta: entry.meta });
      }
    }
    all.sort((a, b) => b.value.length - a.value.length || a.value.localeCompare(b.value));
    regex = all.length ? new RegExp(all.map((f) => escapeRegex(f.value)).join("|"), "gi") : null;
    version++;
  }

  return {
    /** @param {string} value @param {any} meta */
    add(value, meta = {}) {
      if (typeof value !== "string" || value.length < minLength) return false;
      if (/^\d+$/.test(value) || isPlaceholder(value) || isPathLike(value)) return false;
      if (bySecret.has(value)) return false;
      if (entries.length >= maxValues) return false;
      const forms = variants(value);
      const entry = { secret: value, forms, meta };
      entries.push(entry);
      bySecret.set(value, entry);
      rebuild();
      return true;
    },
    /** @param {string} value */
    has(value) {
      return bySecret.has(value) || literals.has(value);
    },
    lookup(literal) {
      return literals.get(literal);
    },
    get version() {
      return version;
    },
    get size() {
      return entries.length;
    },
    get regex() {
      return regex;
    },
    values() {
      return entries.slice();
    },
  };
}
