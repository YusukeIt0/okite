// `npx @yusukeit0/okite status`: is okite set up correctly in this workspace, and what is left to do?
// Written for agents as much as for people: every problem comes with what to do about it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { RUNTIME, VERSION, wantedHooks } from "./install.mjs";
import { pending } from "./candidates.mjs";

const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null);
const MARKER = "<!-- okite:";

export function status(workspace) {
  const ws = path.resolve(workspace);
  const ins = path.join(ws, ".agent-instructions");
  const home = os.homedir();
  const items = [];
  const add = (state, label, fix) => items.push({ state, label, ...(fix ? { fix } : {}) });

  const cfgText = read(path.join(ins, "okite.json"));
  if (!cfgText) {
    add("missing", `okite is not set up in ${ws}`, `npx @yusukeit0/okite init --workspace ${ws}`);
    return { workspace: ws, items };
  }
  const cfg = JSON.parse(cfgText);
  const bin = path.join(ins, "bin");
  const lacking = RUNTIME.filter((n) => !fs.existsSync(path.join(bin, n)));
  if (lacking.length) add("missing", `okite's scripts are incomplete (${lacking.join(", ")})`, `npx @yusukeit0/okite update --workspace ${ws} --yes`);
  else if (cfg.okite_version !== VERSION) add("warning", `okite's scripts are version ${cfg.okite_version || "unknown"}, this is ${VERSION}`, `npx @yusukeit0/okite update --workspace ${ws} --yes`);
  else add("ok", `okite ${VERSION} scripts are installed`);

  const entry = (file, label, agent) => {
    const side = file.replace(/\.md$/, ".okite.md");
    if (fs.existsSync(side)) add("todo", `${label}: okite's version is waiting to be merged (${side})`, `ask ${agent} to merge it into ${path.basename(file)} and delete the .okite.md file`);
    else if (!(read(file) || "").includes(MARKER)) add("warning", `${label} does not have okite's rules (${file})`, `npx @yusukeit0/okite init --workspace ${ws}, then merge`);
    else add("ok", `${label} has okite's rules`);
  };
  entry(path.join(ws, "AGENTS.md"), "Shared AGENTS.md", "your agent");

  // Exact commands okite wants; an older form of a command counts as missing, so `update` is suggested.
  const commands = (data) => new Set(Object.values((data && data.hooks) || {}).flat().flatMap((g) => (g.hooks || []).map((h) => h.command)));
  const missingHooks = (tool, data) => {
    const have = commands(data);
    return [...new Set(wantedHooks(tool, bin).filter(([, , c]) => !have.has(c))
      .map(([, , c]) => (c.includes("check.mjs") ? "monthly check" : c.includes("guard.mjs") ? "rule-file guard" : "promotion reminder")))];
  };
  const claudeFile = path.join(home, ".claude", "CLAUDE.md");
  if ((cfg.entries || []).includes(claudeFile)) {
    entry(claudeFile, "Claude Code entry", "Claude Code");
    const settings = JSON.parse(read(path.join(home, ".claude", "settings.json")) || "{}");
    const missing = missingHooks("claude", settings);
    if (missing.length) add("missing", `Claude Code hooks are missing or outdated: ${missing.join(", ")}`, `npx @yusukeit0/okite update --workspace ${ws} --yes`);
    else add("ok", "Claude Code hooks are registered: monthly check, promotion reminder, rule-file guard");
  }

  const codexFile = path.join(home, ".codex", "AGENTS.md");
  if ((cfg.entries || []).includes(codexFile)) {
    entry(codexFile, "Codex entry", "Codex");
    const hooks = JSON.parse(read(path.join(home, ".codex", "hooks.json")) || "{}");
    const missing = missingHooks("codex", hooks);
    if (missing.length) add("missing", `Codex hooks are missing or outdated: ${missing.join(", ")}`, `npx @yusukeit0/okite update --workspace ${ws} --yes`);
    else add("todo", "Codex hooks are registered (monthly check, promotion reminder); Codex runs them only after you trust them", "start Codex and type /hooks to trust them (once after each install or update that changes them)");
    const toml = read(path.join(home, ".codex", "config.toml")) || "";
    if (toml.includes("[permissions.okite]")) add("ok", "Codex sandbox profile: memo and log writable, rules read-only");
    else if (toml.includes(`"${ins}" = "write"`)) add("ok", "Codex sandbox: your own profile includes okite's lines");
    else add("warning", "Codex sandbox does not have okite's lines, so writing the log may ask for approval",
      "add the lines printed by `npx @yusukeit0/okite init --dry-run` to your Codex profile, or ask Codex to");
  }

  const checks = path.join(ins, "checks");
  const months = fs.existsSync(checks) ? fs.readdirSync(checks).filter((n) => /^\d{4}-\d{2}\.md$/.test(n)).sort() : [];
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (months.includes(`${month}.md`)) add("ok", `This month's check is done (checks/${month}.md)`);
  else add("info", `This month's check has not run yet${months.length ? ` (last: ${months.at(-1)})` : ""}; it runs at the next agent start`, `or run: npx @yusukeit0/okite check --workspace ${ws}`);

  const memo = path.join(ins, "candidates.md");
  const due = fs.existsSync(memo) ? pending(memo) : [];
  if (due.length) add("info", `${due.length} candidate(s) are due for a promotion proposal: ${due.map((c) => c.title).join(", ")}`, "the agents propose them at the next break");
  return { workspace: ws, items };
}

const ICON = { ok: "✓", missing: "✗", warning: "!", todo: "→", info: "·" };

export function format({ workspace, items }) {
  const lines = [`okite status for ${workspace}`, ""];
  for (const i of items) {
    lines.push(`  ${ICON[i.state]} ${i.label}`);
    if (i.fix) lines.push(`      ${i.state === "info" ? "" : "To do: "}${i.fix}`);
  }
  const problems = items.filter((i) => i.state === "missing" || i.state === "warning").length;
  lines.push("", problems ? `${problems} problem(s) to fix.` : "Set up correctly.");
  return lines.join("\n");
}
