// Shared settings for the okite scripts.
//
// The installer writes `okite.json` into the instructions folder and copies these scripts into
// its `bin/` folder, so by default the settings are found next to the scripts. Set OKITE_CONFIG
// to use another file (the tests do).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULTS = {
  workspace: null, // folder the agents start in; holds the shared AGENTS.md
  instructions_dir: null, // shared rules, cards, candidates, changelog, checks
  log_dir: null, // one work log file per day, written by every agent
  entries: [], // layer 1: tool-specific entry files (e.g. ~/.claude/CLAUDE.md)
  shared: [], // layer 2: the shared entry AGENTS.md and common-work.md
  extra_rules: [], // layer 3 kept outside the cards (e.g. a repository's own AGENTS.md)
  memory_dirs: [], // each tool's own memory folder (checked for stale notes)
  entry_max_lines: 200,
  entry_max_bytes: 32 * 1024, // Codex reads at most 32 KiB of AGENTS.md by default
  card_max_bytes: 15 * 1024,
  stale_days: 60,
  allowed_dates: ["YYYY-MM-DD"],
  check_public_repos: true,
};

export const expand = (p) => (p && p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p);

export function configPath() {
  if (process.env.OKITE_CONFIG) return process.env.OKITE_CONFIG;
  return path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "okite.json");
}

export function load() {
  const data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configPath(), "utf8")) };
  for (const key of ["workspace", "instructions_dir", "log_dir"]) data[key] = expand(data[key]);
  for (const key of ["entries", "shared", "extra_rules", "memory_dirs"]) data[key] = (data[key] || []).map(expand);
  return data;
}

// Layer 1-3 files: they change only with the person's explicit approval.
export function protectedPaths(cfg) {
  const ins = cfg.instructions_dir;
  return [...cfg.entries, ...cfg.shared, ...cfg.extra_rules,
    path.join(ins, "CHANGELOG.md"), path.join(ins, "checks", "README.md"), path.join(ins, "projects")];
}
