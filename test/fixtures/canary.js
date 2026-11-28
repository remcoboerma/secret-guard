/**
 * Synthetische canaries, opgebouwd uit delen zodat geen enkel bestand een
 * volledig literal key-formaat bevat (secret-scanners slaan anders aan).
 */
import { randomBytes } from "node:crypto";

export const ghToken = (fill = "a") => "ghp_" + fill.repeat(36);
export const ghToken2 = (fill = "b") => "gho_" + fill.repeat(36);
export const openRouterKey = () => "sk-or-v1-" + "a".repeat(64);
export const anthropicKey = () => "sk-ant-" + "b".repeat(40);
export const openaiLegacyKey = () => "sk-" + "c".repeat(40);
export const githubPat = () => "github_pat_" + "d".repeat(40);
export const awsKey = () => "AKIA" + "E".repeat(16);
export const mailgunKey = () => "key-" + "f".repeat(32);
export const stripeOrgKey = () => "sk_org_" + "f".repeat(24);

export function highEntropy(length = 32) {
  return randomBytes(Math.ceil(length * 0.75)).toString("base64url").slice(0, length);
}

export function jwt() {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "canary" })).toString("base64url");
  return header + "." + payload + "." + "s".repeat(43);
}

export function dbUrl(password) {
  return "postgres://svc:" + password + "@db.internal:5432/app";
}

export function pemBlock() {
  const body = ("Q" + "a".repeat(60) + "\n").repeat(3);
  return "-----BEGIN RSA PRIVATE KEY-----\n" + body + "-----END RSA PRIVATE KEY-----";
}

export function envAssignment(name, value) {
  return name + "=" + value;
}

export function jsonAssignment(name, value) {
  return JSON.stringify({ [name]: value });
}
