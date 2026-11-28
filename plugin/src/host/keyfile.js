/**
 * HMAC-sleutelbestand: 32 willekeurige bytes, modus 0600, stabiel over
 * procesherstarts. Geen waarden van secrets worden opgeslagen.
 */
import { existsSync, mkdirSync, openSync, readFileSync, writeSync, closeSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";

/** @param {{stateHome?:string|undefined}} options */
export function keyPath(options = {}) {
  const state = options.stateHome || process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(state, "secret-guard", "hmac.key");
}

/**
 * @param {{stateHome?:string|undefined, log?:{log:Function}}} options
 * @returns {Uint8Array}
 */
export function loadKey(options = {}) {
  const path = keyPath(options);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const existed = existsSync(path);
  if (existed) {
    const bytes = new Uint8Array(readFileSync(path));
    if (bytes.length >= 32) {
      try {
        chmodSync(path, 0o600);
      } catch {
        /* eigen bestand, meestal al 0600 */
      }
      return bytes.subarray(0, 32);
    }
    options.log?.log({ event: "keyfile", reason: "invalid length, regenerated" });
  }
  const bytes = randomBytes(32);
  const fd = openSync(path, existed ? "w" : "wx", 0o600);
  try {
    writeSync(fd, bytes);
  } finally {
    closeSync(fd);
  }
  return Uint8Array.from(bytes);
}
