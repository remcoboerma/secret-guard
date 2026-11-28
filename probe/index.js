// Fase-0 throwaway probe. Records ONLY shapes (keys/types/lengths), never values.
// Writes to PROBE_LOG; never to stdout/stderr.
import { appendFileSync } from "node:fs";

const LOG = process.env.PROBE_LOG || "/tmp/opencode/secret-guard-fase0/probe.jsonl";
const WRAPPED = Symbol.for("secret-guard-fase0-wrapped");
const WRAPPED_FN = Symbol.for("secret-guard-fase0-wrapped-fn");
const TOOLS = new Map();

function rec(kind, data) {
  try {
    appendFileSync(LOG, JSON.stringify({ kind, ...data }) + "\n");
  } catch {
    /* probe must never break the host */
  }
}

function prop(obj, key) {
  try {
    const d = Object.getOwnPropertyDescriptor(obj, key);
    return d && "value" in d ? d.value : d?.get ? d.get.call(obj) : undefined;
  } catch {
    return undefined;
  }
}

function descriptor(obj, key) {
  try {
    const d = Object.getOwnPropertyDescriptor(obj, key);
    if (!d) return null;
    return { writable: d.writable, configurable: d.configurable, enumerable: d.enumerable, hasGet: !!d.get, hasSet: !!d.set };
  } catch {
    return null;
  }
}

function shape(value, depth = 0, seen = new Set()) {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "string") return `string(${value.length})`;
  if (t === "number") return "number";
  if (t === "boolean") return "boolean";
  if (t === "function") return "function";
  if (t === "symbol") return "symbol";
  if (t !== "object") return t;
  if (seen.has(value)) return "[circular]";
  if (depth >= 2) return "object";
  const next = new Set(seen);
  next.add(value);
  if (Array.isArray(value)) {
    const out = { __array: value.length };
    if (depth < 1) out[0] = shape(prop(value, "0"), depth + 1, next);
    return out;
  }
  if (value instanceof Request || value instanceof Response) {
    return { __class: value.constructor?.name, keys: Object.keys(value) };
  }
  const out = {};
  for (const key of Object.keys(value).slice(0, 40)) {
    out[key] = shape(prop(value, key), depth + 1, next);
  }
  return out;
}

function keys(value) {
  return value && typeof value === "object" ? Object.keys(value).slice(0, 60) : [];
}

function messageDetail(messages) {
  if (!Array.isArray(messages)) return null;
  return messages.slice(0, 3).map((m) => ({
    role: typeof prop(m, "role") === "string" ? prop(m, "role") : undefined,
    keys: keys(m),
    contentIsArray: Array.isArray(prop(m, "content")),
    contentLen: prop(m, "content")?.length,
    contentDescriptor: descriptor(m, "content"),
    firstPartType: typeof prop(prop(m, "content")?.[0], "type") === "string" ? prop(prop(m, "content")?.[0], "type") : undefined,
    firstPart: shape(prop(m, "content")?.[0], 1),
  }));
}

