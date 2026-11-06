# Underleaf

The Underleaf CLI and MCP server: write, edit, check and render Underleaf documents from a terminal or from an AI agent (Claude Code, Codex, any MCP client). Local documents need no account.

```sh
npm install -g underleaf
underleaf setup      # register the MCP server and skill with Claude Code / Codex
underleaf open --target file:report.underleaf
underleaf guide      # the full manual, one topic at a time
```

Or without npm:

```sh
curl -fsSL https://underleaf.xyz/install.sh | sh                 # macOS, Linux
powershell -c "irm https://underleaf.xyz/install.ps1 | iex"      # Windows
```

`underleaf update` installs the latest version; `underleaf update --check` only reports it. Documentation: https://underleaf.xyz
