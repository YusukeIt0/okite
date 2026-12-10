// End-to-end tests: install into a throwaway home and workspace, then run every script.
//
// Time is simulated with OKITE_TODAY, so a year of monthly and half-yearly checks runs in seconds.
// Nothing outside the temporary folder is touched, and notifications are printed instead of sent.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "bin", "okite.mjs");

class Env {
  constructor() {
    this.tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "okite-test-")));
    this.home = path.join(this.tmp, "home");
    this.ws = path.join(this.tmp, "work");
    fs.mkdirSync(this.home);
    fs.mkdirSync(this.ws);
    this.ins = path.join(this.ws, ".agent-instructions");
    this.results = path.join(this.tmp, "results");
    this.log = path.join(this.tmp, "check.log");
  }
  env(extra = {}) {
    return { ...process.env, HOME: this.home, OKITE_QUIET: "1", OKITE_LOG: this.log,
      OKITE_CONFIG: path.join(this.ins, "okite.json"), ...extra };
  }
  run(args, { input, env } = {}) {
    return spawnSync(process.execPath, args, { input, encoding: "utf8", env: this.env(env), timeout: 60000 });
  }
  cli(...args) {
    return this.run([CLI, ...args]);
  }
  install(...flags) {
    const r = this.cli("init", "--workspace", this.ws, "--no-claude", "--no-codex", ...flags, "--yes");
    assert.equal(r.status, 0, r.stderr);
    const file = path.join(this.ins, "okite.json");
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), check_public_repos: false }));
    return r;
  }
  check(day, results = this.results) {
    return this.run([path.join(this.ins, "bin", "check.mjs")], { env: { OKITE_TODAY: day, OKITE_RESULTS: results } });
  }
  result(month) {
    return fs.readFileSync(path.join(this.results, `${month}.md`), "utf8");
  }
  write(rel, text) {
    fs.mkdirSync(path.dirname(path.join(this.ins, rel)), { recursive: true });
    fs.writeFileSync(path.join(this.ins, rel), text);
  }
  close() {
    fs.rmSync(this.tmp, { recursive: true, force: true });
  }
}

let e;
beforeEach(() => (e = new Env()));
afterEach(() => e.close());

