/**
 * Fase 4: start- en herscandoel. Geen secrets, geen netwerk.
 */
import { randomBytes } from "node:crypto";
import { detect } from "../plugin/src/core/detect.js";
import { redact } from "../plugin/src/core/redact.js";
import { createRuleset } from "../plugin/src/core/rules.js";
import { createRegistry } from "../plugin/src/state/registry.js";
import { createVault } from "../plugin/src/state/vault.js";
import { createHooks } from "../plugin/src/host/hooks.js";
import { createFakeCtx } from "../test/host/fake-ctx.js";
import { validateOptions } from "../plugin/src/host/config.js";

const ruleset = createRuleset();
const registry = createRegistry({ minLength: 8 });
const vault = createVault({ key: randomBytes(32) });
const noSecrets = randomBytes(512 * 1024).toString("base64url");
const logger = { log() {}, close() {} };

let t = performance.now();
const findings = detect(noSecrets, ruleset, registry, {});
redact(noSecrets, findings, vault, { actions: {} });
const scanMs = performance.now() - t;
process.stdout.write(`scan 1 MiB without secrets: ${scanMs.toFixed(1)} ms (target < 150)\n`);

const fake = createFakeCtx({});
const options = validateOptions({}).options;
const hooks = createHooks(options, { ctx: fake.ctx, vault, registry, ruleset, logger });
await hooks.register();
const messages = Array.from({ length: 200 }, (_, i) => ({ id: "m" + i, role: "user", content: [{ type: "text", text: "bericht " + i + " " + noSecrets.slice(0, 200) }] }));
const event = { sessionID: "perf", system: [{ type: "text", text: "systeem" }], messages };
await hooks.handlers.contextHandler(event); // eerste scan + vullen van de memo
t = performance.now();
await hooks.handlers.contextHandler(event); // herscan met memo
const memoMs = performance.now() - t;
process.stdout.write(`rescan 200 messages: ${memoMs.toFixed(1)} ms (target < 20)\n`);

if (scanMs >= 150 || memoMs >= 20) process.exitCode = 1;
