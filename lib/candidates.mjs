// Read candidates.md: the shared memo of the person's corrections and preferences.
//
// Each candidate is a `### title` block under `## Candidates` with these fields:
//   - Status: candidate | proposed (...) | promoted (...)
//   - Count: <how many times it came up>
//   - First: YYYY-MM-DD (which agent, which project)
//   - Last: YYYY-MM-DD
//   - Person's words: "..."
import fs from "node:fs";

export function parse(file) {
  const text = fs.readFileSync(file, "utf8");
  const body = text.split("\n## Candidates").pop().split("\n## Conflicts")[0];
  const items = [];
  for (const block of body.split(/\n(?=### )/)) {
    if (!block.startsWith("### ")) continue;
    const status = block.match(/^- Status:\s*(.+)$/m);
    const count = block.match(/^- Count:\s*(\d+)/m);
    const last = block.match(/^- Last:\s*(\d{4}-\d{2}-\d{2})/m);
    items.push({
      title: block.split("\n")[0].slice(4).trim(),
      status: status ? status[1].trim().toLowerCase() : "",
      count: count ? Number(count[1]) : 0,
      last: last ? last[1] : null,
    });
  }
  return items;
}

// Candidates that came up twice or more and have not been proposed yet.
export function pending(file) {
  return parse(file).filter((c) => c.status.startsWith("candidate") && !c.status.includes("propos") && c.count >= 2);
}
