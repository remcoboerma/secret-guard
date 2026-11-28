# Vendor-docs en formaatverificatie

Op 2026-11-28, na expliciete toestemming voor netwerktoegang.

## Methode

1. `ew search.ask` werkte aanvankelijk niet: OpenRouter gaf HTTP 401
   (`User not found`) en Perplexity meldde een ontbrekende API-key. Na het
   sourcen van `~/.bashrc` in een subshell (op verzoek van de gebruiker, zonder
   de inhoud of secrets te tonen) werkte `ew search.ask` wél met
   `openrouter` / `perplexity/sonar`. Er is **geen** `.env` of key gelezen of
   aangepast.
2. Daarnaast rechtstreeks `webfetch` op officiële documentatie-URL's; URLs voor
   Mailgun/B2/Hetzner gevonden via DuckDuckGo-HTML-zoekresultaten en via de
   bronnenlijst van `ew search.ask`.
3. Waar een vendor geen formaat specificeert, is dat expliciet gemeld en is
   **geen** formaatregel toegevoegd; de dekking komt dan uit contextuele
   toewijzing en de exacte-waarde-registry.

## Bevindingen

| Provider | Bron | Bevinding | Status | Actie in `rules.js` |
|---|---|---|---|---|
| OpenRouter | https://openrouter.ai/docs/api-reference/authentication | `sk-or-v1-` + 64 **lowercase** hex, totaal 73 tekens. | **bevestigd** | Regel ongewijzigd; `vendor` + note toegevoegd. |
| Anthropic | https://platform.claude.com/docs/en/manage-claude/authentication | Statische sleutel `sk-ant-api...` (docs tonen `sk-ant-api03-...`). | **bevestigd** | Regel `sk-ant-[A-Za-z0-9_-]{16,}` is bewust breder; `vendor` toegevoegd. |
| GitHub | https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/token-expiration-and-revocation | Prefixes `ghp_`, `github_pat_`, `gho_`, `ghu_`, `ghr_` bevestigd. | **bevestigd** | `gh[pousr]_`-regel dekt deze; `vendor` toegevoegd. |
| GitHub (patternlijst) | https://docs.github.com/en/code-security/secret-scanning/secret-scanning-patterns | Bevestigt providerpatronen, o.a. OpenAI, Anthropic, Stripe, Google, en base64-ondersteuning bij sommige providers. | **bevestigd** | Ondersteunt de varianten-aanpak in `token.js`; geen regelwijziging. |
| AWS | https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html | Access key ID = 20 tekens (`AKIA`/`ASIA` + 16). | **bevestigd** | Regel ongewijzigd; `vendor` toegevoegd. Let op: het voorbeeld staat **niet** literal in de bron (FP-corpus). |
| Stripe | https://docs.stripe.com/keys | `sk_live_`, `rk_live_`, `sk_test_`, `rk_test_` én `sk_org_` (organization API key). | **bevestigd + correctie** | Nieuwe regel `stripe-org` toegevoegd (+ canary en unit-test). |
| OpenAI | https://developers.openai.com/api/docs/guides/api-keys en https://developers.openai.com/api/docs/guides/production-best-practices.md | Bevestigt project keys, service-account keys en Admin API keys; **geen** prefix/lengte op deze pagina's. | **deels** | Regels blijven brief-gebaseerd en zijn niet als vendor-verified gemarkeerd. |
| Mailgun | https://help.mailgun.com/hc/en-us/articles/203380100-Where-can-I-find-my-API-keys-and-SMTP-credentials | Vendor beschrijft Account API Keys en Domain Sending Keys maar **geen** formaat. Community/bronnen noemen `key-` + 32 hex en een nieuwere 32-8-8-vorm. | **niet vendor-verified** | Twee `confidence:"medium"`-regels toegevoegd met expliciete note; kunnen door `options.extraRules` worden overschreven. |
| Backblaze B2 | https://www.backblaze.com/docs/cloud-storage-create-and-manage-app-keys en https://www.backblaze.com/docs/cloud-storage-application-keys | `applicationKey` wordt eenmalig getoond; voorbeeld is een alfanumerieke string met `_`. **Geen vaste prefix, lengte of alphabet** gedocumenteerd: beide waarden zijn opaque strings. `keyID` is een identificatie, geen geheim. | **bevestigd: geen formaatregel mogelijk** | Geen prefixregel. Dekking via contextuele naam: `applicationkey` toegevoegd aan `SENSITIVE_NAME_PARTS`, dus `B2_APPLICATION_KEY=…` wordt geseed. |
| Hetzner | https://docs.hetzner.com/cloud/api/faq/ en https://docs.hetzner.com/cloud/api/getting-started/generating-api-token/ | Token is een **64-byte string**: eerste 32 bytes = prefix voor identificatie, laatste 32 bytes = geheim. **Geen** `hcloud.`-prefix (die aanname uit een ew-antwoord is verworpen). | **bevestigd: geen zelfstandige formaatregel** | Een kale 64-hex-regel zou git-SHA's raken (FP-3), dus geen prefixregel. Dekking via `HCLOUD_TOKEN` (`token` is al gevoelig) + exacte-waarde-registry en de gecodeerde varianten daarvan. |

## Consequenties

- De enige **functionele wijziging** naar aanleiding van vendor-docs is de
  `stripe-org`-regel (eerder gemist formaat) plus de naamdekking voor
  `B2_APPLICATION_KEY`.
- Alle overige regels zijn ofwel bevestigd gebleven, ofwel bewust als
  "niet vendor-verified" gelabeld. Er zijn geen lengtes uit de brief
  gewijzigd op basis van een onbevestigde aanname.
- Er staat geen volledige literal key in bron- of testbestanden; de FP-corpus
  blijft op 0 findings.
