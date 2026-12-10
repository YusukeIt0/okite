// Plan and apply an okite installation. Used by bin/okite.mjs.
//
// Every change is collected first, shown to the person, and applied only after they agree.
// Files that already exist are never overwritten (except okite's own scripts in bin/): when a
// file such as AGENTS.md already exists, okite's version is saved next to it for the person's
// agent to merge. Settings files that are changed (Claude Code's settings.json, Codex's
// hooks.json and config.toml) are backed up first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATES = path.join(ROOT, "templates");
export const RUNTIME = ["config.mjs", "candidates.mjs", "check.mjs", "pending-promotions.mjs", "guard.mjs"];
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const GUARD_MARK = "AI instruction guard";

const stamp = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : {});
const node = (script) => `node '${script}'`;
const home = () => os.homedir();

export class Plan {
  constructor(workspace) {
    this.ws = workspace;
    this.steps = [];
    this.notes = [];
    this.next = [];
  }
  short(file) {
    if (this.ws && (file === this.ws || file.startsWith(this.ws + "/"))) return "." + file.slice(this.ws.length);
    if (file.startsWith(home() + "/")) return "~" + file.slice(home().length);
    return file;
  }
  group(file) {
    const bin = this.ws && path.join(this.ws, ".agent-instructions", "bin");
    if (bin && (file === bin || file.startsWith(bin + "/"))) return "okite's scripts";
    if (file.startsWith(path.join(home(), ".claude") + "/")) return "Claude Code";
    if (file.startsWith(path.join(home(), ".codex") + "/")) return "Codex";
    if (this.ws && file.startsWith(this.ws + "/")) return "Your rules (workspace)";
    return "Repository";
  }
  add(file, verb, extra, run) {
    this.steps.push({ file, verb, extra, run });
  }
  // Returns false (and changes nothing) when the file exists and must not be overwritten.
  write(file, text, { overwrite = false, mode, note } = {}) {
    if (fs.existsSync(file) && !overwrite) {
      this.add(file, "keep", note || "already exists");
      return false;
    }
    this.add(file, fs.existsSync(file) ? "update" : "create", note, () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      if (mode) fs.chmodSync(file, mode);
    });
    return true;
  }
  remove(file, note) {
    if (!fs.existsSync(file)) return;
    this.add(file, "remove", note, () => fs.rmSync(file, { recursive: true, force: true }));
  }
  backup(file) {
    if (!fs.existsSync(file)) return;
    const dest = `${file}.okite-backup-${stamp()}`;
    this.add(file, "backup", `to ${path.basename(dest)}`, () => fs.copyFileSync(file, dest));
  }
  mkdir(dir) {
    this.steps.push({ run: () => fs.mkdirSync(dir, { recursive: true }) });
  }
  describe() {
    const groups = new Map();
    for (const s of this.steps.filter((x) => x.file)) {
      const g = this.group(s.file);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(`    ${s.verb.padEnd(7)}${this.short(s.file)}${s.extra ? `  (${s.extra})` : ""}`);
    }
    return [...groups].map(([g, lines]) => `  ${g}\n${lines.join("\n")}`).join("\n\n");
  }
  apply() {
    for (const s of this.steps) if (s.run) s.run();
  }
}

const render = (text, values) => text.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in values ? String(values[k]) : m));
const template = (rel, values) => render(fs.readFileSync(path.join(TEMPLATES, rel), "utf8"), values);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

export const claudeMemoryDir = (ws) => path.join(home(), ".claude", "projects", ws.replace(/\//g, "-"), "memory");

// Write an entry file; if one exists, save okite's version next to it and ask the agent to merge.
const MARKER = "<!-- okite:";

function entryFile(plan, file, text, agent) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8").includes(MARKER)) {
    plan.add(file, "keep", "already has okite's rules");
    return;
  }
  if (plan.write(file, text)) return;
  const side = file.replace(/\.md$/, ".okite.md");
  plan.write(side, text, { overwrite: true, note: `okite's version, to merge into ${path.basename(file)}` });
  plan.next.push(`Ask ${agent}: "Merge ${plan.short(side)} into ${plan.short(file)}. Keep my existing rules, add okite's ` +
    "where they are missing, do not duplicate anything, keep the okite marker line, and show me the result before " +
    "saving. Then delete the .okite.md file.\"");
}

