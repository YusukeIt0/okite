#!/usr/bin/env node
// Monthly and half-yearly health check of the instructions and memos.
//
// Run at every agent start (a session-start hook, in the background). If this month's result
// (`<instructions>/checks/YYYY-MM.md`) does not exist yet, check and write it, then send a
// desktop notification. Otherwise do nothing. A month in which the machine was not used is
// checked the next time it starts. The half-yearly review is added when none of the previous
// five monthly results has one. The check only reads; it never edits rules or memos.
// Failures are reported by notification too (at most once a day).
//
// Claude Code and Codex both run it at start (`--detach`, so the agent does not wait). Whichever
// starts first claims the month with a lock file; the other does nothing, so there is one result
// and one notification. A claim left by a run that died is taken over after STALE_LOCK_MS.
//
// Run by hand: node check.mjs --force   (rewrite this month's result)
// Test overrides: OKITE_TODAY=YYYY-MM-DD, OKITE_RESULTS=<dir>, OKITE_LOG=<file>, OKITE_QUIET=1
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { load } from "./config.mjs";
import { parse as parseCandidates } from "./candidates.mjs";

const LABEL = /\b(per (the )?(owner|user)|owner (direction|request|correction)|as instructed by|user (asked|said) on)\b/gi;
const CARD_HEAD = ["- Location:", "- Status:", "- How to develop:", "- Specific rules:"];
const AI_GUARD_MARK = "AI instruction guard";
const HALF_MARK = "## Half-yearly review";
const QUIET = process.env.OKITE_QUIET === "1";
const STALE_LOCK_MS = 30 * 60 * 1000;

const today = () => process.env.OKITE_TODAY || localDate(new Date());
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const logPath = () => process.env.OKITE_LOG || path.join(os.homedir(), ".okite-check.log");
const resultsDir = (cfg) => process.env.OKITE_RESULTS || path.join(cfg.instructions_dir, "checks");
const read = (p) => fs.readFileSync(p, "utf8");
const exists = (p) => fs.existsSync(p);

function rel(p, cfg) {
  for (const [root, name] of [[cfg.instructions_dir, ""], [cfg.workspace, "workspace/"], [os.homedir(), "~/"]]) {
    if (root && p.startsWith(root + "/")) return name + p.slice(root.length + 1);
  }
  return p;
}

function walkMd(dir) {
  if (!exists(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkMd(p));
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out.sort();
}

function layerFiles(cfg) {
  const files = [...cfg.entries, ...cfg.shared, ...cfg.extra_rules].filter(exists);
  const readme = path.join(cfg.instructions_dir, "checks", "README.md");
  if (exists(readme)) files.push(readme);
  return files.concat(walkMd(path.join(cfg.instructions_dir, "projects")));
}

const layerOf = (p, cfg) => (cfg.entries.includes(p) ? 1 : cfg.shared.includes(p) ? 2 : 3);

// Similar sentences, including reworded ones: character 3-gram Jaccard similarity after removing
// code and paths. On a real set of about 700 rule sentences, every pair at 0.5 or above was a
// genuine duplicate, while exact line matching found none of them.
const SIMILAR = 0.5;
const wording = (s) => s.replace(/`[^`]*`/g, "").replace(/(~|\/Users|\/home)\/\S+/g, "")
  .toLowerCase().replace(/[\s、，,。．.「」『』（）()・:：`*_"'!?;\-]/g, "");

function sentences(text) {
  const out = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^[\s\-*>]+/, "").trim();
    if (!line || /^[|#`<]/.test(line)) continue;
    for (const part of line.split(/(?<=[。．!?])|(?<=\.)\s+/)) if (wording(part).length >= 25) out.push(part.trim());
  }
  return out;
}

function grams(s) {
  const w = wording(s), g = new Set();
  for (let i = 0; i + 3 <= w.length; i++) g.add(w.slice(i, i + 3));
  return g;
}

function similarPairs(files, cfg) {
  const items = files.flatMap((f) => sentences(read(f)).map((text) => ({ f, layer: layerOf(f, cfg), text, g: grams(text) })));
  const pairs = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      // Within one file, and within one layer (two tool entries, sibling cards), similar wording is
      // intended; only layer 2 is checked within itself.
      if (a.f === b.f || (a.layer === b.layer && a.layer !== 2)) continue;
      let inter = 0;
      for (const x of a.g) if (b.g.has(x)) inter++;
      const sim = inter / (a.g.size + b.g.size - inter);
      if (inter && sim >= SIMILAR) pairs.push([sim, a, b]);
    }
  }
  return pairs.sort((x, y) => y[0] - x[0])
    .map(([sim, a, b]) => `${rel(a.f, cfg)} and ${rel(b.f, cfg)} (${sim.toFixed(2)}): "${a.text.slice(0, 60)}..." / "${b.text.slice(0, 60)}..."`);
}

