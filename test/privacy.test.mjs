// The repository must not contain personal data: it is meant to be public.
//
// Looks for absolute home paths, real-looking e-mail addresses, secret-store references and private
// keys in every tracked text file. Example values (/Users/you, ~/work, example.com) are allowed.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PATTERNS = {
  "home path": /(^|[\s"'`(=])\/(Users|home)\/(?!you\b|runner\b)[A-Za-z0-9._-]+\//,
  "e-mail": /[A-Za-z0-9._%+-]+@(?!example\.(com|org)\b|users\.noreply\.github\.com\b|anthropic\.com\b)[A-Za-z0-9.-]+\.[a-z]{2,}/,
  "secret reference": new RegExp("op:" + "/{2}"), // 1Password-style references
  "private key": /-----BEGIN [A-Z ]*PRIVATE KEY/,
};

test("no personal data in the repository", () => {
  const files = spawnSync("git", ["-C", ROOT, "ls-files", "-co", "--exclude-standard"], { encoding: "utf8" })
    .stdout.split("\n").filter(Boolean);
  const hits = [];
  for (const f of files) {
    if (/\.(png|jpg|ico)$/.test(f) || f.endsWith("privacy.test.mjs") || !fs.existsSync(path.join(ROOT, f))) continue;
    fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((line, i) => {
      for (const [name, re] of Object.entries(PATTERNS)) if (re.test(line)) hits.push(`${f}:${i + 1}: ${name}`);
    });
  }
  assert.deepEqual(hits, []);
});
