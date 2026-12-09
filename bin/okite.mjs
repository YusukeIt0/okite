#!/usr/bin/env node
// okite command line. Run with no arguments for a guided setup.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { planInit, planGuard, planRuntime, planUninstall, Plan, VERSION } from "../lib/install.mjs";
import { status, format } from "../lib/status.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const HELP = `okite ${VERSION}: house rules for Claude Code and Codex

Usage
  npx @yusukeit0/okite                      guided setup in the current folder
  npx @yusukeit0/okite init [options]       set up a workspace
  npx @yusukeit0/okite update [options]     refresh okite's scripts in an installed workspace
  npx @yusukeit0/okite guard <repo>         block agent files from being pushed to a public repository
  npx @yusukeit0/okite check [options]      run this month's check now
  npx @yusukeit0/okite status [options]     is okite set up correctly, and what is left to do (--json for agents)
  npx @yusukeit0/okite uninstall [options]  remove okite's hooks and scripts; keep your rules, memo and log
  npx @yusukeit0/okite setup-guide          step-by-step setup instructions for an AI agent

Options
  --workspace <dir>   folder your agents start in (default: current folder)
  --log-dir <dir>     folder for the shared daily work log (default: <workspace>/.agent-instructions/logs)
  --claude, --codex   set up Claude Code and/or Codex (default: the ones found on this machine)
  --no-claude, --no-codex
  --dry-run           show what would change and stop
  --yes               apply without asking

AI agents asked to set up okite: run \`npx @yusukeit0/okite setup-guide\` and follow it.
`;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--workspace" || a === "--log-dir") args[a.slice(2)] = argv[++i];
    else if (a.startsWith("--")) args[a.slice(2)] = true;
    else args._.push(a);
  }
  return args;
}

const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);

async function ask(question, fallback) {
  if (!interactive()) return fallback;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer || fallback;
}

const yes = async (question, def = true) => /^y/i.test(await ask(`${question} ${def ? "[Y/n]" : "[y/N]"} `, def ? "y" : "n"));

async function confirmAndApply(plan, args) {
  console.log(plan.describe());
  for (const n of plan.notes) console.log("\n" + n);
  if (args["dry-run"]) return console.log("\nNothing changed (--dry-run).");
  if (!args.yes && !(await yes("\nApply these changes?", interactive()))) {
    return console.log(interactive() ? "Nothing changed." : "\nNothing changed. Run again with --yes to apply.");
  }
  plan.apply();
  console.log("\nDone.");
  if (plan.next.length) console.log("\nNext:\n" + plan.next.map((n, i) => `  ${i + 1}. ${n}`).join("\n"));
}

async function init(args) {
  const home = os.homedir();
  let workspace = args.workspace || process.cwd();
  if (!args.workspace && interactive()) workspace = await ask(`Workspace (the folder your agents start in) [${workspace}]: `, workspace);
  workspace = path.resolve(workspace.replace(/^~(?=\/|$)/, home));
  const detect = async (flag, dir, label) => {
    if (args[flag]) return true;
    if (args[`no-${flag}`]) return false;
    const found = fs.existsSync(path.join(home, dir));
    return interactive() ? yes(`Set up ${label}?${found ? "" : " (not found on this machine)"}`, found) : found;
  };
  const claude = await detect("claude", ".claude", "Claude Code");
  const codex = await detect("codex", ".codex", "Codex");
  console.log(`\nokite will set up ${workspace}${claude || codex ? ` for ${[claude && "Claude Code", codex && "Codex"].filter(Boolean).join(" and ")}` : ""}:\n`);
  await confirmAndApply(planInit({ workspace, logDir: args["log-dir"], claude, codex }), args);
}

async function update(args) {
  const workspace = path.resolve(args.workspace || process.cwd());
  const bin = path.join(workspace, ".agent-instructions", "bin");
  if (!fs.existsSync(bin)) throw new Error(`okite is not installed in ${workspace} (no .agent-instructions/bin).`);
  const plan = new Plan(workspace);
  planRuntime(plan, bin);
  const configFile = path.join(workspace, ".agent-instructions", "okite.json");
  if (fs.existsSync(configFile)) {
    const cfg = JSON.parse(fs.readFileSync(configFile, "utf8"));
    plan.write(configFile, JSON.stringify({ ...cfg, okite_version: VERSION }, null, 2) + "\n", { overwrite: true, note: `version ${VERSION}` });
  }
  console.log(`okite ${VERSION} will refresh its scripts in ${bin}:\n`);
  await confirmAndApply(plan, args);
}

function check(args) {
  const script = path.join(path.resolve(args.workspace || process.cwd()), ".agent-instructions", "bin", "check.mjs");
  if (!fs.existsSync(script)) throw new Error(`okite is not installed here (no ${script}).`);
  process.exitCode = spawnSync(process.execPath, [script, "--force"], { stdio: "inherit" }).status ?? 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [command = "init", target] = args._;
  if (args.help || command === "help") return console.log(HELP);
  if (args.version) return console.log(VERSION);
  if (command === "init") return init(args);
  if (command === "update") return update(args);
  if (command === "check") return check(args);
  if (command === "status") {
    const result = status(args.workspace || process.cwd());
    return console.log(args.json ? JSON.stringify(result, null, 2) : format(result));
  }
  if (command === "setup-guide") return console.log(fs.readFileSync(path.join(ROOT, "docs", "agent-setup.md"), "utf8"));
  if (command === "uninstall") {
    const workspace = path.resolve(args.workspace || process.cwd());
    console.log(`okite will remove its hooks and scripts from ${workspace}:\n`);
    return confirmAndApply(planUninstall(workspace), args);
  }
  if (command === "guard") {
    if (!target) throw new Error("Usage: npx @yusukeit0/okite guard <repository folder>");
    console.log(`okite will protect ${path.resolve(target)}:\n`);
    return confirmAndApply(planGuard(target), args);
  }
  throw new Error(`Unknown command: ${command}\n\n${HELP}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
