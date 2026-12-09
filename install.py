#!/usr/bin/env python3
"""Install okite into a workspace. Shows what it would do; add --apply to do it.

  python3 install.py --workspace ~/work                 # preview
  python3 install.py --workspace ~/work --apply         # shared files, scripts, settings file
  python3 install.py --workspace ~/work --claude --codex --apply
  python3 install.py --guard ~/work/my-public-repo --apply

Never overwrites a file you already have (except okite's own scripts in bin/). Settings files
that it changes (Claude Code's settings.json, Codex's hooks.json) are backed up first.
"""
import argparse
import datetime as dt
import json
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATES = HERE / "templates"
SCRIPTS = ["config.py", "candidates.py", "check.py", "pending_promotions.py", "guard_instruction_files.py"]
GUARD_MARK = "AI instruction guard"


class Plan:
    def __init__(self, apply):
        self.apply = apply
        self.notes = []

    def say(self, msg):
        print(("" if self.apply else "[preview] ") + msg)

    def write(self, path, text, overwrite=False):
        if path.exists() and not overwrite:
            self.say(f"keep     {path} (already exists)")
            return False
        self.say(f"write    {path}")
        if self.apply:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        return True

    def backup(self, path):
        if path.exists():
            dest = path.with_name(f"{path.name}.okite-backup-{dt.datetime.now():%Y%m%d%H%M%S}")
            self.say(f"backup   {path} -> {dest.name}")
            if self.apply:
                shutil.copy2(path, dest)


def render(text, values):
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", str(value))
    return text


def claude_memory_dir(workspace):
    return Path.home() / ".claude" / "projects" / str(workspace).replace("/", "-") / "memory"


def py(script):
    return f"python3 '{script}'"


def merge_hook(hooks, event, matcher, command):
    groups = hooks.setdefault(event, [])
    for g in groups:
        if any(h.get("command") == command for h in g.get("hooks", [])):
            return
    for g in groups:
        if g.get("matcher") == matcher:
            g.setdefault("hooks", []).append({"type": "command", "command": command})
            return
    entry = {"hooks": [{"type": "command", "command": command}]}
    if matcher is not None:
        entry = {"matcher": matcher, **entry}
    groups.append(entry)


def install_claude(plan, cfg, bin_dir, values):
    plan.write(Path.home() / ".claude" / "CLAUDE.md", render((TEMPLATES / "claude" / "CLAUDE.md").read_text(), values))
    settings_path = Path.home() / ".claude" / "settings.json"
    settings = json.loads(settings_path.read_text()) if settings_path.exists() else {}
    hooks = settings.setdefault("hooks", {})
    check = f"({py(bin_dir / 'check.py')} >/dev/null 2>&1 &) ; exit 0"
    merge_hook(hooks, "SessionStart", "startup", check)
    merge_hook(hooks, "SessionStart", "startup", py(bin_dir / "pending_promotions.py"))
    merge_hook(hooks, "PostToolUse", "Edit|Write", py(bin_dir / "pending_promotions.py"))
    merge_hook(hooks, "PreToolUse", "Bash", py(bin_dir / "guard_instruction_files.py"))
    ask = settings.setdefault("permissions", {}).setdefault("ask", [])
    for p in cfg["entries"] + cfg["shared"] + cfg["extra_rules"] + [
            Path(cfg["instructions_dir"]) / "CHANGELOG.md", Path(cfg["instructions_dir"]) / "checks" / "README.md"]:
        rule = f"Edit(/{p})"
        if rule not in ask:
            ask.append(rule)
    projects_rule = f"Edit(/{Path(cfg['instructions_dir']) / 'projects'}/**)"
    if projects_rule not in ask:
        ask.append(projects_rule)
    plan.backup(settings_path)
    plan.write(settings_path, json.dumps(settings, indent=2, ensure_ascii=False) + "\n", overwrite=True)


