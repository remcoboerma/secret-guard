/**
 * Registratie van alle hooks. Alle effecten (tijd, logging, permissies) zitten
 * hier; de kern blijft pure.
 */
import { detect } from "../core/detect.js";
import { redact } from "../core/redact.js";
import { unredact } from "../core/unredact.js";
import { findTokens } from "../core/token.js";
import { mapStrings, walkMutate } from "../core/walk.js";
import { decide } from "../core/policy.js";
import { isSensitiveName } from "../core/validate.js";

export const WITHHELD = "[secret-guard: output withheld]";
export const WITHHELD_INPUT = "[secret-guard: input withheld]";

/** @param {import('./config.js').DEFAULTS} options @param {any} deps */
export function createHooks(options, deps) {
  const { ctx, vault, registry, ruleset, logger } = deps;
  const registrations = [];
  const memo = new WeakMap();

  /** @param {any[]} findings */
  function kindLabel(findings) {
    return [...new Set((findings || []).map((f) => f.kind))].slice(0, 8).join(",");
  }

  /** @param {string} text @param {{tool?:string,sessionID?:string}} meta */
  function redactText(text, meta = {}) {
    try {
      const findings = detect(String(text), ruleset, registry, { minValueLength: options.minSecretLength });
      const result = redact(String(text), findings, vault, { actions: options.actions });
      if (result.hits.total > 0) {
        logger.log({
          event: "redact",
          kind: kindLabel(findings),
          tool: meta.tool,
          sessionID: meta.sessionID,
          counts: { total: result.hits.total, flagged: result.hits.flagged },
        });
      }
      return result;
    } catch (err) {
      logger.log({ event: "redact_error", reason: err?.name || "error", tool: meta.tool, sessionID: meta.sessionID });
      return { text: WITHHELD, hits: { total: 0, byKind: {}, flagged: 0, blocked: 0 }, error: true };
    }
  }

  /** @param {any} value @param {any} meta */
  function redactDeep(value, meta) {
    return mapStrings(value, (s) => redactText(s, meta).text);
  }

  /** @param {any} value @param {any} meta */
  function redactInPlace(value, meta) {
    return walkMutate(value, (s) => redactText(s, meta).text);
  }

  /** @param {any} message @param {any} meta */
  function redactMessage(message, meta) {
    if (!message || typeof message !== "object" || !Array.isArray(message.content)) {
      redactInPlace(message, meta);
      return;
    }
    for (const part of message.content) {
      if (!part || typeof part !== "object") continue;
      if (typeof part.text === "string") part.text = redactText(part.text, meta).text;
      if (part.result && typeof part.result === "object") redactInPlace(part.result, meta);
      if (part.input && typeof part.input === "object") redactInPlace(part.input, meta);
    }
  }

  /**
   * Goedkope signature: id, rol, aantal parts en een FNV-1a-hash over
   * lengte + begin/eind van elke tekst. Na redactie is de hash stabiel,
   * maar een echte tekstwijziging geeft een andere hash.
   * @param {any} message
   */
  function signature(message) {
    if (!message || typeof message !== "object") return "";
    let hash = 2166136261;
    const feed = (text) => {
      const sample = text.slice(0, 64) + text.slice(-64) + ":" + text.length;
      for (let i = 0; i < sample.length; i++) {
        hash ^= sample.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
    };
    const content = message.content;
    const parts = Array.isArray(content) ? content : [];
    for (const part of parts) {
      if (part && typeof part.text === "string") feed(part.text);
    }
    return `${message.id || ""}:${message.role || ""}:${parts.length}:${hash >>> 0}`;
  }

  function promptHandler(event) {
    const meta = { tool: "prompt", sessionID: event.sessionID };
    if (!event.prompt || typeof event.prompt.text !== "string") return;
    const result = redactText(event.prompt.text, meta);
    event.prompt.text = result.text;
  }

  function contextHandler(event) {
    const meta = { tool: "context", sessionID: event.sessionID };
    try {
      if (Array.isArray(event.system)) redactInPlace(event.system, meta);
      if (Array.isArray(event.messages)) {
        for (const message of event.messages) {
          const sig = signature(message);
          const cached = memo.get(message);
          if (cached && cached.version === registry.version && cached.sig === sig) continue;
          redactMessage(message, meta);
          // Sla de signature van de geresulteerde tekst op, zodat een tweede
          // aanroep met dezelfde (al geredigeerde) inhoud wél raak heeft.
          memo.set(message, { version: registry.version, sig: signature(message) });
        }
      }
      if (event.tools && typeof event.tools === "object") {
        for (const tool of Object.values(event.tools)) {
          if (tool && typeof tool.description === "string") tool.description = redactText(tool.description, meta).text;
        }
      }
    } catch (err) {
      logger.log({ event: "redact_error", reason: "context", tool: "context", sessionID: event.sessionID });
      if (Array.isArray(event.system)) walkMutate(event.system, () => WITHHELD);
      if (Array.isArray(event.messages)) walkMutate(event.messages, () => WITHHELD);
    }
  }

  /** @param {any} event */
  async function httpHandler(event) {
    const meta = { tool: "http.request", sessionID: event.sessionID };
    const request = event.request;
    if (!request || typeof request.clone !== "function") return;
    let body = "";
    try {
      body = await request.clone().text();
    } catch {
      return;
    }
    if (!body) return;
    const contentType = String(request.headers.get("content-type") || "").toLowerCase();
    const binary = /zstd|gzip|deflate|octet-stream|protobuf|binary|compressed/.test(contentType);
    if (binary) {
      // Gecomprimeerde/binaire bodies kunnen we niet repareren zonder de
      // inhoud te decoderen; laat het verzoek ongewijzigd door (geen crash).
      logger.log({ event: "http_parse_failure", reason: "binary-body:" + contentType.slice(0, 24), tool: "http.request", sessionID: event.sessionID });
      return;
    }
    // Ook JSON-scalars ("...", null, getallen) zijn geldige bodies.
    const jsonLike = contentType.includes("json");
    const textLike = /^text\/|x-www-form-urlencoded|xml|graphql/.test(contentType);
    if (!jsonLike && !textLike) {
      logger.log({ event: "http_parse_failure", reason: "non-json:" + contentType.slice(0, 24), tool: "http.request", sessionID: event.sessionID });
      return;
    }
    let newBody;
    if (jsonLike) {
      try {
        const parsed = JSON.parse(body);
        newBody = JSON.stringify(redactDeep(parsed, meta));
      } catch (err) {
        if (options.onBodyParseFailure === "block") {
          logger.log({ event: "http_parse_failure", reason: "block", tool: "http.request", sessionID: event.sessionID });
          throw new Error("secret-guard: request body could not be parsed");
        }
        newBody = redactText(body, meta).text;
      }
    } else {
      newBody = redactText(body, meta).text;
    }
    if (newBody === body) return;
    try {
      const headers = new Headers(request.headers);
      headers.delete("content-length");
      event.request = new Request(request, { body: newBody, headers });
      logger.log({
        event: "http_body",
        tool: "http.request",
        sessionID: event.sessionID,
        bytesBefore: body.length,
        bytesAfter: newBody.length,
      });
    } catch (err) {
      logger.log({ event: "http_error", reason: "replace_failed", tool: "http.request", sessionID: event.sessionID });
      throw err;
    }
  }

  /** @param {any} event */
  async function beforeHandler(event) {
    const meta = { tool: String(event.tool || ""), sessionID: event.sessionID };
    if (!event.input || typeof event.input !== "object") return;
    try {
      for (const key of Object.keys(event.input)) {
        const value = event.input[key];
        if (typeof value === "string") {
          const result = redactText(value, meta);
          if (result.error || result.hits.blocked > 0) throw new Error("secret-guard: tool input withheld");
          event.input[key] = result.text;
        } else {
          walkMutate(value, (s) => {
            const result = redactText(s, meta);
            if (result.error || result.hits.blocked > 0) throw new Error("secret-guard: tool input withheld");
            return result.text;
          });
        }
      }
    } catch (err) {
      logger.log({ event: "input_error", reason: "redact_failed", tool: meta.tool, sessionID: event.sessionID });
      throw err;
    }
    // Policy geldt alleen wanneer er daadwerkelijk een token in de input zit.
    let snapshot = "";
    try {
      snapshot = JSON.stringify(event.input);
    } catch {
      snapshot = "";
    }
    if (findTokens(snapshot).length === 0) return;
    const decision = decide(meta.tool, event.input, options);
    if (decision.effect === "deny") return;
    let approved = decision.effect === "allow";
    if (decision.effect === "ask") {
      try {
        const answer = await ctx.permission.assert({
          sessionID: event.sessionID,
          agent: event.agent,
          source: "secret-guard",
          action: "unredact",
          resources: [meta.tool],
          save: false,
          metadata: { reason: decision.reason, hosts: decision.hosts || [] },
        });
        approved = answer === true || answer?.approved === true || answer?.allow === true || answer?.granted === true;
      } catch {
        approved = false;
      }
    }
    if (!approved) {
      logger.log({ event: "permission", reason: "not_granted", tool: meta.tool, sessionID: event.sessionID });
      // Geen toestemming: de hele toolaanroep blokkeren, niet alleen terugzetten.
      throw new Error("secret-guard: tool call blocked by policy");
    }
    walkMutate(event.input, (s) => unredact(s, vault, () => true));
    logger.log({ event: "unredact", reason: decision.reason, tool: meta.tool, sessionID: event.sessionID });
  }

  /** @param {any} event */
  function afterHandler(event) {
    const meta = { tool: String(event.tool || ""), sessionID: event.sessionID };
    try {
      if (event.status === "error") {
        if (event.error && typeof event.error.message === "string") event.error.message = redactText(event.error.message, meta).text;
        return;
      }
      if (event.result && typeof event.result === "object") {
        walkMutate(event.result, (s) => redactText(s, meta).text);
        if (typeof event.result.output === "string") event.result.output = redactText(event.result.output, meta).text;
      }
    } catch (err) {
      logger.log({ event: "redact_error", reason: "execute.after", tool: meta.tool, sessionID: event.sessionID });
      if (event.result && typeof event.result === "object") {
        event.result = { output: WITHHELD, content: [{ type: "text", text: WITHHELD }], metadata: {} };
      }
    }
  }

  /** @param {any} event */
  function permissionHandler(event) {
    if (!options.strictEnvFiles) return;
    const action = String(event.action || event.tool || "");
    if (action !== "read" && action !== "read_file") return;
    const resources = Array.isArray(event.resources)
      ? event.resources
      : [event.resource, event.path, event.filePath].filter(Boolean);
    if (resources.some((r) => /(^|[\\/])\.env(\..*)?$/.test(String(r)))) event.effect = "deny";
  }

  /** @param {any} event */
  function shellHandler(event) {
    if (!options.scrubShellEnv || !event.env || typeof event.env !== "object") return;
    for (const key of Object.keys(event.env)) {
      if (isSensitiveName(key)) delete event.env[key];
    }
  }

  return {
    /** Registreert alles; elke registration wordt ge-await. */
    async register() {
      const toolHooks = [
        ["execute.before", beforeHandler],
        ["execute.after", afterHandler],
      ];
      for (const [kind, fn] of toolHooks) {
        const reg = await ctx.tool?.hook?.(kind, fn);
        if (reg?.dispose) registrations.push(reg);
      }
      const sessionHooks = [
        ["prompt", promptHandler],
        ["context", contextHandler],
        ["compaction", contextHandler],
        ["generate", contextHandler],
        ["title", contextHandler],
        ["http.request", httpHandler],
      ];
      for (const [kind, fn] of sessionHooks) {
        const reg = await ctx.session?.hook?.(kind, fn);
        if (reg?.dispose) registrations.push(reg);
      }
      if (ctx.permission?.hook) {
        const reg = await ctx.permission.hook("evaluate", permissionHandler);
        if (reg?.dispose) registrations.push(reg);
      }
      if (ctx.shell?.hook) {
        const reg = await ctx.shell.hook("create.before", shellHandler);
        if (reg?.dispose) registrations.push(reg);
      }
      return registrations;
    },
    dispose() {
      for (const reg of registrations) {
        try {
          reg.dispose();
        } catch {
          /* cleanup mag nooit crashen */
        }
      }
      registrations.length = 0;
    },
    handlers: { promptHandler, contextHandler, httpHandler, beforeHandler, afterHandler, permissionHandler, shellHandler, redactText, redactDeep },
  };
}
