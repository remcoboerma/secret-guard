# API-notities — Fase 0 (feitelijke bevindingen)

Opgesteld 2026-11-28 door **empirische probing** van de lokaal geïnstalleerde OpenCode.
Alle sectie-5-aannames zijn als hypothese behandeld; hieronder staat wat daadwerkelijk is waargenomen.
De probe staat in `probe/` (wegwerp, niet geladen als plugin). De ruwe
waarnemingen stonden in een tijdelijke map en zijn na Fase 0 opgeruimd; de
feitelijke bevindingen staan hieronder.

## Versies en startwijze

```
$ opencode --version
opencode v2.4.2
$ node --version
v22.22.0
```

Geïnstalleerd is **2.4.2**, newer dan het bereik in de opdrachtbrief (2.0.x–2.2.x). De bron noemt 2.0.19 als ondergrens voor integraties; dat kon niet lokaal worden geverifieerd en is daarom niet bevestigd.

Relevante CLI-vlaggen (uit `--help`):

- `opencode <subcommando> --standalone` — eigen private server in plaats van de gedeelde backgroundservice. **Dit is de gebruikte isolatieroute.**
- `--server <url>` — verbinden met een bestaande server; `--prompt`, `--session`, `--auto`, `--format choice`.
- `opencode service status` → `http://0.0.0.0:49374`. Er draait dus een gedeelde service; die is **niet** aangeraakt. Geen `service restart/stop`, geen `reload`, geen upgrade uitgevoerd.
- `opencode run --standalone <prompt>` werkte met tijdelijke `HOME` en `XDG_CONFIG_HOME`/`XDG_DATA_HOME`/`XDG_STATE_HOME`/`XDG_CACHE_HOME` en een tijdelijke projectmap.

Geïsoleerde provider-config (bevestigd werkend):

```jsonc
{
  "model": "stub/m",
  "plugins": ["/abs/pad/naar/plugin-map"],
  "providers": {
    "stub": {
      "package": "aisdk:@ai-sdk/openai-compatible",
      "settings": { "baseURL": "http://127.0.0.1:18731/v1", "apiKey": "stub" },
      "models": { "m": { "name": "m" } }
    }
  }
}
```

Het `aisdk:`-pakket werd door OpenCode zelf geladen (geen eigen dependency, geen netwerkverkeer vanuit de plugin).

## Bevindingen per punt uit 5.2

