# okite

<p><strong>House rules for your coding agents that stay small, shared and safe as they grow.</strong></p>
<p>You correct your agents every day, and every correction tempts you to add one more line to <code>CLAUDE.md</code> or <code>AGENTS.md</code>. A few weeks later the file is long, rules repeat and contradict each other, and Claude Code and Codex each follow their own version. okite gives your agents one shared set of rules in four layers, turns a correction into a rule only when it has earned it, keeps agents from rewriting the rules on their own, and checks itself every month.</p>
<p><em>Okite</em> (掟) is Japanese for the rules a household or a village lives by.</p>

<p align="center">
  <a href="#quickstart"><img src="https://img.shields.io/badge/Quickstart-2c3530?style=for-the-badge" alt="Quickstart"></a>
  <a href="docs/concepts.md"><img src="https://img.shields.io/badge/Concepts-2c3530?style=for-the-badge" alt="Concepts"></a>
  <a href="docs/lessons.md"><img src="https://img.shields.io/badge/Lessons%20from%20real%20use-2c3530?style=for-the-badge" alt="Lessons from real use"></a>
</p>

<p align="center">
  <img src="assets/overview.png" alt="Two agents, one set of rules. The person decides the experience and approves; Claude Code and Codex read the same instructions and own the technical work. Instructions have four layers: entries, shared principles and work rules, project cards, and memos. A correction is promoted from the memo to a rule when it comes up twice or the person says 'from now on': mechanism first, show and ask, the person approves, edit in place, record dates and reasons only in the changelog. Guards: no silent rewrites, a monthly self-check, one shared work log." width="640">
</p>

## How it works

- **Four layers.** Each tool's entry file only says what differs for that tool and points to one shared `AGENTS.md`. Rules for one project live in a short project card. Corrections wait in a shared memo until they prove they are worth a rule.
- **Promotion, not accumulation.** A correction is recorded in the person's own words. The second time it comes up, from either agent, the agent proposes a rule: first a mechanism if one can enforce it, otherwise a written rule, shown as file, section, current text and new text. With approval it rewrites that place; dates and reasons go to a changelog.
- **Guards.** Agents cannot rewrite the rules on their own: Claude Code asks first and a hook blocks shell writes; Codex's sandbox makes rule files read-only. A push guard keeps agent files out of public repositories.
- **Checks.** Every month, at agent start, a script looks for bloat, duplicates, stale memos, missed promotions and repositories without a card, and sends a notification. Every six months it asks for a review of every rule.
- **One work log.** Every agent writes the same daily file, signed with its name, so the next one can pick up where the last one stopped.

More in [Concepts](docs/concepts.md).

## What changes with okite?

| | Without okite | With okite |
|---|---|---|
| **A correction** | One more line at the end of the file | Recorded once, promoted when it comes up again |
| **Claude Code and Codex** | Separate instructions that drift | One shared `AGENTS.md` |
| **Who changes the rules** | Anyone, including the agents | The agents propose; you approve the exact change |
| **History** | Dates and "as you said" in the rules | Rules hold only current text; history in a changelog |
| **Upkeep** | When you remember | A check every month, and every six months |
| **Public repositories** | `CLAUDE.md` gets pushed by accident | Blocked before the push |

## What's inside

| Path | What |
|---|---|
| `templates/AGENTS.md` | Shared entry and the twelve shared principles |
| `templates/instructions/` | Work rules, the candidates memo, the changelog and the check notes |
| `templates/claude/`, `templates/codex/` | Entry files for each tool |
| `templates/project-card.md` | An example project card |
| `lib/` | The check, the promotion reminder, the instruction-file guard, the push guard and the installer |
| `bin/okite.mjs` | The `okite` command |

## Requirements

- **Node.js 22 or later.** No dependencies.
- **Claude Code** and/or **Codex** (other agents that read `AGENTS.md` can use the shared rules; the hooks are written for these two).
- **macOS or Linux.** Notifications use the macOS notification center or `notify-send`.
- Optional: the **GitHub CLI** (`gh`), to find public repositories that lack the push guard.

## Quickstart

### 1. Run okite in the folder your agents start in

```sh
cd ~/work
npx okite
```

It finds Claude Code and Codex on your machine, shows every file it would create or change, and asks before doing anything. It never overwrites a file you already have, and it backs up the settings it changes. If you already have an `AGENTS.md`, it keeps yours: compare it with [`templates/AGENTS.md`](templates/AGENTS.md) and merge by hand.

### 2. Approve the Codex hook

Start Codex and approve okite's session-start hook with `/hooks`. Codex runs a new hook only after you trust it. See [Setup details](docs/setup.md#codex).

### 3. Work as usual

Correct your agents as you normally would. They record the correction, propose a rule when it comes up again, and ask before changing anything.

### More commands

```sh
npx okite guard ~/work/my-public-repo   # block agent files from being pushed to a public repository
npx okite update                        # refresh okite's scripts after a new version
npx okite check                         # run this month's check now
npx okite --help
```

## Development

```sh
npm test
```

The tests install into a throwaway home folder and simulate a year of monthly and half-yearly checks in seconds, along with the promotion reminder, both guards, the installer and a scan for personal data. CI runs them on Linux with Node.js 22 and 24 for every pull request, and on macOS after each merge; each run also installs the packed package with `npx` as a user would.

## License

[MIT](LICENSE)
