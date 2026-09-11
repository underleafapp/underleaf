"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import {
  ArrowSquareOutIcon,
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretUpIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  CodeIcon,
  ColumnsIcon,
  GitDiffIcon,
  InfoIcon,
  QuotesIcon,
  RowsIcon,
  SlidersHorizontalIcon,
  TableIcon,
  TextHOneIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextTIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"

import { getDocumentSnapshotKey, loadDocumentSnapshots, type DocumentVersionSnapshot } from "@/editor/document/storage"
import {
  createDocumentDiff,
  humanizeBlockType,
  type DocumentBlockChange,
  type DiffTextToken,
  type DocumentMetadataChange,
} from "@/editor/document/diff"
import { reduceDiffNavigation } from "@/features/document-diff/navigation"
import { useDocumentStore } from "@/editor/document/store"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface DocumentDiffProps {
  editor: PlateEditor
  documentId?: string
  filePath?: string | null
  active?: boolean
}

function formatSnapshotDate(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return "Unknown date"
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date)
}

function snapshotLabel(snapshot: DocumentVersionSnapshot): string {
  const title = snapshot.label?.trim() || snapshot.title.trim() || "Untitled document"
  const type = snapshot.type === "manual_save" ? "Manual save" : "Auto-save"
  return `${title} · ${type} · ${snapshot.nodeCount} blocks · ${formatSnapshotDate(snapshot.timestamp)}`
}

function formatMetadataValue(value: unknown): string {
  if (typeof value === "string") return value || "(empty)"
  const result = JSON.stringify(value, null, 2)
  return result === undefined ? "(empty)" : result
}

function changeLabel(change: DocumentBlockChange): string {
  if (change.kind === "added") return "Added"
  if (change.kind === "removed") return "Deleted"
  if (change.kind === "moved") return "Moved"
  return change.moved ? "Changed · moved" : "Changed"
}

function badgeTone(change: DocumentBlockChange): string {
  if (change.kind === "added") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
  if (change.kind === "removed") return "bg-rose-500/15 text-rose-700 dark:text-rose-300"
  if (change.kind === "moved") return "bg-amber-500/15 text-amber-700 dark:text-amber-300"
  return "bg-sky-500/15 text-sky-700 dark:text-sky-300"
}

function BlockTypeIcon({ type }: { type?: string }) {
  switch (type) {
    case "h1":
      return <TextHOneIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "h2":
      return <TextHTwoIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return <TextHThreeIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "code_block":
      return <CodeIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "table":
    case "tr":
    case "td":
    case "th":
      return <TableIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "blockquote":
      return <QuotesIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "callout":
      return <InfoIcon className="size-3.5 text-muted-foreground shrink-0" />
    default:
      return <TextTIcon className="size-3.5 text-muted-foreground shrink-0" />
  }
}

function DiffStatBar({ summary }: { summary: { added: number; removed: number; modified: number; moved: number } }) {
  const total = summary.added + summary.removed + summary.modified + summary.moved
  if (total === 0) return null

  const totalBoxes = 5
  const addedBoxes = Math.round((summary.added / total) * totalBoxes)
  const removedBoxes = Math.round((summary.removed / total) * totalBoxes)
  const modifiedBoxes = Math.min(totalBoxes - addedBoxes - removedBoxes, Math.round(((summary.modified + summary.moved) / total) * totalBoxes))
  const emptyBoxes = Math.max(0, totalBoxes - addedBoxes - removedBoxes - modifiedBoxes)

  return (
    <div className="flex items-center gap-0.5" title={`+${summary.added} -${summary.removed} ~${summary.modified + summary.moved}`}>
      {Array.from({ length: addedBoxes }).map((_, i) => (
        <span key={`add-${i}`} className="size-2 rounded-xs bg-emerald-500 dark:bg-emerald-400" />
      ))}
      {Array.from({ length: removedBoxes }).map((_, i) => (
        <span key={`rem-${i}`} className="size-2 rounded-xs bg-rose-500 dark:bg-rose-400" />
      ))}
      {Array.from({ length: modifiedBoxes }).map((_, i) => (
        <span key={`mod-${i}`} className="size-2 rounded-xs bg-sky-500 dark:bg-sky-400" />
      ))}
      {Array.from({ length: emptyBoxes }).map((_, i) => (
        <span key={`empty-${i}`} className="size-2 rounded-xs bg-muted-foreground/30" />
      ))}
    </div>
  )
}