| # | Punt | Status | Bevinding |
|---|---|---|---|
| 1 | Plain-object default export, mapstructuur, foutmelding | **bevestigd** | `export default { id, async setup(ctx) }` laadt zonder import van `@opencode/plugin` of `effect`. Config-sleutel `plugins` werkt. Een **map** met `package.json` (`"type":"module"`) + `index.js` werkt; een pad naar **één bestand** (`…/index.js`) wordt stilzwijgend overgeslagen (geen hook-aanroepen, geen waarschuwing). Fout in de map → server-log: `WARN failed to load plugin target=… cause="Cause([Die(Error: …)])"`; de sessie loopt door. Plugin-mappen worden gewatcht (`watcher started path=… type=file`). |
| 2 | Exacte eventvormen | **bevestigd, met afwijkingen** | Zie onderstaande eventtabellen. `execute.before` heeft extra `info` en `codemode`. `prompt` is een object (`event.prompt.text`). |
| 3 | `result` vervangbaar? `tool.execute` wrappen? MCP-reconnect? | **afwijkend** | `event.result` in `execute.after` is vervangbaar (descriptor `writable:true`, toewijzing blijft staan en belandt in het volgende modelverzoek). Maar: `editor.list()`-objecten zijn **niet** de objecten die bij uitvoering gebruikt worden. `e.info === transformTool` → `false`, `e.info.execute === transformExecute` → `false`, marker op de gewrapte functie → `false` in de hook. De `execute.before/after`-hooks vuurden wél. De transform-callback werd **7×** gereplayed (o.a. bij MCP-connect/disconnect); een Symbol-op-de-tool voorkwam dubbel wrappen niet, omdat elke replay nieuwe tool-objecten oplevert. MCP-reconnect observable via toollijst 28 → 29 → 28. **Conclusie: transform-wrapper is best-effort; primaire routes zijn `execute.after` + `session.context` + `http.request`.** |
| 4 | `message.content`-parts in-place schrijfbaar | **bevestigd** | `message.content` is een gewone `Array`, property `writable:true, configurable:true`. Parts zijn gewone objecten met `type`-strings: `text`, `tool-call`, `tool-result`. `part.text` is beschrijfbaar. `event.system` is eveneens een array van `{type,text}`-objecten. |
| 5 | Code Mode via gewrapte `execute` / hooks | **afwijkend (gap)** | De Code Mode-tool heet `execute` met input `{ code: string }`; hij staat in `event.tools` maar **niet** in `ctx.tool.list()`. Een aanroep vuurt `execute.before/after` met `tool:"execute"`, `input:{code}`. De **interne** `tools.shell({...})`-call vuurt géén `execute.before/after` (geen hook met `tool:"shell"` en `codemode:true` waargenomen). Dekking blijft daarom via `session.context` (tool-result-parts) en `http.request` (laatste vangnet). |
| 6 | `title`-event | **bevestigd** | Heeft `system`, `messages`, `options`, `model`, `sessionID`. `messages` bevat een `user/text`-part. Overslaan is niet nodig; registreren is zinvol. |
| 7 | `http.request` bereik en body | **bevestigd** | Event: `{ sessionID, agent, model, kind, request }`, `request` is een echte `Request`. `kind` ∈ `title`, `primary` (ook meerdere keren). Vuurde voor alle waargenomen provider-aanroepen, **ook in subagent-sessies**: 7 aanroepen, 2 verschillende `sessionID`s, agents `build` en `general`. Body is JSON (`POST`). Originele headers bevatten `authorization`, `content-length`, `content-type`, user-agent, diverse `x-*`. Vervangen van `event.request` door `new Request(request, { body, headers })` werkt; verwijderde `content-length` bleef weg en de gewijzigde body verscheen in de stub-requests. |
| 8 | MCP-toolnamen | **bevestigd** | `ctx.mcp.list()` geeft `{ location: { directory }, data: [] }` (tijdens `setup`, vóór connect). Toolnaam in `editor.list()` wordt `<server>_<tool>`: met server `probe` en tool `probe_echo` → `probe_probe_echo`. Naamverschillen: V2 gebruikt `shell` en `subagent`. |
| 9 | Reload-gedrag | **gedeeltelijk** | Cleanup-functie van `setup` draaide bij shutdown (`cleanup registrations=14`). Plugin-map wordt gewatcht. Module-level state over een echte `opencode reload` heen is **niet getest**: de brief vereist daarvoor eerst toestemming. Zie `docs/open-questions.md`. |
| 10 | Geïsoleerde OpenCode | **bevestigd** | `opencode --standalone` met eigen tijdelijke HOME/XDG-mappen en eigen provider-config raakt de gedeelde service niet. Zie hierboven. |

## Eventvormen (sleutels + types, geen waarden)

**`ctx.tool.hook("execute.before", e)`**
```
{ tool: string, info: {name, description, input: function, output: function, execute: function,
                       [freeform], [options], [id]}, codemode: boolean,
  sessionID: string, agent: string, messageID: string, id: string, input: object }
```
Mutatie van `e.input.command` was effectief: de shell voerde de gewijzigde waarde uit (`PROBE_MUTATED_INPUT`).

**`ctx.tool.hook("execute.after", e)`**
```
{ ...dezelfde sleutels..., status: "completed", result: { output, content, metadata } }
```
`status` was `"completed"`. `e.result` is beschrijfbaar en een vervanging (`output` + `content`) verscheen in de TUI én in het volgende modelverzoek. Foutpad (`status:"error"`) is niet waargenomen; moet met fake-ctx worden getest.