function detailedRecorder(name) {
  return (event) => {
    const info = { keys: keys(event), shape: shape(event, 0) };
    if (name === "tool.execute.before" || name === "tool.execute.after") {
      const toolName = prop(event, "tool");
      const infoObj = prop(event, "info");
      const exec = prop(infoObj, "execute");
      info.identity = {
        sameToolAsTransform: infoObj === TOOLS.get(toolName),
        sameExecuteAsTransform: exec === TOOLS.get(toolName + ":execute"),
        execHasMarker: !!(exec && prop(exec, WRAPPED_FN)),
        execName: exec?.name,
      };
    }
    if (typeof prop(event, "kind") === "string") info.kindValue = prop(event, "kind");
    if (typeof prop(event, "sessionID") === "string") info.sessionIDValue = prop(event, "sessionID");
    if (name === "tool.execute.after" && "result" in event) {
      info.resultDescriptor = descriptor(event, "result");
      const original = prop(event, "result");
      try {
        event.result = { output: "PROBE_REPLACED", content: original?.content, metadata: original?.metadata };
        info.resultAssignOk = true;
        info.resultAssignStuck = event.result?.output === "PROBE_REPLACED";
      } catch (err) {
        info.resultAssignOk = false;
        info.resultAssignError = String(err?.message || err).slice(0, 200);
      }
      try {
        event.result = original;
      } catch {
        /* ignore */
      }
    }
    if (name === "session.prompt" && process.env.PROBE_MUTATE_PROMPT) {
      try {
        event.prompt.text = "PROBE_MUTATED_PROMPT";
        info.promptMutationStuck = event.prompt.text === "PROBE_MUTATED_PROMPT";
      } catch (err) {
        info.promptMutationError = String(err?.message || err).slice(0, 200);
      }
    }
    if (name === "session.context" || name === "session.title") {
      info.messagesDetail = messageDetail(prop(event, "messages"));
      info.systemDetail = messageDetail(prop(event, "system"));
      const tools = prop(event, "tools");
      if (tools && prop(tools, "execute")) {
        info.codeModeTool = {
          keys: keys(prop(tools, "execute")),
          shape: shape(prop(tools, "execute"), 3),
          inputShape: shape(prop(prop(tools, "execute"), "input"), 4),
          descriptionPrefix: String(prop(prop(tools, "execute"), "description") || "").slice(0, 500),
        };
      }
      if (process.env.PROBE_MUTATE_CONTEXT) {
        let changed = 0;
        for (const part of [...(prop(event, "system") || []), ...(prop(event, "messages") || []).flatMap((m) => prop(m, "content") || [])]) {
          if (part && typeof prop(part, "text") === "string") {
            part.text = "PROBE_MUTATED_CONTEXT";
            changed++;
          }
        }
        info.contextMutationCount = changed;
      }
    }
    if ((name === "tool.execute.before" || name === "tool.execute.after") && process.env.PROBE_MUTATE_INPUT && prop(event, "tool") === "shell" && prop(event, "input")) {
      try {
        event.input.command = "echo PROBE_MUTATED_INPUT";
        info.inputMutationStuck = prop(event, "input")?.command === "PROBE_MUTATED_INPUT";
      } catch (err) {
        info.inputMutationError = String(err?.message || err).slice(0, 200);
      }
    }
    if (name === "tool.execute.after" && process.env.PROBE_MUTATE_RESULT && prop(event, "result")) {
      try {
        event.result.output = "PROBE_MUTATED_RESULT";
        event.result.content = [{ type: "text", text: "PROBE_MUTATED_RESULT" }];
        info.resultMutationStuck = prop(event, "result")?.output === "PROBE_MUTATED_RESULT";
      } catch (err) {
        info.resultMutationError = String(err?.message || err).slice(0, 200);
      }
    }
    if (name === "session.http.request" || name === "session.http.response") {
      const req = prop(event, "request");
      if (req instanceof Request) {
        info.request = { method: req.method, origin: new URL(req.url).origin, bodyUsed: req.bodyUsed };
      }
    }
    rec("hook:" + name, info);
  };
}

async function httpProbe(event) {
  detailedRecorder("session.http.request")(event);
  rec("http:headers", { originalHeaders: [...event.request.headers.keys()] });
  if (!process.env.PROBE_MUTATE_HTTP) return;
  try {
    const request = event.request;
    const before = await request.clone().text();
    const after = before.replaceAll("probe result mutation", "PROBE_HTTP_REPLACED");
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    event.request = new Request(request, { body: after, headers });
    rec("http:mutated", {
      beforeLength: before.length,
      afterLength: after.length,
      changed: before !== after,
      originalHeaders: [...request.headers.keys()],
      contentLengthHeaderPresent: headers.has("content-length"),
    });
  } catch (err) {
    rec("http:mutate-error", { error: String(err?.message || err).slice(0, 200) });
  }
}

function describeApi(ns, name) {
  if (!ns) return null;
  const out = { ns: name, keys: keys(ns) };
  for (const method of keys(ns)) {
    const v = prop(ns, method);
    out[method] = typeof v;
  }
  return out;
}

async function tryCall(label, fn) {
  try {
    const result = await fn();
    rec("call", { label, ok: true, result: shape(result, 0) });
    return result;
  } catch (err) {
    rec("call", { label, ok: false, error: String(err?.message || err).slice(0, 300) });
    return undefined;
  }
}

function register(label, promise) {
  return promise.then(
    (reg) => {
      rec("register", { label, ok: true, regKeys: keys(reg), dispose: typeof reg?.dispose });
      return reg;
    },
    (err) => {
      rec("register", { label, ok: false, error: String(err?.message || err).slice(0, 300) });
      return undefined;
    },
  );
}

