/**
 * Harde randvoorwaarde N-1: geen dependencies, alleen node:/relatieve imports,
 * geen netwerk- en child_process-gebruik in plugin/.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(ROOT, "plugin");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

/** @returns {string[]} */
export function check() {
  const issues = [];
  const pkgPath = join(PLUGIN, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  for (const key of ["dependencies", "peerDependencies", "devDependencies", "optionalDependencies"]) {
    if (key in pkg && Object.keys(pkg[key] || {}).length > 0) issues.push("plugin/package.json has " + key);
  }
  // server.js is een expliciet toegestane afwijking (opencode plugin add).
  const allowedEntrypoints = new Set(["index.js", "server.js"]);
  const top = readdirSync(PLUGIN).filter((name) => name.endsWith(".js") && !allowedEntrypoints.has(name));
  for (const name of top) issues.push("unexpected entrypoint next to index.js: " + name);

  const files = walk(PLUGIN).filter((path) => /\.(js|mjs|cjs)$/.test(path));
  for (const path of files) {
    const text = readFileSync(path, "utf8");
    const rel = relative(ROOT, path);
    const specifiers = [
      ...text.matchAll(/(?:^|\s)(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/g),
      ...text.matchAll(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/g),
      ...text.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g),
    ];
    for (const match of specifiers) {
      const spec = match[1];
      if (!spec.startsWith("node:") && !spec.startsWith(".") && !spec.startsWith("/")) {
        issues.push(rel + ": non-node import " + spec);
      }
      if (/^node:(http|https|net|dgram|child_process)$/.test(spec)) {
        issues.push(rel + ": forbidden network/process import " + spec);
      }
    }
    if (/\bfetch\s*\(/.test(text)) issues.push(rel + ": fetch() usage");
    if (/\bconsole\s*\./.test(text)) issues.push(rel + ": console usage");
    if (/process\.(stdout|stderr)/.test(text)) issues.push(rel + ": direct stdout/stderr usage");
  }
  return issues;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const issues = check();
  if (issues.length) {
    for (const issue of issues) process.stdout.write(issue + "\n");
    process.exitCode = 1;
  } else {
    process.stdout.write("check-no-deps: OK\n");
  }
}
