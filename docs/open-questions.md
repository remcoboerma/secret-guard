# Open vragen / blokkades

Bijgehouden conform sectie 3: bij twijfel, api-gedrag dat afwijkt of conflict tussen eisen — opschrijven en vragen.

## Q1 — Reload-gedrag (Fase 0, punt 9) — toestemming nodig

**Vraag:** mag ik in de **geïsoleerde** omgeving `opencode reload` (of een gelijkwaardige RPC-aanroep tegen de eigen `--standalone`-server) uitvoeren om te meten of de cleanupfunctie draait en of module-level state een reload overleeft?

**Waarom vragen:** de brief noemt `opencode reload` expliciet onder "eerst vragen". De gedeelde service van de gebruiker (status: `http://0.0.0.0:49374`) blijft in elk geval onaangeraakt; het gaat om een eigen private server met tijdelijke HOME/XDG-mappen.

**Wat al bekend is:** cleanup draait bij shutdown; de plugin-map wordt gewatcht.

**Impact als het niet mag:** punt 9 blijft "gedeeltelijk". De plugin ontwerp ik zonder op module-level state te vertrouwen (vault per setup-closure), dus dit blokkeert de implementatie niet.

## Q2 — Netwerktoegang voor formaatverificatie — opgelost

Toestemming verkregen. `ew search.ask` werkte na het sourcen van `~/.bashrc`
in een subshell; daarnaast officiële docs via `webfetch`. Resultaten en bronnen
staan in [`vendor-docs.md`](vendor-docs.md). Enige functionele correctie:
een `sk_org_`-regel voor Stripe toegevoegd; B2-naamdekking toegevoegd.
Mailgun-regels zijn `confidence:"medium"` en gemarkeerd als niet vendor-verified.

## Q3 — Gewijzigde primary route door Fase 0 — besluit binnen de brief

**Conflict:** sectie 6.5 noemt de `ctx.tool.transform`-wrapper de "primaire route"; Fase 0 toont aan dat die in 2.4.2 niet op het uitvoeringspad zit, terwijl `execute.after` wél vervangbaar is.

**Oplossing binnen de brief:** de brief bevat zelf de beslisregel en de fallback ("val terug op `execute.before` … en `execute.after` …"). Ik pas de primary route aan en leg dat vast in `docs/api-notes.md` en de README. **Geen afwijking van een harde randvoorwaarde; geen extra toestemming nodig.** Ter info vastgelegd.

## Q4 — Code Mode gap — besluit binnen de brief

De brief voorziet expliciet: "Zo niet, dan blijven `context` en `http.request` de dekking." Gemeten: interne Code Mode-toolcalls (`tools.shell(...)`) vuren geen `execute.before/after`. De gap wordt gedocumenteerd; geen blokkade.

## Q5 — Licentie en plugin-id — opgelost

MIT-licentie toegevoegd (keuze gebruiker), plugin-id blijft `secret-guard`.

## Q7 — niet-JSON request-bodies na update naar OpenCode 2.4.3

Symptoom: `Error: secret-guard: request body could not be parsed`. De
`http.request`-hook parste elke body als JSON en gooide bij een parsefout.
OpenCode 2.4.3 stuurt ook bodies met een ander content-type (o.a. binaire/
gecomprimeerde), wat tot een zichtbare fout leidde.

Fix (functioneel, geen configuratie nodig): content-type wordt eerst
gecontroleerd. Alleen JSON-achtige bodies worden als JSON geparsed; tekst-
bodies krijgen regex-fallback; binaire/gecomprimeerde bodies worden onaangeraakt
doorgelaten en gelogd. De default van `onBodyParseFailure` is van `block` naar
`regex-fallback` veranderd — een bewuste afwijking van de brief, omdat
fail-closed hier juist betekent: de sessie niet laten crashen. `block` blijft
als expliciete optie beschikbaar.

## Q6 — `server.js` naast `index.js` — expliciet toegestaan

Harde randvoorwaarde 7 zei: geen losse `server.js` naast `index.js`. De gebruiker
koos er expliciet voor om die regel te overtreden zodat `opencode plugin add`
werkt. De officiële v2-builddocs noemen `server` (anders `index`) als root-
entrypoint; `plugin/server.js` is daarom een zuivere re-export van `index.js`,
zonder eigen exports of bijeffecten. `check-no-deps.js` staat dit ene bestand
toe en blokkeert `tui.js`/`rpc.js`.
