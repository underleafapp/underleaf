import { SearchField } from '@/components/ui/search-field';
import { IconButton } from '@/components/ui/icon-button';
import { Button } from '@/components/ui/button';
import { useMemo, useState } from 'react';
import { ChatsIcon, TrashIcon } from '@underleaf/document-export/product-icons';
import { LOCAL_AGENT_NAMES } from '@underleaf/contracts/agent/local-agent';

import { AgentProviderMark } from '@/components/detent/components/prompt-tray/ProviderMarks';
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
          <Button variant="ghost" size="icon-sm"
            type="button"
            aria-label="Chat history"
            title="Chat history"
            className="text-muted-foreground hover:text-foreground"
          />
        }
      >
        <ChatsIcon className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" sideOffset={6} className="w-72 p-1">
        <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
          <p className="text-2xs font-medium text-ink-faint">Earlier chats in this document</p>
          <span className="dt-tnum text-2xs text-ink-faint">{rows.length}</span>
        </div>
        {rows.length > 5 && (
          <div className="px-1 pb-1.5">
            <SearchField
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter chats…"
                aria-label="Filter earlier chats"
              />

          </div>
        )}
        {filtered.length === 0 ? (
          <p className="py-5 text-center text-xs text-muted-foreground">No matching chats</p>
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
                      'ui-focus flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1.5 text-left text-ui transition-colors hover:bg-fill-hover disabled:opacity-50',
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
                  <IconButton size="xs" className="mr-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:hidden"
                    type="button"
                    disabled={disabled && active}
                    aria-label={`Delete “${chat.title}”`}
                    tooltip="Delete"
                    onClick={() => onDelete(chat.id)}
                  >
                    <TrashIcon className="size-3.5" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
