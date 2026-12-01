# Rapportage per fase

## Fase 0 — verificatie en probe

**Gedaan.** Wegwerpprobe in `probe/`, tien geïsoleerde `opencode run
--standalone`-sessies met tijdelijke HOME/XDG-mappen, een lokale `node:http`-stub
en een MCP-stdio-testserver. Alle tien punten van 5.2 zijn beantwoord in
[`api-notes.md`](api-notes.md), inclusief `opencode --version` (v2.4.2).

**Bewust niet gedaan:** `opencode reload` en enige actie op de gedeelde service
(status `http://0.0.0.0:49374`). Punt 9 is daardoor gedeeltelijk: cleanup bij
shutdown is bevestigd, reload niet. Zie `open-questions.md` Q1.

**Wijkt af:** punt 3 — de `ctx.tool.transform`-wrapper zit niet op het
uitvoeringspad; `execute.after` is wél vervangbaar, en `execute.before` kan
`e.input` muteren. Conform de beslisregel is het zwaartepunt verschoven naar
`execute.after` + `execute.before` + `context` + `http.request`; de wrapper
blijft best-effort. Punt 5 — interne Code Mode-toolcalls vuren geen
`execute.before/after`; `context` en `http.request` geven dekking.

## Fase 1 — pure kern

**Gedaan.** Tien pure modules in `plugin/src/core/` plus `state/vault.js` en
`state/registry.js`. Detectie in lagen (registry → formaat → structureel →
contextueel → optioneel PII → gebruikersregels), overlapresolutie,
rechts-naar-links vervanging, HMAC-tokengrammatica met varianten, deep walk,
policy en egressheuristiek. 19 unit-tests, waaronder V-1/V-2/V-3, D-1/D-2,
FP-1..FP-4, X-1, U-1..U-5, R-1 en idempotentie.

**Bewust niet gedaan:** entropie als zelfstandige detector (dit is conform de
brief: alleen validator op laag-4-kandidaten).

## Fase 2 — host-adapters

**Gedaan.** Configvalidatie, JSONL-logger met veld-allowlist, 0600-keyfile,
env/.env-seeding, alle hooks, best-effort transform-wrapper en een wiring van
61 regels in `plugin/index.js`. `test/host/fake-ctx.js` bootst de host na; 19
extra host-tests (totaal 38). `scripts/check-no-deps.js` slaagt (N-1).

**Bewust niet gedaan:** `persistVault`, `/secret-guard`-command en
`scrubShellEnv` als actieve feature (Fase 5, toestemming vereist). De optie
`scrubShellEnv` is wel geïmplementeerd in de hook; alleen niet standaard aan.

## Fase 3 — e2e tegen echte OpenCode

**Gedaan.** `test/e2e/run.js` start een volledig geïsoleerde OpenCode v2
(`--standalone`, eigen tijdelijke HOME/XDG-mappen), een `node:http`-stub op een
willekeurige poort en een MCP-stdio-server. Zes scenario's:

- E2E-1 canary in prompt nooit in stub-requestbody;
- E2E-2 canary in bestand gelezen met `read`;
- E2E-3 canary in `shell`-output (`cat`);
- E2E-4 canary uit MCP-tool;
- E2E-5 token teruggezet in `shell`, echte waarde in bestand, volgend verzoek
  alleen token;
- E2E-6 `curl` naar onbekende host zonder toestemming → geen uitvoering.

Per scenario wordt ook gecontroleerd dat de canary niet in het logbestand of op
stdout/stderr staat (L-1/S-1).

**Status:** `node test/e2e/run.js` → **alle scenario's geslaagd** (6/6).
De runner moest van `spawnSync` naar async `spawn`: met een blokkerende spawn
kon de stub-server in hetzelfde proces niet antwoorden, waardoor OpenCode bleef
retryen. Tijdens deze fase is de policy aangescherpt: bij een geweigerde
`permission.assert` wordt de **hele toolaanroep** geblokkeerd (E2E-6), niet
alleen het terugzetten. De policy wordt nu alleen toegepast als de input echt
een token bevat.

