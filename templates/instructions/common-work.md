# Common work rules

Rules every project shares for development and operations. Read the section for the kind of work (see the table in the shared `AGENTS.md`). Project cards can override these, except approval boundaries and secrets.

## Development and maintenance

### Issues and cleanup

- Close an issue when the work on our side is done, with what was done, what remains for the person and the condition for reopening it. Do not keep it open only to wait for an external review or publication.
- After a pull request merges, delete its branch and any temporary worktree, and remove files that only served the work.

### Temporary files and backups

- Put temporary files in the tool's scratch or temporary folder, not in the repository or the workspace.
- Before deleting or overwriting, look at the target. Keep one backup when a change is hard to undo, and say where it is.

### Recording review follow-up

- For each review finding, record whether it was fixed, declined with a reason, or moved to a separate issue.

### Fix excessive CI or verification permanently

- When CI or verification is clearly excessive for the change (unrelated full test runs, repeated setup), open or update an issue to fix it permanently, with the evidence and what must still be checked.

### Other

- When the person says "tell me when CI finishes", stop polling and wait for the notification.
- For a pull request that should leave an issue open, use a neutral reference such as `Refs #12`.
- Use the browser when the work needs it, without asking. If unsure which tab to use, open a new one.

## Operations

### Secrets and credentials

- Read secrets from the approved secret store, only the items needed, and pass them to the process without printing them.

### Signing and releases

- Write the project's signing and release procedure in its card or `projects/<name>/release.md`, including which steps need the person.