// The hooks okite wants in each tool. Claude Code and Codex run the same monthly check; the
// check's own lock makes sure only one of them does the work each month.
export function wantedHooks(tool, bin) {
  const check = `${node(path.join(bin, "check.mjs"))} --detach`;
  const remind = node(path.join(bin, "pending-promotions.mjs"));
  const hooks = [["SessionStart", "startup", check], ["SessionStart", "startup", remind]];
  if (tool === "claude") hooks.push(["PostToolUse", "Edit|Write", remind], ["PreToolUse", "Bash", node(path.join(bin, "guard.mjs"))]);
  return hooks;
}

// Bring okite's hooks up to date: drop okite hooks that are no longer wanted (older forms of the
// same command), keep everything else, and add what is missing. Returns true if anything changed.
function syncHooks(hooks, wanted, bin) {
  const before = JSON.stringify(hooks);
  const keep = new Set(wanted.map(([, , c]) => c));
  const stale = (h) => String(h.command || "").includes(bin + "/") && !keep.has(h.command);
  for (const event of Object.keys(hooks)) {
    if (!hooks[event].some((g) => (g.hooks || []).some(stale))) continue; // leave other people's hooks exactly as they are
    hooks[event] = hooks[event].flatMap((g) => {
      if (!(g.hooks || []).some(stale)) return [g];
      const rest = g.hooks.filter((h) => !stale(h));
      return rest.length ? [{ ...g, hooks: rest }] : []; // drop a group only when okite emptied it
    });
    if (!hooks[event].length) delete hooks[event];
  }
  for (const [event, matcher, command] of wanted) mergeHook(hooks, event, matcher, command);
  return JSON.stringify(hooks) !== before;
}

function mergeHook(hooks, event, matcher, command) {
  const groups = (hooks[event] ||= []);
  if (groups.some((g) => (g.hooks || []).some((h) => h.command === command))) return;
  const same = groups.find((g) => g.matcher === matcher);
  if (same) return void (same.hooks ||= []).push({ type: "command", command });
  groups.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command }] });
}

function protectedFor(cfg) {
  const ins = cfg.instructions_dir;
  return [...cfg.entries, ...cfg.shared, ...cfg.extra_rules, path.join(ins, "CHANGELOG.md"), path.join(ins, "checks", "README.md")];
}

const askRules = (cfg) => [...protectedFor(cfg).map((p) => `Edit(/${p})`), `Edit(/${path.join(cfg.instructions_dir, "projects")}/**)`];

function planClaudeHooks(plan, cfg, bin) {
  const file = path.join(home(), ".claude", "settings.json");
  const settings = readJson(file);
  let changed = syncHooks((settings.hooks ||= {}), wantedHooks("claude", bin), bin);
  const ask = ((settings.permissions ||= {}).ask ||= []);
  for (const rule of askRules(cfg)) if (!ask.includes(rule)) (ask.push(rule), (changed = true));
  if (!changed) return plan.add(file, "keep", "okite's hooks are up to date");
  plan.backup(file);
  plan.write(file, JSON.stringify(settings, null, 2) + "\n", { overwrite: true, note: "hooks and approval prompts" });
  plan.next.push("Restart Claude Code so it loads the new hooks.");
}

function planClaude(plan, cfg, bin, values) {
  entryFile(plan, path.join(home(), ".claude", "CLAUDE.md"), template("claude/CLAUDE.md", values), "Claude Code");
  planClaudeHooks(plan, cfg, bin);
}

function planCodexHooks(plan, bin) {
  const file = path.join(home(), ".codex", "hooks.json");
  const data = readJson(file);
  if (!syncHooks((data.hooks ||= {}), wantedHooks("codex", bin), bin)) return plan.add(file, "keep", "okite's hooks are up to date");
  plan.backup(file);
  plan.write(file, JSON.stringify(data, null, 2) + "\n", { overwrite: true, note: "session-start hooks: monthly check and reminder" });
  plan.next.push("Start Codex and type /hooks to trust okite's new or changed hooks (Codex runs a hook only after you trust it).");
}

export function codexProfile(cfg) {
  const lines = ["[permissions.okite]", 'extends = ":workspace"', "", "[permissions.okite.filesystem]",
    `"${cfg.instructions_dir}" = "write"`, `"${cfg.log_dir}" = "write"`];
  for (const p of [...protectedFor(cfg), path.join(cfg.instructions_dir, "projects")]) lines.push(`"${p}" = "read"`);
  return lines.join("\n");
}

