# secret-guard

OpenCode **v2**-plugin (Node ≥ 22) die voorkomt dat secrets het model bereiken.
Gevonden waarden worden vervangen door een stabiele vault-token
`[[REDACTED:<kind>:<id>[~<enc>]]]`. Alleen in toegestane tool-aanroepen zet de
plugin de oorspronkelijke waarde vlak vóór uitvoering terug. De agent ziet de
waarde nooit.

- **Zero dependency:** geen `dependencies`, `peerDependencies` of `devDependencies`;
  runtime importeert alleen `node:`-modules en eigen bestanden.
- **Clean-room:** geschreven vanuit de opdrachtbrief, zonder broncode van
  `casonadams/opencode-secret-redactor` of `jscheel/opencode-secrets-protect`.
- **Geen build-stap:** ESM + JSDoc + handgeschreven `types.d.ts`.
- **Geen netwerkverkeer, geen stdout/stderr.** Logging gaat naar een JSONL-bestand
  met alleen soort, token-id, tool, sessie-id en aantallen — nooit waarden.

## Installatie

Projectlokaal — zet de **map** (niet het bestand) in de config:

```jsonc
// .opencode/opencode.jsonc
{
  "plugins": [
    { "package": "./plugins/secret-guard", "options": { "pii": false } }
  ]
}
```

Globaal: kopieer de map naar `~/.config/opencode/plugins/secret-guard/` en gebruik
`{ "package": "secret-guard", "options": { ... } }`. Relatieve paden worden
opgelost vanaf het configbestand. Een pad naar één bestand (`index.js`) wordt
door OpenCode **overgeslagen**; het moet een map zijn met `package.json` +
`index.js`.

Geverifieerd op **opencode v2.4.2** met Node v22.22.0. Zie
[`docs/api-notes.md`](docs/api-notes.md) voor alle feitelijke API-bevindingen en
[`docs/vendor-docs.md`](docs/vendor-docs.md) voor de geverifieerde key-formaten.

**Afwijking van de brief, maar volgens de v2-spec:** `plugin/server.js` is een
re-export van `index.js`. De officiële builddocs noemen `server` (anders
`index`) als root-entrypoint voor de server-part; `opencode plugin add` vereist
dat entrypoint voor git-packages. Er zijn geen `tui.js`/`rpc.js` en `index.js`
blijft de enige plaats met de echte wiring en export.

## Opties

Alle opties gaan in `options` van de plugin-entry. Standaarden zijn veilig;
onbekende sleutels en ongeldige waarden worden één keer gelogd en genegeerd.

| Optie | Standaard | Betekenis |
|---|---|---|
| `enabled` | `true` | Plugin aan/uit. |
| `minSecretLength` | `8` | Minimumlengte voor registry-waarden. |
| `pii` | `false` | Optionele PII-regels (e-mail, IBAN/BSN met checksum, Luhn, telefoon). |
| `actions` | `{ default: "redact" }` | Per soort `redact`, `flag`, `block` of `skip`. |
| `unredact` | zie hieronder | Terugzetbeleid per tool. |
| `allowHosts` | `[]` | Hosts waarvoor `shell` met secret wél mag (naast egress-controle). |
| `seedEnv` | `true` | Seed registry uit gevoelige omgevingsvariabelen. |
| `seedEnvFiles` | `[".env", ".env.*"]` | Seeds uit projectmap. |
| `strictEnvFiles` | `false` | Weiger `read` van `.env*` via `permission.hook`. |
| `scrubShellEnv` | `false` | Verwijder gevoelige variabelen uit `event.env`. Kan workflows breken. |
| `extraRules` | `[]` | Eigen regexen (`{ name, pattern, flags?, valueGroup?, action? }`). |
| `allow` | `[]` | Regex-strings van waarden die nooit geredigeerd worden. |
| `onBodyParseFailure` | `"regex-fallback"` | `regex-fallback` (veilig) of `block` (expliciet) bij ongeldige JSON. Andere content-types worden nooit als JSON geparsed. |
| `failMode` | `"closed"` | Altijd `closed`; een andere waarde wordt geweigerd. |
| `logPath` | `null` | Default `$XDG_STATE_HOME/secret-guard/events.jsonl`. |
| `persistVault` | `false` | Fase 5, nog niet geïmplementeerd. |

Standaard `unredact`:

```jsonc
{
  "shell": "allow-if-egress-clean",
  "edit": "ask-unless-env-file",
  "write": "ask-unless-env-file",
  "*": "deny"
}
```

`shell` met een netwerkcommando naar een onbekende host vraagt toestemming via
`ctx.permission.assert`. `edit`/`write` vragen toestemming tenzij het pad `.env`,
`.env.*` of `*.secret` is. MCP-tools en onbekende tools krijgen **geen** terugzetting.
Policy geldt alleen voor input die daadwerkelijk een token bevat. Wordt
toestemming geweigerd, dan wordt de hele toolaanroep geblokkeerd.

## Dekking

| Kanaal | Route |
|---|---|
| Gebruikersprompt | `session.hook("prompt")` — vóór opslag in geschiedenis. |
| Tool-output (ingebouwd + MCP) | `tool.hook("execute.after")` — `result`, `content`, `metadata`, foutmeldingen. |
| Tool-input / terugzetten | `tool.hook("execute.before")` — policy + `permission.assert`. |
| Context, compaction, generate, title | `session.hook` — parts in-place, met memo per `registry.version`. |
| Laatste vangnet | `session.hook("http.request")` — JSON-body redigeren, `content-length` verwijderen. |
| `.env` / `printenv` | Exacte-waarde-registry inclusief base64/url/hex/json-varianten. |

### Bewuste gaps

- **Afbeeldingen en binaire bijlagen** worden niet gescand.
- **Code Mode:** de synthetische `execute`-tool vuurt hooks, maar de *interne*
  `tools.shell(...)`-aanroepen vuuren geen `execute.before/after` (gemeten in
  Fase 0). Dekking komt daar via `session.context` en `http.request`.
- **`ctx.tool.transform`-wrapper** is best-effort: in 2.4.2 zijn de
  `editor.list()`-objecten niet dezelfde objecten als bij uitvoering. De
  functionele routes zijn de hooks. Zie `docs/api-notes.md`, punt 3.
- **Egress-heuristiek is een rem, geen garantie.** Tegen een gemanipuleerde agent
  is OS-niveau egress-controle nodig (container, netns, firewall).
- **Geen PII standaard**, geen bescherming tegen door het model verzonnen secrets.

## Tests en controles

```bash
node --test test/unit/*.test.js   # Node 22 accepteert geen directory-pad
node scripts/check-no-deps.js     # N-1
node scripts/fuzz.js              # 100k strings
node scripts/perf.js              # 1 MiB / 200 berichten
node scripts/fp-corpus.js         # nul valse positieven
node test/e2e/run.js              # geïsoleerde OpenCode + stub-provider
```

De e2e-runner gebruikt eigen tijdelijke `HOME`/`XDG_*`-mappen, een private
`--standalone`-server en een lokale `node:http`-stub. De gedeelde OpenCode-service
van de gebruiker wordt niet aangeraakt.

## Status

Zie [`docs/report.md`](docs/report.md) voor de rapportage per fase en
[`docs/open-questions.md`](docs/open-questions.md) voor openstaande vragen.
Fase 5 (versleutelde vault-persistentie, `/secret-guard`-command,
`scrubShellEnv`) is **niet** geïmplementeerd — daarvoor is toestemming nodig.

`LICENSE` is leeg met een TODO: de eigenaar kiest de licentie. De plugin-id is
`secret-guard` en is niet gewijzigd.
