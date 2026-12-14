import type { McpClientId } from '@/lib/desktop-app';

type Server = { command: string; args: string[] };
/** The config files the app reads (from `mcp_status`), for apps configured through a file. */
type Files = readonly string[] | undefined;

/** One argument for a shell line: quoted when it holds a space or a quote (a Windows user name, a folder like "My Documents"). */
function arg(value: string) {
  return /^[\w@%+=:,./\\-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
}

function line(server: Server) {
  return [server.command, ...server.args].map(arg).join(' ');
}

/** How each app adds a server for every project, so the prompt names the right command or file. */
const HOW: Record<McpClientId, (server: Server, files: Files) => string> = {
  claude: (server) => `Run \`claude mcp add --scope user underleaf -- ${line(server)}\` (if an "underleaf" server already exists, remove it first with \`claude mcp remove underleaf --scope user\`).`,
  codex: (server) => `Run \`codex mcp add underleaf -- ${line(server)}\` (if an "underleaf" server already exists, remove it first with \`codex mcp remove underleaf\`).`,
  // The Claude desktop app runs commands and edits files in Cowork, so it can add itself too.
  'claude-desktop': (server, files) =>
    `Add it to the Claude desktop app's configuration file on this computer${files?.length ? ` (${files.map((f) => `\`${f}\``).join(files.length > 1 ? ' and ' : '')}${files.length > 1 ? ', both of them' : ''})` : ' (claude_desktop_config.json in Claude\'s folder under Application Support on macOS, %APPDATA% on Windows or ~/.config on Linux)'}, ` +
    `under "mcpServers" as "underleaf": ${JSON.stringify({ command: server.command, args: server.args })}. ` +
    'Create the file if it is missing, and keep every other server and setting in it exactly as it is. If you cannot reach that file from here, tell me and I will use Add in Underleaf\'s settings instead.',
  cursor: (server) =>
    `Add it to ~/.cursor/mcp.json under "mcpServers" as "underleaf": ${JSON.stringify({ command: server.command, args: server.args })}. ` +
    'Create the file if it is missing, and keep every other server and setting in it exactly as it is.',
};

/**
 * A prompt to paste into Claude (in Cowork), Claude Code, Codex or Cursor: the agent adds the
 * Underleaf MCP server that ships with this app to its own settings, for every project. Chat-only
 * apps such as ChatGPT cannot change local settings, so they have none.
 */
export function setupPrompt(client: McpClientId, server: Server, files?: Files) {
  const desktop = client === 'claude-desktop';
  return [
    'Connect yourself to Underleaf, my document editor, so you can read and edit my Underleaf documents.',
    `Underleaf is a local MCP server that talks over stdin and stdout. Its command is: ${line(server)}`,
    HOW[client](server, files),
    desktop ? 'Then tell me to quit and reopen Claude so the Underleaf tools load.' : 'Add it for every project (user scope), not only this folder.',
    desktop ? 'After that, the Underleaf tools (underleaf_read and the rest) appear in Claude.' : 'Then tell me to restart you so the Underleaf tools load. After the restart, call underleaf_read with {"action": "capabilities"} to check that it works.',
  ].join('\n\n');
}
