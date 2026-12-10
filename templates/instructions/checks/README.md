# Automatic checks

The check scripts and where their results go. Read this when checking (the rules are in principle 12 of the shared `AGENTS.md`).

The check does not rely on an agent remembering it. `bin/check.mjs` runs in the background every time Claude Code or Codex starts (a session-start hook in each). Whichever starts first claims the month with a lock file, so there is one result and one notification even when both start together. If this month's result (`checks/YYYY-MM.md`) does not exist yet, it checks, writes the result and sends a desktop notification; otherwise it does nothing. A month in which the machine was not used is checked at the next start. Failures are notified too. It only reads; it never edits rules or memos. When the person asks for the result, an agent explains it and proposes promotions or removals. The script finds similar wording; while explaining, the agent also reads the rule files for duplicates in meaning that use different words, and proposes merging them. The person is never asked to do the checking.

To keep promotions from being forgotten, `bin/pending-promotions.mjs` tells the agent, at session start and right after it edits `candidates.md`, about candidates that came up twice or more and were not proposed yet.

- **Monthly:** checks the candidates memo and each tool's memory, and lists:
  - candidates with a count of 2 or more (propose promotion)
  - candidates not seen again for about 60 days (remove)
  - stale memory notes (remove, or move to the project's records)
  - layers 1-3: length limits, dates or attributions in rule text, broken references, similar sentences in more than one layer (including rewordings)
  - projects: repositories without a card, cards without a folder, cards missing their first four lines, public repositories without the push guard against agent instruction files
- **Half-yearly:** the monthly result also says the review is due and lists each layer 1-3 file with its number of items. When the person asks, an agent goes through every rule asking "would the agents still get it right without this?" and proposes removals.
- Length guide: the shared `AGENTS.md` stays around 200 lines, and within the 32 KiB that Codex reads by default.
- Only candidates expire. Each tool tidies its own memory. Layers 1-3 are never removed without the person's approval.
