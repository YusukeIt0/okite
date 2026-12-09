// Plan and apply an okite installation. Used by bin/okite.mjs.
//
// Every change is collected first, shown to the person, and applied only after they agree.
// Files that already exist are kept (except okite's own scripts in bin/). Settings files that
// are changed (Claude Code's settings.json, Codex's hooks.json and config.toml) are backed up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATES = path.join(ROOT, "templates");
export const RUNTIME = ["config.mjs", "candidates.mjs", "check.mjs", "pending-promotions.mjs", "guard.mjs"];
const GUARD_MARK = "AI instruction guard";

const stamp = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : {});
const node = (script) => `node '${script}'`;

export class Plan {
  constructor() {
    this.steps = [];
    this.notes = [];
  }
  write(file, text, { overwrite = false, mode } = {}) {
    if (fs.existsSync(file) && !overwrite) {
      this.steps.push({ label: `keep     ${file} (already exists)` });
      return false;
    }
    this.steps.push({
      label: `${fs.existsSync(file) ? "update" : "create"}   ${file}`,
      run: () => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
        if (mode) fs.chmodSync(file, mode);
      },
    });
    return true;
  }
  backup(file) {
    if (!fs.existsSync(file)) return;
    const dest = `${file}.okite-backup-${stamp()}`;
    this.steps.push({ label: `backup   ${file} -> ${path.basename(dest)}`, run: () => fs.copyFileSync(file, dest) });
  }
  mkdir(dir) {
    this.steps.push({ run: () => fs.mkdirSync(dir, { recursive: true }) });
  }
  describe() {
    return this.steps.filter((s) => s.label).map((s) => s.label);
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

export const claudeMemoryDir = (ws) => path.join(os.homedir(), ".claude", "projects", ws.replace(/\//g, "-"), "memory");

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

function planClaude(plan, cfg, bin, values) {
  const home = os.homedir();
  plan.write(path.join(home, ".claude", "CLAUDE.md"), template("claude/CLAUDE.md", values));
  const file = path.join(home, ".claude", "settings.json");
  const settings = readJson(file);
  const hooks = (settings.hooks ||= {});
  mergeHook(hooks, "SessionStart", "startup", `(${node(path.join(bin, "check.mjs"))} >/dev/null 2>&1 &) ; exit 0`);
  mergeHook(hooks, "SessionStart", "startup", node(path.join(bin, "pending-promotions.mjs")));
  mergeHook(hooks, "PostToolUse", "Edit|Write", node(path.join(bin, "pending-promotions.mjs")));
  mergeHook(hooks, "PreToolUse", "Bash", node(path.join(bin, "guard.mjs")));
  const ask = ((settings.permissions ||= {}).ask ||= []);
  for (const rule of [...protectedFor(cfg).map((p) => `Edit(/${p})`), `Edit(/${path.join(cfg.instructions_dir, "projects")}/**)`]) {
    if (!ask.includes(rule)) ask.push(rule);
  }
  plan.backup(file);
  plan.write(file, JSON.stringify(settings, null, 2) + "\n", { overwrite: true });
}

export function codexProfile(cfg) {
  const lines = ['[permissions.okite]', 'extends = ":workspace"', "", "[permissions.okite.filesystem]",
    `"${cfg.instructions_dir}" = "write"`, `"${cfg.log_dir}" = "write"`];
  for (const p of [...protectedFor(cfg), path.join(cfg.instructions_dir, "projects")]) lines.push(`"${p}" = "read"`);
  return lines.join("\n");
}

function planCodex(plan, cfg, bin, values) {
  const codex = path.join(os.homedir(), ".codex");
  plan.write(path.join(codex, "AGENTS.md"), template("codex/AGENTS.md", values));
  const hooksFile = path.join(codex, "hooks.json");
  const data = readJson(hooksFile);
  mergeHook((data.hooks ||= {}), "SessionStart", "startup", node(path.join(bin, "pending-promotions.mjs")));
  plan.backup(hooksFile);
  plan.write(hooksFile, JSON.stringify(data, null, 2) + "\n", { overwrite: true });

  const configFile = path.join(codex, "config.toml");
  const current = fs.existsSync(configFile) ? fs.readFileSync(configFile, "utf8") : "";
  const profile = codexProfile(cfg);
  if (current.includes("[permissions.okite]")) {
    plan.steps.push({ label: `keep     ${configFile} (okite permission profile already there)` });
  } else if (/^\s*(default_permissions|sandbox_mode)\s*=/m.test(current)) {
    plan.notes.push(
      `Codex: ${configFile} already chooses a sandbox (default_permissions or sandbox_mode), so okite left it alone. ` +
      "Add these lines to your profile, or ask Codex to: they make the work log and the memo writable without " +
      "approval and the rule files read-only, decided by the sandbox rather than by the approval reviewer.\n\n    " +
      profile.split("\n").slice(4).join("\n    "));
  } else {
    plan.backup(configFile);
    const text = `default_permissions = "okite"\n${current ? "\n" + current.replace(/\s*$/, "\n") : ""}\n${profile}\n`;
    plan.write(configFile, text, { overwrite: true });
  }
  plan.notes.push("Codex: start Codex and approve the new session-start hook with /hooks (Codex runs a new hook only after you trust it).");
}

export function planInit({ workspace, logDir, claude, codex }) {
  const plan = new Plan();
  const ws = path.resolve(workspace);
  const ins = path.join(ws, ".agent-instructions");
  const log = logDir ? path.resolve(logDir) : path.join(ins, "logs");
  const bin = path.join(ins, "bin");
  const values = { WORKSPACE: ws, INSTRUCTIONS_DIR: ins, LOG_DIR: log, TODAY: new Date().toISOString().slice(0, 10) };
  const base = path.join(TEMPLATES, "instructions");
  for (const src of walk(base).sort()) {
    if (path.basename(src) === ".gitkeep") continue;
    plan.write(path.join(ins, path.relative(base, src)), render(fs.readFileSync(src, "utf8"), values));
  }
  plan.mkdir(path.join(ins, "projects"));
  plan.mkdir(log);
  if (!plan.write(path.join(ws, "AGENTS.md"), template("AGENTS.md", values))) {
    plan.notes.push(`${path.join(ws, "AGENTS.md")} already exists. Compare it with templates/AGENTS.md in okite and merge by hand.`);
  }
  planRuntime(plan, bin);
  const configFile = path.join(ins, "okite.json");
  let cfg = {
    workspace: ws, instructions_dir: ins, log_dir: log,
    entries: [...(claude ? [path.join(os.homedir(), ".claude", "CLAUDE.md")] : []), ...(codex ? [path.join(os.homedir(), ".codex", "AGENTS.md")] : [])],
    shared: [path.join(ws, "AGENTS.md"), path.join(ins, "common-work.md")],
    extra_rules: [], memory_dirs: claude ? [claudeMemoryDir(ws)] : [],
  };
  if (!plan.write(configFile, JSON.stringify(cfg, null, 2) + "\n")) cfg = { extra_rules: [], ...readJson(configFile) };
  if (claude) planClaude(plan, cfg, bin, values);
  if (codex) planCodex(plan, cfg, bin, values);
  return plan;
}

export function planRuntime(plan, bin) {
  for (const name of RUNTIME) plan.write(path.join(bin, name), fs.readFileSync(path.join(ROOT, "lib", name), "utf8"), { overwrite: true });
}

export function planGuard(repo) {
  const plan = new Plan();
  const hook = path.join(path.resolve(repo), ".git", "hooks", "pre-push");
  if (!fs.existsSync(path.dirname(hook))) throw new Error(`Not a Git repository: ${repo}`);
  if (fs.existsSync(hook)) {
    if (fs.readFileSync(hook, "utf8").includes(GUARD_MARK)) plan.steps.push({ label: `keep     ${hook} (guard already installed)` });
    else plan.notes.push(`${hook} already exists. Add the check from okite's lib/pre-push to it by hand.`);
    return plan;
  }
  plan.write(hook, fs.readFileSync(path.join(ROOT, "lib", "pre-push"), "utf8"), { mode: 0o755 });
  return plan;
}
