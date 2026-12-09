#!/usr/bin/env python3
"""Tell the agent about candidates that came up twice or more and were not proposed yet.

Called from hooks: at session start, and right after the agent edits candidates.md
(Claude Code: SessionStart and PostToolUse on Edit/Write). Reads the hook event (JSON)
on stdin. If there is something to propose, prints one line that adds it to the agent's
context (hookSpecificOutput.additionalContext); otherwise prints nothing.
Read-only. Never blocks the agent: any error ends silently.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def main():
    import config
    from candidates import pending

    try:
        event = json.load(sys.stdin)
    except Exception:
        event = {}
    name = event.get("hook_event_name") or "SessionStart"
    path = config.load()["instructions_dir"] / "candidates.md"
    if name == "PostToolUse":
        edited = str((event.get("tool_input") or {}).get("file_path", ""))
        if Path(edited).name != path.name:
            return
    items = pending(path)
    if not items:
        return
    names = ", ".join(f"\"{c['title']}\" ({c['count']} times)" for c in items)
    message = (f"candidates.md has candidates that came up twice or more and were not proposed yet: {names}. "
               "At the next break in the work, propose promoting them to the person (rule 12 of the shared "
               "principles): first consider whether a mechanism can enforce it, then show file and section, "
               "kind of change, the current text and the new text. After proposing, set the candidate's "
               "status to \"proposed\".")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": name, "additionalContext": message}}))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
    sys.exit(0)
