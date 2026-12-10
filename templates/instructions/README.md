# How these rules work

This folder holds the shared rules for every coding agent in `{{WORKSPACE}}`, set up with okite. Agents read this page when the person asks how the rules work or asks for something below.

## What lives where

| What | Where |
|---|---|
| Shared entry and principles (every agent reads it at start) | `{{WORKSPACE}}/AGENTS.md` |
| Work rules for development and operations | `common-work.md` |
| One card per project | `projects/<folder name>.md` |
| The person's corrections, waiting to become rules | `candidates.md` |
| Every change to the rules, with dates and reasons | `CHANGELOG.md` |
| Monthly check results | `checks/YYYY-MM.md` |
| Shared work log, one file per day | `{{LOG_DIR}}/` |
| okite's scripts and settings (managed by okite) | `bin/`, `okite.json` |

## Things the person can ask

| The person says | The agent does |
|---|---|
| "Show me the check result" | Read the latest `checks/YYYY-MM.md`, explain each item in plain words, and propose promotions or removals. Also read the rule files for duplicates in meaning that the script cannot see (same rule, different words) and propose merging them |
| "What's in the memo?" | Summarize `candidates.md`: what was recorded, how often, and what is due for a proposal |
| "Do the half-yearly review" | Go through every rule in layers 1-3 asking "would the agents still get it right without this?" and propose removals with reasons |
| "Add a card for <repository>" | Draft `projects/<folder>.md` (four first lines and rules), show it, and save after approval |
| "Change this rule" | Show file and section, kind of change, current text and new text; edit in place after approval; record it in `CHANGELOG.md` |
| "Protect <repository> from agent files" | `npx @yusukeit0/okite guard <folder> --dry-run`, then `--yes` |
| "Is okite set up correctly?" | `npx @yusukeit0/okite status --workspace {{WORKSPACE}}`, then fix or explain what it reports |
| "Update okite" | `npx @yusukeit0/okite update --workspace {{WORKSPACE}} --yes` |
| "Remove okite" | `npx @yusukeit0/okite uninstall --workspace {{WORKSPACE}} --dry-run`, then `--yes` after the person agrees. Rules, memo and log stay |
