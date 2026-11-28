/**
 * Terugzetten van tokens naar hun oorspronkelijke (exacte) tekst. Puur.
 */
import { findTokens, parseToken } from "./token.js";

/**
 * @param {string} text
 * @param {{resolve:(token:string)=>string|undefined}} vault
 * @param {((kind:string, token:string)=>boolean)|Set<string>|boolean} allowedKinds
 * @returns {string}
 */
export function unredact(text, vault, allowedKinds) {
  if (typeof text !== "string") return text;
  const allows =
    typeof allowedKinds === "function"
      ? allowedKinds
      : allowedKinds === true
        ? () => true
        : (kind) => !!(allowedKinds && (allowedKinds.has?.(kind) || allowedKinds[kind] === true));
  const tokens = findTokens(text);
  let out = text;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];
    const parsed = parseToken(token.raw);
    if (!parsed || !allows(parsed.kind, token.raw)) continue;
    const value = vault.resolve(token.raw);
    if (value === undefined) continue;
    out = out.slice(0, token.start) + value + out.slice(token.end);
  }
  return out;
}
