/**
 * Minimale nepcontext, gevormd naar de Fase-0-bevindingen in docs/api-notes.md.
 * Geen OpenCode, geen netwerk, geen stdout.
 */

export function createFakeCtx(options = {}, overrides = {}) {
  const registries = { tool: [], session: [], permission: [], shell: [], transform: [] };
  const tools = new Map();

  function makeRegistration(bucket, entry) {
    let active = true;
    return {
      dispose() {
        active = false;
        const idx = bucket.indexOf(entry);
        if (idx !== -1) bucket.splice(idx, 1);
      },
      get active() {
        return active;
      },
    };
  }

  function addTool(id, execute) {
    const tool = {
      id,
      name: id,
      description: "fake tool " + id,
      options: { codemode: false },
      execute: execute || (async () => ({ output: "", content: [], metadata: {} })),
    };
    tools.set(id, tool);
    return tool;
  }

  const ctx = {
    options,
    location: { directory: overrides.directory || "/tmp/fake-project" },
    tool: {
      list: () => [...tools.values()],
      hook(kind, fn) {
        const entry = { kind, fn };
        registries.tool.push(entry);
        return Promise.resolve(makeRegistration(registries.tool, entry));
      },
      transform(fn) {
        registries.transform.push(fn);
        fn({
          list: () => [...tools.values()],
          get: (id) => tools.get(id),
          update(id, update) {
            const tool = tools.get(id);
            if (tool) update(tool);
          },
        });
        return Promise.resolve({ dispose() {} });
      },
    },
    session: {
      hook(kind, fn) {
        const entry = { kind, fn };
        registries.session.push(entry);
        return Promise.resolve(makeRegistration(registries.session, entry));
      },
    },
    permission: {
      assert: overrides.assert || (async () => true),
      hook(kind, fn) {
        const entry = { kind, fn };
        registries.permission.push(entry);
        return Promise.resolve(makeRegistration(registries.permission, entry));
      },
    },
    storage: {
      async get() {
        return undefined;
      },
      async set() {},
      async remove() {},
      async scan() {
        return { entries: [] };
      },
    },
    shell: {
      hook(kind, fn) {
        const entry = { kind, fn };
        registries.shell.push(entry);
        return Promise.resolve(makeRegistration(registries.shell, entry));
      },
    },
  };

  return {
    ctx,
    tools,
    addTool,
    registries,
    /** @param {string} kind @param {any} event */
    async emit(kind, event) {
      const buckets = [registries.tool, registries.session, registries.permission, registries.shell];
      for (const bucket of buckets) {
        for (const entry of bucket.filter((e) => e.kind === kind)) {
          await entry.fn(event);
        }
      }
    },
    replay() {
      for (const fn of registries.transform) {
        fn({
          list: () => [...tools.values()],
          get: (id) => tools.get(id),
          update(id, update) {
            const tool = tools.get(id);
            if (tool) update(tool);
          },
        });
      }
    },
    countRegistrations() {
      return Object.values(registries).reduce((n, list) => n + list.length, 0);
    },
  };
}
