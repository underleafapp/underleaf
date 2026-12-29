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
} from '@underleaf/document-export/product-icons';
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
  { text: 'Explain this passage', icon: ScissorsIcon },
  { text: 'Suggest a stronger argument', icon: PenNibIcon },
  { text: 'Turn this into a table', icon: TableIcon },
  { text: 'Check this against the rest of the document', icon: ListChecksIcon },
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
          <Chipi size={60} tone="brand" mood={mood} entrance="pop" ground label={`Chipi, ${mood}`} />
        </div>
        <div className="flex animate-fade-in-up flex-col gap-1 opacity-0 [animation-delay:30ms]">
          <h3 className="font-title text-lg leading-snug text-foreground">
            {hasSelection ? 'What would you like to ask?' : name ? `What should we work on, ${name}?` : 'What should we work on?'}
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
        className="flex flex-col overflow-hidden surface-group"
      >
        {ideas.map(({ text, icon: IdeaIcon }, index) => (
          <motion.button
            key={text}
            type="button"
            whileTap={press}
            onClick={() => onPick(text)}
            className={cn(
              'group/idea flex items-center gap-2.5 px-3 py-2 text-left text-ui text-foreground transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover active:bg-fill-pressed',
              index > 0 && 'border-t border-line',
            )}
          >
            <span className="dt-tnum w-3 shrink-0 text-center text-2xs text-muted-foreground">{index + 1}</span>
            <IdeaIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover/idea:-rotate-6 group-hover/idea:text-foreground/75" />
            <span className="min-w-0 flex-1 text-pretty">{text}</span>
            <ArrowRightIcon className="size-3.5 shrink-0 -translate-x-1 text-ink-faint opacity-0 transition-[opacity,transform] duration-150 group-hover/idea:translate-x-0 group-hover/idea:opacity-100 group-focus-visible/idea:translate-x-0 group-focus-visible/idea:opacity-100" />
          </motion.button>
        ))}
      </div>

      <p className="animate-fade-in text-center text-2xs text-muted-foreground opacity-0 [animation-delay:200ms]">
        Enter to send
      </p>
    </div>
  );
}

const INSTALLS = [
  { name: 'Claude', command: 'curl -fsSL https://claude.ai/install.sh | bash' },
  { name: 'Codex', command: 'npm install -g @openai/codex' },
  { name: 'Antigravity', command: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' },
  { name: 'OpenCode', command: 'curl -fsSL https://opencode.ai/v2/install | bash' },
] as const;

/** Neither assistant was found on this computer: open Settings or copy a command. */
export function AgentSetup() {
  return (
    <div className="flex min-h-full flex-col justify-center gap-5 px-4 py-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="relative grid place-items-center">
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
      <div className="flex min-w-0 items-center gap-1 surface-group py-1 pr-1 pl-2.5">
        <code className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground">{command}</code>
        <Button variant="ghost" size="icon-xs" aria-label={`Copy the ${name} install command`} title="Copy" onClick={copy}>
          {copied ? <CheckIcon className="dt-ok size-3" /> : <CopyIcon className="size-3" />}
        </Button>
      </div>
    </div>
  );
}