function planCodex(plan, cfg, bin, values) {
  const codex = path.join(home(), ".codex");
  entryFile(plan, path.join(codex, "AGENTS.md"), template("codex/AGENTS.md", values), "Codex");
  planCodexHooks(plan, bin);

  const configFile = path.join(codex, "config.toml");
  const current = fs.existsSync(configFile) ? fs.readFileSync(configFile, "utf8") : "";
  const profile = codexProfile(cfg);
  if (current.includes("[permissions.okite]")) {
    plan.add(configFile, "keep", "okite's sandbox profile is already there");
  } else if (/^\s*(default_permissions|sandbox_mode)\s*=/m.test(current)) {
    plan.add(configFile, "keep", "you already chose a sandbox");
    plan.notes.push(
      "Codex: your config.toml already chooses a sandbox, so okite left it alone. Add these lines to your " +
      "profile, or ask Codex to. They make the work log and the memo writable without approval and the " +
      "rule files read-only, decided by the sandbox rather than by the approval reviewer.\n\n    " +
      profile.split("\n").slice(4).join("\n    "));
  } else {
    plan.backup(configFile);
    const text = `default_permissions = "okite"\n${current ? "\n" + current.replace(/\s*$/, "\n") : ""}\n${profile}\n`;
    plan.write(configFile, text, { overwrite: true, note: "sandbox profile: memo and log writable, rules read-only" });
  }
}

export function planInit({ workspace, logDir, claude, codex }) {
  const ws = path.resolve(workspace);
  const plan = new Plan(ws);
  const ins = path.join(ws, ".agent-instructions");
  const log = logDir ? path.resolve(logDir) : path.join(ins, "logs");
  const bin = path.join(ins, "bin");
  const values = { WORKSPACE: ws, INSTRUCTIONS_DIR: ins, LOG_DIR: log, TODAY: new Date().toISOString().slice(0, 10) };
  entryFile(plan, path.join(ws, "AGENTS.md"), template("AGENTS.md", values), "your agent");
  const base = path.join(TEMPLATES, "instructions");
  for (const src of walk(base).sort()) {
    if (path.basename(src) === ".gitkeep") continue;
    plan.write(path.join(ins, path.relative(base, src)), render(fs.readFileSync(src, "utf8"), values));
  }
  plan.mkdir(path.join(ins, "projects"));
  plan.mkdir(log);
  const configFile = path.join(ins, "okite.json");
  let cfg = {
    okite_version: VERSION, workspace: ws, instructions_dir: ins, log_dir: log,
    entries: [...(claude ? [path.join(home(), ".claude", "CLAUDE.md")] : []), ...(codex ? [path.join(home(), ".codex", "AGENTS.md")] : [])],
    shared: [path.join(ws, "AGENTS.md"), path.join(ins, "common-work.md")],
    extra_rules: [], memory_dirs: claude ? [claudeMemoryDir(ws)] : [],
  };
  if (!plan.write(configFile, JSON.stringify(cfg, null, 2) + "\n", { note: "settings for okite's scripts" })) {
    cfg = { extra_rules: [], ...readJson(configFile) };
  }
  planRuntime(plan, bin);
  if (claude) planClaude(plan, cfg, bin, values);
  if (codex) planCodex(plan, cfg, bin, values);
  plan.next.push("Work as usual. When you correct an agent, it records your words; the second time, it proposes a rule and asks before changing anything.");
  return plan;
}

// `npx okite update`: new scripts, and the hooks of every tool okite was installed for, so an
// existing install gets the same fixes as a new one. Entry files and rules are not touched.
export function planUpdate(workspace) {
  const ws = path.resolve(workspace);
  const plan = new Plan(ws);
  const ins = path.join(ws, ".agent-instructions");
  const configFile = path.join(ins, "okite.json");
  if (!fs.existsSync(configFile)) throw new Error(`okite is not installed in ${ws} (no .agent-instructions/okite.json).`);
  const cfg = { extra_rules: [], entries: [], shared: [], ...readJson(configFile) };
  const bin = path.join(ins, "bin");
  planRuntime(plan, bin);
  if (cfg.okite_version !== VERSION) {
    plan.write(configFile, JSON.stringify({ ...cfg, okite_version: VERSION }, null, 2) + "\n", { overwrite: true, note: `version ${VERSION}` });
  }
  if (cfg.entries.includes(path.join(home(), ".claude", "CLAUDE.md"))) planClaudeHooks(plan, cfg, bin);
  if (cfg.entries.includes(path.join(home(), ".codex", "AGENTS.md"))) planCodexHooks(plan, bin);
  return plan;
}

