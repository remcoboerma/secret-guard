/**
 * Policy voor terugzetten in tool-input (sectie 6.6). Puur.
 * @typedef {'allow'|'ask'|'deny'} Effect
 */
import { analyze, hostAllowed } from "./egress.js";

export const DEFAULT_UNREDACT = Object.freeze({
  shell: "allow-if-egress-clean",
  edit: "ask-unless-env-file",
  write: "ask-unless-env-file",
  "*": "deny",
});

/** @param {any} input */
function pathOf(input) {
  if (!input || typeof input !== "object") return "";
  for (const key of ["path", "file_path", "filePath", "file", "filename"]) {
    if (typeof input[key] === "string") return input[key];
  }
  return "";
}

/** @param {any} input */
function commandOf(input) {
  if (!input || typeof input !== "object") return "";
  for (const key of ["command", "cmd", "script", "code"]) {
    if (typeof input[key] === "string") return input[key];
  }
  return "";
}

/** @param {string} path */
export function isEnvFile(path) {
  const base = String(path).split(/[\\/]/).pop() || "";
  return base === ".env" || base.startsWith(".env.") || base.endsWith(".secret");
}

/**
 * @param {string} tool
 * @param {any} input
 * @param {{unredact?:Record<string,string|boolean>, allowHosts?:string[]}} options
 * @returns {{effect:Effect, reason:string, hosts?:string[], reasons?:string[]}}
 */
export function decide(tool, input, options = {}) {
  const rules = { ...DEFAULT_UNREDACT, ...(options.unredact || {}) };
  let mode = rules[tool] ?? rules["*"] ?? "deny";
  if (mode === true) mode = "allow";
  if (mode === false) mode = "deny";

  if (mode === "allow") return { effect: "allow", reason: "explicit-allow" };
  if (mode === "deny") return { effect: "deny", reason: "explicit-deny" };
  if (mode === "ask") return { effect: "ask", reason: "explicit-ask" };

  if (mode === "allow-if-egress-clean") {
    const info = analyze(commandOf(input));
    if (!info.network) return { effect: "allow", reason: "egress-clean" };
    const unknown = info.hosts.filter((host) => !hostAllowed(host, options.allowHosts || []));
    if (info.hosts.length > 0 && unknown.length === 0) return { effect: "allow", reason: "hosts-allowed" };
    return { effect: "ask", reason: "network-command", hosts: unknown.length ? unknown : info.hosts, reasons: info.reasons };
  }

  if (mode === "ask-unless-env-file") {
    if (isEnvFile(pathOf(input))) return { effect: "allow", reason: "env-file" };
    return { effect: "ask", reason: "write-outside-env-file" };
  }

  return { effect: "deny", reason: "unknown-mode" };
}
