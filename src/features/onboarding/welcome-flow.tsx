import { useCallback, useEffect, useRef, useState } from 'react';
import { radioArrowKeys } from "@/lib/radio-keys"
import { ArrowLeftIcon, ArrowRightIcon } from '@phosphor-icons/react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';

import { Chipi, type ChipiMood } from '@/features/chipi/chipi';
import { firstName, useChipiStore } from '@/features/chipi/chipi-store';
import { ConnectApps } from '@/features/local-agent/connect-apps';
import { AgentSetupList } from '@/features/local-agent/agent-setup';
import { useThemeStore } from '@/lib/theme-store';

import { Button } from '@/components/ui/button';
import { setSidebarSide, useSidebarSide } from '@/features/page-settings/sidebar-side';

import { Choice, ChoicePreview, EditorPreview, SidebarPreview, SpeechBubble, WelcomeBackdrop } from './welcome-scene';


type Step = 'hello' | 'name' | 'theme' | 'sidebar' | 'agents' | 'ready';
type Theme = 'light' | 'dark' | 'system';

const ease = [0.23, 1, 0.32, 1] as const;

function copyFor(step: Step, name: string): { title: string; line: string } {
  switch (step) {
    case 'hello':
      return { title: 'Hi, I’m Chipi.', line: 'I’ll be writing alongside you in Underleaf. Let’s make this place yours first. It takes about a minute.' };
    case 'name':
      return name
        ? { title: `Nice to meet you, ${name}.`, line: 'I’ll keep that on this computer, and only use it to say hello.' }
        : { title: 'What should I call you?', line: 'A first name is plenty. You can skip this too.' };
    case 'theme':
      return { title: 'How should it look?', line: 'Light, dark, or whatever your computer is set to. Pick one and watch the room change.' };
    case 'sidebar':
      return { title: 'Which side for the panel?', line: 'Agent, Insert and Document settings open in a sidebar. The outline of your document takes the other side. You can change this in Settings.' };
    case 'agents':
      return { title: 'Now lend me a brain.', line: 'I think with the AI you already use on this computer. Connect any you like, and switch off the ones you don’t.' };
    case 'ready':
      return {
        title: name ? `You’re all set, ${name}.` : 'You’re all set.',
        line: 'I live in the Agent panel of every document. Ask me for a draft, a rewrite or a check. Want me to show you around first?',
      };
  }
}

/**
 * First-run welcome in the launcher window, hosted by Chipi, the same
 * character that waits in the editor's Agent panel. Chipi drops in, asks the
 * person's name, then the look (theme) and the AI
 * agents. Each choice applies live and persists (`theme-store`,
 * `window-look`, `chipi-store`). On the last step Chipi hops into a drawing of
 * the editor, to the spot where the person will meet it again.
 */
