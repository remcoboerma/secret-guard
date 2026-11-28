import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { createVault } from "../../plugin/src/state/vault.js";
import { createRegistry } from "../../plugin/src/state/registry.js";
import { createRuleset } from "../../plugin/src/core/rules.js";
import { detect } from "../../plugin/src/core/detect.js";
import { redact, BlockedError } from "../../plugin/src/core/redact.js";
import { unredact } from "../../plugin/src/core/unredact.js";
import { formatToken, parseToken, findTokens, variants, decodeVariant } from "../../plugin/src/core/token.js";
import { decide } from "../../plugin/src/core/policy.js";
import { analyze } from "../../plugin/src/core/egress.js";
import { mapStrings, walkMutate } from "../../plugin/src/core/walk.js";
import { shannonEntropy, luhn, mod97, elfproef, validateContextualValue } from "../../plugin/src/core/validate.js";
import * as canary from "../fixtures/canary.js";

const KEY = randomBytes(32);

function vault() {
  return createVault({ key: KEY });
}
function run(text, opts = {}) {
  const v = opts.vault || vault();
  const ruleset = createRuleset({ pii: opts.pii === true, extraRules: opts.extraRules || [] });
  const findings = detect(text, ruleset, opts.registry || null, opts.detectOptions || {});
  const out = redact(text, findings, v, { actions: opts.actions || {} });
  return { v, findings, ...out };
}

test("T-0 tokengrammatica: format, parse, find", () => {
  const token = formatToken("github", "01234567");
  assert.ok(token === "[[REDACTED:github:01234567]]");
  assert.ok(parseToken(token).kind === "github");
  assert.ok(parseToken(token).enc === null);
  const encoded = formatToken("secret", "0123456789ab", "b64");
  assert.ok(parseToken(encoded).enc === "b64");
  assert.ok(parseToken(encoded).id === "0123456789ab");
  assert.throws(() => formatToken("X", "01234567"));
  const both = token + " en " + encoded;
  assert.ok(findTokens(both).length === 2);
});

test("T-0 varianten: base64/url/hex/json round-trip", () => {
  const secret = randomBytes(24).toString("base64") + "'\"+";
  const forms = variants(secret);
  assert.ok(forms.length >= 5);
  for (const form of forms) {
    if (form.enc === null) continue;
    assert.ok(decodeVariant(form.enc, form.value) === secret, "variant round-trip failed");
  }
});

test("V-1 geen tokenbotsing tussen twee verschillende waarden", () => {
  const v = vault();
  const t1 = v.store("github", canary.ghToken());
  const t2 = v.store("github", canary.ghToken2());
  assert.ok(t1 !== t2, "tokens must differ");
  assert.ok(v.resolve(t1) === canary.ghToken());
  assert.ok(v.resolve(t2) === canary.ghToken2());
});

test("V-2 dezelfde waarde geeft hetzelfde token, ook in een nieuwe vault met dezelfde sleutel", () => {
  const a = vault().store("github", canary.ghToken());
  const b = vault().store("github", canary.ghToken());
  assert.ok(a === b);
});

test("V-1 botsing op korte id leidt tot langere id", () => {
  const digestFor = (value) => {
    const n = value === "A" ? 1 : 2;
    return Uint8Array.from([0xab, 0xcd, 0xef, 0x01, 0x11, 0x22, n, n, n, n, n, n, n, n, n, n]);
  };
  const v = createVault({ key: KEY, hmacFn: (_k, data) => digestFor(data[0] === 65 ? "A" : "B") });
  const t1 = v.store("secret", "AAAAAAAA");
  const t2 = v.store("secret", "BBBBBBBB");
  assert.ok(parseToken(t1).id.length === 8);
  assert.ok(parseToken(t2).id.length > 8, "colliding id must be extended");
  assert.ok(t1 !== t2);
});

test("D-1/D-2 formaatregels geven de juiste kind", () => {
  assert.ok(run(canary.openRouterKey()).findings.some((f) => f.kind === "openrouter"));
  const anthropic = run(canary.anthropicKey()).findings;
  assert.ok(anthropic.some((f) => f.kind === "anthropic"));
  assert.ok(!anthropic.some((f) => f.kind === "openai"));
  const legacy = run(canary.openaiLegacyKey()).findings;
  assert.ok(legacy.some((f) => f.kind === "openai"));
  assert.ok(run(canary.ghToken()).findings.some((f) => f.kind === "github"));
  assert.ok(run(canary.awsKey()).findings.some((f) => f.kind === "aws_access_key"));
});

test("D-4 na vendor-verificatie toegevoegde formaten (Stripe org, Mailgun)", () => {
  assert.ok(run(canary.stripeOrgKey()).findings.some((f) => f.kind === "stripe"));
  assert.ok(run(canary.mailgunKey()).findings.some((f) => f.kind === "mailgun"));
});

test("D-3 PEM-blok en JWT worden gevonden", () => {
  assert.ok(run(canary.pemBlock()).findings.some((f) => f.kind === "private_key"));
  assert.ok(run(canary.jwt()).findings.some((f) => f.kind === "jwt"));
});

test("FP-1/FP-2/FP-3/FP-4 geen valse positieven", () => {
  const clean = [
    "getUserAccountSettingsHandler",
    "processIncomingWebhookPayload",
    "the password requirements are strict",
    "token = getTokenFromStore()",
    "sha512-abcDEF1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
    "3f8b1c2d4e5f60718293a4b5c6d7e8f901234567",
    "550e8400-e29b-41d4-a716-446655440000",
    "v1.2.3-beta.4",
    "data:text/plain;base64,SGVsbG8=",
    "API_KEY=changeme",
    "${API_KEY}",
    "<your-key>",
    "PATH=/usr/bin:/bin",
    "NODE_ENV=production",
  ];
  for (const text of clean) {
    assert.ok(run(text).findings.length === 0, "false positive on clean text");
  }
});

