import { LightningIcon, ShieldCheckIcon } from '@underleaf/document-export/product-icons';
import { useEffect, useState } from 'react';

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
      <Icon className="size-3.5" strokeWidth={mode === 'turbo' ? 2.4 : 1.75} />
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
      {requests.map((request) => <CommandRequest key={request.id} id={request.id} command={request.command} cwd={request.cwd} />)}
    </ul>
  );
}

/** How long Run stays disabled after a card appears, so a click or key meant for something else can't press it. */
const ARM_MS = 800;

function CommandRequest({ id, command, cwd }: { id: string; command: string; cwd?: string }) {
  // The card never takes focus: a person typing in the document must not answer it with a space or Enter.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), ARM_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const shown = visibleCommand(command);
  return (
    <li role="group" aria-label="Run this command?" className="animate-fade-in rounded-lg border border-line bg-fill-hover p-2.5 text-xs">
      <p className="mb-1.5 text-muted-foreground">The assistant wants to run a command{cwd ? <> in <span className="font-mono break-all" title={visibleText(cwd)}>{visibleText(cwd)}</span></> : null}:</p>
      <pre className="mb-1 max-h-64 overflow-auto rounded-md bg-background/70 p-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap break-all">{shown.text}</pre>
      {shown.notes.length > 0 ? <p className="mb-1.5 text-2xs text-destructive">{shown.notes.join(' ')}</p> : null}
      <div className="mt-1.5 flex justify-end gap-1.5">
        <button type="button" className="rounded-md px-2.5 py-1 text-muted-foreground hover:bg-fill-pressed hover:text-foreground" onClick={() => answerCommand(id, false)}>Don't run</button>
        <button type="button" disabled={!armed} className="rounded-md bg-brand px-2.5 py-1 text-brand-foreground hover:opacity-90 disabled:opacity-50" onClick={() => answerCommand(id, true)}>Run</button>
      </div>
    </li>
  );
}

/** Characters that draw nothing, or reorder the text around them, shown as their code so they can't hide anything. */
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF\uFFF9-\uFFFB]/g;

export function visibleText(text: string): string {
  return text.replace(HIDDEN, (c) => `\\u{${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}}`);
}

/**
 * The command as it will run, made so that nothing in it can hide: invisible characters are shown as codes,
 * and long runs of spaces or blank lines, which could push the rest out of sight, are shown as a count.
 */
const LONG_COMMAND_CHARS = 400;
const LONG_COMMAND_TAIL = 120;

export function visibleCommand(command: string): { text: string; notes: string[] } {
  const notes: string[] = [];
  let text = visibleText(command);
  if (text !== command) notes.push('This command holds invisible characters, shown as codes.');
  const before = text;
  text = text.replace(/ {8,}/g, (run) => ` ⟨${run.length} spaces⟩ `).replace(/\n(?:[ \t]*\n){2,}/g, (run) => `\n⟨${run.split('\n').length - 2} blank lines⟩\n`);
  if (text !== before) notes.push('Long runs of spaces or blank lines are shown as counts.');
  const lines = command.split('\n').length;
  if (lines > 12) notes.push(`It is ${lines} lines long: read all of it before you run it.`);
  // One long line wraps out of sight as surely as many lines do: say how long it is, and what it ends with.
  if (command.length > LONG_COMMAND_CHARS) {
    notes.push(`It is ${command.length.toLocaleString('en-US')} characters long: read all of it before you run it.`);
    notes.push(`It ends with: …${visibleText(command.slice(-LONG_COMMAND_TAIL)).replace(/\s+/g, ' ')}`);
  }
  if (/\|\s*(?:sudo\s+)?(?:sh|bash|zsh|fish|dash|ksh|pwsh|powershell|iex|python3?|node|perl|ruby)\b/i.test(command)) notes.push('It pipes text into a program that runs it.');
  return { text, notes };
}
