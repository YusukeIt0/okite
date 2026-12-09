# Claude Code entry

- The shared instructions are `{{WORKSPACE}}/AGENTS.md` and the documents it points to. They load automatically when Claude Code starts in `{{WORKSPACE}}`. When started anywhere else (including a repository inside the workspace), read that file before working. This file holds only what is specific to Claude Code.
- Claude Code and the other agents follow the same shared instructions, approval boundaries and records. Leave work in the existing issues, pull requests and work log so any agent can continue it. Do not create Claude-only procedures.

## Folders Claude Code does not write

- Other tools' own folders (for example `~/.codex/`) are read-only for Claude Code, including through Bash. If something there needs to change, ask that tool to change it, through the person or by starting that tool when the person asks.

## Marking Claude Code's work

So other agents can tell who did what, mark Git and GitHub work done by Claude Code:

- Commits: end the message with `AI-Agent: Claude Code (<model>)`.
- Issues and pull requests: end the body with `Created by Claude Code (<model>)`.
- Comments: end with `Posted by Claude Code (<model>)`.

<!-- okite: keep this line so `npx @yusukeit0/okite` knows this file already has okite's rules. -->
