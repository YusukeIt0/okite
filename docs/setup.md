# Setup details

## What the installer does

`npx @yusukeit0/okite` asks for the workspace and the tools. Without questions: `npx @yusukeit0/okite init --workspace <folder> [--claude] [--codex] [--no-claude] [--no-codex] [--log-dir <folder>] --yes`. Add `--dry-run` to only see the plan.

| Step | Where |
|---|---|
| Shared entry and principles | `<workspace>/AGENTS.md` |
| Work rules, memo, changelog, check notes, project cards folder | `<workspace>/.agent-instructions/` |
| Scripts | `<workspace>/.agent-instructions/bin/` |
| Settings for the scripts | `<workspace>/.agent-instructions/okite.json` |
| Shared work log | `<workspace>/.agent-instructions/logs/` (or `--log-dir`) |
| Claude Code entry, hooks and approval prompts | `~/.claude/CLAUDE.md`, `~/.claude/settings.json` |
| Codex entry, session-start hook and sandbox profile | `~/.codex/AGENTS.md`, `~/.codex/hooks.json`, `~/.codex/config.toml` |

It shows the plan and asks before changing anything. It sets up the tools it finds on the machine unless told otherwise. It never overwrites a file you already have, except its own scripts in `bin/`. When an entry file (`AGENTS.md`, `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`) already exists, it saves its version next to it as `*.okite.md` and tells you what to ask your agent so it merges the two; a marker line at the end tells okite later that the merge is done. It backs up `settings.json`, `hooks.json` and `config.toml` before changing them. Hooks run the scripts with `node`, so Node.js must be on the PATH the agents see.

## Claude Code

The installer adds to `~/.claude/settings.json`:

- `SessionStart`: the monthly check (started with `--detach`, so the session does not wait) and the promotion reminder.
- `PostToolUse` on `Edit|Write`: the promotion reminder, so a candidate that reaches two is proposed right away.
- `PreToolUse` on `Bash`: a guard that blocks shell writes to rule files.
- `permissions.ask`: an approval prompt for edits to layer 1-3 files.

## Codex

The installer writes `~/.codex/AGENTS.md`, adds the monthly check and the promotion reminder to `~/.codex/hooks.json` (the same check as Claude Code's; a lock file makes sure only one of them runs it each month), and adds a sandbox profile named `okite` to `~/.codex/config.toml`: the memo and the work log are writable, and the rule files are read-only. The sandbox decides this, not the approval reviewer, so recording never stops for approval and the rules cannot be rewritten by mistake (see [lessons](lessons.md)).

If your `config.toml` already chooses a sandbox (`default_permissions` or `sandbox_mode`), okite leaves it alone and prints the lines to add to your profile.

One step is left to you: start Codex and approve the new hook with `/hooks`. Codex does not run a new hook until you trust it.

## Updating

`npx @yusukeit0/okite update` refreshes okite's scripts and brings the hooks of every tool okite was installed for up to date: missing hooks are added and older forms of okite's hooks are replaced, without touching anyone else's hooks. Your rules, memo and log are not changed. When Codex's hooks change, trust them again with `/hooks`. `npx @yusukeit0/okite status` reports missing or outdated hooks for each tool.

## Public repositories

Install the push guard into each public repository:

```sh
npx @yusukeit0/okite guard ~/work/my-public-repo
```

If a project publishes agent files on purpose (for example a template), list them, one path per line, in `.git/okite-allowed-ai-files` in that repository.

## Settings (`okite.json`)

| Key | Meaning | Default |
|---|---|---|
| `workspace`, `instructions_dir`, `log_dir` | Folders, written by the installer | |
| `entries` | Layer 1 files | tool entries you installed |
| `shared` | Layer 2 files | `AGENTS.md`, `common-work.md` |
| `extra_rules` | Layer 3 files outside the cards, such as a repository's own `AGENTS.md` | none |
| `memory_dirs` | Each tool's memory, checked for stale notes | Claude Code's project memory |
| `entry_max_lines`, `entry_max_bytes`, `card_max_bytes` | Length limits | 200, 32 KiB, 15 KiB |
| `stale_days` | When a candidate or memory note counts as stale | 60 |
| `allowed_dates` | Dates allowed in rule text (for example a certificate expiry) | `YYYY-MM-DD` |
| `check_public_repos` | Look up repository visibility with the GitHub CLI | true |

## Uninstall

Run `npx @yusukeit0/okite uninstall` in the workspace. It shows what it will change, backs up the settings files, removes okite's hooks, approval prompts and Codex sandbox profile, and deletes `.agent-instructions/bin/` and `okite.json`. Your rules, memo, changelog and work log stay.

To undo by hand instead: restore the `.okite-backup-*` copies of `~/.claude/settings.json`, `~/.codex/hooks.json` and `~/.codex/config.toml` (or remove what okite added), and delete `.agent-instructions/bin/`. Your rules, memo and log stay where they are.