export function planRuntime(plan, bin) {
  for (const name of RUNTIME) plan.write(path.join(bin, name), fs.readFileSync(path.join(ROOT, "lib", name), "utf8"), { overwrite: true });
}

// Remove okite's machinery but keep the person's rules, memo, changelog and work log.
export function planUninstall(workspace) {
  const ws = path.resolve(workspace);
  const plan = new Plan(ws);
  const ins = path.join(ws, ".agent-instructions");
  const configFile = path.join(ins, "okite.json");
  if (!fs.existsSync(configFile)) throw new Error(`okite is not installed in ${ws} (no .agent-instructions/okite.json).`);
  const cfg = { extra_rules: [], entries: [], shared: [], ...readJson(configFile) };
  const bin = path.join(ins, "bin");
  const ours = (command) => typeof command === "string" && command.includes(bin + "/");
  const strip = (hooks) => {
    for (const event of Object.keys(hooks || {})) {
      hooks[event] = hooks[event].map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !ours(h.command)) }))
        .filter((g) => g.hooks.length);
      if (!hooks[event].length) delete hooks[event];
    }
  };
  const settingsFile = path.join(home(), ".claude", "settings.json");
  if (fs.existsSync(settingsFile)) {
    const s = readJson(settingsFile);
    const before = JSON.stringify(s);
    strip(s.hooks);
    if (s.permissions && s.permissions.ask) {
      const rules = new Set(askRules(cfg));
      s.permissions.ask = s.permissions.ask.filter((r) => !rules.has(r));
    }
    if (JSON.stringify(s) !== before) {
      plan.backup(settingsFile);
      plan.write(settingsFile, JSON.stringify(s, null, 2) + "\n", { overwrite: true, note: "remove okite's hooks and prompts" });
    }
  }
  const hooksFile = path.join(home(), ".codex", "hooks.json");
  if (fs.existsSync(hooksFile)) {
    const h = readJson(hooksFile);
    const before = JSON.stringify(h);
    strip(h.hooks);
    if (JSON.stringify(h) !== before) {
      plan.backup(hooksFile);
      plan.write(hooksFile, JSON.stringify(h, null, 2) + "\n", { overwrite: true, note: "remove okite's hook" });
    }
  }
  const tomlFile = path.join(home(), ".codex", "config.toml");
  if (fs.existsSync(tomlFile)) {
    const text = fs.readFileSync(tomlFile, "utf8");
    const out = [];
    let skipping = false;
    for (const line of text.split("\n")) {
      const table = line.match(/^\s*\[([^\]]+)\]/);
      if (table) skipping = table[1] === "permissions.okite" || table[1].startsWith("permissions.okite.");
      if (skipping || /^\s*default_permissions\s*=\s*"okite"\s*$/.test(line)) continue;
      out.push(line);
    }
    const cleaned = out.join("\n").replace(/^\n+/, "").replace(/\n{3,}/g, "\n\n");
    if (cleaned !== text) {
      plan.backup(tomlFile);
      plan.write(tomlFile, cleaned, { overwrite: true, note: "remove okite's sandbox profile" });
    }
  }
  plan.remove(bin, "okite's scripts");
  plan.remove(configFile, "okite's settings");
  plan.notes.push("Your rules (AGENTS.md, .agent-instructions/), memo, changelog and work log stay where they are.");
  return plan;
}

export function planGuard(repo) {
  const plan = new Plan(null);
  const hook = path.join(path.resolve(repo), ".git", "hooks", "pre-push");
  if (!fs.existsSync(path.dirname(hook))) throw new Error(`Not a Git repository: ${repo}`);
  if (fs.existsSync(hook)) {
    if (fs.readFileSync(hook, "utf8").includes(GUARD_MARK)) plan.add(hook, "keep", "guard already installed");
    else plan.notes.push(`${hook} already exists. Add the check from okite's lib/pre-push to it by hand.`);
    return plan;
  }
  plan.write(hook, fs.readFileSync(path.join(ROOT, "lib", "pre-push"), "utf8"), { mode: 0o755, note: "blocks agent files in pushes" });
  return plan;
}
