/**
 * Regelcatalogus (data). Geen I/O.
 *
 * Bron van prefixes/lengtes: de opdrachtbrief (sectie 7.1/7.2/7.3). Waar een
 * vendor-doc beschikbaar was, staat die in het veld `vendor`; de bevindingen
 * staan in docs/vendor-docs.md. Regels zonder `vendor` zijn alleen brief-gebaseerd.
 */
import { isSensitiveName, validateContextualValue, mod97, elfproef, luhn } from "./validate.js";

const VENDOR = Object.freeze({
  openrouter: "https://openrouter.ai/docs/api-reference/authentication",
  anthropic: "https://platform.claude.com/docs/en/manage-claude/authentication",
  github: "https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/token-expiration-and-revocation",
  githubScanning: "https://docs.github.com/en/code-security/secret-scanning/secret-scanning-patterns",
  aws: "https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html",
  stripe: "https://docs.stripe.com/keys",
  mailgun: "https://help.mailgun.com/hc/en-us/articles/203380100-Where-can-I-find-my-API-keys-and-SMTP-credentials",
  b2: "https://www.backblaze.com/docs/cloud-storage-create-and-manage-app-keys",
  hetzner: "https://docs.hetzner.com/cloud/api/getting-started/generating-api-token/",
});

/**
 * @typedef {{
 *   id: string, kind: string, priority: number,
 *   confidence: 'high'|'medium', action: 'redact'|'flag'|'block',
 *   source: string, note?: string, vendor?: string,
 *   pattern?: RegExp, group?: number|number[], validate?: (value:string)=>boolean,
 *   match?: (text:string, from:number, to:number)=>Array<{start:number,end:number,valueStart:number,valueEnd:number,secret:string}>
 * }} Rule
 */

/**
 * @param {string} id @param {string} kind @param {string|RegExp} pattern
 * @param {Partial<Rule>} opts
 * @returns {Rule}
 */
function rule(id, kind, pattern, opts = {}) {
  const source = typeof pattern === "string" ? pattern : pattern.source;
  const flags = typeof pattern === "string" ? "gi" : pattern.flags.replace(/[gy]/g, "") + "gi";
  return {
    id,
    kind,
    priority: 90,
    confidence: "high",
    action: "redact",
    source: "brief",
    ...opts,
    pattern: new RegExp(source, flags),
  };
}