function checkCandidates(cfg, now, out) {
  const promote = [], expire = [];
  for (const c of parseCandidates(path.join(cfg.instructions_dir, "candidates.md"))) {
    if (c.status.startsWith("promoted")) {
      expire.push(`${c.title} (promoted: remove it from the candidates)`);
      continue;
    }
    if (c.count >= 2 || c.status.includes("proposed")) promote.push(c.title);
    if (c.last) {
      const days = daysBetween(c.last, now);
      if (days > cfg.stale_days) expire.push(`${c.title} (last seen ${days} days ago)`);
    }
  }
  out.push(["Candidates to propose for promotion (count 2 or more, or proposed)", promote]);
  out.push(["Candidates to remove", expire]);
}

function checkMemory(cfg, now, out) {
  const items = [];
  for (const d of cfg.memory_dirs) {
    if (!exists(d)) continue;
    const index = path.join(d, "MEMORY.md");
    const linked = exists(index) ? new Set([...read(index).matchAll(/\]\(([^)]+\.md)\)/g)].map((m) => m[1])) : null;
    for (const name of fs.readdirSync(d).filter((n) => n.endsWith(".md") && n !== "MEMORY.md").sort()) {
      const f = path.join(d, name);
      const age = daysBetween(localDate(fs.statSync(f).mtime), now);
      if (age > cfg.stale_days) items.push(`${rel(f, cfg)} (not updated for ${age} days: remove it or move it to the project's records)`);
      if (linked && !linked.has(name)) items.push(`${rel(f, cfg)} (not listed in MEMORY.md)`);
    }
    for (const name of [...(linked || [])].sort()) {
      if (!exists(path.join(d, name))) items.push(`${rel(index, cfg)} lists ${name}, which does not exist`);
    }
  }
  out.push(["Memory notes", items]);
}

function checkLayers(cfg, out) {
  const size = [], dated = [], broken = [], dup = [];
  const allowed = new Set(cfg.allowed_dates);
  const entry = path.join(cfg.workspace, "AGENTS.md");
  if (exists(entry)) {
    const lines = read(entry).split("\n").length;
    const bytes = fs.statSync(entry).size;
    if (lines > cfg.entry_max_lines) size.push(`workspace/AGENTS.md has ${lines} lines (guide: ${cfg.entry_max_lines})`);
    if (bytes > cfg.entry_max_bytes) size.push(`workspace/AGENTS.md is ${Math.floor(bytes / 1024)} KB (limit: ${Math.floor(cfg.entry_max_bytes / 1024)} KB)`);
  }
  const projects = path.join(cfg.instructions_dir, "projects");
  for (const name of exists(projects) ? fs.readdirSync(projects).filter((n) => n.endsWith(".md")).sort() : []) {
    const bytes = fs.statSync(path.join(projects, name)).size;
    if (bytes > cfg.card_max_bytes) size.push(`projects/${name} is ${Math.floor(bytes / 1024)} KB: split task-specific rules into projects/<name>/<task>.md`);
  }
  for (const f of layerFiles(cfg)) {
    const text = read(f), r = rel(f, cfg);
    for (const d of [...new Set(text.match(/20\d\d-\d\d-\d\d/g) || [])].sort()) if (!allowed.has(d)) dated.push(`${r}: date ${d}`);
    for (const m of [...new Set((text.match(LABEL) || []))].sort()) dated.push(`${r}: attribution "${m}"`);
    for (const m of new Set([...text.matchAll(/`(\/[^`*<>]+)`/g)].map((x) => x[1]))) {
      if (!m.includes("YYYY") && !exists(m.split(":")[0].replace(/\/$/, ""))) broken.push(`${r}: ${m}`);
    }
    for (const m of new Set([...text.matchAll(/`(projects\/[^`*<>]+\.md)`/g)].map((x) => x[1]))) {
      if (!exists(path.join(cfg.instructions_dir, m))) broken.push(`${r}: ${m}`);
    }
  }
  dup.push(...similarPairs(layerFiles(cfg), cfg));
  out.push(["Length", size]);
  out.push(["Dates or attributions in rule text (move them to CHANGELOG.md)", dated]);
  out.push(["Broken references", broken]);
  out.push(["Similar sentences in more than one layer, including rewordings (an agent also looks for duplicates in meaning when explaining this result)", dup]);
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 30000 });
  return r.error ? null : r;
}

