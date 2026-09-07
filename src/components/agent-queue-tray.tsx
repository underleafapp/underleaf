import { useState } from "react"
import {
  CaretUpIcon,
  CaretDownIcon,
  TrashIcon,
  PencilSimpleIcon,
  PaperclipIcon,
  PlayIcon,
  LightningIcon,
  ClockCounterClockwiseIcon,
  ArrowCounterClockwiseIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
  XIcon,
  CheckIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { QueuedSubmission, TurnSteer } from "@/types/agent-protocol"

export interface AgentQueueTrayProps {
  submissions: QueuedSubmission[]
  pendingSteers?: TurnSteer[]
  activeTurnId: string | null
  isBusy: boolean
  isDrainingPaused: boolean
  pauseReason: "conflict" | "turn_failed" | "turn_cancelled" | null
  lastRemovedItem: QueuedSubmission | null
  onEdit: (submissionId: string, updates: { message?: string }) => Promise<boolean>
  onRemove: (submissionId: string) => Promise<boolean>
  onRestore: (submissionId: string) => Promise<boolean>
  onReorder: (orderedSubmissionIds: string[]) => Promise<boolean>
  onSteerNow: (submission: QueuedSubmission) => Promise<void>
  onRunNext: (submissionId?: string) => Promise<boolean>
  onResumeDraining: () => void
  className?: string
}

export function AgentQueueTray({
  submissions = [],
  pendingSteers = [],
  activeTurnId,
  isBusy,
  isDrainingPaused,
  pauseReason,
  lastRemovedItem,
  onEdit,
  onRemove,
  onRestore,
  onReorder,
  onSteerNow,
  onRunNext,
  onResumeDraining,
  className,
}: AgentQueueTrayProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState("")
  const [actionInFlight, setActionInFlight] = useState<string | null>(null)

  const pendingSubmissions = (submissions ?? [])
    .filter((s): s is QueuedSubmission => Boolean(s && s.status === "pending"))
    .sort((a, b) => a.position - b.position)

  const count = pendingSubmissions.length
  const hasSteers = (pendingSteers ?? []).length > 0

  if (count === 0 && !hasSteers && !lastRemovedItem && !isDrainingPaused) {
    return null
  }

  const handleStartEdit = (sub: QueuedSubmission) => {
    setEditingId(sub.id)
    setEditText(sub.message)
  }

  const handleSaveEdit = async (submissionId: string) => {
    if (!editText.trim()) return
    setActionInFlight(submissionId)
    try {
      const ok = await onEdit(submissionId, { message: editText.trim() })
      if (ok) {
        setEditingId(null)
      }
    } finally {
      setActionInFlight(null)
    }
  }

  const handleCancelEdit = () => {
    setEditingId(null)
    setEditText("")
  }

  const handleMove = async (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= pendingSubmissions.length) return

    const newOrder = [...pendingSubmissions]
    const [moved] = newOrder.splice(index, 1)
    newOrder.splice(targetIndex, 0, moved)

    await onReorder(newOrder.map((s) => s.id))
  }

  return (
    <div
      aria-label="Queued message"
      className={cn("flex flex-col text-xs select-none transition-all duration-200", className)}
    >
      {/* Top compact bar / pill */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-muted/60 dark:bg-muted/40 backdrop-blur-sm border-t border-border/50 rounded-t-lg">
        <div className="flex items-center gap-2 overflow-hidden">
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className="flex items-center gap-1.5 font-medium text-foreground hover:text-foreground/80 transition-colors focus:outline-none"
            aria-expanded={isOpen}
          >
            <ClockCounterClockwiseIcon className="size-3.5 text-muted-foreground" />
            <span>Queued</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] h-4 font-mono">
              {count}
            </Badge>
            {isOpen ? (
              <CaretDownIcon className="size-3 text-muted-foreground" />
            ) : (
              <CaretUpIcon className="size-3 text-muted-foreground" />
            )}
          </button>

          {hasSteers && (
            <span className="flex items-center gap-1 text-[11px] text-amber-500 dark:text-amber-400 font-medium">
              <SpinnerGapIcon className="size-3 animate-spin" />
              <span>Steering active turn…</span>
            </span>
          )}

          {isDrainingPaused && (
            <span className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium truncate">
              <WarningCircleIcon className="size-3.5 shrink-0" />
              <span className="truncate">
                {pauseReason === "conflict"
                  ? "Paused (document conflict)"
                  : pauseReason === "turn_failed"
                    ? "Paused after error"
                    : pauseReason === "turn_cancelled"
                      ? "Paused after cancellation"
                      : "Paused"}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {lastRemovedItem && (
            <button
              type="button"
              onClick={() => onRestore(lastRemovedItem.id)}
              className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium"
            >
              <ArrowCounterClockwiseIcon className="size-3" />
              <span>Undo remove</span>
            </button>
          )}

          {isDrainingPaused && pauseReason !== "conflict" && (
            <Button
              size="sm"
              variant="outline"
              onClick={onResumeDraining}
              className="h-5 px-2 text-[10px] gap-1"
            >
              <PlayIcon className="size-2.5" />
              Resume
            </Button>
          )}

          {!isBusy && count > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onRunNext()}
              className="h-5 px-2 text-[10px] gap-1 bg-accent/20 hover:bg-accent/30 text-accent-foreground font-medium"
            >
              <PlayIcon className="size-2.5" />
              Run next
            </Button>
          )}
        </div>
      </div>

      {/* Expandable drawer with ordered list */}
      {isOpen && (
        <div className="border-t border-border/40 bg-background/95 dark:bg-background/90 divide-y divide-border/30 max-h-56 overflow-y-auto shadow-inner">
          {pendingSubmissions.length === 0 ? (
            <div className="p-4 text-center text-muted-foreground text-xs">No queued messages.</div>
          ) : (
            pendingSubmissions.map((sub, index) => {
              const isEditing = editingId === sub.id
              const isBusyWithThis = actionInFlight === sub.id

              return (
                <div
                  key={sub.id}
                  className="flex items-start justify-between gap-3 p-2.5 hover:bg-muted/30 transition-colors group"
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <span className="font-mono text-[10px] text-muted-foreground w-4 text-right pt-0.5 shrink-0">
                      {index + 1}.
                    </span>

                    {isEditing ? (
                      <div className="flex-1 flex flex-col gap-1.5">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="w-full text-xs p-1.5 rounded border border-border bg-background resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                          rows={2}
                          autoFocus
                        />
                        <div className="flex items-center gap-1.5 justify-end">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={handleCancelEdit}
                            className="h-5 px-2 text-[10px]"
                          >
                            <XIcon className="size-3 mr-1" />
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="default"
                            disabled={!editText.trim() || isBusyWithThis}
                            onClick={() => handleSaveEdit(sub.id)}
                            className="h-5 px-2 text-[10px]"
                          >
                            <CheckIcon className="size-3 mr-1" />
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-foreground font-normal break-words whitespace-pre-wrap line-clamp-3">
                          {sub.message}
                        </p>
                        {sub.attachments && sub.attachments.length > 0 && (
                          <div className="flex items-center gap-1 mt-1 text-[10px] text-muted-foreground">
                            <PaperclipIcon className="size-3" />
                            <span>
                              {sub.attachments.length} {sub.attachments.length === 1 ? "file" : "files"}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-1 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                      {/* Reorder Up/Down */}
                      <div className="flex flex-col">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => handleMove(index, "up")}
                          className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none"
                          title="Move up"
                        >
                          <CaretUpIcon className="size-3" />
                        </button>
                        <button
                          type="button"
                          disabled={index === pendingSubmissions.length - 1}
                          onClick={() => handleMove(index, "down")}
                          className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none"
                          title="Move down"
                        >
                          <CaretDownIcon className="size-3" />
                        </button>
                      </div>

                      {/* Steer Now button (while active) */}
                      {activeTurnId && (
                        <button
                          type="button"
                          onClick={() => onSteerNow(sub)}
                          className="p-1 rounded text-amber-600 hover:text-amber-500 hover:bg-amber-500/10 transition-colors"
                          title="Steer active turn with this prompt"
                        >
                          <LightningIcon className="size-3.5" />
                        </button>
                      )}

                      {/* Run Next button (while idle) */}
                      {!isBusy && (
                        <button
                          type="button"
                          onClick={() => onRunNext(sub.id)}
                          className="p-1 rounded text-primary hover:bg-primary/10 transition-colors"
                          title="Run this prompt now"
                        >
                          <PlayIcon className="size-3.5" />
                        </button>
                      )}

                      {/* Edit button */}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(sub)}
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                        title="Edit prompt"
                      >
                        <PencilSimpleIcon className="size-3.5" />
                      </button>

                      {/* Remove button */}
                      <button
                        type="button"
                        onClick={() => onRemove(sub.id)}
                        className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                        title="Remove from queue"
                      >
                        <TrashIcon className="size-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
