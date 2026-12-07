import { useEffect, useState } from 'react';
import {
  BookOpenTextIcon,
  CaretRightIcon,
  CheckIcon,
  ClockCounterClockwiseIcon,
  FileIcon,
  FilePdfIcon,
  GlobeIcon,
  ImageSquareIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  PencilSimpleLineIcon,
  StopIcon,
  TerminalWindowIcon,
  WarningCircleIcon,
  type Icon,
} from '@phosphor-icons/react';
import { LOCAL_AGENT_NAMES } from '@underleaf/contracts/agent/local-agent';

import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Message, MessageContent } from '@/components/ui/message';
import { cn } from '@/lib/utils';
import { TurnReviewRow } from './turn-review';
import { AgentMarkdown } from './agent-markdown';
import { agentStepKind, agentStepLabel, type AgentStepKind } from './agent-step-label';
import type { AgentStep, AgentTurn } from './local-agent-store';

const STEP_ICONS: Readonly<Record<AgentStepKind, Icon>> = {
  read: BookOpenTextIcon,
  edit: PencilSimpleLineIcon,
  check: ListChecksIcon,
  render: FilePdfIcon,
  image: ImageSquareIcon,
  history: ClockCounterClockwiseIcon,
  search: GlobeIcon,
  shell: TerminalWindowIcon,
  file: FileIcon,
  other: MagnifyingGlassIcon,
};

/** Steps shown while a run goes on; earlier ones fold into a count. */
const LIVE_STEPS = 4;

