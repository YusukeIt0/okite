#!/usr/bin/env python3
"""Monthly and half-yearly health check of the instructions and memos.

Run at every agent start (a session-start hook, in the background). If this month's result
(`<instructions>/checks/YYYY-MM.md`) does not exist yet, check and write it, then send a
desktop notification. Otherwise do nothing. A month in which the machine was not used is
checked the next time it starts. The half-yearly review is added when none of the previous
five monthly results has one. The check only reads; it never edits rules or memos.
Failures are reported by notification too (at most once a day).

Run by hand: python3 check.py --force   (rewrite this month's result)
Test overrides: OKITE_TODAY=YYYY-MM-DD, OKITE_RESULTS=<dir>, OKITE_LOG=<file>, OKITE_QUIET=1
"""
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config  # noqa: E402
from candidates import parse as parse_candidates  # noqa: E402

LABEL = re.compile(r"\b(per (the )?(owner|user)|owner (direction|request|correction)|as instructed by|user (asked|said) on)\b", re.I)
CARD_HEAD = ["- Location:", "- Status:", "- How to develop:", "- Specific rules:"]
AI_GUARD_MARK = "AI instruction guard"
HALF_MARK = "## Half-yearly review"
QUIET = os.environ.get("OKITE_QUIET") == "1"


def today():
    t = os.environ.get("OKITE_TODAY")
    return dt.date.fromisoformat(t) if t else dt.date.today()


def log_path():
    return Path(os.environ.get("OKITE_LOG") or Path.home() / ".okite-check.log")


def results_dir(cfg):
    return Path(os.environ.get("OKITE_RESULTS") or cfg["instructions_dir"] / "checks")


def read(p):
    return p.read_text(encoding="utf-8")


def rel(p, cfg):
    s = str(p)
    for root, name in ((cfg["instructions_dir"], ""), (cfg["workspace"], "workspace/"), (Path.home(), "~/")):
        if root and s.startswith(str(root) + "/"):
            return name + s[len(str(root)) + 1:]
    return s


def layer_files(cfg):
    files = [p for p in cfg["entries"] + cfg["shared"] + cfg["extra_rules"] if p.exists()]
    readme = cfg["instructions_dir"] / "checks" / "README.md"
    if readme.exists():
        files.append(readme)
    files += sorted((cfg["instructions_dir"] / "projects").rglob("*.md"))
    return files


def layer_of(p, cfg):
    if p in cfg["entries"]:
        return 1
    if p in cfg["shared"]:
        return 2
    return 3


def check_candidates(cfg, now, out):
    promote, expire = [], []
    for c in parse_candidates(cfg["instructions_dir"] / "candidates.md"):
        if c["status"].startswith("promoted"):
            expire.append(f"{c['title']} (promoted: remove it from the candidates)")
            continue
        if c["count"] >= 2 or "proposed" in c["status"]:
            promote.append(c["title"])
        if c["last"]:
            days = (now - c["last"]).days
            if days > cfg["stale_days"]:
                expire.append(f"{c['title']} (last seen {days} days ago)")
    out.append(("Candidates to propose for promotion (count 2 or more, or proposed)", promote))
    out.append(("Candidates to remove", expire))


def check_memory(cfg, now, out):
    items = []
    for d in cfg["memory_dirs"]:
        if not d.exists():
            continue
        index = d / "MEMORY.md"
        linked = set(re.findall(r"\]\(([^)]+\.md)\)", read(index))) if index.exists() else None
        for f in sorted(d.glob("*.md")):
            if f.name == "MEMORY.md":
                continue
            age = (now - dt.date.fromtimestamp(f.stat().st_mtime)).days
            if age > cfg["stale_days"]:
                items.append(f"{rel(f, cfg)} (not updated for {age} days: remove it or move it to the project's records)")
            if linked is not None and f.name not in linked:
                items.append(f"{rel(f, cfg)} (not listed in MEMORY.md)")
        for name in sorted(linked or ()):
            if not (d / name).exists():
                items.append(f"{rel(index, cfg)} lists {name}, which does not exist")
    out.append(("Memory notes", items))