function githubVisibility(remote) {
  const m = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/);
  if (!m) return null;
  const r = run("gh", ["repo", "view", m[1], "--json", "visibility", "-q", ".visibility"]);
  return (r && r.stdout.trim()) || "unknown";
}

function checkProjects(cfg, out) {
  const ws = cfg.workspace, projects = path.join(cfg.instructions_dir, "projects");
  const cards = new Set(exists(projects) ? fs.readdirSync(projects).filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3)) : []);
  const repos = fs.readdirSync(ws, { withFileTypes: true })
    .filter((e) => e.isDirectory() && exists(path.join(ws, e.name, ".git"))).map((e) => e.name).sort();
  const missing = repos.filter((d) => !cards.has(d)).map((d) => `${d} (no card: propose one)`);
  const gone = [...cards].sort().filter((c) => !exists(path.join(ws, c))).map((c) => `projects/${c}.md (no such folder: propose removing it)`);
  const head = [];
  for (const c of [...cards].sort()) {
    const lines = read(path.join(projects, `${c}.md`)).split("\n").slice(1, 8);
    const lack = CARD_HEAD.filter((h) => !lines.some((l) => l.startsWith(h))).map((h) => h.slice(2, -1));
    if (lack.length) head.push(`projects/${c}.md (first lines lack: ${lack.join(", ")})`);
  }
  const guard = [];
  if (cfg.check_public_repos) {
    for (const d of repos) {
      const r = run("git", ["-C", path.join(ws, d), "remote", "get-url", "origin"]);
      const remote = r ? r.stdout.trim() : "";
      const vis = remote ? githubVisibility(remote) : null;
      const hook = path.join(ws, d, ".git", "hooks", "pre-push");
      const hasGuard = exists(hook) && read(hook).includes(AI_GUARD_MARK);
      if (vis === "PUBLIC" && !hasGuard) guard.push(`${d} (public, but no pre-push guard against AI files: run npx @yusukeit0/okite guard ${path.join(ws, d)})`);
      else if (vis === "unknown" && !hasGuard) guard.push(`${d} (could not tell whether it is public; if it is, add the guard)`);
    }
  }
  out.push(["Repositories without a card, cards without a folder", missing.concat(gone)]);
  out.push(["First lines of the cards", head]);
  out.push(["Public repositories without the AI-file push guard", guard]);
}

function halfYearDue(cfg, now) {
  let [y, m] = now.split("-").map(Number);
  for (let i = 1; i <= 5; i++) {
    m -= 1;
    if (m === 0) [y, m] = [y - 1, 12];
    const f = path.join(resultsDir(cfg), `${y}-${String(m).padStart(2, "0")}.md`);
    if (exists(f) && read(f).includes(HALF_MARK)) return false;
  }
  return true;
}

