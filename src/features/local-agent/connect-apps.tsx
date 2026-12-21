import { CheckIcon, CopyIcon } from '@underleaf/document-export/product-icons';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { PanelSection } from '@/components/ui/inspector';
import { setupPrompt } from '@/lib/agent-setup-prompt';
import { copyText } from '@/lib/clipboard';
import { desktopApp } from '@/lib/desktop-app';

type Server = Parameters<typeof setupPrompt>[0];

function CopyValue({ label, value, prompt = false }: { label: string; value: string; prompt?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = window.setTimeout(() => setState('idle'), 1600);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copied = state === 'copied';
  const Icon = copied ? CheckIcon : CopyIcon;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 py-1">
        {!prompt && (
          <>
            <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
            <code className="min-w-0 flex-1 select-all break-all text-xs">{value}</code>
          </>
        )}
        <Button
          size={prompt ? 'sm' : 'icon-sm'}
          variant={prompt ? 'brand' : 'ghost'}
          className="shrink-0"
          aria-label={prompt ? undefined : (copied ? 'Copied ' : 'Copy ') + label}
          title={prompt ? undefined : 'Copy ' + label}
          onClick={async () => setState((await copyText(value)) ? 'copied' : 'failed')}
        >
          <Icon className="size-4" />
          {prompt && (copied ? 'Copied' : 'Copy prompt')}
        </Button>
      </div>
      {prompt && (
        <details className="text-xs" open={state === 'failed' || undefined}>
          <summary className="ui-focus w-fit rounded-md py-1 text-muted-foreground hover:text-foreground">
            View setup prompt
          </summary>
          <p
            data-testid="agent-setup-prompt"
            className="mt-1 max-h-40 select-text overflow-auto surface-inset p-3 leading-relaxed whitespace-pre-wrap wrap-anywhere"
          >
            {value}
          </p>
        </details>
      )}
      {state === 'failed' && (
        <p role="alert" className="mt-1 text-xs">
          Select the text and copy it manually.
        </p>
      )}
    </div>
  );
}

/** Underleaf supplies local connection details. The receiving app owns its configuration. */
export function ConnectApps({ workOnly = false }: { workOnly?: boolean }) {
  const mcp = desktopApp()?.mcp;
  const [server, setServer] = useState<Server>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    mcp?.server().then(
      (result) => {
        if (current) setServer(result);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [mcp, attempt]);

  if (!mcp) return null;
  return (
    <section
      aria-label="Use Underleaf in other apps"
      className="-mx-3 text-left text-ui"
    >
      {failed ? (
        <div className="mx-3 mt-3 flex items-center justify-between gap-2">
          <p role="alert">Couldn’t load the local MCP settings.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : !server ? (
        <p className="mx-3 mt-3 text-muted-foreground" role="status">Loading connection details…</p>
      ) : (
        <>
          {!workOnly && (
            <PanelSection title="Codex, Claude or Cursor">
              <p className="text-ui">Paste this prompt into a new agent chat, then restart the agent.</p>
              <p className="text-xs text-muted-foreground">
                The agent can read and edit your local library even when Underleaf is closed.
              </p>
              <CopyValue prompt label="prompt" value={setupPrompt(server)} />
            </PanelSection>
          )}
          <PanelSection title="ChatGPT Work">
            <p className="text-ui">
              In the desktop app, open Settings → MCP servers. If local servers are available,
              add <strong className="font-medium">underleaf</strong> using stdio. Enter each argument separately.
            </p>
            <div className="surface-inset my-1 divide-y divide-line px-2">
              <CopyValue label="Command" value={server.command} />
              {server.args.map((value, index) => (
                <CopyValue key={index} label={'Argument ' + (index + 1)} value={value} />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Start a new Work chat and ask “List my Underleaf documents.” This connection works on desktop only.
            </p>
          </PanelSection>
        </>
      )}
    </section>
  );
}