function InlineText({ tokens, side }: { tokens: DiffTextToken[]; side: "old" | "new" }) {
  const visible = tokens.filter((token) => token.type === "equal" || token.type === (side === "old" ? "removed" : "added"))
  return (
    <span className="whitespace-pre-wrap break-words leading-relaxed">
      {visible.map((token, index) => (
        <span
          key={`${token.type}-${index}`}
          className={cn(
            token.type === "removed" && "rounded-xs bg-rose-500/20 text-rose-950 dark:text-rose-100 px-0.5",
            token.type === "added" && "rounded-xs bg-emerald-500/25 text-emerald-950 dark:text-emerald-100 font-medium px-0.5",
          )}
        >
          {token.text}
        </span>
      ))}
    </span>
  )
}

function UnifiedDiffBlock({ change, onJump }: { change: DocumentBlockChange; onJump?: (id: string) => void }) {
  const node = change.newNode ?? change.oldNode
  const nodeType = node && typeof node === "object" && "type" in node && typeof node.type === "string" ? node.type : "block"
  const isCodeOrMath = nodeType === "code_block" || nodeType === "equation"
  const textFontClass = isCodeOrMath ? "font-mono" : "font-sans"

  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-card text-card-foreground shadow-2xs transition-all">
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/20 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <BlockTypeIcon type={nodeType} />
          <span className="font-medium text-foreground truncate">
            {humanizeBlockType(nodeType)}
          </span>
          <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", badgeTone(change))}>
            {changeLabel(change)}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-muted-foreground text-[11px]">
          {change.kind === "added" && typeof change.newIndex === "number" && <span>line {change.newIndex + 1}</span>}
          {change.kind === "removed" && typeof change.oldIndex === "number" && <span>line {change.oldIndex + 1}</span>}
          {change.kind !== "added" && change.kind !== "removed" && typeof change.newIndex === "number" && <span>line {change.newIndex + 1}</span>}
          {onJump && (
            <button
              type="button"
              onClick={() => onJump(change.id)}
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Jump to block in editor"
            >
              <ArrowSquareOutIcon className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {change.textDiff ? (
        <div className="divide-y divide-border/20 text-xs">
          <div className="flex items-stretch bg-rose-500/[0.05] dark:bg-rose-500/[0.10]">
            <div className="flex w-10 shrink-0 select-none items-center justify-between border-r border-rose-500/20 bg-rose-500/[0.08] px-2 font-mono text-[10px] text-rose-700 dark:text-rose-400">
              <span>{typeof change.oldIndex === "number" ? change.oldIndex + 1 : ""}</span>
              <span className="font-bold">−</span>
            </div>
            <div className={cn("flex-1 p-2 whitespace-pre-wrap break-words leading-relaxed", textFontClass)}>
              <InlineText tokens={change.textDiff.tokens} side="old" />
            </div>
          </div>
          <div className="flex items-stretch bg-emerald-500/[0.05] dark:bg-emerald-500/[0.10]">
            <div className="flex w-10 shrink-0 select-none items-center justify-between border-r border-emerald-500/20 bg-emerald-500/[0.08] px-2 font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
              <span>{typeof change.newIndex === "number" ? change.newIndex + 1 : ""}</span>
              <span className="font-bold">+</span>
            </div>
            <div className={cn("flex-1 p-2 whitespace-pre-wrap break-words leading-relaxed", textFontClass)}>
              <InlineText tokens={change.textDiff.tokens} side="new" />
            </div>
          </div>
        </div>
      ) : change.kind === "removed" ? (
        <div className="flex items-stretch bg-rose-500/[0.05] dark:bg-rose-500/[0.10] text-xs">
          <div className="flex w-10 shrink-0 select-none items-center justify-between border-r border-rose-500/20 bg-rose-500/[0.08] px-2 font-mono text-[10px] text-rose-700 dark:text-rose-400">
            <span>{typeof change.oldIndex === "number" ? change.oldIndex + 1 : ""}</span>
            <span className="font-bold">−</span>
          </div>
          <div className={cn("flex-1 p-2 whitespace-pre-wrap break-words leading-relaxed text-foreground/85", textFontClass)}>
            {change.oldText || "(empty block)"}
          </div>
        </div>
      ) : change.kind === "added" ? (
        <div className="flex items-stretch bg-emerald-500/[0.05] dark:bg-emerald-500/[0.10] text-xs">
          <div className="flex w-10 shrink-0 select-none items-center justify-between border-r border-emerald-500/20 bg-emerald-500/[0.08] px-2 font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
            <span>{typeof change.newIndex === "number" ? change.newIndex + 1 : ""}</span>
            <span className="font-bold">+</span>
          </div>
          <div className={cn("flex-1 p-2 whitespace-pre-wrap break-words leading-relaxed text-foreground/90", textFontClass)}>
            {change.newText || "(empty block)"}
          </div>
        </div>
      ) : (
        <div className="p-2.5 text-xs text-muted-foreground">Block properties changed.</div>
      )}
    </div>
  )
}

function SplitDiffBlock({ change, onJump }: { change: DocumentBlockChange; onJump?: (id: string) => void }) {
  const node = change.newNode ?? change.oldNode
  const nodeType = node && typeof node === "object" && "type" in node && typeof node.type === "string" ? node.type : "block"
  const isCodeOrMath = nodeType === "code_block" || nodeType === "equation"
  const textFontClass = isCodeOrMath ? "font-mono" : "font-sans"

  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-card text-card-foreground shadow-2xs transition-all">
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/20 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <BlockTypeIcon type={nodeType} />
          <span className="font-medium text-foreground truncate">
            {humanizeBlockType(nodeType)}
          </span>
          <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", badgeTone(change))}>
            {changeLabel(change)}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-muted-foreground text-[11px]">
          {onJump && (
            <button
              type="button"
              onClick={() => onJump(change.id)}
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Jump to block in editor"
            >
              <ArrowSquareOutIcon className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-border/40 text-xs">
        <div className={cn("p-2.5 whitespace-pre-wrap break-words leading-relaxed", change.kind === "removed" || change.kind === "modified" ? "bg-rose-500/[0.04] dark:bg-rose-500/[0.08]" : "bg-muted/5")}>
          <div className="mb-1 flex items-center justify-between text-[10px] font-mono text-muted-foreground border-b border-border/20 pb-0.5">
            <span>Snapshot {typeof change.oldIndex === "number" ? `#${change.oldIndex + 1}` : ""}</span>
            {change.kind !== "added" && <span className="text-rose-600 dark:text-rose-400 font-bold">−</span>}
          </div>
          <div className={textFontClass}>
            {change.textDiff ? (
              <InlineText tokens={change.textDiff.tokens} side="old" />
            ) : change.kind === "removed" ? (
              <span className="text-foreground/80">{change.oldText || "(empty block)"}</span>
            ) : change.kind === "added" ? (
              <span className="text-muted-foreground/50 italic">(not present)</span>
            ) : (
              <span className="text-foreground/80">{change.oldText}</span>
            )}
          </div>
        </div>

        <div className={cn("p-2.5 whitespace-pre-wrap break-words leading-relaxed", change.kind === "added" || change.kind === "modified" ? "bg-emerald-500/[0.04] dark:bg-emerald-500/[0.08]" : "bg-muted/5")}>
          <div className="mb-1 flex items-center justify-between text-[10px] font-mono text-muted-foreground border-b border-border/20 pb-0.5">
            <span>Working copy {typeof change.newIndex === "number" ? `#${change.newIndex + 1}` : ""}</span>
            {change.kind !== "removed" && <span className="text-emerald-600 dark:text-emerald-400 font-bold">+</span>}
          </div>
          <div className={textFontClass}>
            {change.textDiff ? (
              <InlineText tokens={change.textDiff.tokens} side="new" />
            ) : change.kind === "added" ? (
              <span className="text-foreground/90">{change.newText || "(empty block)"}</span>
            ) : change.kind === "removed" ? (
              <span className="text-muted-foreground/50 italic">(deleted)</span>
            ) : (
              <span className="text-foreground/90">{change.newText}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function BlockChange({
  change,
  viewMode,
  onJump,
}: {
  change: DocumentBlockChange
  viewMode: "unified" | "split"
  onJump?: (id: string) => void
}) {
  return (
    <article data-testid={`diff-block-${change.id}`}>
      {viewMode === "split" ? (
        <SplitDiffBlock change={change} onJump={onJump} />
      ) : (
        <UnifiedDiffBlock change={change} onJump={onJump} />
      )}
    </article>
  )
}

function MetadataChange({ change }: { change: DocumentMetadataChange }) {
  const label = change.field === "title" ? "Title" : change.field === "publishing" ? "Publishing settings" : "Variables"

  return (
    <article className="overflow-hidden rounded-lg border border-border/60 bg-card text-card-foreground shadow-2xs" data-testid={`diff-metadata-${change.field}`}>
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/20 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <SlidersHorizontalIcon className="size-3.5 text-muted-foreground" />
          <span className="font-medium text-foreground">{label}</span>
        </div>
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
          Changed
        </span>
      </div>
      <div className="divide-y divide-border/20 text-xs">
        <div className="flex items-stretch bg-rose-500/[0.05] dark:bg-rose-500/[0.10]">
          <div className="flex w-8 shrink-0 select-none items-center justify-center border-r border-rose-500/20 bg-rose-500/[0.08] px-1 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-400">
            −
          </div>
          <div className="flex-1 p-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/80">
            {formatMetadataValue(change.oldValue)}
          </div>
        </div>
        <div className="flex items-stretch bg-emerald-500/[0.05] dark:bg-emerald-500/[0.10]">
          <div className="flex w-8 shrink-0 select-none items-center justify-center border-r border-emerald-500/20 bg-emerald-500/[0.08] px-1 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
            +
          </div>
          <div className="flex-1 p-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/90">
            {formatMetadataValue(change.newValue)}
          </div>
        </div>
      </div>
    </article>
  )
}

function Summary({ summary }: { summary: { added: number; removed: number; modified: number; moved: number } }) {
  return (
    <div className="flex items-center gap-2.5">
      <DiffStatBar summary={summary} />
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
        <span className="text-emerald-700 dark:text-emerald-300">+{summary.added} added</span>
        <span className="text-rose-700 dark:text-rose-300">-{summary.removed} removed</span>
        <span className="text-sky-700 dark:text-sky-300">{summary.modified} changed</span>
        {summary.moved > 0 && <span className="text-amber-700 dark:text-amber-300">{summary.moved} moved</span>}
      </div>
    </div>
  )
}

export function DocumentDiff({ editor, documentId, filePath, active = true }: DocumentDiffProps) {
  const revision = useDocumentStore((state) => state.globalRevision)
  const title = useDocumentStore((state) => state.title)
  const publishing = useDocumentStore((state) => state.publishing)
  const variables = useDocumentStore((state) => state.variables)
  const snapshotRevision = useDocumentStore((state) => state.snapshotRevision)
  const storeFilePath = useDocumentStore((state) => state.filePath)
  const storeId = useDocumentStore((state) => state.id)

  const isStoreDoc = !documentId || documentId === storeId
  const effectiveFilePath = filePath !== undefined ? filePath : (isStoreDoc ? storeFilePath : null)
  const effectiveId = documentId ?? (isStoreDoc ? storeId : undefined)
  const snapshotKey = getDocumentSnapshotKey(effectiveFilePath, effectiveId)

  const [snapshots, setSnapshots] = React.useState<DocumentVersionSnapshot[]>([])
  const [selectedSnapshotId, setSelectedSnapshotId] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [refreshIndex, setRefreshIndex] = React.useState(0)
  const [viewMode, setViewMode] = React.useState<"unified" | "split">("unified")
  const [diffNavigation, dispatchDiffNavigation] = React.useReducer(reduceDiffNavigation, { activeIndex: 0 })
  const activeHunkIndex = diffNavigation.activeIndex

  React.useEffect(() => {
    if (!active || !snapshotKey) return
    let cancelled = false
    setLoading(true)
    setError(null)
    void loadDocumentSnapshots(snapshotKey)
      .then((nextSnapshots) => {
        if (cancelled) return
        setSnapshots(nextSnapshots)
        setSelectedSnapshotId((current) => nextSnapshots.some((snapshot) => snapshot.id === current) ? current : (nextSnapshots[0]?.id ?? ""))
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setSnapshots([])
        setSelectedSnapshotId("")
        const message = reason instanceof Error ? reason.message : "Could not load document snapshots"
        if (message.includes("401") || message.toLowerCase().includes("authentication")) {
          setError("Sign in to view and compare saved document snapshots.")
        } else {
          setError(message)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [active, snapshotKey, snapshotRevision, refreshIndex])

  const currentData = React.useMemo(() => ({
    content: editor.children,
    title,
    publishing,
    variables,
  }), [editor, revision, title, publishing, variables])
  const selectedSnapshot = snapshots.find((snapshot) => snapshot.id === selectedSnapshotId)
  const diff = selectedSnapshot ? createDocumentDiff(currentData, selectedSnapshot.data) : null

  React.useEffect(() => {
    dispatchDiffNavigation({ type: "reset", count: diff?.changes.length ?? 0 })
  }, [diff?.changes.length, selectedSnapshotId])

  const handleJumpToEditor = React.useCallback((blockId: string) => {
    const el = document.querySelector(`[data-block-id="${blockId}"]`) || document.getElementById(blockId)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      el.classList.add("ring-2", "ring-primary", "transition-all")
      setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 2000)
    }
  }, [])

  const nextHunk = () => {
    if (diff?.changes.length) {
      const nextState = reduceDiffNavigation(diffNavigation, { type: "next", count: diff.changes.length })
      dispatchDiffNavigation({ type: "next", count: diff.changes.length })
      const target = diff.changes[nextState.activeIndex]
      if (target) {
        document.querySelector(`[data-testid="diff-block-${target.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      }
    }
  }

  const prevHunk = () => {
    if (diff?.changes.length) {
      const previousState = reduceDiffNavigation(diffNavigation, { type: "previous", count: diff.changes.length })
      dispatchDiffNavigation({ type: "previous", count: diff.changes.length })
      const target = diff.changes[previousState.activeIndex]
      if (target) {
        document.querySelector(`[data-testid="diff-block-${target.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      }
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent" data-testid="document-diff">
      <header className="shrink-0 border-b border-border/60 px-4 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <GitDiffIcon className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Diff</h2>
              <p className="text-[11px] text-muted-foreground">Review working changes against a saved snapshot.</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {diff?.valid && diff.changes.length > 0 && (
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="hidden sm:inline font-mono text-[10px]">
                  {activeHunkIndex + 1}/{diff.changes.length}
                </span>
                <button
                  type="button"
                  onClick={prevHunk}
                  className="rounded p-1 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Previous change"
                  aria-label="Previous change"
                >
                  <CaretUpIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={nextHunk}
                  className="rounded p-1 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Next change"
                  aria-label="Next change"
                >
                  <CaretDownIcon className="size-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setRefreshIndex((i) => i + 1)}
              disabled={loading}
              title="Refresh snapshots"
              aria-label="Refresh snapshots"
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 transition-colors cursor-pointer"
            >
              <ArrowsClockwiseIcon className={loading ? "size-4 animate-spin" : "size-4"} />
            </button>
          </div>
        </div>

        {/* Snapshot picker & controls strip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/30">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <select
              id="diff-snapshot-select"
              aria-label="Compare with snapshot"
              value={selectedSnapshotId}
              onChange={(event) => setSelectedSnapshotId(event.target.value)}
              disabled={loading || snapshots.length === 0}
              className="h-8 w-full appearance-none truncate rounded-lg border border-border/60 bg-muted/30 py-1 pr-7 pl-2.5 text-xs font-medium text-foreground outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {snapshots.length === 0 ? (
                <option value="">No saved snapshots</option>
              ) : (
                snapshots.map((snapshot) => (
                  <option key={snapshot.id} value={snapshot.id}>
                    {snapshotLabel(snapshot)}
                  </option>
                ))
              )}
            </select>
            <CaretDownIcon className="pointer-events-none absolute right-2 top-2.5 size-3.5 text-muted-foreground" />
          </div>

          <div className="flex items-center rounded-lg border border-border/50 bg-muted/30 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("unified")}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer",
                viewMode === "unified" ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
              )}
              title="Unified inline view"
            >
              <RowsIcon className="size-3.5" />
              <span>Unified</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("split")}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer",
                viewMode === "split" ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
              )}
              title="Split side-by-side view"
            >
              <ColumnsIcon className="size-3.5" />
              <span>Split</span>
            </button>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-3 p-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border/60 p-8 text-xs text-muted-foreground">
              <CircleNotchIcon className="size-4 animate-spin" /> Loading snapshots…
            </div>
          )}

          {!loading && error && (
            <div role="alert" className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-700 dark:text-rose-300">
              <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && snapshots.length === 0 && (
            <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-border/60 p-8 text-center bg-muted/10">
              <GitDiffIcon className="size-6 text-muted-foreground/60" />
              <p className="text-xs font-medium text-foreground">No saved snapshots yet</p>
              <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
                Snapshots are created automatically while editing, or press Save to create a version snapshot.
              </p>
            </div>
          )}

          {!loading && !error && selectedSnapshot && diff && !diff.valid && (
            <div role="alert" className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-700 dark:text-rose-300">
              <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{diff.error ?? "The selected snapshot could not be compared."}</span>
            </div>
          )}

          {!loading && !error && selectedSnapshot && diff?.valid && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-muted/20 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">Working tree</p>
                  <p className="truncate text-[11px] text-muted-foreground">vs. {snapshotLabel(selectedSnapshot)}</p>
                </div>
                <Summary summary={diff.summary} />
              </div>

              {!diff.hasChanges ? (
                <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-border/60 p-8 text-center bg-muted/5">
                  <CheckCircleIcon className="size-6 text-emerald-600 dark:text-emerald-400" />
                  <p className="text-xs font-medium text-foreground">No changes</p>
                  <p className="text-[11px] text-muted-foreground">The working document matches this snapshot.</p>
                </div>
              ) : (
                <div className="grid gap-4">
                  {diff.metadataChanges.length > 0 && (
                    <section className="grid gap-2" aria-label="Document metadata changes">
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <SlidersHorizontalIcon className="size-3.5" />
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider">Document metadata</h3>
                      </div>
                      {diff.metadataChanges.map((change) => (
                        <MetadataChange key={change.field} change={change} />
                      ))}
                    </section>
                  )}
                  {diff.changes.length > 0 && (
                    <section className="grid gap-2.5" aria-label="Content changes">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                          <GitDiffIcon className="size-3.5" />
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider">Content changes</h3>
                        </div>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {diff.changes.length} {diff.changes.length === 1 ? "block" : "blocks"}
                        </span>
                      </div>
                      {diff.changes.map((change, idx) => {
                        const showSectionHeading = change.sectionHeading && (idx === 0 || diff.changes[idx - 1]?.sectionHeading !== change.sectionHeading)
                        return (
                          <React.Fragment key={`${change.kind}-${change.id}`}>
                            {showSectionHeading && (
                              <div className="flex items-center gap-2 rounded-md border border-border/40 bg-muted/40 px-3 py-1 text-[11px] font-mono text-muted-foreground">
                                <span className="text-primary/70 font-semibold select-none">@@</span>
                                <span className="font-sans font-medium text-foreground truncate">{change.sectionHeading}</span>
                                <span className="text-primary/70 font-semibold select-none">@@</span>
                              </div>
                            )}
                            <BlockChange change={change} viewMode={viewMode} onJump={handleJumpToEditor} />
                          </React.Fragment>
                        )
                      })}
                    </section>
                  )}
                </div>
              )}
            </>
          )}

          {!loading && !error && snapshots.length > 0 && !selectedSnapshot && (
            <Button variant="outline" size="sm" onClick={() => setSelectedSnapshotId(snapshots[0]?.id ?? "")}>
              Select a snapshot
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