/** @type {Rule[]} */
export const FORMAT_RULES = [
  rule("openrouter", "openrouter", "sk-or-v1-[0-9a-f]{64}", { priority: 96, note: "73 tekens: prefix + 64 lowercase hex (vendor bevestigd)", vendor: VENDOR.openrouter }),
  rule("anthropic", "anthropic", "sk-ant-[A-Za-z0-9_-]{16,}", { priority: 96, note: "vendor toont sk-ant-api03-...; regel is bewust breder", vendor: VENDOR.anthropic }),
  rule("openai-proj", "openai", "sk-proj-[A-Za-z0-9_-]{16,}", { priority: 96 }),
  rule("openai-svcacct", "openai", "sk-svcacct-[A-Za-z0-9_-]{16,}", { priority: 96 }),
  rule("openai-admin", "openai", "sk-admin-[A-Za-z0-9_-]{16,}", { priority: 96 }),
  rule("openai-legacy", "openai", "sk-[A-Za-z0-9]{20,}", { priority: 88, note: "mag sk-or-/sk-ant- niet pakken: die bevatten '-' direct na sk-" }),
  rule("github-fine", "github", "gh[pousr]_[A-Za-z0-9]{36}", { priority: 95, vendor: VENDOR.github }),
  rule("github-pat", "github", "github_pat_[A-Za-z0-9_]{22,}", { priority: 95, vendor: VENDOR.github }),
  rule("gitlab", "gitlab", "gl(?:pat|oas|cbt|dt|ft|rt|ptt)-[A-Za-z0-9_-]{16,}", { priority: 94 }),
  rule("aws-access", "aws_access_key", "\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b", { priority: 92, note: "vendor-voorbeeld bevestigt 20 tekens (AKIA + 16)", vendor: VENDOR.aws }),
  rule("google-api", "google_api", "\\bAIza[0-9A-Za-z_-]{35}\\b", { priority: 92 }),
  rule("google-oauth", "google_oauth", "GOCSPX-[A-Za-z0-9_-]{20,}", { priority: 92 }),
  rule("google-token", "google_token", "ya29\\.[A-Za-z0-9_-]{20,}", { priority: 92 }),
  rule("slack", "slack", "\\bxox[abposr]-[A-Za-z0-9-]{10,}", { priority: 92 }),
  rule("stripe-key", "stripe", "\\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}", { priority: 92, vendor: VENDOR.stripe }),
  rule("stripe-org", "stripe", "\\bsk_org_[A-Za-z0-9]{10,}", { priority: 92, note: "organization API key, toegevoegd na vendor-doc", vendor: VENDOR.stripe }),
  rule("stripe-webhook", "stripe_webhook", "\\bwhsec_[A-Za-z0-9]{16,}", { priority: 92 }),
  rule("huggingface", "huggingface", "\\bhf_[A-Za-z0-9]{20,}", { priority: 92 }),
  rule("npm", "npm", "\\bnpm_[A-Za-z0-9]{30,}", { priority: 92 }),
  rule("pypi", "pypi", "\\bpypi-[A-Za-z0-9_-]{40,}", { priority: 92 }),
  rule("docker", "docker", "\\bdckr_pat_[A-Za-z0-9_-]{20,}", { priority: 92 }),
  rule("sendgrid", "sendgrid", "\\bSG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}", { priority: 92 }),
  rule("digitalocean", "digitalocean", "\\bdop_v1_[a-f0-9]{64}\\b", { priority: 92 }),
  rule("hashicorp", "hashicorp", "\\bhv[sb]\\.[A-Za-z0-9_-]{20,}", { priority: 92 }),
  rule("doppler", "doppler", "\\bdp\\.(?:pt|st|sa|ct)\\.[A-Za-z0-9]{16,}", { priority: 92 }),
  rule("linear", "linear", "\\blin_api_[A-Za-z0-9]{20,}", { priority: 92 }),
  rule("groq", "groq", "\\bgsk_[A-Za-z0-9]{20,}", { priority: 92 }),
  rule("xai", "xai", "\\bxai-[A-Za-z0-9]{20,}", { priority: 92 }),
  rule("perplexity", "perplexity", "\\bpplx-[A-Za-z0-9]{20,}", { priority: 92 }),
  rule("tavily", "tavily", "\\btvly-[A-Za-z0-9]{20,}", { priority: 92 }),
  rule("mailgun", "mailgun", "\\bkey-[0-9a-f]{32}\\b", { priority: 90, confidence: "medium", note: "vendor-docs specificeren geen formaat; community-observatie", vendor: VENDOR.mailgun }),
  rule("mailgun-v2", "mailgun", "\\bkey-[0-9a-f]{32}-[0-9a-f]{8}-[0-9a-f]{8}\\b", { priority: 91, confidence: "medium", note: "nieuwere 32-8-8-vorm; community-observatie", vendor: VENDOR.mailgun }),
];

const PEM_HEADER = /-----BEGIN (?:[A-Z0-9 ]{0,40} )?PRIVATE KEY-----/g;

/** @type {Rule[]} */
export const STRUCTURAL_RULES = [
  {
    id: "pem", kind: "private_key", priority: 93, confidence: "high", action: "redact", source: "brief",
    match(text, from, to) {
      const out = [];
      PEM_HEADER.lastIndex = from;
      let m;
      while ((m = PEM_HEADER.exec(text)) !== null && m.index < to) {
        const start = m.index;
        if (start < from) continue;
        const footer = text.indexOf("-----END ", m.index + m[0].length);
        let end;
        if (footer !== -1 && footer < to) {
          const lineEnd = text.indexOf("\n", footer);
          const candidate = lineEnd === -1 ? text.length : lineEnd;
          end = Math.min(candidate, to, start + 8192);
        } else {
          end = Math.min(start + 8192, to, text.length);
        }
        out.push({ start, end, valueStart: start, valueEnd: end, secret: text.slice(start, end) });
        PEM_HEADER.lastIndex = Math.max(PEM_HEADER.lastIndex, end);
      }
      return out;
    },
  },
  rule("jwt", "jwt", "\\beyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\b", { priority: 91 }),
  rule("url-userinfo", "url_password", "\\b(?:postgres(?:ql)?|mysql|mongodb(?:\\+srv)?|redis|amqp|https?|ftp):\\/\\/[^\\s:/@]+:([^\\s@/]{4,})@", { priority: 95, group: 1, note: "alleen het wachtwoord wordt vervangen" }),
  rule("slack-webhook", "slack_webhook", "https:\\/\\/hooks\\.slack\\.com\\/services\\/[A-Za-z0-9_/-]{10,}", { priority: 91 }),
  rule("authorization", "authorization", "\\bAuthorization\\s*:\\s*(?:Bearer|Basic|Token)\\s+([A-Za-z0-9._~+/=-]{16,})", { priority: 94, group: 1 }),
  rule("libpq-dsn", "postgres_password", "\\bpassword\\s*=\\s*(?:'([^']{6,512})'|\"([^\"]{6,512})\"|([^\\s'\"#]{6,512}))", { priority: 93, group: [1, 2, 3] }),
  rule("pgpass", "postgres_password", "(?:^|\\n)[^:\\n]{1,64}:\\d{1,5}:[^:\\n]{0,64}:[^:\\n]{1,64}:([^:\\n]{4,512})", { priority: 93, group: 1 }),
  rule("azure-key", "azure_key", "\\bAccountKey=([A-Za-z0-9+/=]{24,})", { priority: 92, group: 1 }),
  rule("azure-sas", "azure_sas", "[?&]sig=([A-Za-z0-9%+/=]{16,})", { priority: 92, group: 1 }),
  rule("sentry-dsn", "sentry_dsn", "https:\\/\\/[A-Za-z0-9]+:([A-Za-z0-9]+)@[A-Za-z0-9.-]+\\/\\d{1,8}", { priority: 92, group: 1 }),
];