def check_layers(cfg, out):
    size, dated, broken, dup = [], [], [], []
    allowed = set(cfg["allowed_dates"])
    entry = cfg["workspace"] / "AGENTS.md"
    if entry.exists():
        lines = read(entry).count("\n") + 1
        if lines > cfg["entry_max_lines"]:
            size.append(f"workspace/AGENTS.md has {lines} lines (guide: {cfg['entry_max_lines']})")
        if entry.stat().st_size > cfg["entry_max_bytes"]:
            size.append(f"workspace/AGENTS.md is {entry.stat().st_size // 1024} KB (limit: {cfg['entry_max_bytes'] // 1024} KB)")
    for card in sorted((cfg["instructions_dir"] / "projects").glob("*.md")):
        if card.stat().st_size > cfg["card_max_bytes"]:
            size.append(f"{rel(card, cfg)} is {card.stat().st_size // 1024} KB: split task-specific rules into projects/<name>/<task>.md")
    seen = {}
    for f in layer_files(cfg):
        text, r = read(f), rel(f, cfg)
        for d in sorted(set(re.findall(r"20\d\d-\d\d-\d\d", text)) - allowed):
            dated.append(f"{r}: date {d}")
        for m in sorted({m.group(0) for m in LABEL.finditer(text)}):
            dated.append(f"{r}: attribution \"{m}\"")
        for path in set(re.findall(r"`(/[^`*<>]+)`", text)):
            if "YYYY" not in path and not Path(path.split(":")[0].rstrip("/")).exists():
                broken.append(f"{r}: {path}")
        for path in set(re.findall(r"`(projects/[^`*<>]+\.md)`", text)):
            if not (cfg["instructions_dir"] / path).exists():
                broken.append(f"{r}: {path}")
        for line in text.splitlines():
            s = line.strip(" -*>\t")
            if len(s) >= 40 and not s.startswith(("|", "`", "#")):
                seen.setdefault(s, set()).add(f)
    for s, where in seen.items():
        layers = {layer_of(p, cfg) for p in where}
        # Similar lines inside one layer (two tool entries, sibling cards) are intended.
        if len(where) > 1 and (len(layers) > 1 or layers == {2}):
            dup.append(f"{', '.join(sorted(rel(p, cfg) for p in where))}: \"{s[:60]}...\"")
    out.append(("Length", size))
    out.append(("Dates or attributions in rule text (move them to CHANGELOG.md)", dated))
    out.append(("Broken references", broken))
    out.append(("Same sentence in more than one layer", dup))


def github_visibility(remote):
    m = re.search(r"github\.com[:/]([^/]+/[^/.]+?)(?:\.git)?$", remote)
    gh = shutil.which("gh")
    if not m or not gh:
        return None if not m else "unknown"
    try:
        r = subprocess.run([gh, "repo", "view", m.group(1), "--json", "visibility", "-q", ".visibility"],
                           capture_output=True, text=True, timeout=30)
        return r.stdout.strip() or "unknown"
    except Exception:
        return "unknown"


def check_projects(cfg, out):
    ws, projects = cfg["workspace"], cfg["instructions_dir"] / "projects"
    cards = {p.stem for p in projects.glob("*.md")} - {"EXAMPLE"}
    repos = sorted(d for d in ws.iterdir() if (d / ".git").exists())
    missing = [f"{d.name} (no card: propose one)" for d in repos if d.name not in cards]
    gone = [f"projects/{c}.md (no such folder: propose removing it)" for c in sorted(cards) if not (ws / c).exists()]
    head = []
    for c in sorted(cards):
        lines = read(projects / f"{c}.md").splitlines()[1:8]
        lack = [h[2:-1] for h in CARD_HEAD if not any(line.startswith(h) for line in lines)]
        if lack:
            head.append(f"projects/{c}.md (first lines lack: {', '.join(lack)})")
    guard = []
    if cfg["check_public_repos"]:
        for d in repos:
            try:
                remote = subprocess.run(["git", "-C", str(d), "remote", "get-url", "origin"],
                                        capture_output=True, text=True, timeout=10).stdout.strip()
            except Exception:
                remote = ""
            vis = github_visibility(remote) if remote else None
            hook = d / ".git" / "hooks" / "pre-push"
            has_guard = hook.exists() and AI_GUARD_MARK in read(hook)
            if vis == "PUBLIC" and not has_guard:
                guard.append(f"{d.name} (public, but no pre-push guard against AI files: run install.py --guard {d})")
            elif vis == "unknown" and not has_guard:
                guard.append(f"{d.name} (could not tell whether it is public; if it is, add the guard)")
    out.append(("Repositories without a card, cards without a folder", missing + gone))
    out.append(("First lines of the cards", head))
    out.append(("Public repositories without the AI-file push guard", guard))


