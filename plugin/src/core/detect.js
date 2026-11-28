/**
 * Detectie: pure functie, geen I/O. Lagen: registry -> formaat -> structureel
 * -> contextueel -> optioneel PII -> gebruikersregels.
 */
import { findTokens } from "./token.js";
import { dedupeFindings } from "./spans.js";
import { FORMAT_RULES } from "./rules.js";

const MAX_SINGLE_SCAN = 4 * 1024 * 1024;
const WINDOW = 256 * 1024;
const OVERLAP = 4 * 1024;
const EXTRA_WINDOW = 64 * 1024;
const EXTRA_OVERLAP = 512;
const ALNUM = /[A-Za-z0-9]/;

/** @param {string} text @param {number} start @param {number} end */
function boundaryOk(text, start, end) {
  if (start > 0 && ALNUM.test(text[start - 1])) return false;
  if (end < text.length && ALNUM.test(text[end])) return false;
  return true;
}

/** @param {RegExp|string} pattern @param {string|undefined} flags */
function getRegex(pattern, flags) {
  if (pattern instanceof RegExp) {
    pattern.lastIndex = 0;
    return pattern;
  }
  return new RegExp(String(pattern), flags || "gi");
}

/** @param {RegExpExecArray} m @param {number|number[]|undefined} group */
function extractValue(m, group) {
  if (group === undefined || group === 0) return { value: m[0], valueStart: m.index };
  const groups = Array.isArray(group) ? group : [group];
  for (const g of groups) {
    const value = m[g];
    if (typeof value === "string" && value.length > 0) {
      return { value, valueStart: m.index + m[0].lastIndexOf(value) };
    }
  }
  return null;
}

/** @param {string} value */
function classifyKind(value) {
  for (const rule of FORMAT_RULES) {
    const re = getRegex(rule.pattern, rule.flags);
    re.lastIndex = 0;
    if (re.test(value)) return rule.kind;
  }
  return "secret";
}

/**
 * @param {string} text
 * @param {{kind:string,id:string,enc:string|null,start:number,end:number}[]} tokens
 * @param {number} start @param {number} end
 */
function tokenFree(text, tokens, start, end) {
  for (const token of tokens) {
    if (token.end <= start) continue;
    if (token.start >= end) break;
    if (start < token.end && token.start < end) return false;
  }
  return true;
}

/**
 * @param {string} text @param {number} from @param {number} to
 * @param {import('./rules.js').Rule[]} rules
 * @param {any} registry
 * @param {any[]} tokens
 * @param {any} options
 */
function detectWindow(text, from, to, rules, registry, tokens, options) {
  const out = [];
  const minLength = options.minValueLength ?? 4;

  /** @param {number} start @param {number} end @param {number} valueStart @param {number} valueEnd @param {string} kind @param {number} priority @param {string} action @param {string|null} enc @param {string|undefined} secret @param {string} source */
  function push(start, end, valueStart, valueEnd, kind, priority, action, enc, secret, source) {
    if (valueEnd <= valueStart) return;
    if (valueEnd - valueStart < minLength) return;
    if (!tokenFree(text, tokens, valueStart, valueEnd)) return;
    if (!boundaryOk(text, valueStart, valueEnd)) return;
    out.push({ kind, start, end, valueStart, valueEnd, priority, action, enc: enc || null, secret: secret ?? text.slice(valueStart, valueEnd), source });
  }

  // Laag 1: exacte waarden + varianten.
  if (registry && registry.regex) {
    const re = registry.regex;
    re.lastIndex = from;
    let m;
    while ((m = re.exec(text)) !== null && m.index < to) {
      const literal = m[0];
      const entry = registry.lookup(literal);
      re.lastIndex = m.index + Math.max(1, literal.length);
      if (!entry) continue;
      const kind = classifyKind(entry.secret);
      push(m.index, m.index + literal.length, m.index, m.index + literal.length, kind, 100, "redact", entry.enc, entry.secret, "registry");
    }
  }

  // Lagen 2-5: formaat, structureel, contextueel, PII.
  for (const rule of rules) {
    if (typeof rule.match === "function") {
      for (const found of rule.match(text, from, to)) {
        push(found.start, found.end, found.valueStart, found.valueEnd, rule.kind, rule.priority, rule.action, null, found.secret, rule.id);
      }
      continue;
    }
    if (!rule.pattern) continue;
    const re = getRegex(rule.pattern, rule.flags);
    re.lastIndex = from;
    let m;
    while ((m = re.exec(text)) !== null && m.index < to) {
      const extracted = extractValue(m, rule.group);
      re.lastIndex = m.index + Math.max(1, m[0].length);
      if (!extracted) continue;
      if (typeof rule.validate === "function" && !rule.validate(extracted.value)) continue;
      push(m.index, m.index + m[0].length, extracted.valueStart, extracted.valueStart + extracted.value.length, rule.kind, rule.priority, rule.action, null, extracted.value, rule.id);
    }
  }
  return out;
}

/**
 * Gebruikersregels: chunks van maximaal 64 KiB met 512 bytes overlap.
 * @param {string} text @param {import('./rules.js').Rule[]} rules @param {any[]} tokens @param {any} options
 */
function detectExtra(text, rules, tokens, options) {
  const extra = rules.filter((r) => r.source === "user");
  if (extra.length === 0) return [];
  const out = [];
  for (let from = 0; from < text.length; from += EXTRA_WINDOW - EXTRA_OVERLAP) {
    const to = Math.min(text.length, from + EXTRA_WINDOW);
    out.push(...detectWindow(text, from, to, extra, null, tokens, options));
    if (to === text.length) break;
  }
  return out;
}

/**
 * @param {string} text
 * @param {import('./rules.js').Rule[]} ruleset
 * @param {any} registry
 * @param {{minValueLength?:number}} options
 * @returns {import('./spans.js').Finding[]}
 */
export function detect(text, ruleset = [], registry = null, options = {}) {
  if (typeof text !== "string") throw new TypeError("detect expects a string");
  const tokens = findTokens(text);
  const rules = ruleset.filter((r) => r.source !== "user");
  const findings = [];
  if (text.length <= MAX_SINGLE_SCAN) {
    findings.push(...detectWindow(text, 0, text.length, rules, registry, tokens, options));
  } else {
    for (let from = 0; from < text.length; from += WINDOW - OVERLAP) {
      const to = Math.min(text.length, from + WINDOW);
      findings.push(...detectWindow(text, from, to, rules, registry, tokens, options));
      if (to === text.length) break;
    }
  }
  findings.push(...detectExtra(text, ruleset, tokens, options));
  return dedupeFindings(findings);
}
