#!/bin/bash
# Double-clickable installer for the After Effects MCP server (macOS)
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Please install it from https://nodejs.org (LTS) and run this again."
  read -p "Press Enter to close..."
  exit 1
fi

node setup.js
echo ""
read -p "Press Enter to close..."
