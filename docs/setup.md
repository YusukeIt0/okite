# Setup details

## What the installer does

`python3 install.py --workspace <folder> [--claude] [--codex] --apply`

| Step | Where |
|---|---|
| Shared entry and principles | `<workspace>/AGENTS.md` |
| Work rules, memo, changelog, check notes, project cards folder | `<workspace>/.agent-instructions/` |
| Scripts | `<workspace>/.agent-instructions/bin/` |
| Settings for the scripts | `<workspace>/.agent-instructions/okite.json` |
| Shared work log | `<workspace>/.agent-instructions/logs/` (or `--log-dir`) |
| Claude Code entry, hooks and approval prompts (`--claude`) | `~/.claude/CLAUDE.md`, `~/.claude/settings.json` |
| Codex entry and session-start hook (`--codex`) | `~/.codex/AGENTS.md`, `~/.codex/hooks.json` |

Without `--apply` it only shows the plan. It never overwrites a file you already have, except its own scripts in `bin/`. It backs up `settings.json` and `hooks.json` before changing them.

## Claude Code

The installer adds to `~/.claude/settings.json`:

- `SessionStart`: the monthly check (in the background) and the promotion reminder.
- `PostToolUse` on `Edit|Write`: the promotion reminder, so a candidate that reaches two is proposed right away.
- `PreToolUse` on `Bash`: a guard that blocks shell writes to rule files.
- `permissions.ask`: an approval prompt for edits to layer 1-3 files.

## Codex

The installer writes `~/.codex/AGENTS.md` and adds the promotion reminder to `~/.codex/hooks.json`. Two steps are left to you, because they are Codex's own settings:

1. Add the permission profile that the installer prints to `~/.codex/config.toml` (or ask Codex to). It makes the memo and the work log writable and the rule files read-only, decided by the sandbox.
2. Start Codex and approve the new hook with `/hooks`. Codex does not run a new hook until you trust it.

## Public repositories

Install the push guard into each public repository:

```sh
python3 install.py --guard ~/work/my-public-repo --apply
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

Remove the hooks okite added from `~/.claude/settings.json` and `~/.codex/hooks.json` (or restore the `.okite-backup-*` copies), and delete `.agent-instructions/bin/`. Your rules, memo and log stay where they are.
