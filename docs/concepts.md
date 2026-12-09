# Concepts

okite is a way to keep the instructions you give coding agents small, shared and safe as they grow. This page explains the ideas behind it. The rules themselves are in [`templates/AGENTS.md`](../templates/AGENTS.md).

## The problem

Every time an agent does something you did not want, it is tempting to add a line to `CLAUDE.md` or `AGENTS.md`. After a few weeks:

- The file is long, and agents start skipping parts of it.
- The same rule exists in several places, in slightly different words.
- Old rules and their corrections sit side by side, and nobody knows which one wins.
- Each agent has its own copy, and they drift apart.
- The agents themselves add rules, and you do not notice.

okite treats the instructions as something that is tended, not just written.

## Four layers

| Layer | What | Where |
|---|---|---|
| 1. Entries | What differs per tool. Everything else points to the shared files | `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` |
| 2. Shared principles and work rules | The short core that holds for every task, for every agent | `<workspace>/AGENTS.md`, `.agent-instructions/common-work.md` |
| 3. Project cards | Rules for one project: a short core, plus one file per kind of task | `.agent-instructions/projects/<folder>.md` |
| 4. Memos | The person's corrections in their own words, and each tool's own memory | `.agent-instructions/candidates.md`, each tool's memory |

Layers 1-3 are rules. Layer 4 is not: it is where corrections wait until they prove they are worth a rule.

Every agent that starts in the workspace loads the same `AGENTS.md`. Claude Code and Codex both read it, so they follow the same principles, approval boundaries and records. One agent can pick up where the other stopped.

## A correction becomes a rule only when it has earned it

1. **Follow it now.** A correction applies to the current work first.
2. **Write it down.** The agent records it in the shared memo with the date, which agent, which project, and the person's exact words. If it is already there, the count goes up.
3. **Promote on the second time.** When the same correction comes up again (from either agent, in any project), or the person says "from now on", the agent proposes a rule.
4. **Mechanism first.** Before writing a rule, ask whether a check, a hook or CI could enforce it. A mechanism does not get skipped when the context is long.
5. **Show and ask.** The proposal shows four things: the file and section, the kind of change, the current text exactly, and the new text.
6. **Edit in place.** With the person's approval, the agent rewrites the relevant place. It never appends to the end.
7. **Keep history out of the rules.** Rule text holds only the current rules. Dates, reasons, who asked and the old text go to `CHANGELOG.md`, and the candidate leaves the memo.

A hook reminds the agent of candidates that came up twice but were not proposed yet, so step 3 does not depend on the agent noticing.

## Approval boundaries

The person decides the experience and approves what is hard to undo or leaves the work: merging, releases, deployment, paid services, messages to the outside, repository visibility. Agents own the technical choices and do not ask the person to choose between them.

When the person delegates the whole way ("through merge"), the agent lists the steps that need the person first, then continues without stopping while CI and reviews pass.

## Guards

- **No silent rewrites.** Rule files are read-only to agents unless the person approves the exact change. In Claude Code, editing them shows an approval prompt and a hook blocks writes through the shell. In Codex, the sandbox's permission profile makes them read-only.
- **The memo and the work log stay writable.** Agents must be able to record without stopping. Decide this in the permission settings, not in the approval reviewer (see [lessons](lessons.md)).
- **No agent files in public repositories.** A pre-push hook blocks pushes that contain `AGENTS.md`, `CLAUDE.md`, `.claude/` or `.codex/`.

## Checks

A check runs at every agent start, in the background, and does real work once a month: candidates to promote or remove, stale memory notes, rule files that grew too long, dates or attributions in rule text, broken references, repositories without a card, public repositories without the push guard. Every six months it also asks for a review of every rule: would the agents still get it right without it?

Because it runs at agent start instead of on a timer, a month in which the machine was off is checked the next time it is used, and the check never needs extra permissions on the machine.

## One work log

Every agent writes to the same daily file, with its name in each heading. Anyone can see who did what, and a different agent can continue tomorrow.