const ASSIGNMENT_RE = /\b([A-Za-z_][A-Za-z0-9_.-]{0,64})\s*(=|:)\s*(["']?)([^\s"']{12,512})\3/g;
const CLI_FLAG_RE = /(?:^|\s)(?:--(?:password|passwd|pwd|token|secret|api[-_]?key|access[-_]?key|private[-_]?key|auth|credential)(?:=|\s+)|-(?:p|P)\s+)([^\s"']{12,512})/gi;

/** @type {Rule[]} */
export const CONTEXT_RULES = [
  {
    id: "context-assignment", kind: "secret", priority: 60, confidence: "medium", action: "redact", source: "brief",
    match(text, from, to) {
      const out = [];
      ASSIGNMENT_RE.lastIndex = from;
      let m;
      while ((m = ASSIGNMENT_RE.exec(text)) !== null) {
        if (m.index >= to) break;
        const name = m[1];
        const value = m[4];
        if (!isSensitiveName(name) || !validateContextualValue(value).ok) continue;
        const valueStart = m.index + m[0].lastIndexOf(value);
        out.push({ start: m.index, end: m.index + m[0].length, valueStart, valueEnd: valueStart + value.length, secret: value });
      }
      return out;
    },
  },
  {
    id: "cli-flag", kind: "secret", priority: 62, confidence: "medium", action: "redact", source: "brief",
    match(text, from, to) {
      const out = [];
      CLI_FLAG_RE.lastIndex = from;
      let m;
      while ((m = CLI_FLAG_RE.exec(text)) !== null) {
        if (m.index >= to) break;
        const value = m[1];
        if (!validateContextualValue(value).ok) continue;
        const valueStart = m.index + m[0].lastIndexOf(value);
        out.push({ start: m.index, end: m.index + m[0].length, valueStart, valueEnd: valueStart + value.length, secret: value });
      }
      return out;
    },
  },
];

/** @type {Rule[]} */
export const PII_RULES = [
  rule("email", "email", "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b", { priority: 50, confidence: "medium" }),
  rule("iban", "iban", "\\b[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){2,7}\\b", { priority: 52, confidence: "high", validate: mod97 }),
  rule("bsn", "bsn", "\\b\\d{9}\\b", { priority: 52, confidence: "high", validate: elfproef }),
  rule("creditcard", "creditcard", "\\b(?:\\d[ -]?){13,19}\\b", { priority: 52, confidence: "high", validate: luhn }),
  rule("phone", "phone", "\\b(?:\\+31|0)[1-9](?:[- ]?\\d{8,9})\\b", { priority: 50, confidence: "medium" }),
];

/**
 * @param {{ pii?: boolean, extraRules?: any[] }} options
 * @returns {Rule[]}
 */
export function createRuleset(options = {}) {
  const rules = [...FORMAT_RULES, ...STRUCTURAL_RULES, ...CONTEXT_RULES];
  if (options.pii) rules.push(...PII_RULES);
  for (const extra of options.extraRules || []) {
    if (!extra || !(extra.pattern instanceof RegExp) && typeof extra.pattern !== "string") continue;
    rules.push({
      id: extra.name || "extra",
      kind: extra.name || "extra",
      priority: extra.priority ?? 70,
      confidence: "medium",
      action: extra.action || "redact",
      source: "user",
      pattern: extra.pattern,
      flags: extra.flags || "gi",
      group: extra.group ?? extra.valueGroup ?? 0,
      validate: extra.validate,
    });
  }
  return rules;
}
