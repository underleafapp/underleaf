/** How to install Underleaf on a computer, shown on the landing page and in the browser editor. */
export const INSTALL_COMMANDS = [
  { label: "macOS / Linux", command: "curl -fsSL https://underleaf.xyz/install.sh | sh" },
  { label: "Windows", command: 'powershell -c "irm https://underleaf.xyz/install.ps1 | iex"' },
  { label: "npm", command: "npm install -g underleaf && underleaf setup" },
] as const

/** Where the landing page explains installing. */
export const INSTALL_PAGE_HREF = "/#install"

/** A prompt to paste into Claude Code or Codex: it installs Underleaf and connects itself. */
export const AGENT_INSTALL_PROMPT =
  `Install Underleaf for me. On macOS or Linux run \`${INSTALL_COMMANDS[0].command}\`; on Windows run \`${INSTALL_COMMANDS[1].command}\`. ` +
  "It installs the underleaf CLI and connects you to it (MCP server and Underleaf skill). " +
  "Then ask me which tool set I want, and explain the choice: " +
  "\"All tools\" (the default, recommended) gives you every Underleaf tool over MCP. " +
  "\"Core only\" gives you just the document, apply, read, render and history tools, which halves the tool definitions loaded on every turn, though in Underleaf's benchmarks that saved almost nothing; " +
  "it leaves out import, templates, assets and render jobs over MCP, which you could still reach through the underleaf CLI. " +
  "If I pick core only, run `underleaf setup --tools core`. " +
  "Finally run `underleaf doctor --json` to confirm it works, and tell me to restart you so the Underleaf tools load."