def half_year_due(cfg, now):
    for i in range(1, 6):
        y, m = now.year, now.month - i
        while m <= 0:
            y, m = y - 1, m + 12
        f = results_dir(cfg) / f"{y:04d}-{m:02d}.md"
        if f.exists() and HALF_MARK in read(f):
            return False
    return True


def half_year_section(cfg):
    rows = []
    for f in layer_files(cfg):
        rules = sum(1 for line in read(f).splitlines() if line.lstrip().startswith("- "))
        rows.append(f"| {rel(f, cfg)} | {rules} | {f.stat().st_size // 1024 + 1} KB |")
    return "\n".join([
        HALF_MARK, "",
        "Time to ask of every layer 1-3 rule: would the agents still get it right without it? "
        "Ask an agent for the half-yearly review to get removal candidates with reasons "
        "(nothing is removed without the person's approval).", "",
        "| File | Items | Size |", "|---|---|---|", *rows, ""])


def notify(message, title="okite check"):
    if QUIET:
        print(f"[notification] {title}: {message}")
        return
    if sys.platform == "darwin":
        script = f"display notification {json.dumps(message)} with title {json.dumps(title)}"
        subprocess.run(["/usr/bin/osascript", "-e", script], capture_output=True, timeout=20)
    elif shutil.which("notify-send"):
        subprocess.run(["notify-send", title, message], capture_output=True, timeout=20)
    else:
        print(f"{title}: {message}")


def log(msg):
    p = log_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("a", encoding="utf-8") as fh:
        fh.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")


def failed_today():
    # The log uses the real clock, so compare with the real date.
    stamp = f"{dt.date.today():%Y-%m-%d}"
    try:
        return any(line.startswith(stamp) and " ok " not in line for line in read(log_path()).splitlines())
    except OSError:
        return False


def main():
    cfg = config.load()
    now = today()
    result = results_dir(cfg) / f"{now:%Y-%m}.md"
    if result.exists() and "--force" not in sys.argv:
        return 0
    out = []
    check_candidates(cfg, now, out)
    check_memory(cfg, now, out)
    check_layers(cfg, out)
    check_projects(cfg, out)
    total = sum(len(items) for _, items in out)
    lines = [f"# okite check {now:%Y-%m}", "",
             f"Checked on {now:%Y-%m-%d}. {total} item(s) to look at. "
             "Ask an agent to show the check result: it explains the items and proposes promotions or removals.", ""]
    half = ""
    if half_year_due(cfg, now):
        lines.append(half_year_section(cfg))
        half = ", half-yearly review due"
    lines.append("## Monthly check\n")
    for title, items in out:
        lines.append(f"### {title} ({len(items)})")
        lines.extend([f"- {i}" for i in items] or ["- none"])
        lines.append("")
    result.parent.mkdir(parents=True, exist_ok=True)
    result.write_text("\n".join(lines), encoding="utf-8")
    notify(f"{total} item(s) to look at{half}. Result: checks/{result.name}")
    log(f"ok {result.name} items={total}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        quiet = failed_today()
        log("error " + traceback.format_exc().replace("\n", " | "))
        if not quiet:
            notify(f"The check failed. See {log_path()}", "okite check: failed")
        sys.exit(1)
