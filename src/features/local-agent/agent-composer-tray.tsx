import { useEffect, useRef, useState } from 'react';
import { PencilSimpleIcon, PlayIcon, XIcon } from '@underleaf/document-export/product-icons';
import { AnimatePresence, motion } from 'motion/react';
import { LOCAL_AGENT_PROMPT_MAX } from '@underleaf/contracts/agent/local-agent';

import { ease } from '@/components/detent/lib/motion';
import { RollingText } from '@/components/detent/ui/RollingText';
import { ThinkingGlyph } from '@/components/detent/ui/ThinkingGlyph';

import type { QueuedMessage } from './local-agent-store';

const STALL_SECONDS = 20;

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
                <PlayIcon className="size-3" />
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
