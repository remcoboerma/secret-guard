"""Genereer een synthetische canary zonder het geheim af te drukken.

Schrijft:
  canary.txt      - API_KEY=<synthetische ghp_-key>
  expected.sha256 - SHA-256 van de key (veilig om te tonen/loggen)
"""

import hashlib
import pathlib
import secrets

base = pathlib.Path(__file__).resolve().parent
secret = "ghp_" + secrets.token_hex(18)  # 4 + 36 tekens, voldoet aan formaatregel
(base / "canary.txt").write_text("API_KEY=" + secret + "\n", encoding="utf-8")
(base / "expected.sha256").write_text(
    hashlib.sha256(secret.encode("utf-8")).hexdigest() + "\n", encoding="utf-8"
)
print("canary aangemaakt; alleen de hash staat in expected.sha256")
