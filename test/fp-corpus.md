# FP-corpus en budget

**Budget:** 0 findings op de eigen repo (exclusief `test/` en `probe/`, omdat
die bewust synthetische canaries bevatten) en op een synthetische collectie
gewone tekstbestanden.

**Uitvoering:** `node scripts/fp-corpus.js` → `FP-corpus: 0 findings`.

**Repo-bestanden die worden gescand:** alle `.js`, `.json`, `.md`, `.ts` en
`.txt` onder de repo, met uitzondering van:

- `test/**` — canaries worden daar runtime opgebouwd;
- `probe/**` — wegwerp Fase-0-probe;
- `.git/**`, `node_modules/**`.

**Synthetische 'gewone tekst'-bestanden** (aangemaakt in
`$TMPDIR/secret-guard-fp-corpus`, direct daarna verwijderd):

| Bestand | Inhoud (beschrijving) |
|---|---|
| `readme.txt` | Projectbeschrijving, `make test`, geen secrets. |
| `changelog.txt` | Versienummer, datum, bullet points. |
| `notes.txt` | Git-SHA (40 hex), UUID, versie-achtige tekst. |
| `config.txt` | `PATH`, `NODE_ENV`, `LOG_LEVEL` — niet-gevoelige namen. |
| `code.txt` | `getUserAccountSettingsHandler()`, `token = getTokenFromStore()`. |

**Bewust niet gedaan:** het scannen van willekeurige bestanden elders op de
machine. De omgevingsregels van deze sessie staan geen reads buiten de werkmap
toe (behalve expliciet goedgekeurde temp-mappen); daarom is het corpus
synthetisch opgebouwd. Als alsnog een lijst met echte systeemtextbestanden
gewenst is, is toestemming nodig.

**Toegevoegde FP-hardening naar aanleiding van dit corpus:**
`validate.js` wijst nu ook property-access-ketens af (`process.env.MY_KEY`),
zodat `const SECRET = process.env.MY_KEY` geen contextuele finding oplevert.