export function WelcomeFlow({ onDone }: { onDone: (next: 'blank' | 'tour' | 'home') => void }) {
  const still = useReducedMotion();
  const steps: Step[] = ['hello', 'name', 'theme', 'sidebar', 'agents', 'ready'];
  const [index, setIndex] = useState(0);
  const step = steps[index] ?? 'hello';
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const storedName = useChipiStore((s) => s.name);
  const sidebarSide = useSidebarSide();
  const [nameDraft, setNameDraft] = useState(storedName);
  const name = firstName(nameDraft);
  const [hovered, setHovered] = useState<string | null>(null);
  const [mood, setMood] = useState<ChipiMood>('idle');
  // On the last step Chipi hops from the stage into the editor drawing, once the drawing is there.
  const [docked, setDocked] = useState(false);
  const moodTimer = useRef(0);

  useEffect(() => {
    document.documentElement.classList.add('launcher-window');
    return () => document.documentElement.classList.remove('launcher-window');
  }, []);

  /** A reaction that settles back to idle. */
  const react = useCallback((next: ChipiMood, ms = 1100) => {
    window.clearTimeout(moodTimer.current);
    setMood(next);
    moodTimer.current = window.setTimeout(() => setMood('idle'), ms);
  }, []);
  useEffect(() => () => window.clearTimeout(moodTimer.current), []);

  // Hello: land, then wave.
  useEffect(() => {
    if (step !== 'hello' || still) return;
    const timer = window.setTimeout(() => react('wave', 900), 750);
    return () => window.clearTimeout(timer);
  }, [step, still, react]);

  const last = index === steps.length - 1;
  const advance = useCallback(() => {
    if (step === 'name') useChipiStore.getState().setName(nameDraft);
    setHovered(null);
    setIndex((i) => Math.min(i + 1, steps.length - 1));
    if (index + 1 === steps.length - 1) react('happy', 1400);
  }, [index, nameDraft, react, step, steps.length]);
  const back = () => { setHovered(null); setDocked(false); setIndex((i) => Math.max(0, i - 1)); };

  // Enter moves on (Escape is left to the system); Enter on a button presses that button instead.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || last || event.isComposing) return;
      const target = event.target as HTMLElement | null;
      if (target && target.tagName === 'BUTTON') return;
      event.preventDefault();
      advance();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance, last]);

  // A step's controls replace the last one's: if focus went with them, it goes to this step's choice, or its field, or
  // the button that moves on, never to the page's body.
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const main = mainRef.current;
      const target = main?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], [data-name-field], footer button:last-of-type, main button');
      target?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [index]);

  const typing = step === 'name' && nameDraft.length > 0 && mood === 'idle';
  const chipiMood: ChipiMood = typing ? 'listening' : hovered && mood === 'idle' ? 'curious' : mood;
  const lookAt = hovered ? `[data-choice="${hovered}"]` : step === 'name' ? '[data-name-field]' : null;
  const copy = copyFor(step, name);
  const choose = (pick: () => void) => { pick(); react('happy'); };

  return (
    <main ref={mainRef} className="relative flex h-screen cursor-default select-none flex-col overflow-hidden text-foreground">
      <WelcomeBackdrop />
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 z-10 h-12" />
      <LayoutGroup>
        <div className="relative grid min-h-0 flex-1 grid-cols-[300px_1fr] items-center pr-14 pt-10">
          {/* The stage. On the last step Chipi has hopped into the editor drawing. */}
          <div className="flex h-full items-center justify-center pb-4">
            {!docked ? (
              <motion.div layoutId="chipi" transition={{ type: 'spring', stiffness: 170, damping: 20 }}>
                <Chipi size={104} mood={chipiMood} lookAt={lookAt} entrance="drop" ground label={`Chipi, ${chipiMood}`} />
              </motion.div>
            ) : null}
          </div>
          <div className="flex min-h-0 flex-col justify-center py-4">
            <AnimatePresence mode="wait" initial={false} onExitComplete={() => setDocked(step === 'ready')}>
              <motion.div
                key={step}
                initial={still ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={still ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18, ease }}
                className="flex flex-col gap-5"
              >
                <SpeechBubble title={copy.title} line={copy.line} tail={step !== 'ready'}>
                  {step === 'name' ? (
                    <input
                      data-name-field=""
                      autoFocus
                      value={nameDraft}
                      onChange={(event) => setNameDraft(event.target.value)}
                      maxLength={40}
                      placeholder="Your name"
                      aria-label="Your name"
                      spellCheck={false}
                      autoComplete="given-name"
                      className="mt-3.5 w-full rounded-lg bg-fill-hover px-3 py-2 text-base text-foreground caret-brand outline-none ring-1 ring-line transition-shadow placeholder:text-ink-faint focus:ring-2 focus:ring-brand/60"
                    />
                  ) : null}
                </SpeechBubble>
                {step === 'theme' ? (
                  <div role="radiogroup" aria-label="Theme" className="flex gap-3" onKeyDown={radioArrowKeys}>
                    <Choice id="light" selected={theme === 'light'} label="Light" hint="Bright and paper-like" onHover={setHovered} onSelect={() => choose(() => setTheme('light'))}><ChoicePreview theme="light" /></Choice>
                    <Choice id="dark" selected={theme === 'dark'} label="Dark" hint="Easy on the eyes" onHover={setHovered} onSelect={() => choose(() => setTheme('dark'))}><ChoicePreview theme="dark" /></Choice>
                    <Choice id="system" selected={theme === 'system'} label="Automatic" hint="Follows your system" onHover={setHovered} onSelect={() => choose(() => setTheme('system'))}><ChoicePreview theme="system" /></Choice>
                  </div>
                ) : null}
                {step === 'sidebar' ? (
                  <div role="radiogroup" aria-label="Sidebar side" className="flex gap-3" onKeyDown={radioArrowKeys}>
                    <Choice id="sidebar-left" selected={sidebarSide === 'left'} label="Left" hint="Panel on the left, outline on the right" onHover={setHovered} onSelect={() => choose(() => setSidebarSide('left'))}><SidebarPreview side="left" /></Choice>
                    <Choice id="sidebar-right" selected={sidebarSide === 'right'} label="Right" hint="Panel on the right, outline on the left" onHover={setHovered} onSelect={() => choose(() => setSidebarSide('right'))}><SidebarPreview side="right" /></Choice>
                  </div>
                ) : null}
                {step === 'agents' ? <AgentsStep onReady={() => react('happy', 1400)} /> : null}
                {step === 'ready' ? (
                  <>
                    <EditorPreview
                      name={name}
                      slot={docked ? (
                        <motion.div layoutId="chipi" transition={{ type: 'spring', stiffness: 170, damping: 20 }}>
                          <Chipi size={34} mood={mood === 'happy' ? 'happy' : 'idle'} label="Chipi in the Agent panel" />
                        </motion.div>
                      ) : <div className="size-[34px]" />}
                    />
                    <div className="flex gap-2">
                      <PillButton primary onClick={() => onDone('tour')}>Show me around</PillButton>
                      <PillButton onClick={() => onDone('blank')}>Start a blank document</PillButton>
                    </div>
                  </>
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </LayoutGroup>
      <footer className="relative flex items-center justify-between px-8 pb-6">
        <div className="flex w-32 items-center gap-3">
          {index > 0 ? (
            <button type="button" onClick={back} aria-label="Back" className="grid size-7 cursor-default place-items-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground">
              <ArrowLeftIcon className="size-4" />
            </button>
          ) : null}
          {last ? null : <button type="button" onClick={() => onDone('home')} className="cursor-default text-xs text-muted-foreground transition-colors hover:text-foreground">Skip setup</button>}
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">Step {index + 1} of {steps.length}</p>
        <div className="flex w-32 justify-end">
          {last ? null : (
            <PillButton primary onClick={advance}>
              {index === 0 ? 'Let’s go' : step === 'name' && !name ? 'Skip' : 'Continue'}
              <ArrowRightIcon className="size-3.5" />
            </PillButton>
          )}
        </div>
      </footer>
    </main>
  );
}

function AgentsStep({ onReady }: { onReady: () => void }) {
  const was = useRef<boolean | null>(null);
  const onReadyChange = useCallback((ready: boolean) => {
    // Cheer when an agent becomes ready here, not for one that already was.
    if (ready && was.current === false) onReady();
    was.current = ready;
  }, [onReady]);
  const [external,setExternal] = useState(false);
  return <div className="w-[420px] max-w-full">
    <div className="flex gap-1 rounded-lg bg-fill-hover p-1 text-ui">
      {['AI inside Underleaf','Underleaf in ChatGPT Work'].map((label,i)=><button key={label}
        className="flex-1 rounded-md p-1.5 aria-pressed:bg-background aria-pressed:shadow-sm"
        aria-pressed={external===Boolean(i)} onClick={()=>setExternal(Boolean(i))}>{label}</button>)}
    </div>
    <div className="mt-2 max-h-[40vh] overflow-auto p-1">
      <div hidden={external}><AgentSetupList onReadyChange={onReadyChange} /></div>
      {external && <ConnectApps workOnly />}
    </div>
  </div>;
}

/** A plain push button, as the system draws one: the default action filled, the rest outlined. */
function PillButton({ primary = false, onClick, children }: { primary?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <Button type="button" size="sm" variant={primary ? 'default' : 'outline'} onClick={onClick} className="gap-1.5">
      {children}
    </Button>
  );
}

export type { Theme };
