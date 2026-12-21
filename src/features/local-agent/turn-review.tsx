import { useMemo, useState } from 'react';
import {
  ArrowCounterClockwiseIcon,
  ArrowUpRightIcon,
  CaretDownIcon,
  CheckIcon,
} from '@underleaf/document-export/product-icons';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

import { ease, press, spring } from '@/components/detent/lib/motion';
import { DiffTicks } from '@/components/detent/ui/DiffTicks';
import { diffInlineText, humanizeBlockType } from '@/editor/document/diff';
import { documentNodeText, nodeType } from '@/editor/document/node-utils';
import { cn } from '@/lib/utils';

import { getDocumentBridge } from './document-bridge';
import { useLocalAgentStore, type AgentTurn } from './local-agent-store';
import { blockCount, type BlockChange } from './turn-changes';

/** The blocks of a turn that are still on the page. */
function liveIds(changes: readonly BlockChange[]): string[] {
  const present = new Set((getDocumentBridge()?.read() ?? []).map((node) => node.id));
  return changes.filter((change) => change.kind !== 'removed' && present.has(change.id)).map((change) => change.id);
}

function blockElement(id: string): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-block-id]')).find(
    (node) => node.dataset.blockId === id,
  );
}

/** Scrolls to the target block(s) on the page and lets them glow for a moment. */
function jumpToIds(ids: readonly string[]) {
  const first = ids.map(blockElement).find(Boolean);
  if (!first) return;
  first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  for (const id of ids) {
    blockElement(id)?.animate(
      [{ backgroundColor: 'color-mix(in oklab, var(--brand) 22%, transparent)' }, { backgroundColor: 'transparent' }],
      { duration: 1400, easing: 'ease-out' },
    );
  }
}

const RESULT: Record<string, string> = {
  accepted: 'Kept',
  undone: 'Undone',
  'partly-undone': 'Undone, with some blocks left',
};

const KIND_BADGE: Record<BlockChange['kind'], { label: string; className: string }> = {
  added: { label: 'Added', className: 'dt-ok-chip' },
  changed: { label: 'Edited', className: 'bg-fill-selected text-foreground' },
  removed: { label: 'Removed', className: 'bg-destructive/12 text-destructive' },
};

/**
 * Detent-inspired Diff Review card for a turn that modified the document:
 * proportional DiffTicks, expandable inline word-level block diffs,
 * click-to-jump on the page, and tactile Undo / Keep controls.
 */
/** "Changed 3 blocks", "Changed 3 blocks and the settings", "Changed the settings", "Moved blocks". */
function changeSummary(blocks: number, moved: boolean, settings: boolean): string {
  const parts = [...(blocks > 0 ? [blockCount(blocks)] : []), ...(settings ? ['the settings'] : [])];
  if (parts.length === 0) return moved ? 'Moved blocks' : 'Changed nothing';
  return `Changed ${parts.join(' and ')}${moved ? ', moved blocks' : ''}`;
}

