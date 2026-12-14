#!/bin/sh
# Install only the Underleaf command line and its MCP server, without the app (macOS, Linux):
#
#   curl -fsSL https://underleaf.xyz/install-cli.sh | sh
#
# For people who use Underleaf from their own agent (Claude, Codex, Cursor, ChatGPT's desktop app):
# it runs install.sh with UNDERLEAF_NO_APP=1, which ends by printing the prompt that connects the agent.
set -eu
curl -fsSL "${UNDERLEAF_INSTALL_URL:-https://underleaf.xyz/install.sh}" | UNDERLEAF_NO_APP=1 sh
