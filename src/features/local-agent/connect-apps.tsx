import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { desktopApp } from '@/lib/desktop-app';

import { setupPrompt } from '@/lib/agent-setup-prompt';

/**
 * Settings > AI agents, under the assistants: one prompt to paste into any agent that can run
 * commands or edit files (Claude with Cowork, Claude Code, Codex, Cursor…). It names this app's MCP
 * server and the agent adds it the way its own app does; Underleaf never edits another app's settings.
 */
export function ConnectApps() {
  const mcp = desktopApp()?.mcp;
  const [prompt, setPrompt] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    mcp?.server().then((server) => { if (current) setPrompt(setupPrompt(server)); }, () => undefined);
    return () => { current = false; };
  }, [mcp]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!mcp) return null;
  return (
    <section aria-labelledby="connect-apps-title" className="mt-5">
      <h2 id="connect-apps-title" className="px-1 text-ui font-medium">Use Underleaf in other apps</h2>
      <p className="mb-2 px-1 text-2xs text-muted-foreground">Paste this into your favorite agent, such as Claude, Codex or Cursor. It connects itself and can then read and edit your Underleaf documents, even while Underleaf is closed.</p>
      <div className="flex items-start gap-3 rounded-lg bg-background/60 px-3 py-2.5 ring-1 ring-line">
        <p className="line-clamp-3 min-w-0 flex-1 select-text font-mono text-2xs leading-relaxed text-muted-foreground" data-testid="agent-setup-prompt">{prompt ?? 'Loading…'}</p>
        <Button
          size="sm"
          variant="outline"
          className="shrink-0"
          disabled={!prompt}
          onClick={() => { if (prompt) void navigator.clipboard.writeText(prompt).then(() => setCopied(true), () => undefined); }}
        >
          {copied ? 'Copied' : 'Copy Prompt'}
        </Button>
      </div>
    </section>
  );
}
