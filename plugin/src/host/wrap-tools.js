/**
 * Best-effort transform-wrapper. Fase 0 toonde aan dat editor.list()-objecten
 * in OpenCode 2.4.2 niet de objecten zijn die bij uitvoering gebruikt worden;
 * de hooks in hooks.js zijn daarom de primaire route. Deze wrapper blijft
 * aanwezig voor versies waarin het wél werkt, en is bewust vrij van bijeffecten
 * in de (gereplayde) callback.
 */
import { unredact } from "../core/unredact.js";
import { decide } from "../core/policy.js";
import { WITHHELD } from "./hooks.js";

const WRAPPED_FN = Symbol.for("secret-guard-wrapped-execute");
const WRAPPED_TOOL = Symbol.for("secret-guard-wrapped-tool");

/** @param {any} ctx @param {{redactText:Function, options:any, logger:any, vault:any}} deps */
export function registerToolWrapper(ctx, deps) {
  if (typeof ctx.tool?.transform !== "function") return Promise.resolve(null);
  const callback = (editor) => {
    let tools = [];
    try {
      tools = editor?.list?.() || [];
    } catch {
      return;
    }
    for (const tool of tools) {
      const execute = tool?.execute;
      if (typeof execute !== "function" || execute[WRAPPED_FN] || tool[WRAPPED_TOOL]) continue;
      try {
        const wrapped = async (input, context) => {
          let prepared = input;
          try {
            prepared = deps.redactDeep ? deps.redactDeep(input, { tool: tool.id }) : input;
            const decision = decide(String(tool.id || tool.name || ""), prepared, deps.options);
            if (decision.effect === "allow") prepared = unredact(prepared, deps.vault, () => true);
            else if (decision.effect === "ask") {
              const answer = await ctx.permission.assert({ source: "secret-guard", action: "unredact", resources: [tool.id], save: false, metadata: { reason: decision.reason } });
              if (answer === true || answer?.approved === true || answer?.allow === true) prepared = unredact(prepared, deps.vault, () => true);
            }
          } catch {
            throw new Error("secret-guard: tool input withheld");
          }
          let result;
          try {
            result = await execute.call(tool, prepared, context);
          } catch (err) {
            if (err && typeof err === "object" && typeof err.message === "string") err.message = deps.redactText(err.message, { tool: tool.id }).text;
            throw err;
          }
          try {
            return deps.redactDeep ? deps.redactDeep(result, { tool: tool.id }) : result;
          } catch {
            return { output: WITHHELD, content: [{ type: "text", text: WITHHELD }], metadata: {} };
          }
        };
        Object.defineProperty(wrapped, WRAPPED_FN, { value: true });
        tool.execute = wrapped;
        Object.defineProperty(tool, WRAPPED_TOOL, { value: true });
      } catch {
        /* een enkele tool mag de registratie niet breken */
      }
    }
  };
  return Promise.resolve(ctx.tool.transform(callback));
}
