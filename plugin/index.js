/**
 * secret-guard — OpenCode v2 plugin (zero dependency, clean-room).
 * Enige export: default { id, setup }.
 */
import { validateOptions } from "./src/host/config.js";
import { createLogger } from "./src/host/log.js";
import { loadKey } from "./src/host/keyfile.js";
import { seedRegistry } from "./src/host/env-seed.js";
import { createHooks } from "./src/host/hooks.js";
import { registerToolWrapper } from "./src/host/wrap-tools.js";
import { createVault } from "./src/state/vault.js";
import { createRegistry } from "./src/state/registry.js";
import { createRuleset } from "./src/core/rules.js";

export default {
  id: "secret-guard",

  /** @param {any} ctx */
  async setup(ctx) {
    const stateHome = process.env.XDG_STATE_HOME;
    const parsed = validateOptions(ctx.options);
    const options = parsed.options;
    const logger = createLogger({ logPath: options.logPath, stateHome });

    for (const warning of parsed.warnings) logger.log({ event: "config_warning", reason: warning });
    if (!options.enabled) {
      logger.log({ event: "disabled" });
      return () => logger.close();
    }

    try {
      const key = loadKey({ stateHome, log: logger });
      const vault = createVault({ key });
      const registry = createRegistry({ minLength: options.minSecretLength });
      seedRegistry(registry, options, {
        env: process.env,
        directory: ctx.location?.directory,
        log: logger,
      });
      const ruleset = createRuleset({ pii: options.pii, extraRules: options.extraRules });
      const hooks = createHooks(options, { ctx, vault, registry, ruleset, logger });
      await hooks.register();
      await registerToolWrapper(ctx, {
        redactText: hooks.handlers.redactText,
        redactDeep: hooks.handlers.redactDeep,
        options,
        logger,
        vault,
      });

      logger.log({ event: "ready", version: 1, counts: { values: registry.size, vault: vault.size } });
      return () => {
        hooks.dispose();
        logger.close();
      };
    } catch (err) {
      logger.log({ event: "setup_error", reason: err?.name || "error" });
      return () => logger.close();
    }
  },
};
