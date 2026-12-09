#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash: instruction files change only through the approval prompt.
//
// Layer 1-3 files (see protectedPaths) are edited with the Edit/Write tools, which ask the person
// first (permissions.ask in Claude Code's settings). A Bash command that mentions one of them is
// allowed only when it only reads. The memo (candidates.md), check results, memory and work logs
// are not protected. This catches accidental writes; it is a string check, not a security boundary.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, protectedPaths } from "./config.mjs";

const READ_ONLY = new Set(["cat", "head", "tail", "less", "more", "ls", "tree", "grep", "egrep", "fgrep", "rg",
  "wc", "diff", "cmp", "file", "stat", "jq", "sort", "uniq", "cut", "tr", "nl", "column", "readlink", "realpath",
  "basename", "dirname", "echo", "printf", "test", "[", "true", "cd", "pwd", "shasum", "sha256sum", "md5", "md5sum",
  "xxd", "od", "strings", "du", "find", "git"]);
const FIND_WRITES = new Set(["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"]);
const GIT_READ = new Set(["log", "show", "status", "diff", "blame", "ls-files", "rev-parse", "grep", "cat-file", "shortlog", "describe"]);
const SEPARATORS = new Set(["|", "||", "&&", ";", "&", ";;", "|&"]);
const REDIRECTS = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);
const OPERATOR = "|&;<>()";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function pattern(paths) {
  const home = os.homedir();
  const alts = new Set();
  for (const p of paths) {
    alts.add(escape(p));
    if (p.startsWith(home + "/")) {
      const tail = escape(p.slice(home.length));
      alts.add("~" + tail).add("\\$HOME" + tail).add("\\$\\{HOME\\}" + tail);
    }
  }
  return alts.size ? new RegExp([...alts].join("|")) : null;
}

// Split a shell command into words and operator runs, honoring quotes and backslashes.
export function tokenize(cmd) {
  const tokens = [];
  let word = null, op = "";
  const flushOp = () => { if (op) tokens.push(op), (op = ""); };
  const flushWord = () => { if (word !== null) tokens.push(word), (word = null); };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (OPERATOR.includes(c)) {
      flushWord();
      if (op && (c === "(" || c === ")" || op.endsWith("(") || op.endsWith(")"))) flushOp();
      op += c;
      continue;
    }
    flushOp();
    if (/\s/.test(c)) { flushWord(); continue; }
    word = word ?? "";
    if (c === "'") {
      const end = cmd.indexOf("'", i + 1);
      if (end < 0) throw new Error("unbalanced quote");
      word += cmd.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let j = i + 1;
      for (; j < cmd.length && cmd[j] !== '"'; j++) {
        if (cmd[j] === "\\" && j + 1 < cmd.length) j++;
        word += cmd[j];
      }
      if (j >= cmd.length) throw new Error("unbalanced quote");
      i = j;
    } else if (c === "\\" && i + 1 < cmd.length) {
      word += cmd[++i];
    } else {
      word += c;
    }
  }
  flushOp();
  flushWord();
  return tokens;
}

class Blocked extends Error {}
const block = (reason) => { throw new Blocked(reason); };

function checkSegment(words) {
  while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words = words.slice(1);
  if (!words.length) return;
  const name = path.basename(words[0]);
  if (!READ_ONLY.has(name)) block(`'${name}' is not on the read-only command list.`);
  if (name === "find" && words.some((w) => FIND_WRITES.has(w))) block("find with a writing or executing action.");
  if (name === "git") {
    let rest = words.slice(1);
    while (rest.length && rest[0].startsWith("-")) rest = ["-C", "-c"].includes(rest[0]) ? rest.slice(2) : rest.slice(1);
    if (!rest.length || !GIT_READ.has(rest[0])) block("only read-only git subcommands are allowed.");
  }
}

// Returns null when allowed, or the reason it is blocked.
export function check(cmd, protectedRe) {
  if (!protectedRe || !protectedRe.test(cmd)) return null;
  try {
    if (["`", "$(", "<(", ">("].some((s) => cmd.includes(s))) block("command substitution is not allowed here.");
    let tokens;
    try { tokens = tokenize(cmd); } catch { block("the command could not be parsed."); }
    let words = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (SEPARATORS.has(tok) || tok === "(" || tok === ")") {
        checkSegment(words);
        words = [];
      } else if (tok === ">&") {
        i++; // 2>&1 style duplication
      } else if (REDIRECTS.has(tok) || (tok.endsWith(">") && /^[0-9&>|]+$/.test(tok))) {
        const target = tokens[i + 1] || "";
        if (!["/dev/null", "&1", "&2"].includes(target)) block("output redirection to a file.");
        i++;
      } else if (["<", "<<", "<<<"].includes(tok)) {
        i++; // input redirection reads only
      } else {
        words.push(tok);
      }
    }
    checkSegment(words);
    return null;
  } catch (err) {
    if (err instanceof Blocked) return err.message;
    throw err;
  }
}

function main() {
  const event = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  const cmd = (event.tool_input || {}).command || "";
  const reason = check(cmd, pattern(protectedPaths(load())));
  if (reason) {
    process.stderr.write(`Blocked by okite guard: ${reason} Instruction files (layers 1-3) change only with ` +
      "the person's approval: use the Edit/Write tools, which show an approval prompt. Reading with " +
      "cat/ls/grep/head (or the Read tool) is fine.\n");
    process.exit(2);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
