import { describe, expect, it } from 'vitest';

import { setupPrompt } from './agent-setup-prompt';

describe('setupPrompt', () => {
  it('names this copy of Underleaf and lets any agent add it its own way', () => {
    const prompt = setupPrompt({ command: '/Applications/Underleaf.app/Contents/MacOS/underleaf-mcp', args: ['--root', '/Users/a/Underleaf'] });
    expect(prompt).toContain('with command "/Applications/Underleaf.app/Contents/MacOS/underleaf-mcp" and arguments ["--root","/Users/a/Underleaf"]');
    expect(prompt).toContain('The whole line is: /Applications/Underleaf.app/Contents/MacOS/underleaf-mcp --root /Users/a/Underleaf');
    expect(prompt).toContain('Keep every other server and setting');
    expect(prompt).toContain('restart you');
  });

  it('quotes paths with spaces and keeps Windows backslashes', () => {
    const prompt = setupPrompt({ command: 'C:\\Users\\Jo Ann\\AppData\\Local\\Underleaf\\underleaf-mcp.exe', args: ['--root', 'C:\\Users\\Jo Ann\\Documents\\Underleaf'] });
    expect(prompt).toContain('line is: "C:\\Users\\Jo Ann\\AppData\\Local\\Underleaf\\underleaf-mcp.exe" --root "C:\\Users\\Jo Ann\\Documents\\Underleaf"');
  });
});

describe('the install scripts', () => {
  it('print the same setup prompt after installing', async () => {
    const { readFileSync } = await import('node:fs');
    const prompt = setupPrompt({ command: 'x', args: [] }).split('\n\n');
    for (const file of ['public/install.sh', 'public/install.ps1']) {
      const script = readFileSync(file, 'utf8').replace(/\\"|`"/g, '"');
      for (const sentence of [prompt[0], prompt[2], prompt[3]]) expect(script, file).toContain(sentence);
    }
  });
});
