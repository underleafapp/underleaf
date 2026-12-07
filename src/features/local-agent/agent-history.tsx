import { useState } from 'react';
import { ClockCounterClockwiseIcon, TrashIcon } from '@phosphor-icons/react';
import { LOCAL_AGENT_NAMES } from '@underleaf/contracts/agent/local-agent';

import { InputGroupButton } from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatRelativeTime } from '@/lib/use-relative-time';
import type { SavedChat } from './chat-history';

/**
 * The button beside the composer that lists this document's earlier
 * conversations. Picking one reopens it to read or carry on; the one that is
 * open is marked.
 */
export function AgentHistory({ chats, current, disabled, onOpen, onDelete }: {
  chats: SavedChat[];
  /** The open conversation, saved or not. */
  current?: SavedChat;
  disabled: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rows = current ? [current, ...chats.filter((chat) => chat.id !== current.id)] : chats;
  if (rows.length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<InputGroupButton size="icon-sm" className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Chat history" title="Chat history" />}>
        <ClockCounterClockwiseIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="w-72 p-1">
        <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">Earlier chats in this document</p>
        <ul className="flex max-h-72 flex-col overflow-y-auto overscroll-contain [scrollbar-width:thin]">
          {rows.map((chat) => {
            const active = chat.id === current?.id;
            return (
              <li key={chat.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  disabled={disabled && !active}
                  aria-current={active ? 'true' : undefined}
                  className="flex min-w-0 flex-1 flex-col items-start rounded-md px-2 py-1.5 text-left text-ui hover:bg-fill-hover disabled:opacity-50 aria-[current]:bg-fill-selected"
                  onClick={() => { if (!active) onOpen(chat.id); setOpen(false); }}
                >
                  <span className="w-full truncate">{chat.title}</span>
                  <span className="text-2xs text-muted-foreground">{LOCAL_AGENT_NAMES[chat.agent]} · {formatRelativeTime(chat.updatedAt)}</span>
                </button>
                <button
                  type="button"
                  disabled={disabled && active}
                  className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-fill-pressed hover:text-foreground focus-visible:opacity-100 disabled:hidden"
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
      </PopoverContent>
    </Popover>
  );
}
