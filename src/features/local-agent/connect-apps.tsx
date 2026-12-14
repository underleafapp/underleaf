import { useCallback, useEffect, useState } from 'react';
import { CheckIcon, CircleNotchIcon } from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import { desktopApp, type McpClientId, type McpClientStatus } from '@/lib/desktop-app';
import { cn } from '@/lib/utils';

import { setupPrompt } from './setup-prompt';

type Client = { id: McpClientId; name: string; blurb: string; missing: string; restart?: string };

const CONNECT_CLIENTS: readonly Client[] = [
  { id: 'claude-desktop', name: 'Claude', blurb: 'Desktop app and Cowork', missing: 'Not on this computer. Install the Claude app, open it once, then add Underleaf.', restart: 'Quit and reopen Claude to use it.' },
  { id: 'claude', name: 'Claude Code', blurb: 'Terminal', missing: 'Not installed. Install Claude above first.' },
  { id: 'codex', name: 'Codex', blurb: 'Terminal and Codex app', missing: 'Not installed. Install Codex above first.' },
  { id: 'cursor', name: 'Cursor', blurb: 'Code editor', missing: 'Not on this computer.', restart: 'Reopen Cursor to use it.' },
];

type Row = { status?: McpClientStatus; busy?: boolean; error?: string; justAdded?: boolean; tried?: boolean };

/** Every client's state, refreshed when the window comes back to the front (the person may have installed one meanwhile). */
function useClients() {
  const mcp = desktopApp()?.mcp;
  const [rows, setRows] = useState<Partial<Record<McpClientId, Row>>>({});
  const patch = useCallback((id: McpClientId, next: Row) => setRows((all) => ({ ...all, [id]: { ...all[id], ...next } })), []);

  const refresh = useCallback(() => {
    if (!mcp) return;
    for (const { id } of CONNECT_CLIENTS) {
      mcp.status(id).then((status) => patch(id, { status }), (error: unknown) => patch(id, { error: message(error) }));
    }
  }, [mcp, patch]);

  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  const connect = (id: McpClientId, enable: boolean) => {
    if (!mcp) return;
    patch(id, { busy: true, error: undefined, tried: enable });
    mcp.connect(id, enable).then(
      (result) => {
        patch(id, { busy: false, justAdded: enable, status: { ...rows[id]?.status, ...result, available: true, configured: enable, current: enable ? true : undefined, warning: undefined } });
      },
      (error: unknown) => patch(id, { busy: false, error: message(error) }),
    );
  };
  return { available: Boolean(mcp), rows, connect };
}

function message(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : 'Something went wrong.';
}

/**
 * Settings > AI agents, under the assistants: adds Underleaf to the person's other AI apps in one
 * click, so Claude, Claude Code, Codex or Cursor can read and edit the documents in the Underleaf
 * folder, with Underleaf open or not. The app does the setup (`mcp_connect`); nothing to copy or edit.
 */
export function ConnectApps() {
  const { available, rows, connect } = useClients();
  if (!available) return null;
  const server = Object.values(rows).find((row) => row?.status?.server)?.status?.server;
  return (
    <section aria-labelledby="connect-apps-title" className="mt-5">
      <div className="mb-2 flex items-end gap-3 px-1">
        <div className="min-w-0 flex-1">
          <h2 id="connect-apps-title" className="text-ui font-medium">Use Underleaf in other apps</h2>
          <p className="text-2xs text-muted-foreground">They can read and edit the documents in your Underleaf folder, even while Underleaf is closed. For any other app, copy the setup prompt and paste it into its agent.</p>
        </div>
        {server ? <CopyPrompt prompt={setupPrompt(server)} /> : null}
      </div>
      <ul className="rounded-lg bg-background/60 px-3 ring-1 ring-line" aria-label="Other apps">
        {CONNECT_CLIENTS.map((client) => (
          <ClientRow key={client.id} client={client} row={rows[client.id] ?? {}} onConnect={(enable) => connect(client.id, enable)} />
        ))}
      </ul>
    </section>
  );
}

function clientLine(client: Client, row: Row): { text: string; action?: { label: string; enable: boolean } } {
  const { status, error } = row;
  if (error) return { text: error, action: { label: 'Try Again', enable: row.tried ?? !status?.configured } };
  if (!status) return { text: 'Looking…' };
  if (status.configured && status.warning) return { text: status.warning, action: { label: 'Fix', enable: true } };
  if (status.configured && status.current === false) return { text: 'Added for another copy of Underleaf.', action: { label: 'Update', enable: true } };
  if (status.configured) return { text: row.justAdded && client.restart ? `Added. ${client.restart}` : 'Added.', action: { label: 'Remove', enable: false } };
  if (status.available === false) return { text: client.missing };
  return { text: 'Not added.', action: { label: 'Add', enable: true } };
}

function actionLabel(label: string, enable: boolean, name: string) {
  if (label === 'Add') return `Add Underleaf to ${name}`;
  if (label === 'Remove') return `Remove Underleaf from ${name}`;
  return `${label}: Underleaf ${enable ? 'in' : 'from'} ${name}`;
}

function ClientRow({ client, row, onConnect }: { client: Client; row: Row; onConnect(enable: boolean): void }) {
  const line = clientLine(client, row);
  const added = row.status?.configured && !row.error && !row.status.warning && row.status.current !== false;
  return (
    <li aria-label={client.name} className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-ui font-medium leading-tight">{client.name} <span className="font-normal text-muted-foreground">· {client.blurb}</span></p>
        <p className={cn('mt-0.5 text-2xs leading-snug', row.error ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">
          {added ? <CheckIcon className="mr-1 inline size-3 align-[-1px] text-brand" weight="bold" /> : null}
          {line.text}
        </p>
      </div>
      {row.busy ? (
        <CircleNotchIcon className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label="Working" />
      ) : line.action ? (
        <Button size="sm" variant="outline" aria-label={actionLabel(line.action.label, line.action.enable, client.name)} onClick={() => onConnect(line.action!.enable)}>{line.action.label}</Button>
      ) : null}
    </li>
  );
}

/** Copies one prompt that any agent able to run commands or edit files (Cowork, Claude Code, Codex, Cursor…) can follow to add Underleaf itself. */
function CopyPrompt({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      size="sm"
      variant="outline"
      className="shrink-0"
      title="A prompt to paste into any AI app that can run commands: it adds Underleaf itself"
      aria-label="Copy setup prompt"
      onClick={() => { void navigator.clipboard.writeText(prompt).then(() => setCopied(true), () => undefined); }}
    >
      {copied ? 'Copied' : 'Copy Setup Prompt'}
    </Button>
  );
}