export default {
  id: "probe",
  async setup(ctx) {
    rec("setup", {
      ctxKeys: keys(ctx),
      ctx: shape(ctx, 0),
      tool: describeApi(ctx.tool, "tool"),
      session: describeApi(ctx.session, "session"),
      permission: describeApi(ctx.permission, "permission"),
      storage: describeApi(ctx.storage, "storage"),
      mcp: describeApi(ctx.mcp, "mcp"),
      shell: describeApi(ctx.shell, "shell"),
      command: describeApi(ctx.command, "command"),
      optionsKeys: keys(ctx.options),
    });

    const regs = [];

    for (const kind of ["execute.before", "execute.after"]) {
      regs.push(register("tool.hook:" + kind, ctx.tool?.hook?.(kind, detailedRecorder("tool." + kind))));
    }

    try {
      regs.push(
        register(
          "tool.transform",
          Promise.resolve(
            ctx.tool?.transform?.((editor) => {
              rec("transform:call", { editorKeys: keys(editor) });
              const list = editor?.list?.();
              rec("transform:list", { isArray: Array.isArray(list), length: list?.length });
              if (!Array.isArray(list)) return;
              for (const tool of list) {
                const execute = prop(tool, "execute");
                const descriptorInfo = {
                  id: prop(tool, "id"),
                  name: prop(tool, "name"),
                  keys: keys(tool),
                  hasExecute: typeof execute === "function",
                  optionsKeys: keys(prop(tool, "options")),
                  inputType: typeof prop(tool, "input"),
                };
                if (["shell", "read", "execute", "write", "edit"].includes(descriptorInfo.id)) {
                  descriptorInfo.inputShape = shape(prop(tool, "input")?.(), 2);
                  descriptorInfo.optionsShape = shape(prop(tool, "options"), 1);
                }
                rec("transform:tool", descriptorInfo);
                TOOLS.set(descriptorInfo.id, tool);
                TOOLS.set(descriptorInfo.id + ":execute", execute);
                if (typeof execute !== "function" || prop(tool, WRAPPED) || prop(execute, WRAPPED_FN)) continue;
                try {
                  const wrappedExecute = async function (input, tc) {
                    rec("execute:in", {
                      tool: descriptorInfo.id,
                      inputKeys: keys(input),
                      contextKeys: keys(tc),
                    });
                    try {
                      const out = await execute.call(this, input, tc);
                      rec("execute:out", {
                        tool: descriptorInfo.id,
                        keys: keys(out),
                        shape: shape(out, 0),
                      });
                      return out;
                    } catch (err) {
                      rec("execute:error", {
                        tool: descriptorInfo.id,
                        error: String(err?.message || err).slice(0, 300),
                      });
                      throw err;
                    }
                  };
                  Object.defineProperty(wrappedExecute, WRAPPED_FN, { value: true });
                  tool.execute = wrappedExecute;
                  Object.defineProperty(tool, WRAPPED, { value: true });
                  rec("transform:wrapped", { tool: descriptorInfo.id });
                } catch (err) {
                  rec("transform:wrap-error", {
                    tool: descriptorInfo.id,
                    error: String(err?.message || err).slice(0, 300),
                  });
                }
              }
            }),
          ),
        ),
      );
    } catch (err) {
      rec("register", { label: "tool.transform", ok: false, error: String(err?.message || err).slice(0, 300) });
    }

    for (const kind of [
      "prompt",
      "context",
      "compaction",
      "generate",
      "title",
      "model.request",
      "http.request",
      "http.response",
      "retry",
    ]) {
      const handler = kind === "http.request" ? httpProbe : detailedRecorder("session." + kind);
      regs.push(register("session.hook:" + kind, ctx.session?.hook?.(kind, handler)));
    }

    regs.push(register("permission.hook:evaluate", ctx.permission?.hook?.("evaluate", detailedRecorder("permission.evaluate"))));
    regs.push(register("shell.hook:create.before", ctx.shell?.hook?.("create.before", detailedRecorder("shell.create.before"))));

    await tryCall("tool.list", () => ctx.tool?.list?.());
    await tryCall("mcp.list", () => ctx.mcp?.list?.());
    await tryCall("storage.get", () => ctx.storage?.get?.("probe", "probe.json"));
    await tryCall("storage.scan", () => ctx.storage?.scan?.("probe"));
    if (typeof ctx.permission?.assert === "function") rec("permission.assert:present", { type: "function" });

    return () => rec("cleanup", { registrations: regs.filter(Boolean).length });
  },
};