## Fase 4 — hardening

**Gedaan.** `scripts/fuzz.js` (100k strings, 0 exceptions), `scripts/perf.js`
(1 MiB zonder secrets ~14 ms < 150 ms; 200 berichten herscannen ~18 ms < 20 ms
dankzij memo per `registry.version`) en `scripts/fp-corpus.js` (0 findings).
Scanvensters: 4 MiB enkel, daarna 256 KiB met 4 KiB overlap; gebruikersregels
64 KiB met 512 bytes overlap.

**Cache-aantoning:** met een teller in een spy-regel: detect-aanroepen voor een
nieuw bericht, 0 voor hetzelfde ongewijzigde bericht (cache-hit), opnieuw bij
een tekstwijziging of verhoging van `registry.version`. De signature is een
goedkope lengte-hash over begin/eind van de tekst, opgeslagen ná redactie.
Context-redactie beperkt zich tot `text`, `result` en `input` van parts (niet
`id`/`role`/`type`), waardoor de herscan ~2 ms blijft.

**Fix na OpenCode 2.4.3:** `http.request` controleert nu content-type; alleen
JSON-achtige bodies worden als JSON geparsed, tekstbodies krijgen
regex-fallback, binaire/gecomprimeerde bodies gaan onaangeraakt door. Default
`onBodyParseFailure` is `regex-fallback` in plaats van `block` (zie
`open-questions.md`, Q7).

**Bewust niet gedaan:** het scannen van willekeurige systeemtextbestanden
buiten de werkmap — zie `test/fp-corpus.md`.

**Wijkt af:** `node --test test/unit` werkt niet in Node 22 (directory-pad wordt
als module behandeld). De scripts gebruiken `node --test test/unit/*.test.js`;
dit staat in de README.

## Vendor-verificatie (na toestemming)

`ew search.ask` werkte na het sourcen van `~/.bashrc` (subshell, zonder secrets
te tonen); daarnaast zijn officiële docs via `webfetch` geraadpleegd. Zie
[`vendor-docs.md`](vendor-docs.md). Bevestigd: OpenRouter, Anthropic, GitHub,
AWS, Stripe, B2 (opaque sleutels) en Hetzner (64-byte token met 32-byte prefix).
Enige functionele correcties: `sk_org_`-regel voor Stripe en
`applicationkey` als gevoelige naamcomponent voor B2. Mailgun-regels zijn
`medium` en gemarkeerd als niet formeel door de vendor gespecificeerd. Voor
Hetzner is bewust **geen** kale 64-hex-regel toegevoegd (FP-3: git-SHA's);
dekking via `HCLOUD_TOKEN` en de registry.

## Installatie in de actieve instance

- Voor publicatie: `git grep` op volledige key-literals → geen treffers;
  `.env` niet getrackt; FP-corpus 0; `check-no-deps` OK. Na publicatie hetzelfde
  opnieuw gecontroleerd.
- Repo: `https://github.com/remcoboerma/secret-guard` (public, MIT).
- `opencode plugin add git+https://github.com/remcoboerma/secret-guard.git#<commit>`
  → geïnstalleerd en toegevoegd aan `~/.config/opencode/opencode.json`
  (gepind op een volledige commit-hash, dus geen automatische updates).
- `opencode reload` → `Configuration reloaded`. De plugin-log toont daarna
  `redact`-events vanuit `context` in de actieve sessie: bevestiging dat de
  hook echt draait. Er zijn geen secretwaarden in het log.
- Afwijking van harde randvoorwaarde 7 (toegestaan door de gebruiker):
  `plugin/server.js` is een zuivere re-export van `index.js`, omdat
  `opencode plugin add` een server-entrypoint vereist. De officiële v2-builddocs
  noemen `server` (anders `index`) als root-entrypoint; de wiring blijft in
  `index.js`.

## Fase 5 — optioneel

**Niet gedaan**, zoals afgesproken: versleutelde vault-persistentie, het
`/secret-guard`-command en activering van `scrubShellEnv` vragen toestemming.
