/**
 * Pure overlap resolution for findings. No I/O.
 *
 * @typedef {{
 *   kind: string, start: number, end: number,
 *   valueStart: number, valueEnd: number,
 *   priority: number, action: string,
 *   enc?: string|null, secret?: string, source?: string
 * }} Finding
 */

/** @param {Finding} a @param {Finding} b */
export function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

/**
 * Hogere prioriteit wint, daarna de langste span. Bij gelijkstaand behoudt de
 * earliest-start-variant de deterministische volgorde.
 * @param {Finding[]} findings
 * @returns {Finding[]}
 */
export function resolveSpans(findings) {
  const sorted = findings.slice().sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.priority !== b.priority) return b.priority - a.priority;
    const la = a.end - a.start;
    const lb = b.end - b.start;
    if (la !== lb) return lb - la;
    return a.kind.localeCompare(b.kind);
  });
  const chosen = [];
  for (const finding of sorted) {
    if (chosen.some((other) => overlaps(other, finding))) continue;
    chosen.push(finding);
  }
  return chosen.sort((a, b) => a.start - b.start);
}

/**
 * Verwijder dubbele findings (bijvoorbeeld in de overlap van twee scanvensters).
 * @param {Finding[]} findings
 * @returns {Finding[]}
 */
export function dedupeFindings(findings) {
  const seen = new Set();
  const out = [];
  for (const f of findings) {
    const key = [f.start, f.end, f.valueStart, f.valueEnd, f.kind, f.enc || "", f.source || ""].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}
