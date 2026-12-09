# Codex entry

- The shared instructions are `{{WORKSPACE}}/AGENTS.md` and the documents it points to. Codex loads them when started in `{{WORKSPACE}}`. When started anywhere else (including a repository inside the workspace), read that file before working. This file holds only what is specific to Codex.
- Codex and the other agents follow the same shared instructions, approval boundaries and records. Leave work in the existing issues, pull requests and work log so any agent can continue it.
- Layer 1-3 instruction files are read-only in Codex's permission profile. Change them only after the person approves the exact change in the conversation (principle 12); the automatic approval reviewer is not the person's approval.

## Marking Codex's work

- Commits: end the message with `AI-Agent: Codex (<model>)`.
- Issues, pull requests and comments: end with `Created by Codex (<model>)` or `Posted by Codex (<model>)`.

<!-- okite: keep this line so `npx @yusukeit0/okite` knows this file already has okite's rules. -->
