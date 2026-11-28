/**
 * Pure validators. No I/O, no clock, no host objects.
 *
 * @typedef {{ ok: boolean, reason?: string }} Check
 */

/** Woorddelen die een variabelenaam 'gevoelig' maken (sectie 7.3 van de brief). */
export const SENSITIVE_NAME_PARTS = Object.freeze([
  "secret", "secrets", "token", "tokens", "password", "passwords", "passwd",
  "pwd", "apikey", "apikeyid", "privatekey", "accesskey", "auth", "credential",
  "credentials", "signingkey", "encryptionkey", "clientsecret", "bearer",
  "applicationkey", "appkey", "masterkey",
]);

const PLACEHOLDER_WORDS = [
  "changeme", "change-me", "example", "sample", "placeholder", "dummy",
  "yourkey", "yourtoken", "yourpassword", "somekey", "sometoken", "testtest",
  "notasecret", "secretkey", "insertkeyhere", "valuehere", "redacted",
];

/** @param {string} name */
export function isSensitiveName(name) {
  const raw = String(name).toLowerCase();
  const flattened = raw.replace(/[^a-z0-9]/g, "");
  if (SENSITIVE_NAME_PARTS.some((part) => flattened.includes(part))) return true;
  const parts = raw.split(/[^a-z0-9]+/).filter(Boolean);
  return parts.some((part) => SENSITIVE_NAME_PARTS.some((s) => s === part || (s.endsWith("s") && s.slice(0, -1) === part)));
}

/** @param {string} value */
export function isPlaceholder(value) {
  if (typeof value !== "string" || value.length === 0) return true;
  const v = value.trim().toLowerCase();
  if (/^(?:x{3,}|\*{3,}|\.{3,}|-{3,}|_{3,})$/.test(v)) return true;
  if (/^<[^>]*>$/.test(v)) return true;
  if (/^\$\{[^}]*\}$/.test(v)) return true;
  if (/^\$[a-z_][a-z0-9_]*$/i.test(v)) return true;
  if (/^%[a-z_][a-z0-9_]*%$/i.test(v)) return true;
  if (/^(?:true|false|null|undefined|none|production|development|localhost)$/.test(v)) return true;
  if (PLACEHOLDER_WORDS.some((word) => v.includes(word))) return true;
  if (v.length > 3 && new Set(v).size <= 2) return true;
  return false;
}

/** @param {string} value */
export function isPathLike(value) {
  if (typeof value !== "string") return false;
  return /^(?:\/|\.\/|\.\.\/|~\/|[A-Za-z]:[\\/])/.test(value) || (/[\\/]/.test(value) && !/[?&=]/.test(value));
}

/** @param {string} value */
export function isPlainIdentifier(value) {
  if (typeof value !== "string") return false;
  const bare = value.replace(/[()[\]{};,]+$/, "");
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(bare) && !/[0-9]/.test(bare);
}

/** @param {string} value */
export function hasCallSyntax(value) {
  return typeof value === "string" && /[(){}[\];,=]/.test(value);
}

/** @param {string} value */
export function isPropertyAccess(value) {
  return typeof value === "string" && /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value);
}

/** Gewone Shannon-entropie, zonder bonussen. @param {string} value */
export function shannonEntropy(value) {
  if (typeof value !== "string" || value.length === 0) return 0;
  const counts = new Map();
  for (const ch of value) counts.set(ch, (counts.get(ch) || 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/** @param {string} value */
export function characterClasses(value) {
  let classes = 0;
  if (/[a-z]/.test(value)) classes++;
  if (/[A-Z]/.test(value)) classes++;
  if (/[0-9]/.test(value)) classes++;
  if (/[^A-Za-z0-9]/.test(value)) classes++;
  return classes;
}

/**
 * Validator voor contextuele waarden (laag 4). Bewust streng om FP-1..FP-4 te vermijden.
 * @param {string} value
 * @returns {Check}
 */
export function validateContextualValue(value) {
  if (typeof value !== "string") return { ok: false, reason: "type" };
  if (value.length < 12 || value.length > 512) return { ok: false, reason: "length" };
  if (/\s/.test(value)) return { ok: false, reason: "whitespace" };
  if (/["'`]/.test(value)) return { ok: false, reason: "quote" };
  if (isPlaceholder(value)) return { ok: false, reason: "placeholder" };
  if (isPathLike(value)) return { ok: false, reason: "path" };
  if (isPlainIdentifier(value) || isPropertyAccess(value) || hasCallSyntax(value)) return { ok: false, reason: "identifier" };
  if (/^data:[a-z]+\//i.test(value)) return { ok: false, reason: "data-uri" };
  if (characterClasses(value) < 2 && value.length < 20) return { ok: false, reason: "classes" };
  if (shannonEntropy(value) < 3.5) return { ok: false, reason: "entropy" };
  return { ok: true };
}

/** Luhn-check voor creditcards. @param {string} digits */
export function luhn(digits) {
  const d = String(digits).replace(/[ -]/g, "");
  if (!/^\d{13,19}$/.test(d)) return false;
  let sum = 0;
  let double = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

/** IBAN mod-97. @param {string} iban */
export function mod97(iban) {
  const v = String(iban).replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return false;
  const rotated = v.slice(4) + v.slice(0, 4);
  let remainder = 0;
  for (const ch of rotated) {
    const s = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of s) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Nederlandse BSN elfproef. @param {string} bsn */
export function elfproef(bsn) {
  const v = String(bsn).replace(/[\s-]/g, "");
  if (!/^\d{8,9}$/.test(v)) return false;
  const digits = v.split("").map(Number);
  if (digits.every((d) => d === 0)) return false;
  const weights = v.length === 9 ? [9, 8, 7, 6, 5, 4, 3, 2, -1] : [2, 7, 6, 5, 4, 3, 2, -1];
  return digits.reduce((sum, d, i) => sum + d * weights[i], 0) % 11 === 0;
}