describe("install", () => {
  test("a dry run changes nothing", () => {
    const r = e.cli("init", "--workspace", e.ws, "--claude", "--codex", "--dry-run");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Nothing changed/);
    assert.deepEqual(fs.readdirSync(e.ws), []);
    assert.equal(fs.existsSync(path.join(e.home, ".claude")), false);
  });

  test("without --yes and without a terminal, nothing is applied", () => {
    const r = e.cli("init", "--workspace", e.ws, "--no-claude", "--no-codex");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /--yes/);
    assert.deepEqual(fs.readdirSync(e.ws), []);
  });

  test("creates the layers with no placeholders left", () => {
    e.install("--claude", "--codex");
    for (const p of [path.join(e.ws, "AGENTS.md"), ...["common-work.md", "candidates.md", "CHANGELOG.md", "checks/README.md", "README.md"].map((f) => path.join(e.ins, f)),
      path.join(e.home, ".claude", "CLAUDE.md"), path.join(e.home, ".codex", "AGENTS.md")]) {
      assert.ok(fs.existsSync(p), p);
      assert.doesNotMatch(fs.readFileSync(p, "utf8"), /\{\{/, p);
    }
    assert.match(fs.readFileSync(path.join(e.ws, "AGENTS.md"), "utf8"), new RegExp(e.ws.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });

  test("the shared entry fits the length limits", () => {
    e.install();
    const text = fs.readFileSync(path.join(e.ws, "AGENTS.md"), "utf8");
    assert.ok(text.split("\n").length <= 200);
    assert.ok(Buffer.byteLength(text) < 32 * 1024);
  });

  test("a rerun keeps existing files and does not duplicate hooks", () => {
    e.install("--claude", "--codex");
    fs.writeFileSync(path.join(e.ws, "AGENTS.md"), "mine\n");
    e.install("--claude", "--codex");
    assert.equal(fs.readFileSync(path.join(e.ws, "AGENTS.md"), "utf8"), "mine\n");
    const settings = JSON.parse(fs.readFileSync(path.join(e.home, ".claude", "settings.json"), "utf8"));
    const commands = settings.hooks.SessionStart.flatMap((g) => g.hooks.map((h) => h.command));
    assert.equal(commands.length, new Set(commands).size);
    assert.ok(commands.some((c) => c.includes("check.mjs")));
    const toml = fs.readFileSync(path.join(e.home, ".codex", "config.toml"), "utf8");
    assert.equal(toml.match(/\[permissions\.okite\]/g).length, 1);
  });

  test("existing Claude Code settings are kept", () => {
    fs.mkdirSync(path.join(e.home, ".claude"));
    fs.writeFileSync(path.join(e.home, ".claude", "settings.json"), JSON.stringify({ model: "x", hooks: { Stop: [{ hooks: [] }] } }));
    e.install("--claude");
    const settings = JSON.parse(fs.readFileSync(path.join(e.home, ".claude", "settings.json"), "utf8"));
    assert.equal(settings.model, "x");
    assert.ok(settings.hooks.Stop);
    assert.ok(fs.readdirSync(path.join(e.home, ".claude")).some((n) => n.startsWith("settings.json.okite-backup-")));
    assert.ok(settings.permissions.ask.includes(`Edit(/${path.join(e.ws, "AGENTS.md")})`));
  });

  test("Codex gets a sandbox profile: memo and log writable, rules read-only", () => {
    fs.mkdirSync(path.join(e.home, ".codex"));
    fs.writeFileSync(path.join(e.home, ".codex", "config.toml"), 'model = "x"\n\n[tui]\ntheme = "dark"\n');
    e.install("--codex");
    const toml = fs.readFileSync(path.join(e.home, ".codex", "config.toml"), "utf8");
    assert.ok(toml.startsWith('default_permissions = "okite"\n'), "top-level key must come before any table");
    assert.match(toml, /model = "x"/);
    assert.ok(toml.includes(`"${e.ins}" = "write"`));
    assert.ok(toml.includes(`"${path.join(e.ins, "projects")}" = "read"`));
  });

  test("a Codex config that already picks a sandbox is left alone", () => {
    fs.mkdirSync(path.join(e.home, ".codex"));
    fs.writeFileSync(path.join(e.home, ".codex", "config.toml"), 'sandbox_mode = "workspace-write"\n');
    const r = e.install("--codex");
    assert.equal(fs.readFileSync(path.join(e.home, ".codex", "config.toml"), "utf8"), 'sandbox_mode = "workspace-write"\n');
    assert.match(r.stdout, /left it alone/);
  });

  test("an existing AGENTS.md is kept and okite's version is saved next to it to merge", () => {
    fs.writeFileSync(path.join(e.ws, "AGENTS.md"), "# my rules\n");
    const r = e.install();
    assert.equal(fs.readFileSync(path.join(e.ws, "AGENTS.md"), "utf8"), "# my rules\n");
    assert.match(fs.readFileSync(path.join(e.ws, "AGENTS.okite.md"), "utf8"), /# Shared principles/);
    assert.match(r.stdout, /Next:[\s\S]*Merge \.\/AGENTS\.okite\.md into \.\/AGENTS\.md/);
  });

  test("an AGENTS.md that already has okite's rules gets no second copy", () => {
    e.install();
    fs.rmSync(path.join(e.ins, "okite.json"));
    e.install();
    assert.equal(fs.existsSync(path.join(e.ws, "AGENTS.okite.md")), false);
  });

  test("uninstall removes okite's hooks, prompts and sandbox profile but keeps your rules and settings", () => {
    fs.mkdirSync(path.join(e.home, ".codex"));
    fs.writeFileSync(path.join(e.home, ".codex", "config.toml"), 'model = "x"\n\n[tui]\ntheme = "dark"\n');
    fs.mkdirSync(path.join(e.home, ".claude"));
    fs.writeFileSync(path.join(e.home, ".claude", "settings.json"), JSON.stringify({ model: "y", permissions: { ask: ["Bash(rm:*)"] } }));
    e.install("--claude", "--codex");
    const r = e.cli("uninstall", "--workspace", e.ws, "--yes");
    assert.equal(r.status, 0, r.stderr);
    const settings = JSON.parse(fs.readFileSync(path.join(e.home, ".claude", "settings.json"), "utf8"));
    assert.equal(settings.model, "y");
    assert.deepEqual(settings.permissions.ask, ["Bash(rm:*)"]);
    assert.doesNotMatch(JSON.stringify(settings.hooks || {}), /agent-instructions/);
    const toml = fs.readFileSync(path.join(e.home, ".codex", "config.toml"), "utf8");
    assert.doesNotMatch(toml, /okite/);
    assert.match(toml, /model = "x"/);
    assert.match(toml, /\[tui\]\ntheme = "dark"/);
    assert.ok(fs.existsSync(path.join(e.ws, "AGENTS.md")));
    assert.ok(fs.existsSync(path.join(e.ins, "candidates.md")));
    assert.equal(fs.existsSync(path.join(e.ins, "bin")), false);
  });

  test("update refreshes the scripts", () => {
    e.install();
    fs.writeFileSync(path.join(e.ins, "bin", "check.mjs"), "old");
    const r = e.cli("update", "--workspace", e.ws, "--yes");
    assert.equal(r.status, 0, r.stderr);
    assert.notEqual(fs.readFileSync(path.join(e.ins, "bin", "check.mjs"), "utf8"), "old");
  });
});

describe("status and agent guidance", () => {
  test("status says okite is not set up yet, with what to run", () => {
    const r = e.cli("status", "--workspace", e.ws, "--json");
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.items[0].state, "missing");
    assert.match(out.items[0].fix, /npx @yusukeit0\/okite init/);
  });

  test("status shows a pending merge and the Codex step, then clears the merge once done", () => {
    fs.writeFileSync(path.join(e.ws, "AGENTS.md"), "# my rules\n");
    e.install("--claude", "--codex");
    let items = JSON.parse(e.cli("status", "--workspace", e.ws, "--json").stdout).items;
    assert.ok(items.some((i) => i.state === "todo" && /waiting to be merged/.test(i.label)));
    assert.ok(items.some((i) => i.state === "todo" && /\/hooks/.test(i.fix)));
    assert.ok(items.some((i) => i.state === "ok" && /Claude Code hooks are registered/.test(i.label)));
    fs.writeFileSync(path.join(e.ws, "AGENTS.md"), fs.readFileSync(path.join(e.ws, "AGENTS.okite.md"), "utf8"));
    fs.rmSync(path.join(e.ws, "AGENTS.okite.md"));
    items = JSON.parse(e.cli("status", "--workspace", e.ws, "--json").stdout).items;
    assert.ok(items.some((i) => i.state === "ok" && /Shared AGENTS.md has okite's rules/.test(i.label)));
    assert.match(e.cli("status", "--workspace", e.ws).stdout, /okite status for/);
  });

  test("an older install is told to update, and update records the version", () => {
    e.install();
    const file = path.join(e.ins, "okite.json");
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), okite_version: "0.0.1" }));
    assert.match(e.cli("status", "--workspace", e.ws).stdout, /version 0\.0\.1/);
    e.cli("update", "--workspace", e.ws, "--yes");
    assert.doesNotMatch(e.cli("status", "--workspace", e.ws).stdout, /version 0\.0\.1/);
  });

  test("the setup guide for agents is available offline", () => {
    const r = e.cli("setup-guide");
    assert.match(r.stdout, /instructions for the agent/);
    assert.match(e.cli("--help").stdout, /setup-guide/);
  });
});

