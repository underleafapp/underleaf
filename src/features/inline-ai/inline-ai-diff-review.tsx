import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { CaretDownIcon, CaretUpIcon, CheckIcon, SparkleIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { diffInlineText } from "@/editor/document/diff"
import { cn } from "@/lib/utils"

export interface InlineAiDiffReviewProps {
  original: string
  proposed: string
  /** Optional rendered SVG markup shown below the source diff (e.g. a mermaid preview). */
  preview?: string
  onAccept: () => void
  onReject: () => void
}
export function InlineAiDiffReview({
  original,
  proposed,
  preview,
  onAccept,
  onReject,
}: InlineAiDiffReviewProps) {
  const [expanded, setExpanded] = useState(true)
  const [viewMode, setViewMode] = useState<"inline" | "stacked">("inline")
  const textDiff = useMemo(() => diffInlineText(original, proposed), [original, proposed])
  const reviewRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    reviewRef.current?.focus()
  }, [])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault()
      onAccept()
    } else if (event.key === "Escape") {
      event.preventDefault()
      onReject()
    }
  }

  return (
    <div
      className="overflow-hidden rounded-xl border border-border/70 bg-card/95 text-card-foreground shadow-xs backdrop-blur-xs transition-all"
      data-testid="inline-ai-diff-review"
      onKeyDown={handleKeyDown}
      ref={reviewRef}
      tabIndex={-1}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/30 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-foreground transition-colors hover:text-primary"
          >
            <SparkleIcon className="size-3.5 shrink-0 text-amber-500" weight="fill" />
            <span className="truncate">AI suggestion</span>
            {expanded ? <CaretUpIcon className="size-3 text-muted-foreground" /> : <CaretDownIcon className="size-3 text-muted-foreground" />}
          </button>
          {expanded && (original || proposed) && (
            <div className="flex items-center rounded-md border border-border/50 bg-background/80 p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setViewMode("inline")}
                className={cn(
                  "rounded px-1.5 py-0.5 font-medium transition-colors",
                  viewMode === "inline" ? "bg-muted text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
                )}
                title="Inline changes"
              >
                Inline
              </button>
              <button
                type="button"
                onClick={() => setViewMode("stacked")}
                className={cn(
                  "rounded px-1.5 py-0.5 font-medium transition-colors",
                  viewMode === "stacked" ? "bg-muted text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
                )}
                title="Split comparison"
              >
                Split
              </button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="xs"
            onClick={onReject}
            className="h-6 rounded-md px-2 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            title="Reject changes (Esc)"
          >
            <XIcon weight="bold" className="size-3" />
            <span>Reject</span>
            <kbd className="ml-1 hidden font-mono text-[9px] text-muted-foreground/70 sm:inline-block">esc</kbd>
          </Button>
          <Button
            variant="default"
            size="xs"
            onClick={onAccept}
            className="h-6 rounded-md bg-emerald-600 px-2 text-[11px] text-white shadow-2xs hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            title="Keep changes (⌘Enter)"
          >
            <CheckIcon weight="bold" className="size-3" />
            <span>Keep</span>
            <kbd className="ml-1 hidden font-mono text-[9px] text-white/80 sm:inline-block">⌘↵</kbd>
          </Button>
        </div>
      </div>
      {expanded && (original || proposed) && (
        <div className="space-y-2 p-3 text-xs leading-relaxed">
          {viewMode === "inline" ? (
            <div className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border/40 bg-muted/10 p-2.5 font-sans selection:bg-primary/20">
              {textDiff.tokens.map((token, index) => {
                if (token.type === "removed") {
                  return <span key={index} className="rounded-xs bg-rose-500/15 px-0.5 text-rose-800 line-through decoration-rose-500/60 decoration-1 dark:text-rose-200">{token.text}</span>
                }
                if (token.type === "added") {
                  return <span key={index} className="rounded-xs bg-emerald-500/20 px-0.5 font-medium text-emerald-900 dark:text-emerald-100">{token.text}</span>
                }
                return <span key={index} className="text-foreground/90">{token.text}</span>
              })}
            </div>
          ) : (
            <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
              {original && (
                <div className="overflow-hidden rounded-lg border border-rose-500/20 bg-rose-500/[0.04] p-2.5">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">Original</div>
                  <div className="whitespace-pre-wrap break-words font-sans text-foreground/80">
                    {textDiff.tokens.filter((token) => token.type === "equal" || token.type === "removed").map((token, index) => (
                      <span key={index} className={token.type === "removed" ? "rounded-xs bg-rose-500/20 px-0.5 text-rose-900 dark:text-rose-100" : ""}>{token.text}</span>
                    ))}
                  </div>
                </div>
              )}
              {proposed && (
                <div className="overflow-hidden rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] p-2.5">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Proposed</div>
                  <div className="whitespace-pre-wrap break-words font-sans text-foreground/90">
                    {textDiff.tokens.filter((token) => token.type === "equal" || token.type === "added").map((token, index) => (
                      <span key={index} className={token.type === "added" ? "rounded-xs bg-emerald-500/25 px-0.5 font-medium text-emerald-950 dark:text-emerald-100" : ""}>{token.text}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {preview && (
            <div className="overflow-hidden rounded-lg border border-border/50 bg-white p-2 dark:bg-black/40">
              <div className="svg-fit" dangerouslySetInnerHTML={{ __html: preview }} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
