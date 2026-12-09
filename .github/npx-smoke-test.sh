#!/bin/sh
# Install okite from the packed package with npx into a throwaway home, as a user would.
set -eu
tmp="$(mktemp -d)"
npm pack --silent --pack-destination "$tmp" > /dev/null
mkdir -p "$tmp/home/.claude" "$tmp/home/.codex" "$tmp/work"
cd "$tmp"
HOME="$tmp/home" npx --yes ./okite-*.tgz init --workspace "$tmp/work" --yes
test -f "$tmp/work/AGENTS.md"
test -f "$tmp/work/.agent-instructions/bin/check.mjs"
grep -q "pending-promotions.mjs" "$tmp/home/.claude/settings.json"
grep -q 'default_permissions = "okite"' "$tmp/home/.codex/config.toml"
echo '{"hook_event_name":"SessionStart"}' | HOME="$tmp/home" node "$tmp/work/.agent-instructions/bin/pending-promotions.mjs"
HOME="$tmp/home" npx --yes ./okite-*.tgz setup-guide | grep -q "instructions for the agent"
HOME="$tmp/home" npx --yes ./okite-*.tgz status --workspace "$tmp/work" | grep -q "okite status for"
echo "npx install: ok"
