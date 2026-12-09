"""Shared settings for the okite scripts.

The installer writes `okite.json` into the instructions folder and copies these scripts into
its `bin/` folder, so by default the settings are found next to the scripts. Set OKITE_CONFIG
to use another file (the tests do).
"""
import json
import os
from pathlib import Path

DEFAULTS = {
    "workspace": None,            # folder the agents start in; holds the shared AGENTS.md
    "instructions_dir": None,     # shared rules, cards, candidates, changelog, checks
    "log_dir": None,              # one work log file per day, written by every agent
    "entries": [],                # layer 1: tool-specific entry files (e.g. ~/.claude/CLAUDE.md)
    "shared": [],                 # layer 2: the shared entry AGENTS.md and common-work.md
    "extra_rules": [],            # layer 3 kept outside the cards (e.g. a repository's own AGENTS.md)
    "memory_dirs": [],            # each tool's own memory folder (checked for stale notes)
    "entry_max_lines": 200,
    "entry_max_bytes": 32 * 1024, # Codex reads at most 32 KiB of AGENTS.md by default
    "card_max_bytes": 15 * 1024,
    "stale_days": 60,
    "allowed_dates": ["YYYY-MM-DD"],
    "check_public_repos": True,
}


def config_path():
    env = os.environ.get("OKITE_CONFIG")
    if env:
        return Path(env)
    return Path(__file__).resolve().parent.parent / "okite.json"


def load():
    data = dict(DEFAULTS)
    data.update(json.loads(config_path().read_text(encoding="utf-8")))
    for key in ("workspace", "instructions_dir", "log_dir"):
        if data.get(key):
            data[key] = Path(os.path.expanduser(data[key]))
    for key in ("entries", "shared", "extra_rules", "memory_dirs"):
        data[key] = [Path(os.path.expanduser(p)) for p in data.get(key) or []]
    return data


def protected_paths(cfg):
    """Layer 1-3 files: they change only with the person's explicit approval."""
    ins = cfg["instructions_dir"]
    return cfg["entries"] + cfg["shared"] + cfg["extra_rules"] + [
        ins / "CHANGELOG.md", ins / "checks" / "README.md", ins / "projects"]
