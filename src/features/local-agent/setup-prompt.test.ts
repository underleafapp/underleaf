import { describe, expect, it } from 'vitest';

import { setupPrompt } from './setup-prompt';

const MAC = { command: '/Applications/Underleaf.app/Contents/MacOS/underleaf-mcp', args: ['--root', '/Users/a/Underleaf'] };
const WINDOWS = { command: 'C:\\Users\\Jo Ann\\AppData\\Local\\Underleaf\\underleaf-mcp.exe', args: ['--root', 'C:\\Users\\Jo Ann\\Documents\\Underleaf'] };

describe('setupPrompt', () => {
  it('gives each agent the command that adds this copy of Underleaf for every project', () => {
    expect(setupPrompt('claude', MAC)).toContain('`claude mcp add --scope user underleaf -- /Applications/Underleaf.app/Contents/MacOS/underleaf-mcp --root /Users/a/Underleaf`');
    expect(setupPrompt('codex', MAC)).toContain('`codex mcp add underleaf -- /Applications/Underleaf.app/Contents/MacOS/underleaf-mcp --root /Users/a/Underleaf`');
    const cursor = setupPrompt('cursor', MAC);
    expect(cursor).toContain('~/.cursor/mcp.json');
    expect(cursor).toContain(JSON.stringify({ command: MAC.command, args: MAC.args }));
    expect(cursor).toContain('keep every other server');
  });

  it('quotes paths with spaces and keeps Windows backslashes', () => {
    expect(setupPrompt('claude', WINDOWS)).toContain('-- "C:\\Users\\Jo Ann\\AppData\\Local\\Underleaf\\underleaf-mcp.exe" --root "C:\\Users\\Jo Ann\\Documents\\Underleaf"');
  });

  it('has the Claude desktop app (Cowork) edit its own config file and keep the rest', () => {
    const file = '/Users/a/Library/Application Support/Claude/claude_desktop_config.json';
    const prompt = setupPrompt('claude-desktop', MAC, [file]);
    expect(prompt).toContain(`\`${file}\``);
    expect(prompt).toContain(JSON.stringify({ command: MAC.command, args: MAC.args }));
    expect(prompt).toContain('keep every other server');
    expect(prompt).toContain('quit and reopen Claude');
  });
});