export function TurnReviewRow({ turn }: { turn: AgentTurn }) {
  const accept = useLocalAgentStore((state) => state.acceptTurn);
  const undo = useLocalAgentStore((state) => state.undoTurn);
  const running = useLocalAgentStore((state) => state.running);
  const [expanded, setExpanded] = useState(false);
  const reduce = useReducedMotion();

  const changes = useMemo(() => turn.changes ?? [], [turn.changes]);
  const counts = useMemo(() => {
    let added = 0;
    let changed = 0;
    let removed = 0;
    for (const item of changes) {
      if (item.kind === 'added') added += 1;
      else if (item.kind === 'removed') removed += 1;
      else changed += 1;
    }
    return { added, changed, removed };
  }, [changes]);

  const pending = turn.review === 'pending';

  return (
    <div className="flex animate-fade-in flex-col overflow-hidden rounded-xl bg-background/85 shadow-2xs ring-1 ring-line">
      <div className="flex items-center gap-2 px-2.5 py-2">
        <DiffTicks added={counts.added} changed={counts.changed} removed={counts.removed} />
        <button
          type="button"
          className="min-w-0 truncate rounded-full px-1 text-left text-2xs font-medium text-foreground transition-colors hover:text-brand"
          title="Show the changes on the page"
          onClick={() => jumpToIds(liveIds(changes))}
        >
          {changeSummary(changes.length, Boolean(turn.order), Boolean(turn.settings))}
        </button>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className="ml-auto flex h-5 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-2xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
        >
          <span>{expanded ? 'Hide' : 'Diff'}</span>
          <CaretDownIcon className={cn('size-2.5 transition-transform duration-150', expanded && 'rotate-180')} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="hunks"
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduce ? undefined : { opacity: 0, height: 0 }}
            transition={reduce ? { duration: 0 } : spring.smooth}
            className="overflow-hidden border-t border-line bg-secondary/40"
          >
            <ul className="flex max-h-56 flex-col divide-y divide-line overflow-y-auto overscroll-contain [scrollbar-width:thin]">
              {changes.map((change) => (
                <BlockChangeHunk key={change.id} change={change} />
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-secondary/30 px-2.5 py-1.5">
        <AnimatePresence initial={false} mode="popLayout">
          {pending ? (
            <motion.div
              key="actions"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: 0.14, ease: ease.out }}
              className="flex w-full items-center justify-between gap-1.5"
            >
              <motion.button
                type="button"
                whileTap={running ? undefined : press}
                disabled={running}
                onClick={() => undo(turn.id)}
                className="flex h-6 items-center gap-1 rounded-md px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:opacity-40"
              >
                <ArrowCounterClockwiseIcon className="size-3" />
                <span>Undo turn</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={running ? undefined : press}
                disabled={running}
                onClick={() => accept(turn.id)}
                className="flex h-6 items-center gap-1 rounded-md bg-primary px-2.5 text-2xs font-medium text-primary-foreground shadow-2xs transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <CheckIcon className="size-3" />
                <span>Keep edits</span>
              </motion.button>
            </motion.div>
          ) : (
            <motion.div
              key={turn.review ?? 'done'}
              initial={reduce ? false : { opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: ease.out }}
              className="flex w-full flex-col gap-0.5"
            >
              <span
                className={cn(
                  'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium',
                  turn.review === 'accepted' ? 'dt-ok-chip' : 'bg-secondary text-muted-foreground',
                )}
              >
                {turn.review === 'accepted' && <CheckIcon className="size-2.5" />}
                <span>{RESULT[turn.review ?? ''] ?? ''}</span>
              </span>
              {turn.reviewNote && <p className="text-2xs text-ink-faint">{turn.reviewNote}</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function BlockChangeHunk({ change }: { change: BlockChange }) {
  const beforeText = change.before ? documentNodeText(change.before).trim() : '';
  const afterText = change.after ? documentNodeText(change.after).trim() : '';
  const type = nodeType(change.after ?? change.before);
  const badge = KIND_BADGE[change.kind];
  const diff = useMemo(
    () => (beforeText || afterText ? diffInlineText(beforeText, afterText) : undefined),
    [beforeText, afterText],
  );
  const canJump = change.kind !== 'removed';

  return (
    <li className="flex flex-col gap-1 px-2.5 py-2 text-xs">
      <div className="flex items-center gap-1.5">
        <span className="truncate text-2xs font-medium text-foreground">{humanizeBlockType(type)}</span>
        <span className={cn('rounded-full px-1.5 py-px text-2xs font-medium', badge.className)}>{badge.label}</span>
        {canJump && (
          <button
            type="button"
            title="Jump to block"
            aria-label={`Jump to ${humanizeBlockType(type)}`}
            onClick={() => jumpToIds([change.id])}
            className="ml-auto flex size-5 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-fill-hover hover:text-foreground"
          >
            <ArrowUpRightIcon className="size-3" />
          </button>
        )}
      </div>
      {diff ? (
        <p className="line-clamp-4 leading-relaxed break-words text-2xs">
          {diff.tokens.map((token, index) => {
            if (token.type === 'removed') {
              return (
                <span key={index} className="dt-diff-del rounded-xs px-0.5 line-through">
                  {token.text}
                </span>
              );
            }
            if (token.type === 'added') {
              return (
                <span key={index} className="dt-diff-add rounded-xs px-0.5 font-medium">
                  {token.text}
                </span>
              );
            }
            return (
              <span key={index} className="text-muted-foreground">
                {token.text}
              </span>
            );
          })}
        </p>
      ) : (
        <p className="text-2xs text-ink-faint">Updated block layout or properties</p>
      )}
    </li>
  );
}

/** A soft wash behind the blocks that turns still waiting for a decision changed. */
export function PendingHighlights({ turns }: { turns: readonly AgentTurn[] }) {
  const ids = turns
    .filter((turn) => turn.review === 'pending')
    .flatMap((turn) => turn.changes ?? [])
    .filter((change) => change.kind !== 'removed')
    .map((change) => change.id);
  if (ids.length === 0) return null;
  const selector = [...new Set(ids)]
    .filter((id) => /^[\w-]+$/.test(id))
    .map((id) => `[data-block-id="${id}"]`)
    .join(',');
  if (!selector) return null;
  return (
    <style>{`${selector}{background-color:color-mix(in oklab,var(--brand) 9%,transparent);box-shadow:-3px 0 0 color-mix(in oklab,var(--brand) 55%,transparent);border-radius:4px;transition:background-color .3s}`}</style>
  );
}
