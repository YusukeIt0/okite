"""The repository must not contain personal data: it is meant to be public.

Looks for absolute home paths, real-looking e-mail addresses, secret-store references and private
keys in every tracked text file. Example values (/Users/you, ~/work, example.com) are allowed.
"""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATTERNS = {
    "home path": re.compile(r"/(Users|home)/(?!you\b|runner\b)[A-Za-z0-9._-]+/"),
    "e-mail": re.compile(r"[A-Za-z0-9._%+-]+@(?!example\.(com|org)\b|users\.noreply\.github\.com\b|anthropic\.com\b)[A-Za-z0-9.-]+\.[a-z]{2,}"),
    "secret reference": re.compile("op:" + "/{2}"),  # 1Password-style references
    "private key": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY"),
}


def tracked_files():
    out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "-co", "--exclude-standard"],
                         capture_output=True, text=True, check=True).stdout
    return [ROOT / p for p in out.splitlines() if p]


class PrivacyTest(unittest.TestCase):
    def test_no_personal_data(self):
        hits = []
        for f in tracked_files():
            if f.suffix in (".png", ".jpg", ".ico") or f.name == "test_privacy.py":
                continue
            for n, line in enumerate(f.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                for name, pat in PATTERNS.items():
                    if pat.search(line):
                        hits.append(f"{f.relative_to(ROOT)}:{n}: {name}")
        self.assertEqual(hits, [])


if __name__ == "__main__":
    unittest.main()
