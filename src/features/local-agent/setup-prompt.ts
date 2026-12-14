type Server = { command: string; args: string[] };

/** One argument for a shell line: quoted when it holds a space or a quote (a Windows user name, a folder like "My Documents"). */
function arg(value: string) {
  return /^[\w@%+=:,./\\-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
}

/**
 * One prompt to paste into any AI app that can run commands or edit files on this computer (Claude
 * in Cowork, Claude Code, Codex, Cursor and the like): it names this app's Underleaf MCP server and
 * lets the agent add it the way its own app does. Chat-only apps cannot change local settings.
 */
export function setupPrompt(server: Server) {
  const line = [server.command, ...server.args].map(arg).join(' ');
  return [
    'Connect yourself to Underleaf, my document editor, so you can read and edit my Underleaf documents.',
    `Underleaf is a local MCP server that talks over stdin and stdout. Add it to your own app's MCP settings, for every project, under the name "underleaf", with command ${JSON.stringify(server.command)} and arguments ${JSON.stringify(server.args)}. The whole line is: ${line}`,
    'Use the way your app normally adds MCP servers (its own command, or its MCP config file). Keep every other server and setting exactly as it is.',
    'Then tell me to restart you so the Underleaf tools load.',
  ].join('\n\n');
}