function halfYearSection(cfg) {
  const rows = layerFiles(cfg).map((f) => {
    const items = read(f).split("\n").filter((l) => l.trimStart().startsWith("- ")).length;
    return `| ${rel(f, cfg)} | ${items} | ${Math.floor(fs.statSync(f).size / 1024) + 1} KB |`;
  });
  return [HALF_MARK, "",
    "Time to ask of every layer 1-3 rule: would the agents still get it right without it? " +
    "Ask an agent for the half-yearly review to get removal candidates with reasons " +
    "(nothing is removed without the person's approval).", "",
    "| File | Items | Size |", "|---|---|---|", ...rows, ""].join("\n");
}

function notify(message, title = "okite check") {
  if (QUIET) return void console.log(`[notification] ${title}: ${message}`);
  if (process.platform === "darwin") {
    run("/usr/bin/osascript", ["-e", `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)}`]);
  } else if (!run("notify-send", [title, message])) {
    console.log(`${title}: ${message}`);
  }
}

function log(msg) {
  fs.mkdirSync(path.dirname(logPath()), { recursive: true });
  const now = new Date();
  fs.appendFileSync(logPath(), `${localDate(now)} ${now.toTimeString().slice(0, 8)} ${msg}\n`);
}

function failedToday() {
  // The log uses the real clock, so compare with the real date.
  const stamp = localDate(new Date());
  try {
    return read(logPath()).split("\n").some((l) => l.startsWith(stamp) && !l.includes(" ok "));
  } catch {
    return false;
  }
}

// Claim this month's check. Returns a release function, or null when another run has it.
function claim(lock) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lock, `${process.pid} ${new Date().toISOString()}\n`, { flag: "wx" });
      return () => fs.rmSync(lock, { force: true });
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
      if (age < STALE_LOCK_MS) return null;
      fs.rmSync(lock, { force: true }); // the run that held it died; take over
    }
  }
  return null;
}

let release = () => {};

function main() {
  const cfg = load();
  const now = today();
  const month = now.slice(0, 7);
  const result = path.join(resultsDir(cfg), `${month}.md`);
  const force = process.argv.includes("--force");
  if (exists(result) && !force) return;
  fs.mkdirSync(path.dirname(result), { recursive: true });
  const claimed = claim(`${result}.lock`);
  if (!claimed) return;
  release = claimed;
  if (exists(result) && !force) return release(); // the other agent finished while we were starting
  const out = [];
  checkCandidates(cfg, now, out);
  checkMemory(cfg, now, out);
  checkLayers(cfg, out);
  checkProjects(cfg, out);
  const total = out.reduce((n, [, items]) => n + items.length, 0);
  const lines = [`# okite check ${month}`, "",
    `Checked on ${now}. ${total} item(s) to look at. ` +
    "Ask an agent to show the check result: it explains the items and proposes promotions or removals.", ""];
  let half = "";
  if (halfYearDue(cfg, now)) {
    lines.push(halfYearSection(cfg));
    half = ", half-yearly review due";
  }
  lines.push("## Monthly check\n");
  for (const [title, items] of out) {
    lines.push(`### ${title} (${items.length})`, ...(items.length ? items.map((i) => `- ${i}`) : ["- none"]), "");
  }
  fs.writeFileSync(`${result}.tmp`, lines.join("\n"));
  fs.renameSync(`${result}.tmp`, result); // never show a half-written result
  release();
  notify(`${total} item(s) to look at${half}. Result: checks/${month}.md`);
  log(`ok ${month}.md items=${total}`);
}

if (process.argv.includes("--detach")) {
  // Start the check in the background and return at once, whatever shell runs the hook.
  const args = process.argv.slice(2).filter((a) => a !== "--detach");
  spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { detached: true, stdio: "ignore", env: process.env }).unref();
} else try {
  main();
} catch (err) {
  try { release(); } catch { /* nothing to release */ }
  const quiet = failedToday();
  log("error " + String(err && err.stack ? err.stack : err).replace(/\n/g, " | "));
  if (!quiet) notify(`The check failed. See ${logPath()}`, "okite check: failed");
  process.exitCode = 1;
}

