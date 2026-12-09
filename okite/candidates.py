"""Read candidates.md: the shared memo of the person's corrections and preferences.

Each candidate is a `### title` block under `## Candidates` with these fields:
  - Status: candidate | proposed (...) | promoted (...)
  - Count: <how many times it came up>
  - First: YYYY-MM-DD (which agent, which project)
  - Last: YYYY-MM-DD
  - Person's words: "..."
"""
import datetime as dt
import re


def parse(path):
    text = path.read_text(encoding="utf-8")
    body = text.split("\n## Candidates", 1)[-1].split("\n## Conflicts", 1)[0]
    items = []
    for block in re.split(r"\n(?=### )", body):
        if not block.startswith("### "):
            continue
        status = re.search(r"^- Status:\s*(.+)$", block, re.M)
        count = re.search(r"^- Count:\s*(\d+)", block, re.M)
        last = re.search(r"^- Last:\s*(\d{4}-\d{2}-\d{2})", block, re.M)
        items.append({
            "title": block.splitlines()[0][4:].strip(),
            "status": status.group(1).strip().lower() if status else "",
            "count": int(count.group(1)) if count else 0,
            "last": dt.date.fromisoformat(last.group(1)) if last else None,
        })
    return items


def pending(path):
    """Candidates that came up twice or more and have not been proposed yet."""
    return [c for c in parse(path)
            if c["status"].startswith("candidate") and "propos" not in c["status"] and c["count"] >= 2]
