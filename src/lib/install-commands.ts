/** How to install Underleaf on a computer, shown on the landing page and in the browser editor. */
export const INSTALL_COMMANDS = [
  { label: "macOS / Linux", command: "curl -fsSL https://underleaf.xyz/install.sh | sh" },
  { label: "Windows", command: 'powershell -c "irm https://underleaf.xyz/install.ps1 | iex"' },
] as const

/** Where the landing page explains installing. */
export const INSTALL_PAGE_HREF = "/#install"

/** A prompt to paste into Claude or Codex: it installs Underleaf and connects itself. */
export const AGENT_INSTALL_PROMPT =
  `Install Underleaf for me. On macOS or Linux run \`${INSTALL_COMMANDS[0].command}\`; on Windows run \`${INSTALL_COMMANDS[1].command}\`. ` +
  "It installs the Underleaf app and the underleaf command line. " +
  "Then run `underleaf mcp serve --help` to confirm it works, add `underleaf mcp serve` as an MCP server, and tell me to restart you so the Underleaf tools load."
