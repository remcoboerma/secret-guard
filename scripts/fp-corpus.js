/**
 * FP-corpus: scan de eigen repo (zonder fixtures/probe) en een synthetische
 * collectie 'gewone' tekstbestanden in een tijdelijke map. Nul findings.
 * Leest bewust niets buiten de repo en de goedgekeurde temp-map.
 */
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { detect } from "../plugin/src/core/detect.js";
import { createRuleset } from "../plugin/src/core/rules.js";
import { createRegistry } from "../plugin/src/state/registry.js";

const ROOT = resolve(import.meta.dirname, "..");
const ruleset = createRuleset({ pii: false });
const registry = createRegistry({ minLength: 8 });
// test/ bevat bewust synthetische canaries; die horen niet in het FP-budget.
const EXCLUDE = ["test", "probe", ".git", "node_modules"];
const findings = [];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(ROOT, path);
    if (EXCLUDE.some((prefix) => rel === prefix || rel.startsWith(prefix + "/"))) continue;
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

for (const path of walk(ROOT)) {
  if (!/\.(js|json|md|ts|txt)$/.test(path)) continue;
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    continue;
  }
  for (const f of detect(text, ruleset, registry, {})) findings.push({ file: relative(ROOT, path), kind: f.kind });
}

const temp = join(tmpdir(), "secret-guard-fp-corpus");
mkdirSync(temp, { recursive: true });
const normalTexts = {
  "readme.txt": "# Project\n\nDit is een normale beschrijving. Gebruik make test om te bouwen.\n",
  "changelog.txt": "Version 1.2.3 (2026-11-28)\n- Fixed a bug in the parser\n- Updated dependencies\n",
  "notes.txt": "Commit 3f8b1c2d4e5f60718293a4b5c6d7e8f901234567 is getest.\nUUID 550e8400-e29b-41d4-a716-446655440000.\n",
  "config.txt": "PATH=/usr/bin:/bin\nNODE_ENV=production\nLOG_LEVEL=info\n",
  "code.txt": "const handler = getUserAccountSettingsHandler();\nconst token = getTokenFromStore();\n",
};
for (const [name, text] of Object.entries(normalTexts)) writeFileSync(join(temp, name), text);
for (const [name, text] of Object.entries(normalTexts)) {
  for (const f of detect(text, ruleset, registry, {})) findings.push({ file: "temp/" + name, kind: f.kind });
}
rmSync(temp, { recursive: true, force: true });

if (findings.length) {
  process.stdout.write("FP-corpus: " + findings.length + " findings\n");
  for (const f of findings.slice(0, 20)) process.stdout.write("- " + f.file + ": " + f.kind + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("FP-corpus: 0 findings\n");
}
