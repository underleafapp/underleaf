import { useMemo, useState } from 'react';
import { ClockCounterClockwiseIcon, MagnifyingGlassIcon, TrashIcon } from '@phosphor-icons/react';
import { LOCAL_AGENT_NAMES } from '@underleaf/contracts/agent/local-agent';
import { motion } from 'motion/react';

import { AgentProviderMark } from '@/components/detent/components/prompt-tray/ProviderMarks';
import { press } from '@/components/detent/lib/motion';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatRelativeTime } from '@/lib/use-relative-time';
import { cn } from '@/lib/utils';

import type { SavedChat } from './chat-history';

/**
 * The button beside the composer that lists this document's earlier
 * conversations. Picking one reopens it to read or carry on; the one that is
 * open is marked.
 */
export function AgentHistory({
  chats,
  current,
  disabled,
  onOpen,
  onDelete,
}: {
  chats: SavedChat[];
  /** The open conversation, saved or not. */
  current?: SavedChat;
  disabled: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rows = useMemo(
    () => (current ? [current, ...chats.filter((chat) => chat.id !== current.id)] : chats),
    [chats, current],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (chat) =>
        chat.title.toLowerCase().includes(q) || LOCAL_AGENT_NAMES[chat.agent].toLowerCase().includes(q),
    );
  }, [query, rows]);

  if (rows.length === 0) return null;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger
        render={
          <motion.button
            type="button"
            whileTap={press}
            aria-label="Chat history"
            title="Chat history"
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-fill-hover aria-expanded:text-foreground"
          />
        }
      >
        <ClockCounterClockwiseIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" side="top" sideOffset={8} className="w-72 p-1">
        <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
          <p className="text-2xs font-medium text-ink-faint">Earlier chats in this document</p>
          <span className="dt-tnum text-2xs text-ink-faint">{rows.length}</span>
        </div>
        {rows.length > 5 && (
          <div className="px-1 pb-1.5">
            <label className="flex h-7 items-center gap-1.5 rounded-md bg-secondary px-2 text-xs text-foreground ring-1 ring-line focus-within:ring-line-strong">
              <MagnifyingGlassIcon className="size-3 shrink-0 text-ink-faint" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter chats…"
                aria-label="Filter earlier chats"
                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-ink-faint"
              />
            </label>
          </div>
        )}
        {filtered.length === 0 ? (
          <p className="py-5 text-center text-xs text-ink-faint">No matching chats</p>
        ) : (
          <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {filtered.map((chat) => {
              const active = chat.id === current?.id;
              return (
                <li key={chat.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    disabled={disabled && !active}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left text-ui transition-colors hover:bg-fill-hover disabled:opacity-50',
                      active && 'bg-fill-selected',
                    )}
                    onClick={() => {
                      if (!active) onOpen(chat.id);
                      setOpen(false);
                    }}
                  >
                    <AgentProviderMark
                      agent={chat.agent}
                      className={cn('mt-0.5 size-3.5 shrink-0', active ? 'text-brand' : 'text-ink-faint')}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="w-full truncate font-medium text-foreground">{chat.title}</span>
                      <span className="dt-tnum text-2xs text-muted-foreground">
                        {LOCAL_AGENT_NAMES[chat.agent]} · {formatRelativeTime(chat.updatedAt)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled && active}
                    className="mr-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-fill-pressed hover:text-foreground focus-visible:opacity-100 disabled:hidden"
                    aria-label={`Delete “${chat.title}”`}
                    title="Delete"
                    onClick={() => onDelete(chat.id)}
                  >
                    <TrashIcon className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