describe("Claude Code and Codex share one monthly check", () => {
  const commandsOf = (file) => Object.values(JSON.parse(fs.readFileSync(file, "utf8")).hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));

  test("both tools get the same check hook", () => {
    e.install("--claude", "--codex");
    const claude = commandsOf(path.join(e.home, ".claude", "settings.json")).filter((c) => c.includes("check.mjs"));
    const codex = commandsOf(path.join(e.home, ".codex", "hooks.json")).filter((c) => c.includes("check.mjs"));
    assert.equal(claude.length, 1);
    assert.deepEqual(codex, claude);
    assert.match(claude[0], /--detach$/);
  });

  test("starting both at once gives one result and one notification", async () => {
    e.install();
    const env = { ...e.env(), OKITE_TODAY: "2027-02-01", OKITE_RESULTS: e.results };
    const runOne = () => new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(e.ins, "bin", "check.mjs")], { env });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("close", () => resolve(out));
    });
    const outputs = await Promise.all([runOne(), runOne(), runOne()]);
    assert.equal(outputs.filter((o) => o.includes("[notification]")).length, 1);
    assert.deepEqual(fs.readdirSync(e.results).sort(), ["2027-02.md"]);
  });

  test("a claim left by a run that died is taken over", () => {
    e.install();
    fs.mkdirSync(e.results, { recursive: true });
    const lock = path.join(e.results, "2027-02.md.lock");
    fs.writeFileSync(lock, "12345\n");
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    fs.utimesSync(lock, old, old);
    e.check("2027-02-01");
    assert.ok(fs.existsSync(path.join(e.results, "2027-02.md")));
    assert.equal(fs.existsSync(lock), false);
  });

  test("--detach returns at once and the check still runs", () => {
    e.install();
    const r = e.run([path.join(e.ins, "bin", "check.mjs"), "--detach"], { env: { OKITE_TODAY: "2027-02-01", OKITE_RESULTS: e.results } });
    assert.equal(r.status, 0);
    const file = path.join(e.results, "2027-02.md");
    const until = Date.now() + 10000;
    while (!fs.existsSync(file) && Date.now() < until) spawnSync("sleep", ["0.2"]);
    assert.ok(fs.existsSync(file));
  });

  test("update fixes an older install: adds the Codex check, replaces the old Claude hook, no duplicates", () => {
    e.install("--claude", "--codex");
    const bin = path.join(e.ins, "bin");
    const claudeFile = path.join(e.home, ".claude", "settings.json");
    const codexFile = path.join(e.home, ".codex", "hooks.json");
    // What okite 0.1.0 installed: a shell-backgrounded check for Claude Code only.
    const settings = JSON.parse(fs.readFileSync(claudeFile, "utf8"));
    for (const g of settings.hooks.SessionStart) for (const h of g.hooks) if (h.command.includes("check.mjs")) h.command = `(node '${bin}/check.mjs' >/dev/null 2>&1 &) ; exit 0`;
    fs.writeFileSync(claudeFile, JSON.stringify(settings));
    fs.writeFileSync(codexFile, JSON.stringify({ hooks: { SessionStart: [{ matcher: "startup", hooks: [{ type: "command", command: `node '${bin}/pending-promotions.mjs'` }] }], Stop: [{ hooks: [{ type: "command", command: "say done" }] }] } }));

    const before = e.cli("status", "--workspace", e.ws).stdout;
    assert.match(before, /Codex hooks are missing or outdated: monthly check/);
    assert.match(before, /Claude Code hooks are missing or outdated: monthly check/);

    const r = e.cli("update", "--workspace", e.ws, "--yes");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /type \/hooks/);
    const claude = commandsOf(claudeFile), codex = commandsOf(codexFile);
    assert.equal(claude.filter((c) => c.includes("check.mjs")).length, 1);
    assert.equal(codex.filter((c) => c.includes("check.mjs")).length, 1);
    const perEvent = Object.entries(JSON.parse(fs.readFileSync(claudeFile, "utf8")).hooks).flatMap(([ev, gs]) => gs.flatMap((g) => g.hooks.map((h) => `${ev} ${h.command}`)));
    assert.equal(perEvent.length, new Set(perEvent).size, "no hook twice in the same event");
    assert.ok(codex.includes("say done"), "other hooks stay");
    assert.doesNotMatch(e.cli("status", "--workspace", e.ws).stdout, /missing or outdated/);

    const again = e.cli("update", "--workspace", e.ws, "--yes");
    assert.match(again.stdout, /up to date/);
    assert.doesNotMatch(again.stdout, /type \/hooks/);
  });
});

