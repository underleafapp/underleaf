import { describe, expect, it } from 'vitest';

import { hasSetupPrompt, setupPrompt } from './setup-prompt';

const MAC = { command: '/Applications/Underleaf.app/Contents/MacOS/underleaf-mcp', args: ['--root', '/Users/a/Underleaf'] };
const WINDOWS = { command: 'C:\\Users\\Jo Ann\\AppData\\Local\\Underleaf\\underleaf-mcp.exe', args: ['--root', 'C:\\Users\\Jo Ann\\Documents\\Underleaf'] };

describe('setupPrompt', () => {
  it('gives each agent the command that adds this copy of Underleaf for every project', () => {
    expect(setupPrompt('claude', MAC)).toContain('`claude mcp add --scope user underleaf -- /Applications/Underleaf.app/Contents/MacOS/underleaf-mcp --root /Users/a/Underleaf`');
    expect(setupPrompt('codex', MAC)).toContain('`codex mcp add underleaf -- /Applications/Underleaf.app/Contents/MacOS/underleaf-mcp --root /Users/a/Underleaf`');
    const cursor = setupPrompt('cursor', MAC)!;
    expect(cursor).toContain('~/.cursor/mcp.json');
    expect(cursor).toContain(JSON.stringify({ command: MAC.command, args: MAC.args }));
    expect(cursor).toContain('keep every other server');
  });

  it('quotes paths with spaces and keeps Windows backslashes', () => {
    expect(setupPrompt('claude', WINDOWS)).toContain('-- "C:\\Users\\Jo Ann\\AppData\\Local\\Underleaf\\underleaf-mcp.exe" --root "C:\\Users\\Jo Ann\\Documents\\Underleaf"');
  });

  it('has none for the Claude desktop app, which cannot change its own settings', () => {
    expect(hasSetupPrompt('claude-desktop')).toBe(false);
    expect(setupPrompt('claude-desktop', MAC)).toBeUndefined();
  });
});
