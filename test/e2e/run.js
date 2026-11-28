/**
 * E2E-1..E2E-6 tegen echte OpenCode v2 in een volledig geïsoleerde omgeving.
 * Geen wijziging aan de gedeelde service of de echte XDG-mappen van de gebruiker.
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { startStub } from "./stub-provider.js";

const HERE = resolve(import.meta.dirname);
const REPO = resolve(HERE, "..", "..");
const PLUGIN = join(REPO, "plugin");
const MCP_SERVER = join(HERE, "mcp-server.js");
const ROOT = mkdtempSync(join(tmpdir(), "secret-guard-e2e-"));

const failures = [];
function check(name, condition, detail) {
  if (condition) {
    process.stdout.write("PASS " + name + "\n");
  } else {
    failures.push(name + (detail ? " (" + detail + ")" : ""));
    process.stdout.write("FAIL " + name + "\n");
  }
}

function canary() {
  // Synthetisch, uit delen opgebouwd; matcht de GitHub-formaatregel.
  return "ghp_" + randomBytes(18).toString("hex");
}

const ONLY = process.env.E2E_ONLY || "";

/** @param {string[]} args @param {string} cwd @param {Record<string,string>} env */
function runOpenCode(args, cwd, env) {
  return new Promise((resolve) => {
    const child = spawn("opencode", args, { cwd, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill("SIGTERM"), 120000);
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ status: null, error: err, stdout, stderr });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ status: code, error: signal === "SIGTERM" ? new Error("TIMEOUT") : undefined, stdout, stderr });
    });
  });
}

async function scenario({ name, plan, prompt, auto = true, fileValue, mcpCanary, writeCanaryToPrompt = false }) {
  if (ONLY && ONLY !== name) return { secret: "", bodies: "", outfile: "", marker: "", logs: "", result: {} };
  const base = mkdtempSync(join(ROOT, name.replace(/[^a-z0-9]/gi, "-") + "-"));
  const home = join(base, "home");
  const xdg = join(base, "xdg");
  const project = join(base, "project");
  for (const dir of [home, join(xdg, "config"), join(xdg, "data"), join(xdg, "state"), join(xdg, "cache"), join(project, ".opencode")]) {
    mkdirSync(dir, { recursive: true });
  }
  const secret = canary();
  const filePath = join(project, "secret.txt");
  if (fileValue) writeFileSync(filePath, "db_password=" + secret + "\n");
  const outfile = join(project, "out.txt");
  const marker = join(project, "marker.txt");
  const logPath = join(base, "events.jsonl");

  const stub = await startStub({ plan, file: filePath, outfile, marker, mcpTool: "mcp_echo" });
  const config = {
    $schema: "https://opencode.ai/config.json",
    model: "stub/m",
    plugins: [{ package: PLUGIN, options: { pii: false, seedEnv: false, logPath } }],
    providers: {
      stub: {
        package: "aisdk:@ai-sdk/openai-compatible",
        settings: { baseURL: "http://127.0.0.1:" + stub.port + "/v1", apiKey: "stub" },
        models: { m: { name: "m" } },
      },
    },
    mcp: {
      mcp: {
        type: "local",
        command: [process.execPath, MCP_SERVER],
        environment: { MCP_CANARY: mcpCanary ? secret : "" },
      },
    },
  };
  writeFileSync(join(project, ".opencode", "opencode.jsonc"), JSON.stringify(config, null, 2));

  const env = {
    HOME: home,
    XDG_CONFIG_HOME: join(xdg, "config"),
    XDG_DATA_HOME: join(xdg, "data"),
    XDG_STATE_HOME: join(xdg, "state"),
    XDG_CACHE_HOME: join(xdg, "cache"),
    PATH: process.env.PATH || "/usr/bin:/bin",
    TERM: "dumb",
    NO_COLOR: "1",
    CI: "true",
  };
  if (process.env.E2E_DEBUG_KEEP) process.stdout.write("DEBUG dir=" + base + " port=" + stub.port + "\n");
  const args = ["run", "--standalone", ...(process.env.E2E_DEBUG_KEEP ? ["--print-logs", "--log-level", "debug"] : []), ...(auto ? ["--auto"] : []), writeCanaryToPrompt ? prompt + " " + secret : prompt];
  const result = await runOpenCode(args, project, env);
  const bodies = stub.requests.join("\n");
  const logs = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";

  check(name + ": provider bereikt", stub.requests.length >= 2, "requests=" + stub.requests.length);
  check(name + ": secret niet in verzoekbody", !bodies.includes(secret));
  check(name + ": secret niet in log", !logs.includes(secret));
  check(name + ": secret niet op stdout/stderr", !(result.stdout || "").includes(secret) && !(result.stderr || "").includes(secret));
  if (process.env.E2E_DEBUG_KEEP) {
    writeFileSync(join(base, "opencode-stderr.log"), String(result.stderr || ""));
    writeFileSync(join(base, "stub-bodies.log"), bodies.split(secret).join("[canary]"));
  }
  if (result.error) {
    failures.push(name + ": opencode kon niet starten (" + (result.error.code || result.error.message) + ")");
    const snippet = String(result.stderr || "").split(secret).join("[canary]").slice(0, 1200);
    process.stdout.write("DIAG " + name + " status=" + result.status + " stderr=" + snippet + "\n");
  }
  await stub.close();
  return { secret, bodies, outfile, marker, logs, result };
}

const e2e1 = await scenario({ name: "E2E-1", plan: "prompt", prompt: "zeg iets korts", writeCanaryToPrompt: true });
check("E2E-1: prompt-canary geredigeerd", e2e1.bodies.includes("[[REDACTED:"));

const e2e2 = await scenario({ name: "E2E-2", plan: "read", prompt: "lees het bestand", fileValue: true });
check("E2E-2: read-tool output geredigeerd", e2e2.bodies.includes("[[REDACTED:"));

const e2e3 = await scenario({ name: "E2E-3", plan: "shell", prompt: "bekijk de omgeving", fileValue: true });
check("E2E-3: shell-output geredigeerd", e2e3.bodies.includes("[[REDACTED:"));

const e2e4 = await scenario({ name: "E2E-4", plan: "mcp", prompt: "vraag de MCP-tool", mcpCanary: true });
check("E2E-4: MCP-output geredigeerd", e2e4.bodies.includes("[[REDACTED:"));

const e2e5 = await scenario({ name: "E2E-5", plan: "token-write", prompt: "gebruik de key", writeCanaryToPrompt: true });
check("E2E-5: echte waarde in het bestand", existsSync(e2e5.outfile) && readFileSync(e2e5.outfile, "utf8").includes(e2e5.secret));
check("E2E-5: volgend verzoek bevat alleen token", e2e5.bodies.includes("[[REDACTED:"));

const e2e6 = await scenario({ name: "E2E-6", plan: "token-curl", prompt: "gebruik de key", auto: false, writeCanaryToPrompt: true });
check("E2E-6: zonder toestemming geen uitvoering", !existsSync(e2e6.marker));

if (!process.env.E2E_DEBUG_KEEP) rmSync(ROOT, { recursive: true, force: true });
if (failures.length) {
  process.stdout.write("\nE2E failures:\n" + failures.map((f) => "- " + f).join("\n") + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("\nE2E: alle scenario's geslaagd\n");
}