describe("monthly and half-yearly check", () => {
  beforeEach(() => e.install("--claude"));

  test("the first start writes the month and notifies", () => {
    const r = e.check("2027-01-04");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\[notification\]/);
    assert.match(e.result("2027-01"), /## Monthly check/);
  });

  test("a second start in the same month does nothing", () => {
    e.check("2027-01-04");
    const before = e.result("2027-01");
    const r = e.check("2027-01-20");
    assert.equal(r.stdout, "");
    assert.equal(e.result("2027-01"), before);
  });

  test("a month without use is checked at the next start", () => {
    e.check("2027-01-04");
    e.check("2027-03-02"); // February: the machine was not used
    assert.deepEqual(fs.readdirSync(e.results).sort(), ["2027-01.md", "2027-03.md"]);
  });

  test("the half-yearly review comes every six months", () => {
    for (let m = 1; m <= 8; m++) e.check(`2027-${String(m).padStart(2, "0")}-01`);
    const due = [1, 2, 3, 4, 5, 6, 7, 8].filter((m) => e.result(`2027-${String(m).padStart(2, "0")}`).includes("## Half-yearly review"));
    assert.deepEqual(due, [1, 7]);
  });

  test("stale and repeated candidates are listed", () => {
    e.write("candidates.md", "## Candidates\n\n### Old one\n- Status: candidate\n- Count: 1\n- Last: 2026-10-01\n\n" +
      "### Twice\n- Status: candidate\n- Count: 2\n- Last: 2027-01-02\n\n## Conflicts\n");
    e.check("2027-01-04");
    assert.match(e.result("2027-01"), /Old one \(last seen 95 days ago\)/);
    assert.match(e.result("2027-01"), /- Twice/);
  });

  test("dates in rules and repositories without a card are reported", () => {
    e.write("common-work.md", "- Do this (2026-11-05 per the owner).\n");
    spawnSync("git", ["init", "-q", path.join(e.ws, "app")]);
    e.check("2027-01-04");
    assert.match(e.result("2027-01"), /date 2026-11-05/);
    assert.match(e.result("2027-01"), /attribution "per the owner"/);
    assert.match(e.result("2027-01"), /app \(no card/);
  });

  test("reworded duplicates across layers are found; sibling cards and paths are not", () => {
    fs.appendFileSync(path.join(e.ws, "AGENTS.md"), "\n- If the scope changes during the work, stop and confirm before going further with the change.\n");
    e.write("projects/app.md", "# App\n\n- Location: `/x/app`\n- Status: active\n- How to develop: README\n- Specific rules: below\n\n## Rules\n\n" +
      "- If the scope changes during verification, stop and confirm before going further with the change.\n" +
      "- Release builds are signed with the team certificate and notarized before upload.\n");
    e.write("projects/web.md", "# Web\n\n- Location: `/x/web`\n- Status: active\n- How to develop: README\n- Specific rules: below\n\n## Rules\n\n" +
      "- Release builds are signed with the team certificate and notarized before upload.\n");
    e.check("2027-01-04");
    const text = e.result("2027-01");
    const section = text.split("### Similar sentences")[1].split("###")[0];
    assert.match(section, /workspace\/AGENTS\.md and projects\/app\.md/);
    assert.doesNotMatch(section, /projects\/app\.md and projects\/web\.md/, "sibling cards may share wording");
  });

  test("a failure is notified once a day", () => {
    const blocked = path.join(e.tmp, "not-a-folder");
    fs.writeFileSync(blocked, "");
    const first = e.check("2027-01-04", path.join(blocked, "sub"));
    const second = e.check("2027-01-04", path.join(blocked, "sub"));
    assert.equal(first.status, 1);
    assert.match(first.stdout, /failed/);
    assert.equal(second.status, 1);
    assert.equal(second.stdout, "");
  });
});

describe("promotion reminder", () => {
  beforeEach(() => {
    e.install();
    e.write("candidates.md", "## Candidates\n\n" +
      "### Second time\n- Status: candidate\n- Count: 2\n\n" +
      "### Already proposed\n- Status: proposed (2027-01-10)\n- Count: 3\n\n" +
      "### Only once\n- Status: candidate\n- Count: 1\n\n" +
      "### Declined for now\n- Status: candidate (proposed, the person said later)\n- Count: 2\n\n## Conflicts\n");
  });
  const remind = (event, env) => e.run([path.join(e.ins, "bin", "pending-promotions.mjs")], { input: JSON.stringify(event), env });

  test("session start lists only unproposed repeats", () => {
    const r = remind({ hook_event_name: "SessionStart" });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.hookEventName, "SessionStart");
    assert.match(out.additionalContext, /Second time/);
    for (const other of ["Already proposed", "Only once", "Declined for now"]) assert.doesNotMatch(out.additionalContext, new RegExp(other));
  });

  test("runs after the memo is edited, not after other files", () => {
    assert.match(remind({ hook_event_name: "PostToolUse", tool_input: { file_path: path.join(e.ins, "candidates.md") } }).stdout, /Second time/);
    assert.equal(remind({ hook_event_name: "PostToolUse", tool_input: { file_path: "/x/notes.md" } }).stdout, "");
  });

  test("bad input never blocks", () => {
    const r = e.run([path.join(e.ins, "bin", "pending-promotions.mjs")], { input: "not json", env: { OKITE_CONFIG: "/nonexistent" } });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  });
});

