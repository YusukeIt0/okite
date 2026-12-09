#!/usr/bin/env node
// Tell the agent about candidates that came up twice or more and were not proposed yet.
//
// Called from hooks: at session start, and right after the agent edits candidates.md
// (Claude Code: SessionStart and PostToolUse on Edit/Write). Reads the hook event (JSON)
// on stdin. If there is something to propose, prints one line that adds it to the agent's
// context (hookSpecificOutput.additionalContext); otherwise prints nothing.
// Read-only. Never blocks the agent: any error ends silently.
import fs from "node:fs";
import path from "node:path";
import { load } from "./config.mjs";
import { pending } from "./candidates.mjs";

function readEvent() {
  try {
    return process.stdin.isTTY ? {} : JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    return {};
  }
}

function main() {
  const event = readEvent();
  const name = event.hook_event_name || "SessionStart";
  const memo = path.join(load().instructions_dir, "candidates.md");
  if (name === "PostToolUse") {
    const edited = String((event.tool_input || {}).file_path || "");
    if (path.basename(edited) !== path.basename(memo)) return;
  }
  const items = pending(memo);
  if (!items.length) return;
  const names = items.map((c) => `"${c.title}" (${c.count} times)`).join(", ");
  const message =
    `candidates.md has candidates that came up twice or more and were not proposed yet: ${names}. ` +
    "At the next break in the work, propose promoting them to the person (rule 12 of the shared " +
    "principles): first consider whether a mechanism can enforce it, then show file and section, " +
    "kind of change, the current text and the new text. After proposing, set the candidate's " +
    'status to "proposed".';
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: name, additionalContext: message } }) + "\n");
}

try {
  main();
} catch {
  // never block the agent
}