def install_codex(plan, cfg, bin_dir, values):
    codex = Path.home() / ".codex"
    plan.write(codex / "AGENTS.md", render((TEMPLATES / "codex" / "AGENTS.md").read_text(), values))
    hooks_path = codex / "hooks.json"
    data = json.loads(hooks_path.read_text()) if hooks_path.exists() else {}
    merge_hook(data.setdefault("hooks", {}), "SessionStart", "startup", py(bin_dir / "pending_promotions.py"))
    plan.backup(hooks_path)
    plan.write(hooks_path, json.dumps(data, indent=2) + "\n", overwrite=True)
    protected = cfg["entries"] + cfg["shared"] + cfg["extra_rules"] + [
        Path(cfg["instructions_dir"]) / p for p in ("CHANGELOG.md", "checks/README.md", "projects")]
    lines = ["default_permissions = \"okite\"", "", "[permissions.okite]", "extends = \":workspace\"", "",
             "[permissions.okite.filesystem]",
             f"\"{cfg['instructions_dir']}\" = \"write\"", f"\"{cfg['log_dir']}\" = \"write\""]
    lines += [f"\"{p}\" = \"read\"" for p in protected]
    plan.notes.append(
        "Codex: add this to ~/.codex/config.toml (or ask Codex to). It makes the work log and the memo writable "
        "without approval, and layers 1-3 read-only, decided by the sandbox rather than by the approval reviewer. "
        "If you already set default_permissions, merge the filesystem lines into your profile instead.\n\n    "
        + "\n    ".join(lines)
        + "\n\nThen start Codex and approve the new session-start hook with /hooks.")


def install_guard(plan, repo):
    hook = Path(repo).expanduser().resolve() / ".git" / "hooks" / "pre-push"
    if not hook.parent.exists():
        sys.exit(f"Not a Git repository: {repo}")
    if hook.exists():
        if GUARD_MARK in hook.read_text():
            plan.say(f"keep     {hook} (guard already installed)")
        else:
            plan.notes.append(f"{hook} already exists. Add the check from okite/pre-push to it by hand.")
        return
    plan.write(hook, (HERE / "okite" / "pre-push").read_text())
    if plan.apply:
        hook.chmod(0o755)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--workspace", help="folder your agents start in")
    ap.add_argument("--log-dir", help="folder for the shared daily work log (default: <instructions>/logs)")
    ap.add_argument("--claude", action="store_true", help="also set up Claude Code (~/.claude)")
    ap.add_argument("--codex", action="store_true", help="also set up Codex (~/.codex)")
    ap.add_argument("--guard", metavar="REPO", help="install the push guard into a public repository")
    ap.add_argument("--apply", action="store_true", help="make the changes (default: preview only)")
    args = ap.parse_args()
    plan = Plan(args.apply)
    if args.guard:
        install_guard(plan, args.guard)
    if args.workspace:
        ws = Path(args.workspace).expanduser().resolve()
        ins = ws / ".agent-instructions"
        log_dir = Path(args.log_dir).expanduser().resolve() if args.log_dir else ins / "logs"
        bin_dir = ins / "bin"
        values = {"WORKSPACE": ws, "INSTRUCTIONS_DIR": ins, "LOG_DIR": log_dir, "TODAY": f"{dt.date.today():%Y-%m-%d}"}
        for src in sorted((TEMPLATES / "instructions").rglob("*")):
            if src.is_file() and src.name != ".gitkeep":
                plan.write(ins / src.relative_to(TEMPLATES / "instructions"), render(src.read_text(), values))
        if plan.apply:
            (ins / "projects").mkdir(parents=True, exist_ok=True)
            log_dir.mkdir(parents=True, exist_ok=True)
        if not plan.write(ws / "AGENTS.md", render((TEMPLATES / "AGENTS.md").read_text(), values)):
            plan.notes.append(f"{ws / 'AGENTS.md'} already exists. Compare it with templates/AGENTS.md and merge by hand.")
        for name in SCRIPTS:
            plan.write(bin_dir / name, (HERE / "okite" / name).read_text(), overwrite=True)
        entries = []
        if args.claude:
            entries.append(str(Path.home() / ".claude" / "CLAUDE.md"))
        if args.codex:
            entries.append(str(Path.home() / ".codex" / "AGENTS.md"))
        cfg = {
            "workspace": str(ws), "instructions_dir": str(ins), "log_dir": str(log_dir),
            "entries": entries, "shared": [str(ws / "AGENTS.md"), str(ins / "common-work.md")],
            "extra_rules": [], "memory_dirs": [str(claude_memory_dir(ws))] if args.claude else [],
        }
        config_file = ins / "okite.json"
        if not plan.write(config_file, json.dumps(cfg, indent=2) + "\n"):
            cfg = json.loads(config_file.read_text())
        cfg = {k: ([Path(p) for p in v] if isinstance(v, list) else v) for k, v in cfg.items()}
        if args.claude:
            install_claude(plan, cfg, bin_dir, values)
        if args.codex:
            install_codex(plan, cfg, bin_dir, values)
    if not (args.workspace or args.guard):
        ap.print_help()
        return
    for note in plan.notes:
        print("\n" + note)
    if not plan.apply:
        print("\nNothing changed. Add --apply to make these changes.")


if __name__ == "__main__":
    main()
