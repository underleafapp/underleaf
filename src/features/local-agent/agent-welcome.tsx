import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  ListBulletsIcon,
  ListChecksIcon,
  PenNibIcon,
  ScissorsIcon,
  TableIcon,
  TextAaIcon,
  type Icon,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';

import { Chipi, type ChipiMood } from '@/features/chipi/chipi';
import { firstName, useChipiStore } from '@/features/chipi/chipi-store';
import { press } from '@/components/detent/lib/motion';
import { Button } from '@/components/ui/button';
import { useWelcomeStore } from '@/features/onboarding/welcome-store';
import { useSettingsStore } from '@/features/settings/settings-store';
import { cn } from '@/lib/utils';

const INTRO_KEY = 'underleaf:agent-intro-seen';

/** Whether the first-run note has been read (the person has sent a request). */
export function introSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === '1';
  } catch {
    return false;
  }
}

export function markIntroSeen(): void {
  try {
    window.localStorage.setItem(INTRO_KEY, '1');
  } catch {
    /* shown again next visit */
  }
}

export type Idea = { text: string; icon: Icon };

export const DOCUMENT_IDEAS: readonly Idea[] = [
  { text: 'Tighten the introduction', icon: ScissorsIcon },
  { text: 'Check references and citations', icon: ListChecksIcon },
  { text: 'Suggest a clearer title', icon: TextAaIcon },
  { text: 'Outline the next section', icon: ListBulletsIcon },
];

export const SELECTION_IDEAS: readonly Idea[] = [
  { text: 'Make this clearer and shorter', icon: ScissorsIcon },
  { text: 'Make this more formal', icon: PenNibIcon },
  { text: 'Turn this into a table', icon: TableIcon },
  { text: 'Check this for mistakes', icon: ListChecksIcon },
];

/**
 * The empty conversation: Chipi (the same character that hosts the welcome
 * flow and the tour, greeting the person by the name they gave there), a
 * question, and numbered prompt starters that fill the composer on click (or
 * 1–4 when focused here).
 */
export function AgentWelcome({
  hasSelection,
  mood = 'idle',
  onPick,
}: {
  hasSelection: boolean;
  mood?: ChipiMood;
  onPick: (prompt: string) => void;
}) {
  const [firstRun] = useState(() => !introSeen());
  const name = firstName(useChipiStore((state) => state.name));
  const metBefore = useWelcomeStore((state) => state.done);
  const rootRef = useRef<HTMLDivElement>(null);
  const ideas = hasSelection ? SELECTION_IDEAS : DOCUMENT_IDEAS;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || !rootRef.current?.contains(target)) return;
      if (target.isContentEditable || target.closest('[contenteditable]') || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < ideas.length) {
        event.preventDefault();
        onPick(ideas[index]!.text);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ideas, onPick]);

  return (
    <div ref={rootRef} className="flex min-h-full flex-col justify-center gap-5 px-4 py-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="relative grid place-items-center">
          <span aria-hidden="true" className="chipi-glow absolute size-36" />
          <Chipi size={52} mood={mood} entrance="pop" ground label={`Chipi, ${mood}`} />
        </div>
        <div className="flex animate-fade-in-up flex-col gap-1 opacity-0 [animation-delay:30ms]">
          <h3 className="font-title text-lg leading-snug text-foreground">
            {hasSelection ? 'What should change here?' : name ? `What should we work on, ${name}?` : 'What should we work on?'}
          </h3>
          <p className="mx-auto max-w-64 text-ui leading-relaxed text-muted-foreground">
            {firstRun
              ? `${metBefore ? 'It’s me again, Chipi. ' : 'I’m Chipi. '}Ask for a draft, a rewrite or a check. Edits show up on the page as they happen, and every one is kept in History.`
              : hasSelection
                ? 'Your selection is attached on the tray below.'
                : 'Ask about the whole document, or select a passage first.'}
          </p>
        </div>
      </div>

      <div
        key={hasSelection ? 'selection' : 'document'}
        className="flex flex-col overflow-hidden rounded-xl bg-background/85 shadow-2xs ring-1 ring-line"
      >
        {ideas.map(({ text, icon: IdeaIcon }, index) => (
          <motion.button
            key={text}
            type="button"
            whileTap={press}
            onClick={() => onPick(text)}
            style={{ animationDelay: `${60 + index * 30}ms` }}
            className={cn(
              'group/idea flex animate-fade-in-up items-center gap-2.5 px-3 py-2 text-left text-ui text-foreground/85 opacity-0 transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover active:bg-fill-pressed',
              index > 0 && 'border-t border-line',
            )}
          >
            <span className="dt-tnum w-3 shrink-0 text-center text-2xs text-ink-faint">{index + 1}</span>
            <IdeaIcon className="size-3.5 shrink-0 text-ink-faint transition-transform duration-200 group-hover/idea:-rotate-6 group-hover/idea:text-foreground/75" />
            <span className="min-w-0 flex-1 truncate">{text}</span>
            <ArrowRightIcon className="size-3.5 shrink-0 -translate-x-1 text-ink-faint opacity-0 transition-[opacity,transform] duration-150 group-hover/idea:translate-x-0 group-hover/idea:opacity-100 group-focus-visible/idea:translate-x-0 group-focus-visible/idea:opacity-100" />
          </motion.button>
        ))}
      </div>

      <p className="animate-fade-in text-center text-2xs text-ink-faint opacity-0 [animation-delay:200ms]">
        Enter to send
      </p>
    </div>
  );
}

const INSTALLS = [
  { name: 'Claude', command: 'npm install -g @anthropic-ai/claude-code' },
  { name: 'Codex', command: 'npm install -g @openai/codex' },
] as const;

/** Neither assistant was found on this computer: open Settings or copy a command. */
export function AgentSetup() {
  return (
    <div className="flex min-h-full flex-col justify-center gap-5 px-4 py-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="relative grid place-items-center">
          <span aria-hidden="true" className="chipi-glow absolute size-32" />
          <Chipi size={48} mood="sleepy" ground label="No assistant connected" />
        </div>
        <h3 className="font-title text-lg leading-snug text-foreground">Lend Chipi a brain</h3>
        <p className="mx-auto -mt-2 max-w-64 text-ui leading-relaxed text-muted-foreground">
          I think with Claude, Codex, Antigravity or OpenCode on this computer. Set one up in Settings, or install one from a terminal.
        </p>
        <Button
          variant="brand"
          size="sm"
          className="mt-1"
          onClick={() => useSettingsStore.getState().openSettings('agents')}
        >
          Set up an assistant
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        {INSTALLS.map((install) => (
          <InstallCommand key={install.name} {...install} />
        ))}
      </div>
    </div>
  );
}

function InstallCommand({ name, command }: { name: string; command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-2xs font-medium text-ink-faint">{name}</span>
      <div className="flex min-w-0 items-center gap-1 rounded-lg bg-background/80 py-1 pr-1 pl-2.5 ring-1 ring-line">
        <code className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground">{command}</code>
        <Button variant="ghost" size="icon-xs" aria-label={`Copy the ${name} install command`} title="Copy" onClick={copy}>
          {copied ? <CheckIcon className="dt-ok size-3" /> : <CopyIcon className="size-3" />}
        </Button>
      </div>
    </div>
  );
}
