import { CheckIcon, CopyIcon } from '@underleaf/document-export/product-icons';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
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
      <div className="flex items-center gap-2">
        {!prompt && (
          <>
            <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
            <code className="min-w-0 flex-1 select-all break-all text-xs">{value}</code>
          </>
        )}
        <Button
          size={prompt ? 'sm' : 'icon-sm'}
          variant={prompt ? 'default' : 'ghost'}
          className="shrink-0"
          aria-label={prompt ? undefined : (copied ? 'Copied ' : 'Copy ') + label}
          title={prompt ? undefined : 'Copy ' + label}
          onClick={async () => setState((await copyText(value)) ? 'copied' : 'failed')}
        >
          <Icon className="size-4" />
          {prompt && (copied ? 'Copied' : 'Copy prompt')}
        </Button>
        {prompt && <span className="text-xs text-muted-foreground">Paste into a new agent chat.</span>}
      </div>
      {prompt && (
        <details className="mt-2 text-xs" open={state === 'failed' || undefined}>
          <summary className="w-fit rounded-md py-1 text-muted-foreground hover:text-foreground">
            View setup prompt
          </summary>
          <p
            data-testid="agent-setup-prompt"
            className="mt-1 max-h-40 select-text overflow-auto rounded-md bg-fill-hover p-3 leading-relaxed whitespace-pre-wrap wrap-anywhere"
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
  const [mode, setMode] = useState<'prompt' | 'work'>(workOnly ? 'work' : 'prompt');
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
      className={'space-y-3 text-left text-ui ' + (workOnly ? '' : 'mt-4')}
    >
      {!workOnly && (
        <Segmented
          label="Connect an app"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'prompt', label: 'Codex, Claude or Cursor' },
            { value: 'work', label: 'ChatGPT Work' },
          ]}
        />
      )}
      {failed ? (
        <div className="flex items-center justify-between gap-2">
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
        <p role="status">Loading connection details…</p>
      ) : mode === 'work' ? (
        <>
          <p>
            In ChatGPT Work on desktop, open Settings → MCP servers. If local servers are available, add{' '}
            <strong>underleaf</strong> using stdio. Enter each argument separately.
          </p>
          <div className="divide-y rounded-lg border px-2.5 py-1">
            <CopyValue label="Command" value={server.command} />
            {server.args.map((value, index) => (
              <CopyValue key={index} label={'Argument ' + (index + 1)} value={value} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Start a new Work chat and ask “List my Underleaf documents.” This local connection works on desktop
            only.
          </p>
        </>
      ) : (
        <>
          <p>
            Connect an agent that can edit its own MCP settings. It can read and edit your local documents even
            when Underleaf is closed.
          </p>
          <CopyValue prompt label="prompt" value={setupPrompt(server)} />
        </>
      )}
    </section>
  );
}
