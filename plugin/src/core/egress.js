/**
 * Heuristische rem voor netwerkverkeer in shell-commando's. Geen garantie:
 * OS-niveau egress-controle blijft nodig (zie sectie 6.6 van de brief).
 */

const NETWORK_COMMANDS = new Set([
  "curl", "wget", "nc", "ncat", "socat", "ssh", "scp", "rsync", "ftp",
  "sftp", "telnet", "http", "https", "openssl", "nslookup", "dig", "host",
]);

const NETWORK_SUBCOMMANDS = [
  { command: "git", words: ["push", "remote", "fetch", "pull", "clone"] },
  { command: "docker", words: ["login", "push", "pull"] },
  { command: "npm", words: ["publish"] },
  { command: "pnpm", words: ["publish"] },
  { command: "yarn", words: ["npm", "publish"] },
  { command: "pip", words: ["publish"] },
  { command: "twine", words: ["upload"] },
  { command: "poetry", words: ["publish"] },
  { command: "cargo", words: ["publish"] },
  { command: "kubectl", words: ["create", "apply"] },
];

const URL_RE = /https?:\/\/[^\s"'<>]+/gi;
const SCP_RE = /(?:^|\s)[A-Za-z0-9._-]+@([A-Za-z0-9._-]+):/g;
const DEV_TCP_RE = /\/dev\/tcp\//i;

/** @param {string} command */
export function analyze(command) {
  const text = String(command || "");
  const hosts = [];
  const reasons = [];
  const words = text.split(/[\s;&|()<>]+/).filter(Boolean);

  for (const word of words) {
    const base = word.replace(/^(?:sudo|env|command|exec)\s+/, "").split(/[=]/)[0];
    if (NETWORK_COMMANDS.has(base)) reasons.push("command:" + base);
    for (const spec of NETWORK_SUBCOMMANDS) {
      if (base !== spec.command) continue;
      const idx = words.indexOf(base);
      for (const sub of spec.words) {
        if (words.slice(idx + 1, idx + 4).includes(sub)) reasons.push("command:" + base + " " + sub);
      }
    }
  }
  if (DEV_TCP_RE.test(text)) reasons.push("dev-tcp");

  URL_RE.lastIndex = 0;
  let m;
  while ((m = URL_RE.exec(text)) !== null) {
    try {
      hosts.push(new URL(m[0]).hostname.toLowerCase());
    } catch {
      /* ongeldige URL: negeer */
    }
  }
  SCP_RE.lastIndex = 0;
  while ((m = SCP_RE.exec(text)) !== null) hosts.push(m[1].toLowerCase());

  return {
    network: reasons.length > 0 || hosts.length > 0,
    hosts: [...new Set(hosts)],
    reasons: [...new Set(reasons)],
  };
}

/** @param {string} host @param {string[]} patterns */
export function hostAllowed(host, patterns = []) {
  const h = String(host).toLowerCase();
  return patterns.some((pattern) => {
    const p = String(pattern).toLowerCase().replace(/^\*\./, "");
    return h === p || h.endsWith("." + p);
  });
}