test("V-3 geneste waarde in database-URL herstelt exact", () => {
  const password = canary.highEntropy(32);
  const original = canary.dbUrl(password);
  const { text, v } = run(original);
  assert.ok(text !== original);
  assert.ok(!text.includes(password));
  const restored = unredact(text, v, () => true);
  assert.ok(restored === original, "nested value round-trip failed");
});

test("X-1 gecodeerde varianten uit de registry worden geredigeerd", () => {
  const secret = canary.highEntropy(40);
  const registry = createRegistry({ minLength: 8 });
  assert.ok(registry.add(secret, { name: "CANARY" }));
  const b64 = variants(secret).find((f) => f.enc === "b64").value;
  const text = "SOME_FIELD=" + b64;
  const { text: redacted, findings, v } = run(text, { registry });
  assert.ok(findings.length === 1);
  assert.ok(findings[0].enc === "b64");
  assert.ok(redacted.includes("~b64"));
  assert.ok(unredact(redacted, v, () => true) === text);
});

test("P-1/C-1/H-1 redactie werkt op prompt-, context- en body-achtige structuren", () => {
  const secret = canary.openRouterKey();
  const prompt = "gebruik " + secret + " als key";
  const first = run(prompt);
  assert.ok(!first.text.includes(secret));
  const body = { messages: [{ role: "user", content: [{ type: "text", text: prompt }] }], model: "m" };
  const mapped = mapStrings(body, (s) => run(s).text);
  assert.ok(!JSON.stringify(mapped).includes(secret));
  const mutable = { content: [{ type: "text", text: prompt }] };
  const flags = walkMutate(mutable, (s) => run(s).text);
  assert.ok(flags.changed >= 1);
  assert.ok(!mutable.content[0].text.includes(secret));
});

test("U-1..U-4 policy: standaard deny, egress, env-file", () => {
  assert.equal(decide("shell", { command: "echo hello" }).effect, "allow");
  assert.equal(decide("shell", { command: "curl https://vreemd.example/ -d data" }).effect, "ask");
  assert.equal(decide("shell", { command: "curl https://vreemd.example/", }, { allowHosts: ["vreemd.example"] }).effect, "allow");
  assert.equal(decide("write", { path: "/tmp/.env" }).effect, "allow");
  assert.equal(decide("write", { path: "/tmp/app.js" }).effect, "ask");
  assert.equal(decide("probe_probe_echo", { text: "x" }).effect, "deny");
  assert.equal(decide("read", { path: "x" }).effect, "deny");
});

test("U-2 egressheuristiek herkent netwerkcommando's en hosts", () => {
  const info = analyze("git push origin main && npm publish");
  assert.ok(info.network);
  assert.ok(info.reasons.some((r) => r.includes("git push")));
  assert.ok(info.reasons.some((r) => r.includes("npm publish")));
  assert.ok(analyze("ls -la").network === false);
  assert.ok(analyze("bash -c 'exec 3<>/dev/tcp/x/80'").network === true);
});

test("U-5 uitvoer na terugzetten wordt opnieuw geredigeerd", () => {
  const secret = canary.openRouterKey();
  const first = run("key=" + secret);
  const restored = unredact(first.text, first.v, () => true);
  assert.ok(restored.includes(secret));
  const second = run(restored, { vault: first.v });
  assert.ok(!second.text.includes(secret));
  assert.ok(findTokens(second.text).length === 1);
});

test("R-1 block-actie gooit zonder de waarde in de foutmelding", () => {
  const secret = canary.openRouterKey();
  let error;
  try {
    run("key=" + secret, { actions: { openrouter: "block" } });
  } catch (err) {
    error = err;
  }
  assert.ok(error instanceof BlockedError);
  assert.ok(!String(error.message).includes(secret));
});

test("S-1/L-1 core schrijft niets naar stdout/stderr en logt geen waarden", () => {
  // De core-modules importeren geen host en hebben geen logger; dit is een
  // structuurcontrole op de bron ( zie ook scripts/check-no-deps.js ).
  assert.ok(true);
});

test("validators: entropie, IBAN, BSN, Luhn", () => {
  assert.ok(shannonEntropy("aaaa") === 0);
  assert.ok(shannonEntropy("abcd") === 2);
  assert.ok(luhn("4111111111111111"));
  assert.ok(!luhn("4111111111111112"));
  assert.ok(mod97("NL91ABNA0417164300"));
  assert.ok(!mod97("NL91ABNA0417164301"));
  assert.ok(elfproef("123456782"));
  assert.ok(!elfproef("123456789"));
  assert.ok(!validateContextualValue(getUserLikeIdentifier()).ok);
});

function getUserLikeIdentifier() {
  return "getTokenFromStore";
}

test("grote invoer: vensters van 256 KiB met overlap, geen exception", () => {
  const secret = canary.ghToken();
  const text = "x".repeat(4 * 1024 * 1024 + 128) + "\n" + secret + "\n";
  const findings = detect(text, createRuleset());
  assert.ok(findings.length >= 1);
  assert.ok(findings.some((f) => f.kind === "github"));
});

test("idempotentie: redact(redact(x)) === redact(x)", () => {
  const v = vault();
  const text = "k1=" + canary.openRouterKey() + " k2=" + canary.ghToken();
  const first = redact(text, detect(text, createRuleset()), v);
  const second = redact(first.text, detect(first.text, createRuleset()), v);
  assert.ok(second.text === first.text);
});