/** The person's request, with the start of the selection sent with it. */
export function Request({ turn }: { turn: AgentTurn }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble align="end" variant="secondary" className="origin-bottom-right animate-scale-in">
          <BubbleContent className="px-2.5 py-1.5 whitespace-pre-wrap">
            {turn.selection && <div className="mb-1 truncate border-l-2 border-line-strong pl-1.5 text-2xs text-muted-foreground">{turn.selection}</div>}
            {turn.prompt}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

type Segment = { kind: 'text'; key: string; text: string } | { kind: 'steps'; key: string; steps: AgentStep[] };

/** Text blocks as they are, consecutive steps gathered into one timeline. */
function segments(turn: AgentTurn): Segment[] {
  const out: Segment[] = [];
  turn.items.forEach((item, index) => {
    if (item.kind === 'text') { out.push({ kind: 'text', key: `t${index}`, text: item.text }); return; }
    const last = out.at(-1);
    if (last?.kind === 'steps') last.steps.push(item.step);
    else out.push({ kind: 'steps', key: `s${item.step.id}`, steps: [item.step] });
  });
  return out;
}

/** What the agent said and did, in order, as it streams in. */
export function Reply({ turn }: { turn: AgentTurn }) {
  const running = turn.status === 'running';
  const parts = segments(turn);
  return (
    <Message align="start">
      <MessageContent className="gap-2.5 px-0.5">
        {parts.map((part, index) => part.kind === 'text'
          ? <RevealMarkdown key={part.key} text={part.text} live={running} />
          : <StepTimeline key={part.key} steps={part.steps} live={running && index === parts.length - 1} />)}
        {running && <WorkingLine turn={turn} />}
        {turn.status === 'failed' && (
          <Bubble variant="destructive" className="max-w-full animate-fade-in">
            <BubbleContent className="flex-row items-start gap-1.5 px-2.5 py-1.5 text-xs">
              <WarningCircleIcon className="mt-px size-3.5 shrink-0" />
              <span>{turn.error ?? 'The agent stopped with an error.'}</span>
            </BubbleContent>
          </Bubble>
        )}
        {(turn.status === 'done' || turn.status === 'cancelled') && <TurnFooter turn={turn} />}
        {turn.changes && turn.review && <TurnReviewRow turn={turn} />}
        {!turn.changes && turn.reviewNote && <p className="text-2xs text-ink-faint">{turn.reviewNote}</p>}
      </MessageContent>
    </Message>
  );
}

/**
 * A run of steps as a small timeline. While it is the agent's current work it
 * shows the latest few, the step in progress breathing; once the turn ends it
 * folds into one line that opens on a click.
 */
function StepTimeline({ steps, live }: { steps: AgentStep[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const folded = !live && !open && steps.length > 1;
  if (folded) {
    const failed = steps.filter((step) => step.status === 'failed').length;
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group/steps flex w-fit max-w-full animate-fade-in items-center gap-1.5 rounded-full py-0.5 pr-2 pl-0.5 text-xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
        aria-expanded={false}
      >
        <span className="flex -space-x-1">
          {distinctKinds(steps).slice(0, 4).map((kind) => {
            const KindIcon = STEP_ICONS[kind];
            return (
              <span key={kind} className="flex size-5 items-center justify-center">
                <KindIcon className="size-3" />
              </span>
            );
          })}
        </span>
        <span className="min-w-0 truncate">{stepSummary(steps)}</span>
        {failed > 0 && <span className="shrink-0 text-destructive">· {failed} failed</span>}
        <CaretRightIcon className="size-3 shrink-0 opacity-60 transition-transform group-hover/steps:translate-x-0.5" />
      </button>
    );
  }
  const hidden = live ? Math.max(0, steps.length - LIVE_STEPS) : 0;
  const shown = hidden > 0 ? steps.slice(hidden) : steps;
  return (
    <ol className="relative flex flex-col gap-1.5" aria-label="Steps">
      {/* The thread that ties the steps together. */}
      {shown.length > 1 && <span aria-hidden className="absolute top-2.5 bottom-2.5 left-2.5 w-px bg-line" />}
      {hidden > 0 && (
        <li className="relative pl-7 text-2xs text-ink-faint">{hidden === 1 ? '1 earlier step' : `${hidden} earlier steps`}</li>
      )}
      {shown.map((step) => <StepRow key={step.id} step={step} />)}
      {open && (
        <li className="pl-7">
          <button type="button" className="text-2xs text-ink-faint hover:text-foreground" onClick={() => setOpen(false)}>Fold steps</button>
        </li>
      )}
    </ol>
  );
}

function StepRow({ step }: { step: AgentStep }) {
  const KindIcon = STEP_ICONS[agentStepKind(step)];
  const running = step.status === 'running';
  return (
    <li className="relative flex min-w-0 animate-fade-in-up items-center gap-2 text-xs" title={step.error ?? (step.name === 'shell' ? step.action : undefined)}>
      <span className="relative flex size-5 shrink-0 items-center justify-center">
        {running && <span aria-hidden className="absolute inset-0 animate-step-ripple rounded-full bg-brand/25" />}
        <span
          className={cn(
            'relative flex size-5 items-center justify-center transition-colors duration-300',
            running && 'text-brand',
            step.status === 'done' && 'text-foreground/70',
            step.status === 'failed' && 'text-destructive',
          )}
        >
          {step.status === 'failed' ? <WarningCircleIcon className="size-3" /> : <KindIcon className="size-3" />}
        </span>
      </span>
      <span className={cn('min-w-0 truncate', running ? 'text-shimmer' : step.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
        {agentStepLabel(step)}
      </span>
      {step.status === 'done' && <CheckIcon aria-label="Done" className="size-3 shrink-0 animate-scale-in text-ink-faint" />}
    </li>
  );
}

function distinctKinds(steps: readonly AgentStep[]): AgentStepKind[] {
  return [...new Set(steps.map((step) => agentStepKind(step)))];
}

/** "Read the document, then edited it 3 times" style summary of a finished run of steps. */
export function stepSummary(steps: readonly AgentStep[]): string {
  const counts = new Map<string, number>();
  for (const step of steps) {
    const label = agentStepLabel({ ...step, status: 'done' });
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts].map(([label, count]) => count > 1 ? `${label} ×${count}` : label);
  return parts.length <= 2 ? parts.join(' · ') : `${parts.slice(0, 2).join(' · ')} +${parts.length - 2}`;
}

/** Seconds since `from`, ticking while `live`. */
function useElapsed(from: number | undefined, to: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  const live = from !== undefined && to === undefined;
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  if (from === undefined) return 0;
  return Math.max(0, Math.round(((to ?? now) - from) / 1000));
}

function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** The heartbeat under a running reply: what the agent is doing right now and for how long. */
function WorkingLine({ turn }: { turn: AgentTurn }) {
  const elapsed = useElapsed(turn.startedAt, undefined);
  const last = turn.items.at(-1);
  // A step in progress already says what is happening; between steps the agent is thinking.
  if (last?.kind === 'step' && last.step.status === 'running') {
    return <span className="-mt-1 pl-7 text-2xs text-ink-faint tabular-nums">{formatSeconds(elapsed)}</span>;
  }
  const label = turn.items.length === 0 ? `Starting ${LOCAL_AGENT_NAMES[turn.agent]}` : 'Thinking';
  return (
    <div className="flex animate-fade-in items-center gap-2 text-xs" role="status">
      <span aria-hidden className="flex size-5 items-center justify-center gap-0.5">
        {[0, 160, 320].map((delay) => (
          <span key={delay} className="size-1 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${delay}ms`, animationDuration: '1s' }} />
        ))}
      </span>
      <span className="text-shimmer">{label}…</span>
      <span className="text-2xs text-ink-faint tabular-nums">{formatSeconds(elapsed)}</span>
    </div>
  );
}

/** How the turn ended: how long it took and how many edits landed. */
function TurnFooter({ turn }: { turn: AgentTurn }) {
  const elapsed = useElapsed(turn.startedAt, turn.endedAt ?? turn.startedAt);
  const edits = turn.items.filter((item) => item.kind === 'step' && item.step.name === 'underleaf_apply' && item.step.status === 'done').length;
  const stopped = turn.status === 'cancelled';
  const facts = [
    stopped ? 'Stopped' : 'Done',
    turn.startedAt !== undefined ? formatSeconds(elapsed) : undefined,
    edits > 0 ? `${edits === 1 ? '1 edit' : `${edits} edits`}, kept in History` : undefined,
  ].filter(Boolean);
  const FooterIcon = stopped ? StopIcon : CheckIcon;
  return (
    <div className="flex animate-fade-in items-center gap-1.5 text-2xs text-ink-faint">
      <FooterIcon className="size-3" weight={stopped ? 'fill' : 'regular'} />
      <span>{facts.join(' · ')}</span>
    </div>
  );
}

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A reply block that writes itself in when it arrives during a run (the
 * agents send whole blocks, so this gives them a pen). Blocks already there,
 * and everything under reduced motion, show at once.
 */
function RevealMarkdown({ text, live }: { text: string; live: boolean }) {
  const [shown, setShown] = useState(() => (live && !prefersReducedMotion() ? 0 : text.length));
  useEffect(() => {
    if (shown >= text.length) return;
    // About 0.9s for a block, whatever its length, and never slower than 6 characters a frame.
    const step = Math.max(6, Math.ceil(text.length / 54));
    const frame = requestAnimationFrame(() => {
      let next = Math.min(text.length, shown + step);
      const space = text.indexOf(' ', next);
      if (space !== -1 && space - next < 12) next = space;
      setShown(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, text]);
  return <AgentMarkdown className="animate-fade-in" text={shown >= text.length ? text : text.slice(0, shown)} />;
}
