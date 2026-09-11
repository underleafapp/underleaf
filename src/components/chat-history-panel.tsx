"use client"

import { ArrowClockwiseIcon, ChatCircleTextIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { useChatSessions } from "@/hooks/use-chat-sessions"
import type { SessionListItem } from "@/types/session"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export interface ChatHistoryPanelProps {
  draftId?: string
  activeSessionId?: string | null
  onSelectSession: (sessionId: string) => void
  onNewChat: () => void
}

function formatSessionDate(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ""

  const today = new Date()
  const isToday = date.toDateString() === today.toDateString()
  if (isToday) {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date)
  }

  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday"

  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" }).format(date)
}

function SessionRow({ session, active, onSelect }: { session: SessionListItem; active: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer",
        active
          ? "bg-accent text-foreground"
          : "text-foreground/80 hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <ChatCircleTextIcon className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{session.title || "Untitled chat"}</span>
        <span className="mt-0.5 block text-[11px] text-muted-foreground">{formatSessionDate(session.updatedAt)}</span>
      </span>
    </button>
  )
}

export function ChatHistoryPanel({ draftId, activeSessionId, onSelectSession, onNewChat }: ChatHistoryPanelProps) {
  const { data: sessions = [], isLoading, isError, refetch } = useChatSessions(draftId)

  return (
    <section aria-label="Chat history" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-4 pb-3 pt-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Chat history</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Conversations for this document</p>
          </div>
          <Button type="button" variant="outline" size="xs" onClick={onNewChat}>
            New chat
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 px-3 py-8 text-xs text-muted-foreground" role="status">
            <SpinnerGapIcon className="size-3.5 animate-spin" />
            Loading history…
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <p className="text-xs text-muted-foreground">Couldn’t load chat history.</p>
            <Button type="button" variant="ghost" size="xs" onClick={() => void refetch()}>
              <ArrowClockwiseIcon className="size-3.5" />
              Try again
            </Button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
            <ChatCircleTextIcon className="size-6 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground/80">No previous chats</p>
            <p className="max-w-[18rem] text-xs leading-relaxed text-muted-foreground">Start a conversation with the agent and it will appear here.</p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {sessions.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                active={session.id === activeSessionId}
                onSelect={() => onSelectSession(session.id)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
