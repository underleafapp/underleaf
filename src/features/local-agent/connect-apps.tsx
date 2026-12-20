import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { desktopApp } from '@/lib/desktop-app';

import { setupPrompt } from '@/lib/agent-setup-prompt';

/**
 * Settings > AI agents, under the assistants: one prompt to paste into any agent that can run
 * commands or edit files (Claude with Cowork, Claude Code, Codex, Cursor…). It names this app's MCP
 * server and the agent adds it the way its own app does; Underleaf never edits another app's settings.
 */
export function ConnectApps({ workOnly = false }: { workOnly?: boolean }) {
  const [work, setWork] = useState(workOnly);
  const [server, setServer] = useState<{ command: string; args: string[] }>();
  const [error, setError] = useState('');
  const mcp = desktopApp()?.mcp;
  const [prompt, setPrompt] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    mcp?.server().then(
      (server) => {
        if (current) {
          setServer(server);
          setPrompt(setupPrompt(server));
        }
      },
      () => {
        if (current) setError('Could not load the local MCP command.');
      },
    );
    return () => {
      current = false;
    };
  }, [mcp]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!mcp) return null;
  return (
    <section aria-labelledby="connect-apps-title" className="mt-5">
      {!workOnly && (
        <>
          <h2 id="connect-apps-title" className="px-1 text-ui font-medium">
            Use Underleaf in other apps
          </h2>
          <div className="my-2 flex gap-1">
            {['Codex, Claude or Cursor', 'ChatGPT Work'].map((label, i) => (
              <Button
                key={label}
                size="sm"
                variant={work === Boolean(i) ? 'secondary' : 'ghost'}
                aria-pressed={work === Boolean(i)}
                onClick={() => {
                  setWork(Boolean(i));
                  setCopied(false);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {work ? (
        <div className="space-y-2 text-left text-ui">
          <p>
            In ChatGPT Work on desktop, open Settings → MCP servers. If local servers are available, add{' '}
            <strong>underleaf</strong> using stdio. Setting up Codex alone doesn’t confirm this connection.
          </p>
          {server &&
            [['Command', server.command], ...server.args.map((arg, i) => ['Argument ' + (i + 1), arg])].map(
              ([label, value]) => (
                <div className="flex items-center gap-2 rounded-md bg-fill-hover px-2 py-1" key={label}>
                  <span className="shrink-0 text-muted-foreground">{label}</span>
                  <code className="min-w-0 flex-1 select-text break-all text-xs">{value}</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={'Copy ' + label}
                    onClick={() =>
                      void navigator.clipboard.writeText(value!).then(
                        () => setError(''),
                        () => setError('Select and copy the value manually.'),
                      )
                    }
                  >
                    Copy
                  </Button>
                </div>
              ),
            )}
          <p className="text-xs text-muted-foreground">
            Start a new Work chat and ask “List my Underleaf documents.” The web connector requires a remote
            server.
          </p>
        </div>
      ) : (
        <>
          <p className="mb-2 px-1 text-2xs text-muted-foreground">
            Paste this into the agent you want to connect. It can then read and edit local documents even while
            Underleaf is closed.
          </p>
          <div className="flex items-start gap-3 rounded-lg bg-background/60 px-3 py-2.5 ring-1 ring-line">
            <p
              className="line-clamp-3 min-w-0 flex-1 select-text font-mono text-2xs leading-relaxed text-muted-foreground"
              data-testid="agent-setup-prompt"
            >
              {prompt ?? 'Loading…'}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={!prompt}
              onClick={() => {
                if (prompt)
                  void navigator.clipboard.writeText(prompt).then(
                    () => setCopied(true),
                    () => undefined,
                  );
              }}
            >
              {copied ? 'Copied' : 'Copy Prompt'}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
