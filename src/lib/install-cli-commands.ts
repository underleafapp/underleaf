import { GENERAL_SETUP_STEPS } from "@/lib/agent-setup-prompt"

/** Installs only the `underleaf` command line and its MCP server, for people who use Underleaf from their own agent. */
export const CLI_INSTALL_COMMANDS = [
  { label: "macOS / Linux", command: "curl -fsSL https://underleaf.xyz/install-cli.sh | sh" },
  { label: "Windows", command: 'powershell -c "irm https://underleaf.xyz/install-cli.ps1 | iex"' },
] as const

/** A prompt to paste into your agent: it installs the command line (no app), then connects itself. */
export const AGENT_CLI_INSTALL_PROMPT =
  `Install the Underleaf command line for me, without the app. On macOS or Linux run \`${CLI_INSTALL_COMMANDS[0].command}\`; on Windows run \`${CLI_INSTALL_COMMANDS[1].command}\`. ` +
  GENERAL_SETUP_STEPS
