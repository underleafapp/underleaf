import { Button } from '@/components/ui/button';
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
  FileTextIcon,
} from '@underleaf/document-export/product-icons';
import { motion, useReducedMotion } from 'motion/react';
import { LOCAL_AGENT_NAMES } from '@underleaf/contracts/agent/local-agent';

import { Chipi } from '@/features/chipi/chipi';
import { ease, spring } from '@/components/detent/lib/motion';
import { RollingText } from '@/components/detent/ui/RollingText';
import { Spinner } from '@/components/detent/ui/ThinkingGlyph';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Message, MessageContent } from '@/components/ui/message';
import { cn } from '@/lib/utils';

import { AgentMarkdown } from './agent-markdown';
import { agentStepFailure, agentStepKind, agentStepLabel, unrecoveredFailures, type AgentStepKind } from './agent-step-label';
import type { AgentStep, AgentTurn } from './local-agent-store';
import { TurnReviewRow } from './turn-review';
import { useReviewStore } from '@/features/review/review-store';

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

/** Parts of a reply shown at first, and added per click: a reply can stream thousands of messages. */
const SHOWN_PARTS = 80;

/** Steps shown while a run goes on; earlier ones fold into a count. */
const LIVE_STEPS = 4;

/** The person's request, with the start of the selection sent with it. */
export function Request({ turn }: { turn: AgentTurn }) {
  const reduce = useReducedMotion();
  return (
    <Message align="end">
      <MessageContent>
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.18, ease: ease.out }}
          className="flex justify-end"
        >
          <Bubble align="end" variant="secondary" className="origin-bottom-right">
            <BubbleContent className="px-3 py-2 whitespace-pre-wrap">
              {turn.selection && (
                <div className="mb-1.5 truncate border-l-2 border-brand/60 pl-2 text-2xs text-muted-foreground">
                  {turn.selection}
                </div>
              )}
              {turn.attachments && <TurnAttachments attachments={turn.attachments} />}
              {turn.prompt}
            </BubbleContent>
          </Bubble>
        </motion.div>
      </MessageContent>
    </Message>
  );
}

