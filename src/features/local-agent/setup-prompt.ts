import type { McpClientId } from '@/lib/desktop-app';

type Server = { command: string; args: string[] };

/** One argument for a shell line: quoted when it holds a space or a quote (a Windows user name, a folder like "My Documents"). */
function arg(value: string) {
  return /^[\w@%+=:,./\\-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
}

function line(server: Server) {
  return [server.command, ...server.args].map(arg).join(' ');
}

/** How each agent adds a server for every project, so the prompt names the right command or file. */
const HOW: Partial<Record<McpClientId, (server: Server) => string>> = {
  claude: (server) => `Run \`claude mcp add --scope user underleaf -- ${line(server)}\` (if an "underleaf" server already exists, remove it first with \`claude mcp remove underleaf --scope user\`).`,
  codex: (server) => `Run \`codex mcp add underleaf -- ${line(server)}\` (if an "underleaf" server already exists, remove it first with \`codex mcp remove underleaf\`).`,
  cursor: (server) =>
    `Add it to ~/.cursor/mcp.json under "mcpServers" as "underleaf": ${JSON.stringify({ command: server.command, args: server.args })}. ` +
    'Create the file if it is missing, and keep every other server and setting in it exactly as it is.',
};

/** Whether this app can set Underleaf up itself from a pasted prompt (it runs commands or edits files). */
export function hasSetupPrompt(client: McpClientId) {
  return client in HOW;
}

/**
 * A prompt to paste into Claude Code, Codex or Cursor: the agent adds the Underleaf MCP server that
 * ships with this app to its own settings, for every project. Chat-only apps cannot change local
 * settings, so they have none (the Claude desktop app gets the Add button instead).
 */
export function setupPrompt(client: McpClientId, server: Server) {
  const how = HOW[client];
  if (!how) return undefined;
  return [
    'Connect yourself to Underleaf, my document editor, so you can read and edit my Underleaf documents.',
    `Underleaf is a local MCP server that talks over stdin and stdout. Its command is: ${line(server)}`,
    how(server),
    'Add it for every project (user scope), not only this folder.',
    'Then tell me to restart you so the Underleaf tools load. After the restart, call underleaf_read with {"action": "capabilities"} to check that it works.',
  ].join('\n\n');
}
