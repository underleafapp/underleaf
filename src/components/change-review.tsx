import { useState } from "react"
import { Check, X, ChevronDown, ChevronUp, Expand, Minimize2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ChangeDiff, type ChangeRecord } from "@/components/change-diff"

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
  const [expanded, setExpanded] = useState(true)
  const [fullView, setFullView] = useState(false)

  const added = changes.filter(c => c.operation === "added")
  const removed = changes.filter(c => c.operation === "removed")
  const modified = changes.filter(c => c.operation === "modified")

  const summaryParts: string[] = []
  if (added.length) summaryParts.push(`${added.length} added`)
  if (removed.length) summaryParts.push(`${removed.length} removed`)
  if (modified.length) summaryParts.push(`${modified.length} modified`)

  const summary = `${changes.length} change${changes.length > 1 ? "s" : ""}${summaryParts.length ? ` (${summaryParts.join(", ")})` : ""}`

  const body = (
    <div className={cn(fullView ? "space-y-2" : "space-y-0.5")}>
      {changes.map((change) => (
        <div key={change.id} className="flex items-center gap-1 rounded-md group">
          <div className="flex-1 min-w-0">
            <ChangeDiff change={change} />
          </div>
        </div>
      ))}
    </div>
  )

  return (
    <>
      <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            {summary}
          </button>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => setFullView(!fullView)}
              title={fullView ? "Compact view" : "Full width view"}
            >
              {fullView ? <Minimize2 className="size-3" /> : <Expand className="size-3" />}
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={onRejectAll}
              className="text-destructive"
            >
              <X className="size-3" />
              Reject all
            </Button>
            <Button
              variant="default"
              size="xs"
              onClick={onAcceptAll}
            >
              <Check className="size-3" />
              Accept all
            </Button>
          </div>
        </div>
        {expanded && (
          <div className={cn("px-3 pb-2", fullView && "fixed inset-0 z-50 flex flex-col bg-card overflow-auto p-4")}>
            {fullView && (
              <div className="flex items-center justify-between mb-4">
                <span className="text-sm font-medium">{summary}</span>
                <Button variant="ghost" size="icon-sm" onClick={() => setFullView(false)}>
                  <Minimize2 className="size-4" />
                </Button>
              </div>
            )}
            {body}
          </div>
        )}
      </div>
    </>
  )
}
