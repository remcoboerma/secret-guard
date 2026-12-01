/**
 * Handmatige validatie van ctx.options. Geen schema-library, geen I/O.
 */
import { DEFAULT_UNREDACT } from "../core/policy.js";

export const DEFAULTS = Object.freeze({
  enabled: true,
  minSecretLength: 8,
  pii: false,
  actions: { default: "redact" },
  unredact: DEFAULT_UNREDACT,
  allowHosts: [],
  seedEnv: true,
  seedEnvFiles: [".env", ".env.*"],
  strictEnvFiles: false,
  scrubShellEnv: false,
  extraRules: [],
  allow: [],
  // "regex-fallback" is veiliger dan de brief-default "block": een parsefout
  // mag nooit het verzoek (en dus de sessie) laten crashen.
  onBodyParseFailure: "regex-fallback",
  failMode: "closed",
  logPath: null,
  persistVault: false,
});

const BOOL_KEYS = ["enabled", "pii", "seedEnv", "strictEnvFiles", "scrubShellEnv", "persistVault"];
const STRING_ARRAY_KEYS = ["allowHosts", "seedEnvFiles", "allow"];
const ACTIONS = new Set(["redact", "flag", "block", "skip"]);

/** @param {string} pattern @param {string} flags @returns {{ok:boolean, warning?:string}} */
export function validateUserPattern(pattern, flags = "") {
  if (typeof pattern !== "string" || pattern.length === 0 || pattern.length > 4096) return { ok: false, warning: "extraRules: invalid pattern length" };
  let compiled;
  try {
    compiled = new RegExp(pattern, flags.includes("g") ? flags : flags + "g");
  } catch (err) {
    return { ok: false, warning: "extraRules: regex compile failed" };
  }
  const warning = compiled.source.includes("(?<=") || compiled.source.includes("(?<!")
    ? "extraRules: lookbehind used (may be slow)"
    : undefined;
  // Statische heuristiek tegen geneste kwantoren: (a+)+ , (.*)* , (x{2,})+ ...
  if (/\([^()]{0,40}[+*][^()]{0,40}\)\s*[+*{]/.test(pattern)) {
    return { ok: false, warning: "extraRules: nested quantifier rejected" };
  }
  return { ok: true, warning, compiled };
}

/**
 * @param {any} raw
 * @returns {{options: typeof DEFAULTS, warnings: string[]}}
 */
export function validateOptions(raw) {
  const warnings = [];
  const options = { ...DEFAULTS, actions: { ...DEFAULTS.actions }, unredact: { ...DEFAULTS.unredact } };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { options, warnings };

  for (const key of Object.keys(raw)) {
    if (!(key in DEFAULTS)) {
      warnings.push("unknown option: " + key);
      continue;
    }
  }
  for (const key of BOOL_KEYS) {
    if (key in raw) {
      if (typeof raw[key] === "boolean") options[key] = raw[key];
      else warnings.push("invalid boolean option: " + key);
    }
  }
  if ("minSecretLength" in raw) {
    const n = raw.minSecretLength;
    if (Number.isInteger(n) && n >= 4 && n <= 512) options.minSecretLength = n;
    else warnings.push("invalid minSecretLength");
  }
  if ("actions" in raw && raw.actions && typeof raw.actions === "object") {
    for (const [name, value] of Object.entries(raw.actions)) {
      if (typeof value === "string" && ACTIONS.has(value)) options.actions[name] = value;
      else warnings.push("invalid action for " + name);
    }
  }
  if ("unredact" in raw && raw.unredact && typeof raw.unredact === "object") {
    for (const [name, value] of Object.entries(raw.unredact)) {
      const valid = typeof value === "boolean" || (typeof value === "string" &&
        ["allow", "ask", "deny", "allow-if-egress-clean", "ask-unless-env-file"].includes(value));
      if (valid) options.unredact[name] = value;
      else warnings.push("invalid unredact rule for " + name);
    }
  }
  for (const key of STRING_ARRAY_KEYS) {
    if (key in raw) {
      if (Array.isArray(raw[key]) && raw[key].every((v) => typeof v === "string")) options[key] = raw[key].slice();
      else warnings.push("invalid string array option: " + key);
    }
  }
  if ("onBodyParseFailure" in raw) {
    if (raw.onBodyParseFailure === "block" || raw.onBodyParseFailure === "regex-fallback") options.onBodyParseFailure = raw.onBodyParseFailure;
    else warnings.push("invalid onBodyParseFailure");
  }
  if ("failMode" in raw) {
    if (raw.failMode !== "closed") warnings.push("failMode must be closed; forcing closed");
  }
  if ("logPath" in raw) {
    if (raw.logPath === null || typeof raw.logPath === "string") options.logPath = raw.logPath;
    else warnings.push("invalid logPath");
  }
  if ("extraRules" in raw) {
    if (!Array.isArray(raw.extraRules)) {
      warnings.push("invalid extraRules");
    } else {
      for (const entry of raw.extraRules) {
        if (!entry || typeof entry.pattern !== "string") {
          warnings.push("extraRules: entry without pattern skipped");
          continue;
        }
        const result = validateUserPattern(entry.pattern, entry.flags || "");
        if (result.warning) warnings.push(result.warning);
        if (!result.ok) continue;
        options.extraRules.push({
          name: typeof entry.name === "string" ? entry.name : "extra",
          pattern: result.compiled,
          group: Number.isInteger(entry.valueGroup) ? entry.valueGroup : 0,
          action: ACTIONS.has(entry.action) ? entry.action : "redact",
          priority: 70,
          confidence: "medium",
          source: "user",
        });
      }
    }
  }
  return { options, warnings };
}
