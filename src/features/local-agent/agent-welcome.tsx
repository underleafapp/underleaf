import { useState } from 'react';
import { ArrowRightIcon, CheckIcon, CopyIcon, ListBulletsIcon, ListChecksIcon, PenNibIcon, PlugsIcon, ScissorsIcon, TableIcon, TextAaIcon, type Icon } from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const INTRO_KEY = 'underleaf:agent-intro-seen';

/** Whether the first-run note has been read (the person has sent a request). */
export function introSeen(): boolean {
  try { return window.localStorage.getItem(INTRO_KEY) === '1'; } catch { return false; }
}

export function markIntroSeen(): void {
  try { window.localStorage.setItem(INTRO_KEY, '1'); } catch { /* shown again next visit */ }
}

type Idea = { text: string; icon: Icon };

export const DOCUMENT_IDEAS: readonly Idea[] = [
  { text: 'Tighten the introduction', icon: ScissorsIcon },
  { text: 'Check references and citations', icon: ListChecksIcon },
  { text: 'Suggest a clearer title', icon: TextAaIcon },
  { text: 'Outline the next section', icon: ListBulletsIcon },
];

const SELECTION_IDEAS: readonly Idea[] = [
  { text: 'Make this clearer and shorter', icon: ScissorsIcon },
  { text: 'Make this more formal', icon: PenNibIcon },
  { text: 'Turn this into a table', icon: TableIcon },
  { text: 'Check this for mistakes', icon: ListChecksIcon },
];

/**
 * The empty conversation: a mark, a question, and a few ideas to start from.
 * The first time it also says what happens when you ask.
 */
export function AgentWelcome({ hasSelection, onPick }: { hasSelection: boolean; onPick: (prompt: string) => void }) {
  const [firstRun] = useState(() => !introSeen());
  const ideas = hasSelection ? SELECTION_IDEAS : DOCUMENT_IDEAS;
  return (
    <div className="flex min-h-full flex-col justify-center gap-5 px-4 py-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-10 animate-scale-in items-center justify-center rounded-xl bg-secondary text-foreground/80">
          {/* The nib writes a little stroke now and then, so the empty panel looks ready to work. */}
          <PenNibIcon className="size-5 origin-bottom-left animate-[nib-write_4.5s_ease-in-out_1.2s_infinite]" />
        </div>
        <div className="flex animate-fade-in-up flex-col gap-1 opacity-0 [animation-delay:60ms]">
          <h3 className="font-title text-lg leading-snug text-foreground">{hasSelection ? 'What should change here?' : 'What should we work on?'}</h3>
          <p className="mx-auto max-w-64 text-ui leading-relaxed text-muted-foreground">
            {firstRun
              ? 'Ask for a draft, a rewrite or a check. Edits show up on the page as they happen, and every one is kept in History.'
              : hasSelection ? 'Your selection goes along with the request.' : 'Ask about the whole document, or select a passage first.'}
          </p>
        </div>
      </div>
      <div key={hasSelection ? 'selection' : 'document'} className="flex flex-col overflow-hidden rounded-lg border border-line">
        {ideas.map(({ text, icon: IdeaIcon }, index) => (
          <button
            key={text}
            type="button"
            onClick={() => onPick(text)}
            style={{ animationDelay: `${120 + index * 55}ms` }}
            className={cn(
              'group/idea flex animate-fade-in-up items-center gap-2.5 px-3 py-2 text-left text-ui text-foreground/85 opacity-0 transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover active:bg-fill-pressed',
              index > 0 && 'border-t border-line',
            )}
          >
            <IdeaIcon className="size-4 shrink-0 text-ink-faint transition-transform duration-200 group-hover/idea:-rotate-6 group-hover/idea:text-foreground/70" />
            <span className="min-w-0 flex-1 truncate">{text}</span>
            <ArrowRightIcon className="size-3.5 shrink-0 -translate-x-1 text-ink-faint opacity-0 transition-[opacity,transform] duration-150 group-hover/idea:translate-x-0 group-hover/idea:opacity-100 group-focus-visible/idea:translate-x-0 group-focus-visible/idea:opacity-100" />
          </button>
        ))}
      </div>
      <p className="animate-fade-in text-center text-2xs text-ink-faint opacity-0 [animation-delay:400ms]">Enter to send · Shift+Enter for a new line</p>
    </div>
  );
}

const INSTALLS = [
  { name: 'Claude', command: 'npm install -g @anthropic-ai/claude-code' },
  { name: 'Codex', command: 'npm install -g @openai/codex' },
] as const;

/** Neither assistant was found on this computer: how to get one. */
export function AgentSetup() {
  return (
    <div className="flex min-h-full flex-col justify-center gap-5 px-4 py-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-10 items-center justify-center rounded-xl bg-secondary text-foreground/80">
          <PlugsIcon className="size-5" />
        </div>
        <h3 className="font-title text-lg leading-snug text-foreground">Bring your own assistant</h3>
        <p className="mx-auto -mt-2 max-w-64 text-ui leading-relaxed text-muted-foreground">
          Underleaf works with Claude or Codex, running on this computer with your own account. Install either one and sign in, then reopen this file.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {INSTALLS.map((install) => <InstallCommand key={install.name} {...install} />)}
      </div>
    </div>
  );
}

function InstallCommand({ name, command }: { name: string; command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }, () => undefined);
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-2xs font-medium text-ink-faint">{name}</span>
      <div className="flex min-w-0 items-center gap-1 rounded-md bg-secondary py-1 pr-1 pl-2.5">
        <code className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground">{command}</code>
        <Button variant="ghost" size="icon-xs" aria-label={`Copy the ${name} install command`} title="Copy" onClick={copy}>
          {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
        </Button>
      </div>
    </div>
  );
}
