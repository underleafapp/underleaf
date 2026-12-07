import { LightningIcon, ShieldCheckIcon } from '@phosphor-icons/react';

import { InputGroupButton } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';
import { answerCommand, useCommandPermission, type CommandMode } from './command-permission';

const MODES: Record<CommandMode, { label: string; hint: string }> = {
  ask: { label: 'Ask first', hint: 'The assistant asks before it runs a command' },
  turbo: { label: 'Turbo', hint: 'The assistant runs commands without asking' },
};

/** Switches between asking before each command and letting the assistant run them. */
export function CommandModeToggle({ disabled }: { disabled?: boolean }) {
  const mode = useCommandPermission((state) => state.mode);
  const setMode = useCommandPermission((state) => state.setMode);
  const next: CommandMode = mode === 'ask' ? 'turbo' : 'ask';
  const Icon = mode === 'ask' ? ShieldCheckIcon : LightningIcon;
  return (
    <InputGroupButton
      size="xs"
      disabled={disabled}
      className={cn('gap-1 text-muted-foreground hover:text-foreground', mode === 'turbo' && 'text-brand hover:text-brand')}
      aria-label={`Commands: ${MODES[mode].label}. Switch to ${MODES[next].label}`}
      title={`${MODES[mode].hint}. Click for ${MODES[next].label}.`}
      onClick={() => setMode(next)}
    >
      <Icon className="size-3.5" weight={mode === 'turbo' ? 'fill' : 'regular'} />
      <span className="text-2xs">{MODES[mode].label}</span>
    </InputGroupButton>
  );
}

/** Commands the assistant wants to run in this document, waiting for the person. */
export function CommandApprovals({ session }: { session?: string }) {
  const requests = useCommandPermission((state) => state.requests).filter((request) => request.session === session);
  if (requests.length === 0) return null;
  return (
    <ul className="mb-1.5 flex flex-col gap-1.5" aria-label="Commands waiting for approval">
      {requests.map((request) => (
        <li key={request.id} role="alertdialog" aria-label="Run this command?" className="animate-fade-in rounded-lg border border-line bg-fill-hover p-2.5 text-xs">
          <p className="mb-1.5 text-muted-foreground">The assistant wants to run a command{request.cwd ? <> in <span className="font-mono">{folderName(request.cwd)}</span></> : null}:</p>
          <pre className="mb-2 max-h-32 overflow-auto rounded-md bg-background/70 p-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap break-all">{request.command}</pre>
          <div className="flex justify-end gap-1.5">
            <button type="button" className="rounded-full px-2.5 py-1 text-muted-foreground hover:bg-fill-pressed hover:text-foreground" onClick={() => answerCommand(request.id, false)}>Don't run</button>
            <button type="button" autoFocus className="rounded-full bg-brand px-2.5 py-1 text-brand-foreground hover:opacity-90" onClick={() => answerCommand(request.id, true)}>Run</button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
