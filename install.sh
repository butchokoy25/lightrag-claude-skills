#!/usr/bin/env bash
set -euo pipefail

# LightRAG Claude Skills — Installer
# Copies skills + helpers to ~/.claude/ and merges MCP config.
# Safe to run multiple times (idempotent).

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLAUDE_DIR="$HOME/.claude"
HELPERS_DIR="$CLAUDE_DIR/helpers"
SKILLS_DIR="$CLAUDE_DIR/skills"
MCP_FILE="$HOME/.mcp.json"

echo "=== LightRAG Claude Skills Installer ==="
echo ""

# 1. Check ~/.claude/ exists
if [ ! -d "$CLAUDE_DIR" ]; then
  echo "Error: $CLAUDE_DIR does not exist. Is Claude Code installed?"
  exit 1
fi

# 2. Copy helpers
echo "Installing helpers..."
mkdir -p "$HELPERS_DIR"
cp "$SCRIPT_DIR/helpers/rag-prime.mjs" "$HELPERS_DIR/"
cp "$SCRIPT_DIR/helpers/rag-sync.mjs" "$HELPERS_DIR/"
echo "  -> $HELPERS_DIR/rag-prime.mjs"
echo "  -> $HELPERS_DIR/rag-sync.mjs"

# 3. Copy skills
echo ""
echo "Installing skills..."
for skill_dir in "$SCRIPT_DIR/skills"/rag-*; do
  skill_name="$(basename "$skill_dir")"
  dest="$SKILLS_DIR/$skill_name"
  mkdir -p "$dest"
  cp "$skill_dir"/*.md "$dest/"
  echo "  -> $SKILLS_DIR/$skill_name/"
done

# 4. Handle MCP config
echo ""
if [ -f "$MCP_FILE" ]; then
  # Validate existing JSON before attempting merge
  if ! MCP_PATH="$MCP_FILE" node -e "JSON.parse(require('fs').readFileSync(process.env.MCP_PATH, 'utf-8'))" 2>/dev/null; then
    echo "Warning: $MCP_FILE contains invalid JSON."
    echo "  Backing up to ${MCP_FILE}.bak and creating fresh config."
    cp "$MCP_FILE" "${MCP_FILE}.bak"
    cp "$SCRIPT_DIR/.mcp.json.example" "$MCP_FILE"
    echo "  -> $MCP_FILE (fresh from template)"
  else
    echo "Merging LightRAG entries into existing $MCP_FILE..."
    echo "  Backing up to ${MCP_FILE}.bak"
    cp "$MCP_FILE" "${MCP_FILE}.bak"
    # Pass paths via env vars to avoid shell/JS injection from paths with quotes
    EXAMPLE_PATH="$SCRIPT_DIR/.mcp.json.example" MCP_PATH="$MCP_FILE" node -e "
      const fs = require('fs');
      const example = JSON.parse(fs.readFileSync(process.env.EXAMPLE_PATH, 'utf-8'));
      const existing = JSON.parse(fs.readFileSync(process.env.MCP_PATH, 'utf-8'));
      existing.mcpServers = existing.mcpServers || {};
      // Only add entries that don't already exist (preserve user config)
      const added = [];
      for (const [key, val] of Object.entries(example.mcpServers)) {
        if (!(key in existing.mcpServers)) {
          existing.mcpServers[key] = val;
          added.push(key);
        }
      }
      fs.writeFileSync(process.env.MCP_PATH, JSON.stringify(existing, null, 2) + '\n');
      if (added.length > 0) {
        console.log('  Added:', added.join(', '));
      } else {
        console.log('  LightRAG entries already present, preserved existing config.');
      }
    "
  fi
else
  echo "Creating $MCP_FILE from template..."
  cp "$SCRIPT_DIR/.mcp.json.example" "$MCP_FILE"
  echo "  -> $MCP_FILE"
fi

# 5. Summary
echo ""
echo "=== Installation Complete ==="
echo ""
echo "Installed:"
echo "  2 helpers  -> $HELPERS_DIR/"
echo "  7 skills   -> $SKILLS_DIR/rag-*/"
echo "  MCP config -> $MCP_FILE"
echo ""
echo "Next steps:"
echo "  1. Set LIGHTRAG_SERVER_URL in your shell profile:"
echo "     export LIGHTRAG_SERVER_URL=\"http://YOUR_LIGHTRAG_HOST:YOUR_PERSONAL_PORT\""
echo ""
echo "  2. Set LIGHTRAG_API_KEY if using project instances with auth:"
echo "     export LIGHTRAG_API_KEY=\"YOUR_API_KEY\""
echo ""
echo "  3. Edit $MCP_FILE and replace YOUR_LIGHTRAG_HOST, YOUR_PERSONAL_PORT,"
echo "     YOUR_PROJECT_PORT, and YOUR_API_KEY with your actual values."
echo ""
echo "  4. Restart Claude Code to pick up the new skills and MCP config."
