import { useState } from "react"
import { CheckIcon, XIcon, CaretDownIcon, CaretUpIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { ChangeDiff, type ChangeRecord } from "@/components/change-diff"
import { modDisplay } from "@/lib/platform"

interface ChangeReviewProps {
  changes: ChangeRecord[]
  onAcceptAll: () => void
  onRejectAll: () => void
}

export function ChangeReview({
  changes,
  onAcceptAll,
  onRejectAll,
}: ChangeReviewProps) {
  const [expanded, setExpanded] = useState(false)

  const added = changes.filter(c => c.operation === "added")
  const removed = changes.filter(c => c.operation === "removed")
  const modified = changes.filter(c => c.operation === "modified")
  const reordered = changes.filter(c => c.operation === "reordered")

  const summaryParts: string[] = []
  if (added.length) summaryParts.push(`+${added.length}`)
  if (removed.length) summaryParts.push(`-${removed.length}`)
  if (modified.length) summaryParts.push(`~${modified.length}`)
  if (reordered.length) summaryParts.push(`↻${reordered.length}`)

  const summary = `${changes.length} change${changes.length > 1 ? "s" : ""}${summaryParts.length ? ` (${summaryParts.join(", ")})` : ""}`

  return (
    <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? <CaretUpIcon className="size-3" /> : <CaretDownIcon className="size-3" />}
          {summary}
        </button>
        <div className="flex items-center">
          <Button
            variant="outline"
            size="xs"
            onClick={onRejectAll}
            className="rounded-r-none border-r-0 shrink-0"
          >
            <XIcon weight="regular" className="size-3" />
            <span>Undo</span>
            <kbd className="hidden sm:inline ml-1 inline-flex items-center gap-0.5 text-[10px] text-muted-foreground font-sans">{modDisplay("Cmd+Z")}</kbd>
          </Button>
          <div className="w-px self-stretch bg-border shrink-0" />
          <Button
            variant="outline"
            size="xs"
            onClick={onAcceptAll}
            className="rounded-l-none bg-green-500/10 text-green-600 hover:bg-green-500/20 dark:bg-green-500/20 dark:text-green-400 dark:hover:bg-green-500/30 border-green-500/20 shrink-0"
          >
            <CheckIcon weight="regular" className="size-3" />
            <span>Keep</span>
            <kbd className="hidden sm:inline ml-1 inline-flex items-center gap-0.5 text-[10px] text-green-600/60 dark:text-green-400/60 font-sans">{modDisplay("Cmd+Y")}</kbd>
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="px-3 pb-2 space-y-1">
          {changes.map((change) => (
            <ChangeDiff key={change.id} change={change} />
          ))}
        </div>
      )}
    </div>
  )
}