/** The files sent with a request: images as small pictures (served beside the document), other files by name. */
function TurnAttachments({ attachments }: { attachments: NonNullable<AgentTurn['attachments']> }) {
  return (
    <ul className="mb-1.5 flex flex-wrap justify-end gap-1" aria-label="Attached files">
      {attachments.map((file, index) => (
        <li key={`${file.name}:${index}`} title={file.name}>
          {file.kind === 'image' && file.url ? (
            <img src={encodeURI(file.url)} alt={file.name} className="size-10 rounded-md object-cover ring-1 ring-line" draggable={false} />
          ) : (
            <span className="flex h-6 max-w-40 items-center gap-1 rounded-md bg-background/70 px-1.5 text-2xs ring-1 ring-line">
              <FileTextIcon className="size-3 shrink-0 text-muted-foreground" />
              <span className="truncate">{file.name}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

type Segment = { kind: 'text'; key: string; text: string } | { kind: 'steps'; key: string; steps: AgentStep[] };

/** Text blocks as they are, consecutive steps gathered into one timeline. */
function segments(turn: AgentTurn): Segment[] {
  const out: Segment[] = [];
  turn.items.forEach((item, index) => {
    if (item.kind === 'text') {
      out.push({ kind: 'text', key: `t${index}`, text: item.text });
      return;
    }
    const last = out.at(-1);
    if (last?.kind === 'steps') last.steps.push(item.step);
    else out.push({ kind: 'steps', key: `s${item.step.id}`, steps: [item.step] });
  });
  return out;
}

/** What the agent said and did, in order, as it streams in. */
export function Reply({ turn, isLatest = false }: { turn: AgentTurn; isLatest?: boolean }) {
  const running = turn.status === 'running';
  const all = segments(turn);
  // A very long reply shows its latest parts; earlier ones come in pages on request.
  const [limit, setLimit] = useState(SHOWN_PARTS);
  const earlier = Math.max(0, all.length - limit);
  const parts = earlier > 0 ? all.slice(earlier) : all;
  // While the agent works it usually sends a refused call again, so only a failure left at the end is shown as one.
  const lost = new Set(running ? [] : unrecoveredFailures(turn.items.flatMap((item) => (item.kind === 'step' ? [item.step] : []))));
  return (
    <Message align="start">
      <MessageContent className="gap-2.5 px-0.5">
        {earlier > 0 && (
          <Button size="xs" variant="ghost"
            type="button"
            onClick={() => setLimit((current) => current + SHOWN_PARTS)}
          >
            {earlier === 1 ? 'Show 1 earlier message' : `Show earlier messages (${earlier})`}
          </Button>
        )}
        {parts.map((part, index) =>
          part.kind === 'text' ? (
            <RevealMarkdown key={part.key} text={part.text} live={running} superseded={index < parts.length - 1} />
          ) : (
            <StepTimeline key={part.key} steps={part.steps} live={running && index === parts.length - 1} lost={lost} />
          ),
        )}
        {running && <WorkingLine turn={turn} />}
        {turn.status === 'failed' && (
          <Bubble variant="destructive" className="max-w-full animate-fade-in">
            <BubbleContent className="flex-row items-start gap-1.5 px-2.5 py-1.5 text-xs">
              <WarningCircleIcon className="mt-px size-3.5 shrink-0" />
              <span>{turn.error ?? 'The agent stopped with an error.'}</span>
            </BubbleContent>
          </Bubble>
        )}
        {(turn.status === 'done' || turn.status === 'cancelled') && <TurnFooter turn={turn} isLatest={isLatest} />}
        {turn.changes && turn.review && <TurnReviewRow turn={turn} />}
        {!turn.changes && turn.reviewNote && <p className="text-2xs text-ink-faint">{turn.reviewNote}</p>}
      </MessageContent>
    </Message>
  );
}

/**
 * A run of steps as a small Detent timeline. While it is the agent's current
 * work it shows the latest few, the active step breathing; once the turn ends
 * it folds into a quiet pill that opens smoothly on a click.
 */
function StepTimeline({ steps, live, lost }: { steps: AgentStep[]; live: boolean; lost: ReadonlySet<AgentStep> }) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const folded = !live && !open && steps.length > 1;
  const hidden = live ? Math.max(0, steps.length - LIVE_STEPS) : 0;
  const shown = hidden > 0 ? steps.slice(hidden) : steps;
  const failed = steps.filter((step) => lost.has(step)).length;

  if (folded) {
    return (
      <motion.button
        type="button"
        onClick={() => setOpen(true)}
        initial={reduce ? false : { opacity: 0, y: 2 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: ease.out }}
        className="group/steps flex w-fit max-w-full items-center gap-1.5 rounded-full bg-secondary/75 py-1 pr-2.5 pl-1.5 text-xs text-muted-foreground ring-1 ring-line transition-colors hover:bg-fill-hover hover:text-foreground"
        aria-expanded={false}
      >
        <span className="flex -space-x-1">
          {distinctKinds(steps)
            .slice(0, 4)
            .map((kind) => {
              const KindIcon = STEP_ICONS[kind];
              return (
                <span key={kind} className="flex size-4 items-center justify-center rounded-full bg-background ring-1 ring-line">
                  <KindIcon className="size-2.5" />
                </span>
              );
            })}
        </span>
        <span className="min-w-0 truncate">{stepSummary(steps)}</span>
        {failed > 0 && <span className="shrink-0 text-destructive">· {failed} failed</span>}
        <CaretRightIcon className="size-3 shrink-0 opacity-60 transition-transform group-hover/steps:translate-x-0.5" />
      </motion.button>
    );
  }

  return (
    <motion.ol
      initial={reduce || !open ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      transition={reduce ? { duration: 0 } : spring.smooth}
      className="relative flex flex-col gap-1.5 overflow-hidden"
      aria-label="Steps"
    >
      {/* The thread that ties the steps together. */}
      {shown.length > 1 && <span aria-hidden className="absolute top-2.5 bottom-2.5 left-2.5 w-px bg-line" />}
      {hidden > 0 && (
        <li className="relative pl-7 text-2xs text-ink-faint">
          {hidden === 1 ? '1 earlier step' : `${hidden} earlier steps`}
        </li>
      )}
      {shown.map((step) => (
        <StepRow key={step.id} step={step} lost={lost.has(step)} />
      ))}
      {open && (
        <li className="pl-7">
          <Button size="xs" variant="ghost"
            type="button"
            onClick={() => setOpen(false)}
          >
            Fold steps
          </Button>
        </li>
      )}
    </motion.ol>
  );
}

/** One step. A failed one is red with its reason only when the agent never made it good (`lost`). */
function StepRow({ step, lost }: { step: AgentStep; lost: boolean }) {
  const KindIcon = STEP_ICONS[agentStepKind(step)];
  const running = step.status === 'running';
  return (
    <li
      className="relative flex min-w-0 animate-fade-in-up items-start gap-2 text-xs"
      title={step.error ?? (step.name === 'shell' ? step.action : undefined)}
    >
      <span className="relative flex size-5 shrink-0 items-center justify-center">
        {running && <span aria-hidden className="absolute inset-0 animate-step-ripple rounded-full bg-brand/25" />}
        <span
          className={cn(
            'relative flex size-5 items-center justify-center rounded-full bg-background ring-1 ring-line transition-colors duration-300',
            running && 'text-brand ring-brand/40',
            step.status === 'done' && 'text-foreground/75',
            step.status === 'failed' && (lost ? 'text-destructive ring-destructive/40' : 'text-muted-foreground'),
          )}
        >
          {lost ? (
            <WarningCircleIcon className="size-3" />
          ) : running ? (
            <Spinner size={11} />
          ) : (
            <KindIcon className="size-3" />
          )}
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col pt-0.5">
        <span
          className={cn(
            'min-w-0 truncate',
            running ? 'text-shimmer font-medium' : lost ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {agentStepLabel(step)}
        </span>
        {lost && step.error && (
          <span className="mt-0.5 line-clamp-2 text-2xs text-destructive/90">{agentStepFailure(step.error)}</span>
        )}
      </span>
      {step.status === 'done' && <CheckIcon aria-label="Done" className="dt-ok mt-1 size-3 shrink-0 animate-scale-in" />}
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
    const label = agentStepLabel({ ...step, status: step.status === 'failed' ? 'failed' : 'done' });
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label));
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

/** The heartbeat under a running reply: Chipi scans while thinking, with rolling elapsed seconds. */
function WorkingLine({ turn }: { turn: AgentTurn }) {
  const elapsed = useElapsed(turn.startedAt, undefined);
  const last = turn.items.at(-1);
  if (last?.kind === 'step' && last.step.status === 'running') {
    return (
      <div className="-mt-1 flex items-center gap-1 pl-7 text-2xs text-ink-faint">
        <RollingText text={formatSeconds(elapsed)} />
        <FollowButton />
      </div>
    );
  }
  const label = turn.items.length === 0 ? `Starting ${LOCAL_AGENT_NAMES[turn.agent]}` : 'Thinking';
  return (
    <div className="flex animate-fade-in items-center gap-2 text-xs" role="status">
      <Chipi size={20} mood="thinking" />
      <span className="text-shimmer">{label}…</span>
      <span className="text-2xs text-ink-faint">
        <RollingText text={formatSeconds(elapsed)} />
      </span>
      <FollowButton />
    </div>
  );
}

/** Scrolls the page to each edit as Chipi makes it, while it is on. */
function FollowButton() {
  const follow = useReviewStore((state) => state.follow);
  return (
    <Button size="xs" variant="ghost" className="ml-auto" aria-pressed={follow} title="Scroll to each change as it is made" onClick={() => useReviewStore.setState({ follow: !follow })}>
      Follow
    </Button>
  );
}

/** How the turn ended: Chipi smiles on the latest completed turn, with time and edit count. */
function TurnFooter({ turn, isLatest }: { turn: AgentTurn; isLatest: boolean }) {
  const elapsed = useElapsed(turn.startedAt, turn.endedAt ?? turn.startedAt);
  const edits = turn.items.filter(
    (item) => item.kind === 'step' && item.step.name === 'underleaf_apply' && item.step.status === 'done',
  ).length;
  const stopped = turn.status === 'cancelled';
  // A run whose steps failed did not simply finish: say so instead of a plain "Done".
  const failedSteps = unrecoveredFailures(turn.items.flatMap((item) => (item.kind === 'step' ? [item.step] : []))).length;
  const facts = [
    stopped ? 'Stopped' : failedSteps > 0 ? `Finished with ${failedSteps === 1 ? '1 failed step' : `${failedSteps} failed steps`}` : 'Done',
    turn.startedAt !== undefined ? formatSeconds(elapsed) : undefined,
    edits > 0 ? `${edits === 1 ? '1 edit' : `${edits} edits`}, kept in History` : undefined,
  ].filter(Boolean);

  return (
    <div className="dt-tnum flex animate-fade-in items-center gap-1.5 text-2xs text-ink-faint">
      {isLatest && !stopped && failedSteps === 0 ? (
        <Chipi size={16} mood="happy" />
      ) : stopped ? (
        <StopIcon className="size-3" />
      ) : failedSteps > 0 ? (
        <WarningCircleIcon className="size-3 text-destructive" />
      ) : (
        <CheckIcon className="dt-ok size-3" />
      )}
      <span>{facts.join(' · ')}</span>
    </div>
  );
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A reply block that writes itself in when it arrives during a run. Blocks
 * already there, and everything under reduced motion, show at once.
 */
function RevealMarkdown({ text, live, superseded }: { text: string; live: boolean; superseded: boolean }) {
  const [shown, setShown] = useState(() => (live && !prefersReducedMotion() ? 0 : text.length));
  // Only the newest block writes itself in; one that another block has followed shows whole at once.
  const whole = superseded || shown >= text.length;
  useEffect(() => {
    if (whole) return;
    // Catch up quickly so real streamed chunks never lag far behind the agent.
    const remaining = text.length - shown;
    const step = Math.max(8, Math.ceil(remaining / 12));
    const frame = requestAnimationFrame(() => {
      let next = Math.min(text.length, shown + step);
      const space = text.indexOf(' ', next);
      if (space !== -1 && space - next < 12) next = space;
      setShown(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, text, whole]);
  // Blocks scrolled out of the conversation skip layout and paint (a long reply has thousands).
  return <AgentMarkdown className="animate-fade-in [contain-intrinsic-size:auto_4rem] [content-visibility:auto]" text={whole ? text : text.slice(0, shown)} />;
}
