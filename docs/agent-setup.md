# Setting up okite: instructions for the agent

You are a coding agent (Claude Code, Codex or another) and the person asked you to set up okite. Follow these steps. Talk to the person in their language and in plain words; do not ask them to choose technical options.

Also available offline: `npx @yusukeit0/okite setup-guide` prints this page.

## 1. Find the workspace

The workspace is the folder the person's agents usually start in (for example `~/work` or `~/Desktop`). okite puts the shared `AGENTS.md` there. If the current folder is clearly a single project rather than the place they start from, ask which folder they mean. Do not use the home folder itself unless they say so.

## 2. Show the plan

```sh
npx @yusukeit0/okite init --workspace <folder> --dry-run
```

okite finds Claude Code and Codex on the machine. If the person uses only one of them, add `--no-codex` or `--no-claude`. Summarize the plan for the person in a few lines: which files are created, which settings change (they are backed up first), and that nothing they already have is overwritten.

## 3. Apply after the person agrees

```sh
npx @yusukeit0/okite init --workspace <folder> --yes
```

This writes outside the current folder (`~/.claude`, `~/.codex`), so your tool may ask for permission. That is expected.

## 4. Merge existing files

If the output lists `*.okite.md` files, the person already had that file. For each pair:

1. Read both files.
2. Keep every rule the person already has. Add okite's sections where nothing equivalent exists. Do not duplicate rules; when both say the same thing, keep the person's wording.
3. Keep okite's marker line (`<!-- okite: ... -->`) at the end.
4. Show the person the merged result and save it only after they agree. Then delete the `.okite.md` file.

## 5. Tell the person what only they can do

- Restart Claude Code, so it loads the new hooks.
- Start Codex and type `/hooks` to trust okite's hook. Codex runs a new hook only after the person trusts it.

If okite printed that Codex's `config.toml` already chooses a sandbox, explain in one sentence why the printed lines help (the work log and memo stay writable without approval, the rule files stay read-only) and offer to add them. If you are not Codex, ask Codex or the person to make that change.

## 6. Verify

```sh
npx @yusukeit0/okite status --workspace <folder>
```

Fix what you can (for example a pending merge). Explain anything left in plain words.

## 7. Explain how to use it, in three lines

- Correct the agents as usual. The first time, they record your words. The second time, they propose a rule and show exactly what would change.
- Nothing in the rules changes without your OK.
- Ask "show me the check result" after the monthly notification. The rest is in `.agent-instructions/README.md`.

## Other requests

| The person asks | Run |
|---|---|
| Protect a public repository from agent files | `npx @yusukeit0/okite guard <repo folder> --dry-run`, then `--yes` |
| Update okite | `npx @yusukeit0/okite update --workspace <folder> --yes` |
| Check the setup | `npx @yusukeit0/okite status --workspace <folder>` |
| Remove okite | `npx @yusukeit0/okite uninstall --workspace <folder> --dry-run`, then `--yes`. The rules, memo and log stay |