describe("instruction-file guard", () => {
  beforeEach(() => e.install());
  const guard = (command) => e.run([path.join(e.ins, "bin", "guard.mjs")], { input: JSON.stringify({ tool_input: { command } }) }).status;

  test("writes to rule files are blocked", () => {
    assert.equal(guard(`echo x >> '${path.join(e.ins, "common-work.md")}'`), 2);
    assert.equal(guard(`sed -i '' s/a/b/ ${e.ins}/projects/app.md`), 2);
    assert.equal(guard(`cp /tmp/x ${e.ws}/AGENTS.md`), 2);
    assert.equal(guard(`cat ${e.ws}/AGENTS.md > /tmp/copy && echo $(date) >> ${e.ws}/AGENTS.md`), 2);
  });

  test("reads and unprotected files are allowed", () => {
    assert.equal(guard(`cat ${e.ins}/common-work.md | grep rule 2>/dev/null`), 0);
    assert.equal(guard(`git -C ${e.ws} log -- AGENTS.md`), 0);
    assert.equal(guard(`echo x >> ${e.ins}/candidates.md`), 0);
    assert.equal(guard("npm test"), 0);
  });
});

describe("push guard", () => {
  let repo;
  const git = (...a) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  beforeEach(() => {
    spawnSync("git", ["init", "-q", "--bare", path.join(e.tmp, "remote.git")]);
    repo = path.join(e.tmp, "repo");
    spawnSync("git", ["init", "-q", repo]);
    git("remote", "add", "origin", path.join(e.tmp, "remote.git"));
    const r = e.cli("guard", repo, "--yes");
    assert.equal(r.status, 0, r.stderr);
  });
  const commitAndPush = (name) => {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), "x\n");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", name);
    return git("push", "-q", "origin", "HEAD:main").status;
  };

  test("a clean push passes and agent files are blocked", () => {
    assert.equal(commitAndPush("README.md"), 0);
    assert.notEqual(commitAndPush("AGENTS.md"), 0);
  });

  test("files published on purpose can be allowed", () => {
    fs.writeFileSync(path.join(repo, ".git", "okite-allowed-ai-files"), "templates/AGENTS.md\n");
    assert.equal(commitAndPush("templates/AGENTS.md"), 0);
    assert.notEqual(commitAndPush(".claude/settings.json"), 0);
  });
});
