/**
 * JSONL-logger. Schrijft nooit naar stdout/stderr en alleen naar een
 * allowlist van velden (nooit waarden).
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

const ALLOWED_KEYS = [
  "event", "kind", "token", "tool", "sessionID", "counts", "reason",
  "source", "version", "status", "bytesBefore", "bytesAfter", "values",
];

/** @param {{logPath?:string|null, stateHome?:string|undefined}} options */
export function resolveLogPath(options = {}) {
  if (typeof options.logPath === "string" && options.logPath.length > 0) return options.logPath;
  const state = options.stateHome || process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(state, "secret-guard", "events.jsonl");
}

/**
 * @param {{logPath?:string|null, stateHome?:string|undefined}} options
 */
export function createLogger(options = {}) {
  const path = resolveLogPath(options);
  let closed = false;
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, "", { flag: "a", mode: 0o600 });
  } catch {
    closed = true;
  }

  return {
    /** @param {Record<string,any>} data */
    log(data) {
      if (closed || !data || typeof data !== "object") return;
      const safe = { ts: new Date().toISOString() };
      for (const key of ALLOWED_KEYS) {
        if (key in data && data[key] !== undefined) safe[key] = data[key];
      }
      try {
        appendFileSync(path, JSON.stringify(safe) + "\n", { mode: 0o600 });
      } catch {
        closed = true;
      }
    },
    close() {
      closed = true;
    },
  };
}
