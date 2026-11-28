/**
 * Fase 4: 100k willekeurige strings door detect/redact/unredact.
 * Geen exceptions, tijdlimiet. Geen waarden naar stdout.
 */
import { randomBytes } from "node:crypto";
import { detect } from "../plugin/src/core/detect.js";
import { redact } from "../plugin/src/core/redact.js";
import { unredact } from "../plugin/src/core/unredact.js";
import { createRuleset } from "../plugin/src/core/rules.js";
import { createRegistry } from "../plugin/src/state/registry.js";
import { createVault } from "../plugin/src/state/vault.js";

const COUNT = Number(process.env.FUZZ_COUNT || 100000);
const LIMIT_MS = Number(process.env.FUZZ_LIMIT_MS || 30000);
const ruleset = createRuleset({ pii: true, extraRules: [{ name: "fuzzrule", pattern: /FZ\d{4,12}/g, group: 0, action: "redact", priority: 70, confidence: "medium", source: "user" }] });
const registry = createRegistry({ minLength: 8 });
const vault = createVault({ key: randomBytes(32) });
const started = Date.now();
let findings = 0;

for (let i = 0; i < COUNT; i++) {
  const len = randomBytes(1)[0] % 4096;
  const text = randomBytes(Math.max(1, Math.ceil(len / 2))).toString("hex").slice(0, len) + " FZ" + i + " ";
  try {
    const found = detect(text, ruleset, registry, {});
    const out = redact(text, found, vault, { actions: {} });
    findings += found.length;
    if (i % 1000 === 0) {
      const back = unredact(out.text, vault, () => true);
      if (typeof back !== "string") throw new Error("unredact returned non-string");
    }
  } catch (err) {
    process.stdout.write("fuzz failure at iteration " + i + ": " + (err?.name || "error") + "\n");
    process.exitCode = 1;
    break;
  }
}

const elapsed = Date.now() - started;
process.stdout.write(`fuzz: ${COUNT} strings in ${elapsed} ms, ${findings} findings\n`);
if (elapsed > LIMIT_MS) {
  process.stdout.write("fuzz: time limit exceeded\n");
  process.exitCode = 1;
}