**`ctx.session.hook("prompt", e)`**
```
{ sessionID, messageID, prompt: { text, files, [agents], [skills] }, [metadata], delivery }
```
`e.prompt.text = "…"` was effectief: de gewijzigde tekst stond in alle drie stub-request-bodies; de originele tekst kwam nergens voor.

**`ctx.session.hook("context", e)`** en **`("title", e)`**
```
context: { sessionID, model, system: Part[], messages: Message[], options, agent, tools: Record<string,Tool> }
title:   { sessionID, model, system: Part[], messages: Message[], options }
```
`tools` bevat `execute` (Code Mode) als synthetische tool. Message-vorm `{ id?, role, content: Part[] }`; part-vormen:
`{type:"text", text}`, `{type:"tool-call", id, name, input, providerExecuted}`, `{type:"tool-result", id, name, result, providerExecuted}`.

**`ctx.session.hook("http.request", e)`**
```
{ sessionID, agent, model, kind: "title"|"primary", request: Request }
```

**Overige geregistreerde hooks** (registratie slaagde, vuurde in deze scenario's niet): `compaction`, `generate`, `model.request` ( `{sessionID, agent, model, kind, baseURL, headers}` ), `http.response`, `retry`, `permission.evaluate`, `shell.create.before`.

**API-vorm hostobjecten**

- `ctx`: `app`, `location`, `options`, `agent`, `aisdk`, `command`, `credential`, `event`, `experimental`, `generate`, `model`, `provider`, `integration`, `mcp`, `permission`, `plugin`, `reference`, `rpc`, `skill`, `storage`, `tool`, `vcs`, `websearch`, `worktree`, `session`, `shell`.
- `ctx.tool`: `reload`, `list`, `transform`, `hook`. `ctx.tool.list()` → array van 28 tool-objecten.
- `ctx.tool.transform(editor)`: editor heeft `list`, `get`, `namespace`, `add`, `update`, `remove`. Callback is synchroon en wordt gereplayed.
- `ctx.session`: `hook`, `list`, `create`, `get`, `remove`, `switchAgent`, `switchModel`, `prompt`, `generate`, `command`, `compact`, `synthetic`, `interrupt`, `update`, `move`, `wait`, `context`, `instructions`.
- `ctx.permission`: `hook`, `list`, `get`, `reply`, `assert` — `assert` aanwezig als functie.
- `ctx.storage`: **`get`, `set`, `remove`, `scan`** (niet `read`). `scan("probe")` → `{ entries: [] }`.
- `ctx.mcp`: `list`, `transform`, `reload`. `ctx.shell`: `hook`. `ctx.command`: `list`, `transform`, `reload`.
- `ctx.options` is `{}` bij een plugin-entry als losse padstring; met `{ package, options }` wordt `options` doorgegeven (config-vorm aangenomen op basis van de brief, niet separaat geverifieerd).

## Besluit na Fase 0

Punt 3 wijkt af; punt 4 is bevestigd. Conform de beslisregel:

1. **Primaire tool-output-route:** `ctx.tool.hook("execute.after")` — `e.result` vervangen (bevestigd effectief).
2. **Primaire terugzet-route:** `ctx.tool.hook("execute.before")` — `e.input` muteren (bevestigd effectief) en blokkeren via `throw`.
3. **Historie/modelcontext:** `session.hook("context"|"title"|…)` — parts in-place redigeren (bevestigd).
4. **Laatste vangnet:** `session.hook("http.request")` — body herschrijven (bevestigd).
5. `ctx.tool.transform`-wrapper blijft als **best-effort** aanwezig (voor versies waarin het wél werkt), gemarkeerd op de functie én op de tool, zonder bijeffecten in de callback.

Deze afwijking wordt expliciet in de README gemeld.
