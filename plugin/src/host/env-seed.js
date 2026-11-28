/**
 * Seed de exacte-waarde-registry uit omgeving en .env*-bestanden.
 * Logt alleen tellingen, nooit waarden.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isSensitiveName } from "../core/validate.js";
import { detect } from "../core/detect.js";
import { FORMAT_RULES } from "../core/rules.js";

/**
 * @param {string} value
 */
function looksLikeSecret(value) {
  if (typeof value !== "string" || value.length < 8) return false;
  return detect(value, FORMAT_RULES).length > 0;
}

/** @param {string} pattern @param {string} name */
function matchesFilePattern(pattern, name) {
  if (pattern === name) return true;
  if (pattern.endsWith(".*")) return name.startsWith(pattern.slice(0, -1));
  if (pattern.includes("*")) {
    const re = new RegExp("^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
    return re.test(name);
  }
  return false;
}

/**
 * @param {any} registry
 * @param {typeof import('../host/config.js').DEFAULTS} options
 * @param {{env?:Record<string,string|undefined>, directory?:string, log?:{log:Function}}} deps
 */
export function seedRegistry(registry, options, deps = {}) {
  const env = deps.env || process.env;
  const counts = { envVars: 0, envFiles: 0, values: 0 };

  if (options.seedEnv) {
    for (const [name, value] of Object.entries(env)) {
      if (typeof value !== "string") continue;
      if (!isSensitiveName(name) && !looksLikeSecret(value)) continue;
      if (registry.add(value, { name, source: "env" })) counts.values++;
      counts.envVars++;
    }
  }

  if (options.seedEnvFiles && deps.directory) {
    let names = [];
    try {
      names = readdirSync(deps.directory);
    } catch {
      names = [];
    }
    const candidates = names.filter((name) =>
      options.seedEnvFiles.some((pattern) => matchesFilePattern(pattern, name)),
    );
    for (const name of candidates) {
      const path = join(deps.directory, name);
      try {
        if (!statSync(path).isFile()) continue;
        const text = readFileSync(path, "utf8");
        counts.envFiles++;
        for (const line of text.split(/\r?\n/)) {
          const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*?)\s*$/.exec(line);
          if (!match) continue;
          const key = match[1];
          let value = match[2];
          if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
          }
          if (!isSensitiveName(key) && !looksLikeSecret(value)) continue;
          if (registry.add(value, { name: key, source: name })) counts.values++;
        }
      } catch {
        /* onleesbaar bestand: overslaan */
      }
    }
  }
  deps.log?.log({ event: "seed", counts });
  return counts;
}
