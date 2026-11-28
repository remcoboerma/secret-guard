/**
 * Vervanging van findings door stabiele tokens. Puur (vault is een injectie).
 */
import { resolveSpans } from "./spans.js";
import { overlapsToken } from "./token.js";

export class BlockedError extends Error {
  /** @param {string} kind */
  constructor(kind) {
    super(`secret-guard: ${kind} blocked`);
    this.name = "BlockedError";
    this.kind = kind;
  }
}

/**
 * @param {string} text
 * @param {import('./spans.js').Finding[]} findings
 * @param {{store:(kind:string,secret:string,matched:string,enc:string|null)=>string}} vault
 * @param {{actions?:Record<string,string>}} options
 * @returns {{text:string, hits:{total:number, byKind:Record<string,number>, flagged:number, blocked:number}}}
 */
export function redact(text, findings, vault, options = {}) {
  const chosen = resolveSpans(findings || []);
  const hits = { total: chosen.length, byKind: Object.create(null), flagged: 0, blocked: 0 };
  let out = String(text);
  for (let i = chosen.length - 1; i >= 0; i--) {
    const f = chosen[i];
    if (overlapsToken(text, f.start, f.end)) continue;
    const matched = text.slice(f.valueStart, f.valueEnd);
    const action = options.actions?.[f.kind] ?? options.actions?.default ?? f.action ?? "redact";
    if (action === "skip") continue;
    if (action === "block") {
      hits.blocked++;
      throw new BlockedError(f.kind);
    }
    let replacement;
    if (action === "flag") {
      replacement = `[FLAGGED:${f.kind}]`;
      hits.flagged++;
    } else {
      replacement = vault.store(f.kind, f.secret ?? matched, matched, f.enc ?? null);
    }
    out = out.slice(0, f.valueStart) + replacement + out.slice(f.valueEnd);
    hits.byKind[f.kind] = (hits.byKind[f.kind] || 0) + 1;
  }
  return { text: out, hits };
}
