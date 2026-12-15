/**
 * The prompt people paste into their own agent (Claude with Cowork, Claude Code, Codex, Cursor…) so it
 * connects itself to Underleaf's MCP server. Agents know how their own app adds MCP servers, so the
 * prompt only says what to run and leaves the how to them; Underleaf never edits another app's settings.
 * One wording everywhere: Settings (with this computer's exact paths), the landing page's agent prompt
 * and the install scripts' last lines.
 */

type Server = { command: string; args: string[] };

const CONNECT = 'Connect yourself to Underleaf, my document editor, so you can read, edit and print my Underleaf documents as PDFs.';
const HOW =
  `Add it to your own app's MCP settings, for every project, under the name "underleaf", the way your app normally adds MCP servers (its own command, or its MCP config file). Keep every other server and setting exactly as it is.`;
const RESTART = 'Then tell me to restart you so the Underleaf tools load.';

/** One argument for a shell line: quoted when it holds a space or a quote (a Windows user name, a folder like "My Documents"). */
function arg(value: string) {
  return /^[\w@%+=:,./\\-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
}

/** The prompt for this computer: the app's own `underleaf-mcp` and its documents folder. */
export function setupPrompt(server: Server) {
  const line = [server.command, ...server.args].map(arg).join(' ');
  return [
    CONNECT,
    `Underleaf is a local MCP server that talks over stdin and stdout, with command ${JSON.stringify(server.command)} and arguments ${JSON.stringify(server.args)}. The whole line is: ${line}`,
    HOW,
    RESTART,
  ].join('\n\n');
}

/** The same steps for any computer, where the paths are not known yet (the landing page). */
export const GENERAL_SETUP_STEPS = [
  CONNECT,
  'Underleaf is a local MCP server that talks over stdin and stdout: the underleaf command line with the arguments `mcp serve --root <documents>`. ' +
    'Use full paths: the command is ~/.underleaf/bin/underleaf (%USERPROFILE%\\.underleaf\\bin\\underleaf.exe on Windows), and <documents> is the Underleaf documents folder ' +
    '(~/Library/Application Support/Underleaf/Documents on macOS, ~/.local/share/Underleaf/Documents on Linux, %APPDATA%\\Underleaf\\Documents on Windows).',
  HOW,
  RESTART,
].join(' ');
