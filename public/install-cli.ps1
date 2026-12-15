# Install only the Underleaf command line and its MCP server, without the app (Windows):
#
#   powershell -c "irm https://underleaf.xyz/install-cli.ps1 | iex"
#
# For people who use Underleaf from their own agent (Claude, Codex, Cursor, ChatGPT's desktop app):
# it runs install.ps1 with UNDERLEAF_NO_APP=1, which ends by printing the prompt that connects the agent.
$env:UNDERLEAF_NO_APP = "1"
$url = if ($env:UNDERLEAF_INSTALL_URL) { $env:UNDERLEAF_INSTALL_URL } else { "https://underleaf.xyz/install.ps1" }
Invoke-RestMethod $url | Invoke-Expression
