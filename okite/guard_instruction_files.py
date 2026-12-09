#!/usr/bin/env python3
"""Claude Code PreToolUse hook for Bash: instruction files change only through the approval prompt.

Layer 1-3 files (see config.protected_paths) are edited with the Edit/Write tools, which ask
the person first (permissions.ask in Claude Code's settings). A Bash command that mentions one
of them is allowed only when it only reads. The memo (candidates.md), check results, memory and
work logs are not protected. This catches accidental writes; it is a string check, not a
security boundary.
"""
import json
import os
import re
import shlex
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

READ_ONLY = {
    "cat", "head", "tail", "less", "more", "ls", "tree", "grep", "egrep", "fgrep", "rg", "wc",
    "diff", "cmp", "file", "stat", "jq", "sort", "uniq", "cut", "tr", "nl", "column", "readlink",
    "realpath", "basename", "dirname", "echo", "printf", "test", "[", "true", "cd", "pwd",
    "shasum", "sha256sum", "md5", "md5sum", "xxd", "od", "strings", "du", "find", "git",
}
FIND_WRITES = {"-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"}
GIT_READ = {"log", "show", "status", "diff", "blame", "ls-files", "rev-parse", "grep", "cat-file",
            "shortlog", "describe"}
SEPARATORS = {"|", "||", "&&", ";", "&", ";;", "|&"}
REDIRECTS = {">", ">>", ">|", "&>", "&>>", "<>"}


def pattern(paths):
    home = str(Path.home())
    alts = []
    for p in paths:
        s = str(p)
        variants = {re.escape(s)}
        if s.startswith(home + "/"):
            tail = re.escape(s[len(home):])
            variants |= {r"~" + tail, r"\$HOME" + tail, r"\$\{HOME\}" + tail}
        alts += sorted(variants)
    return re.compile("|".join(alts)) if alts else None


def block(reason):
    sys.stderr.write(
        "Blocked by okite guard: " + reason + " Instruction files (layers 1-3) change only with "
        "the person's approval: use the Edit/Write tools, which show an approval prompt. Reading "
        "with cat/ls/grep/head (or the Read tool) is fine.\n")
    sys.exit(2)


def check_segment(words):
    while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
        words = words[1:]
    if not words:
        return
    name = os.path.basename(words[0])
    if name not in READ_ONLY:
        block(f"'{name}' is not on the read-only command list.")
    if name == "find" and FIND_WRITES.intersection(words):
        block("find with a writing or executing action.")
    if name == "git":
        rest = words[1:]
        while rest and rest[0].startswith("-"):
            rest = rest[2:] if rest[0] in ("-C", "-c") else rest[1:]
        if not rest or rest[0] not in GIT_READ:
            block("only read-only git subcommands are allowed.")


def check(cmd, protected):
    if not protected or not protected.search(cmd):
        return
    if any(s in cmd for s in ("`", "$(", "<(", ">(")):
        block("command substitution is not allowed here.")
    try:
        lex = shlex.shlex(cmd, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:
        block("the command could not be parsed.")
    words, i = [], 0
    while i < len(tokens):
        tok = tokens[i]
        if tok in SEPARATORS or tok in ("(", ")"):
            check_segment(words)
            words = []
        elif tok in REDIRECTS or (tok.endswith(">") and set(tok) <= set("0123456789&>|")):
            target = tokens[i + 1] if i + 1 < len(tokens) else ""
            if target not in ("/dev/null", "&1", "&2") and not re.match(r"^&\d$", target):
                block("output redirection to a file.")
            i += 1
        elif tok == ">&" and i + 1 < len(tokens):
            i += 1
        elif tok in ("<", "<<", "<<<"):
            i += 1
        else:
            words.append(tok)
        i += 1
    check_segment(words)


def main():
    import config
    cmd = (json.load(sys.stdin).get("tool_input") or {}).get("command", "") or ""
    check(cmd, pattern(config.protected_paths(config.load())))
    sys.exit(0)


if __name__ == "__main__":
    main()
