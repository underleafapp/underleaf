import { desktopApp } from '@/lib/desktop-app';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keyCapLabel } from '@/lib/platform';
import { AnimatePresence, motion } from 'motion/react';
import { useEditorRef } from 'platejs/react';
import { ConfettiIcon, LeafIcon, LightbulbIcon, MinusIcon, SkipForwardIcon, XIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { useCommandMenu, useRegisterCommands, type Command } from '@/components/command-menu-context';
import { useDocumentStore } from '@/editor/document/store';
import { Chipi } from '@/features/chipi/chipi';
import { firstName, useChipiStore } from '@/features/chipi/chipi-store';
import { Analytics, trackEvent } from '@/lib/analytics';
import { cn } from '@/lib/utils';

import { burstConfetti } from './confetti';
import { AGENT_COMPOSER, CARET_BLOCK, currentQuest, measureDocument, questsFor, type Quest, type TourSnapshot, type TourSurface } from './quests';
import { TourSpotlight } from './tour-spotlight';
import { useTourStore } from './tour-store';

/** Chipi looks at the page when a quest is about the block at the caret (not a CSS selector). */
const CARET_LOOK = '[data-slate-editor="true"][aria-label="Document editor"]';

const CHEER_MS = 1700;
/** After this long on one quest the hint shows itself. */
const AUTO_HINT_MS = 20_000;

export interface TourCoachProps {
  surface: TourSurface;
  panelOpen: boolean;
  panelTab: string;
  exportOpen: boolean;
}

/**
 * The onboarding tour inside the editor. Chipi, the coach (the same Chipi as
 * in the welcome flow and the Agent panel), sits in a card at the bottom left,
 * names one quest at a time, spotlights the control it is about and keeps its
 * eyes on it. The person does the real thing in the real document; the coach
 * watches the editor and cheers, with confetti, when it sees it done.
 *
 * Render inside `<Plate>`.
 */
export function TourCoach({ surface, panelOpen, panelTab, exportOpen }: TourCoachProps) {
  const editor = useEditorRef();
  const commandMenu = useCommandMenu();
  const status = useTourStore((state) => state.status);
  const finished = useTourStore((state) => state.finished);
  const run = useTourStore((state) => state.run);
  const { start, pause, resume, dismiss, finish, complete } = useTourStore.getState();
  const name = firstName(useChipiStore((state) => state.name));
  const quests = useMemo(() => questsFor(surface), [surface]);
  const quest = currentQuest(quests, finished);
  const step = quest ? quests.indexOf(quest) : quests.length;
  // A quest from the other surface (the app's Agent quest, seen in a browser) doesn't count here.
  const doneCount = quests.filter((candidate) => finished.includes(candidate.id)).length;

  const live = useRef({ panelOpen, panelTab, exportOpen, commandMenuOpen: commandMenu.open });
  live.current = { panelOpen, panelTab, exportOpen, commandMenuOpen: commandMenu.open };
  const snapshot = useCallback((): TourSnapshot => {
    const document = useDocumentStore.getState();
    return {
      title: document.title,
      ...measureDocument(editor.children),
      publishingKey: JSON.stringify(document.publishing),
      ...live.current,
      ...agentComposerState(),
    };
  }, [editor]);

  const [target, setTarget] = useState<string | null>(null);
  const [cheering, setCheering] = useState<{ quest: Quest; run: number } | null>(null);
  const [hintShown, setHintShown] = useState(false);
  const mascotRef = useRef<HTMLDivElement>(null);
  const baseline = useRef<{ id: string; run: number; snapshot: TourSnapshot } | null>(null);

  const active = status === 'active';
  // A page `underleaf open` served to an agent's browser: the tour is offered in the app, not there.
  const served = desktopApp()?.served === true;
  // A new quest starts from what the document holds now, so earlier work doesn't count.
  useEffect(() => {
    if (!active || !quest) return;
    baseline.current = { id: quest.id, run, snapshot: snapshot() };
    setCheering(null);
    setHintShown(false);
    const timer = window.setTimeout(() => setHintShown(true), AUTO_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [active, quest, run, snapshot]);

  useEffect(() => {
    if (!active || !quest || cheering) return;
    const tick = () => {
      const current = snapshot();
      // Only the selector goes into state, so a poll that changes nothing renders nothing.
      setTarget(quest.target(current));
      const start = baseline.current;
      if (start?.id === quest.id && start.run === run && quest.done(current, start.snapshot)) {
        setCheering({ quest, run });
        trackEvent('tour_quest_done', { quest: quest.id, step: step + 1 });
        const origin = mascotRef.current?.getBoundingClientRect();
        burstConfetti(origin ? { x: origin.left + origin.width / 2, y: origin.top } : { x: 160, y: window.innerHeight - 160 }, { count: 60 });
      }
    };
    tick();
    const interval = window.setInterval(tick, 300);
    return () => window.clearInterval(interval);
  }, [active, quest, run, cheering, snapshot, step]);

  useEffect(() => {
    if (!cheering) return;
    const timer = window.setTimeout(() => {
      // A restart during the cheer starts over: this quest stays open in the new run.
      if (useTourStore.getState().run === cheering.run) finish(cheering.quest.id);
      setCheering(null);
    }, CHEER_MS);
    return () => window.clearTimeout(timer);
  }, [cheering, finish]);

  // Export is the last quest: the finale waits until its dialog is closed rather than covering it.
  const finale = active && !quest && !cheering && !exportOpen;
  useEffect(() => {
    if (!finale) return;
    Analytics.tourCompleted();
    burstConfetti({ x: window.innerWidth / 2, y: window.innerHeight * 0.7 }, { count: 160, spread: 1.6 });
    const second = window.setTimeout(() => burstConfetti({ x: window.innerWidth * 0.25, y: window.innerHeight * 0.8 }, { count: 80 }), 350);
    const third = window.setTimeout(() => burstConfetti({ x: window.innerWidth * 0.75, y: window.innerHeight * 0.8 }, { count: 80 }), 650);
    return () => { window.clearTimeout(second); window.clearTimeout(third); };
  }, [finale]);

  const restart = useCallback(() => { Analytics.tourStarted(); start(); }, [start]);
  const commands = useMemo<Command[]>(() => [{
    id: 'onboarding-tour',
    label: 'Take the tour',
    description: 'Learn Underleaf by playing through a few quick quests',
    keywords: ['onboarding', 'tutorial', 'help', 'walkthrough', 'learn', 'guide'],
    icon: LeafIcon,
    onSelect: restart,
  }], [restart]);
  useRegisterCommands('Help', commands);
  // Help > Take the Tour in the desktop app's menu bar.
  useEffect(() => {
    window.addEventListener('underleaf:take-tour', restart);
    return () => window.removeEventListener('underleaf:take-tour', restart);
  }, [restart]);

  const spotlight = active && quest && !cheering ? target : null;

  return (
    <>
      <TourSpotlight selector={spotlight} emphasis={hintShown} />
      <AnimatePresence>
        {status === 'unseen' && !served && (
          <CoachCard key="welcome">
            <div className="flex items-start gap-3">
              <Chipi size={44} mood="wave" entrance="pop" label="Chipi, waving" />
              <div className="min-w-0">
                <p className="font-title text-base">{name ? `Hi ${name}, it’s Chipi!` : 'Hi, I’m Chipi!'}</p>
                <p className="mt-1 text-ui text-muted-foreground">
                  Want a quick tour? You'll learn by doing: {quests.length} tiny quests in your real document, about three minutes. There may be confetti.
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => { Analytics.tourSkipped(); dismiss(); }}>No thanks</Button>
              <Button variant="brand" size="sm" onClick={restart}>Let's play</Button>
            </div>
          </CoachCard>
        )}

        {active && (quest || cheering) && (
          <CoachCard key="quest" label="Onboarding quest">
            <div className="flex items-center gap-2">
              <span className="text-2xs font-medium text-muted-foreground">Quest {Math.min(step + 1, quests.length)} of {quests.length}</span>
              <div className="ml-auto flex items-center">
                <Button variant="ghost" size="icon-xs" aria-label="Hide the tour for now" title="Hide for now" onClick={pause}><MinusIcon className="size-3.5" /></Button>
                <Button variant="ghost" size="icon-xs" aria-label="End the tour" title="End the tour" onClick={() => { Analytics.tourSkipped(); dismiss(); }}><XIcon className="size-3.5" /></Button>
              </div>
            </div>
            <ProgressDots total={quests.length} done={doneCount + (cheering ? 1 : 0)} />
            <div className="mt-3 flex items-start gap-3">
              <div ref={mascotRef}><Chipi size={44} mood={cheering ? 'happy' : spotlight ? 'curious' : 'idle'} lookAt={spotlight === CARET_BLOCK ? CARET_LOOK : spotlight} label="Chipi" /></div>
              <AnimatePresence mode="wait" initial={false}>
                {cheering ? (
                  <motion.div key={`cheer-${cheering.quest.id}`} className="min-w-0" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                    <p className="flex items-center gap-1.5 font-title text-base"><ConfettiIcon className="size-4 text-brand" />Quest complete!</p>
                    <p className="mt-1 text-ui text-muted-foreground">{cheering.quest.cheer}</p>
                  </motion.div>
                ) : quest ? (
                  <motion.div key={quest.id} className="min-w-0" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }}>
                    <p className="font-title text-base">{quest.title}</p>
                    <p className="mt-1 text-ui text-muted-foreground">{quest.prompt}</p>
                    {quest.keys ? <QuestKeys keys={quest.keys} /> : null}
                    {hintShown ? (
                      <p className="mt-2.5 flex gap-1.5 rounded-md bg-brand/10 px-2 py-1.5 text-xs text-foreground">
                        <LightbulbIcon className="mt-px size-3.5 shrink-0 text-brand" />{quest.hint}
                      </p>
                    ) : null}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
            {!cheering && quest ? (
              <div className="mt-3 flex justify-end gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => { trackEvent('tour_quest_skipped', { quest: quest.id }); finish(quest.id); }}>
                  <SkipForwardIcon className="size-3.5" />Skip
                </Button>
                {!hintShown ? <Button variant="secondary" size="sm" onClick={() => setHintShown(true)}><LightbulbIcon className="size-3.5" />Show me</Button> : null}
              </div>
            ) : null}
          </CoachCard>
        )}

        {finale && (
          <CoachCard key="finale" label="Tour complete" wide>
            <div className="flex items-start gap-3">
              <Chipi size={56} mood="happy" label="Chipi, happy" />
              <div className="min-w-0">
                <p className="font-title text-lg">{name ? `You’re a natural, ${name}!` : 'You’re a natural!'}</p>
                <p className="mt-1 text-ui text-muted-foreground">That's the whole tour. A few tricks to take with you:</p>
              </div>
            </div>
            <ul className="mt-3 space-y-1.5 text-ui">
              <TipRow keys={['/']}>Insert anything: tables, charts, diagrams, citations</TipRow>
              <TipRow keys={['⌘', 'Enter']}>Start a new page right at the caret</TipRow>
              <TipRow keys={['⌘', '⇧', 'K']}>Every command, one search away</TipRow>
              {surface === 'app' ? <TipRow keys={['Chipi']}>Find me there whenever you want a hand</TipRow> : null}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">Replay the tour anytime from {surface === 'app' ? 'the Help menu or ' : ''}the command palette.</p>
            <div className="mt-4 flex justify-end">
              <Button variant="brand" size="sm" onClick={complete}>Start writing</Button>
            </div>
          </CoachCard>
        )}

        {status === 'paused' && (
          <motion.button
            key="paused"
            type="button"
            onClick={resume}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            whileHover={{ scale: 1.04 }}
            className="surface-floating fixed bottom-20 left-4 z-[45] flex items-center gap-2 py-1 pl-1 pr-3 text-ui print:hidden"
          >
            <Chipi size={28} />
            Resume tour
            <span className="text-muted-foreground">{doneCount}/{quests.length}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}

/** Whether the Chipi tab's message box exists, takes text, and has focus. */
function agentComposerState(): Pick<TourSnapshot, 'agentComposerFocused' | 'agentComposerUsable'> {
  const composer = document.querySelector<HTMLTextAreaElement>(AGENT_COMPOSER);
  return {
    agentComposerFocused: composer !== null && document.activeElement === composer,
    agentComposerUsable: composer !== null && !composer.disabled,
  };
}

/**
 * Quest cards sit above the page and the dock but under menus and dialogs, so
 * the slash menu or the command palette a quest asks for is never hidden.
 * The finale sits on top of everything.
 */
function CoachCard({ children, label = 'Onboarding', wide = false }: { children: React.ReactNode; label?: string; wide?: boolean }) {
  return (
    <motion.section
      aria-label={label}
      aria-live="polite"
      data-tour-coach=""
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      className={cn(
        'surface-panel pointer-events-auto fixed bottom-20 left-4 p-4 print:hidden',
        wide ? 'z-[85]' : 'z-[45]',
        wide ? 'w-[min(24rem,calc(100vw-2rem))]' : 'w-[min(20rem,calc(100vw-2rem))]',
      )}
    >
      {children}
    </motion.section>
  );
}

function ProgressDots({ total, done }: { total: number; done: number }) {
  return (
    <div className="mt-2 flex gap-1" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={cn('h-1 flex-1 rounded-full transition-colors duration-300', index < done ? 'bg-brand' : 'bg-fill-pressed')} />
      ))}
    </div>
  );
}

function QuestKeys({ keys }: { keys: string[] }) {
  return (
    <KbdGroup className="mt-2 flex-wrap">
      {keys.map((key, index) => (
        <span key={`${key}-${index}`} className="inline-flex items-center gap-1">
          {index > 0 ? <span className="text-2xs text-muted-foreground">then</span> : null}
          {key.split('+').map((part) => <Kbd key={part}>{keyCapLabel(part)}</Kbd>)}
        </span>
      ))}
    </KbdGroup>
  );
}

function TipRow({ keys, children }: { keys: string[]; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <KbdGroup className="w-20 shrink-0 justify-end">{keys.map((key) => <Kbd key={key}>{keyCapLabel(key)}</Kbd>)}</KbdGroup>
      <span>{children}</span>
    </li>
  );
}
