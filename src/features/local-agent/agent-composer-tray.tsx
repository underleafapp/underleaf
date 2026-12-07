import { useEffect, useRef, useState } from 'react';
import { NotePencilIcon, PencilSimpleIcon, PlayIcon, QuotesIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { LOCAL_AGENT_PROMPT_MAX } from '@underleaf/contracts/agent/local-agent';

import { ease } from '@/components/detent/lib/motion';
import { RollingText } from '@/components/detent/ui/RollingText';
import { ThinkingGlyph } from '@/components/detent/ui/ThinkingGlyph';
import { cn } from '@/lib/utils';

import type { Idea } from './agent-welcome';
import type { QueuedMessage } from './local-agent-store';

export type SlashAction =
  | { kind: 'idea'; id: string; idea: Idea }
  | { kind: 'attach-selection'; id: string }
  | { kind: 'new-chat'; id: string };

const STALL_SECONDS = 20;

/** Quick-prompt `/` menu floating above the composer sheet. */
export function SlashMenu({
  actions,
  activeIndex,
  reduce,
  onHover,
  onSelect,
}: {
  actions: readonly SlashAction[];
  activeIndex: number;
  reduce: boolean;
  onHover: (index: number) => void;
  onSelect: (action: SlashAction) => void;
}) {
  return (
    <motion.div
      role="listbox"
      aria-label="Quick prompts"
      initial={{ opacity: 0, y: reduce ? 0 : 6, scale: reduce ? 1 : 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: reduce ? 0 : 4, scale: reduce ? 1 : 0.98 }}
      transition={{ duration: 0.16, ease: ease.out }}
      className="surface-floating absolute right-2.5 bottom-[calc(100%-2px)] left-2.5 z-30 overflow-hidden p-1"
    >
      <div className="flex items-center justify-between px-2 pt-1 pb-1 text-2xs text-ink-faint">
        <span>Quick prompts</span>
        <span>Esc to close</span>
      </div>
      <div className="flex flex-col gap-0.5">
        {actions.map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={active}
              onMouseDown={(e) => e.preventDefault()}
              onPointerMove={() => idx !== activeIndex && onHover(idx)}
              onClick={() => onSelect(item)}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ui transition-colors',
                active ? 'bg-fill-hover text-foreground' : 'text-foreground/85',
              )}
            >
              {item.kind === 'idea' ? (
                <>
                  <item.idea.icon className="size-3.5 shrink-0 text-ink-faint" />
                  <span className="min-w-0 flex-1 truncate">{item.idea.text}</span>
                </>
              ) : item.kind === 'attach-selection' ? (
                <>
                  <QuotesIcon className="size-3.5 shrink-0 text-brand" />
                  <span className="min-w-0 flex-1 truncate">Re-attach selection</span>
                </>
              ) : (
                <>
                  <NotePencilIcon className="size-3.5 shrink-0 text-ink-faint" />
                  <span className="min-w-0 flex-1 truncate">Start a new chat</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}

/** Live Detent status strip sliding out underneath the sheet while running. */
export function TrayThinkingStatus({
  startedAt,
  status,
  reduce,
}: {
  startedAt: number | undefined;
  status: string;
  reduce: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const statusChangedAt = useRef(Date.now());
  useEffect(() => {
    statusChangedAt.current = Date.now();
  }, [status]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);
  const elapsed = startedAt !== undefined ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;
  const stalled = Math.floor((now - statusChangedAt.current) / 1000) >= STALL_SECONDS;

  return (
    <div role="status" aria-live="polite" className="flex h-8 items-center gap-2 px-2.5 text-2xs">
      <ThinkingGlyph className="text-brand" />
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={status}
            initial={{ opacity: 0, y: reduce ? 0 : 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduce ? 0 : -4 }}
            transition={{ duration: 0.16, ease: ease.out }}
            className="text-shimmer block truncate font-medium"
          >
            {status}
          </motion.span>
        </AnimatePresence>
      </div>
      <span className="dt-tnum flex shrink-0 items-center gap-1 text-2xs text-ink-faint">
        {stalled && <span>waiting ·</span>}
        <RollingText text={`${elapsed}s`} />
      </span>
    </div>
  );
}

/** Requests waiting for the agent: change a line, drop it, or restart the queue after a stop. */
export function QueueList({
  queue,
  paused,
  onEdit,
  onRemove,
  onResume,
}: {
  queue: QueuedMessage[];
  paused: boolean;
  onEdit: (id: string, prompt: string) => void;
  onRemove: (id: string) => void;
  onResume: () => void;
}) {
  const [editing, setEditing] = useState<string | undefined>();
  const [text, setText] = useState('');
  const commit = (id: string) => {
    if (text.trim()) onEdit(id, text);
    setEditing(undefined);
  };
  return (
    <ul className="flex flex-col gap-1" aria-label="Waiting requests">
      <AnimatePresence initial={false}>
        {queue.map((item, index) => (
          <motion.li
            key={item.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: ease.out }}
            className="flex min-w-0 items-center gap-1.5 rounded-xl bg-background/90 py-1 pr-1 pl-2.5 text-xs shadow-2xs ring-1 ring-line"
          >
            <span className="dt-tnum shrink-0 text-2xs text-ink-faint">{index + 1}</span>
            {editing === item.id ? (
              <input
                autoFocus
                value={text}
                maxLength={LOCAL_AGENT_PROMPT_MAX}
                aria-label="Edit the waiting request"
                className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
                onChange={(event) => setText(event.target.value)}
                onBlur={() => commit(item.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commit(item.id);
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setEditing(undefined);
                  }
                }}
              />
            ) : (
              <span className="min-w-0 flex-1 truncate text-muted-foreground" title={item.prompt}>
                {item.prompt}
              </span>
            )}
            {index === 0 && paused && (
              <button
                type="button"
                className="flex size-5 shrink-0 items-center justify-center rounded-full text-brand hover:bg-fill-hover"
                aria-label="Run the waiting requests"
                title="Run the waiting requests"
                onClick={onResume}
              >
                <PlayIcon className="size-3" weight="fill" />
              </button>
            )}
            <button
              type="button"
              className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-fill-hover hover:text-foreground"
              aria-label="Edit"
              title="Edit"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setText(item.prompt);
                setEditing(item.id);
              }}
            >
              <PencilSimpleIcon className="size-3" />
            </button>
            <button
              type="button"
              className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-fill-hover hover:text-foreground"
              aria-label="Remove"
              title="Remove"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onRemove(item.id)}
            >
              <XIcon className="size-3" />
            </button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
