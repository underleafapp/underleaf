"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import { ArrowsClockwiseIcon, ArrowsDownUpIcon, CheckCircleIcon, CircleNotchIcon, GitDiffIcon, WarningCircleIcon } from "@phosphor-icons/react"

import { getDocumentSnapshotKey, loadDocumentSnapshots, type DocumentVersionSnapshot } from "@/editor/document/storage"
import { createDocumentDiff, type DocumentBlockChange, type DiffTextToken, type DocumentMetadataChange } from "@/editor/document/diff"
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

function changeTone(change: DocumentBlockChange): string {
  if (change.kind === "added") return "border-emerald-500/60 bg-emerald-500/5"
  if (change.kind === "removed") return "border-red-500/60 bg-red-500/5"
  if (change.kind === "moved") return "border-amber-500/60 bg-amber-500/5"
  return "border-sky-500/60 bg-sky-500/5"
}

function badgeTone(change: DocumentBlockChange): string {
  if (change.kind === "added") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
  if (change.kind === "removed") return "bg-red-500/15 text-red-700 dark:text-red-300"
  if (change.kind === "moved") return "bg-amber-500/15 text-amber-700 dark:text-amber-300"
  return "bg-sky-500/15 text-sky-700 dark:text-sky-300"
}

function InlineText({ tokens, side }: { tokens: DiffTextToken[]; side: "old" | "new" }) {
  const visible = tokens.filter((token) => token.type === "equal" || token.type === (side === "old" ? "removed" : "added"))
  return (
    <span className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">
      {visible.map((token, index) => (
        <span
          key={`${token.type}-${index}`}
          className={cn(
            token.type === "removed" && "rounded-sm bg-red-500/20 text-red-800 line-through decoration-red-700/70 dark:text-red-200",
            token.type === "added" && "rounded-sm bg-emerald-500/20 text-emerald-800 dark:text-emerald-200",
          )}
        >
          {token.text}
        </span>
      ))}
    </span>
  )
}

function DiffLine({ side, children }: { side: "old" | "new"; children: React.ReactNode }) {
  return (
    <div className={cn("flex gap-2 rounded-sm px-2 py-1", side === "old" ? "bg-red-500/5" : "bg-emerald-500/5")}>
      <span aria-hidden="true" className={cn("w-3 shrink-0 select-none text-center font-mono text-xs font-semibold", side === "old" ? "text-red-600 dark:text-red-300" : "text-emerald-600 dark:text-emerald-300")}>
        {side === "old" ? "−" : "+"}
      </span>
      {children}
    </div>
  )
}

function BlockChange({ change }: { change: DocumentBlockChange }) {
  const node = change.newNode ?? change.oldNode
  const nodeType = node && typeof node === "object" && "type" in node && typeof node.type === "string" ? node.type : "block"
  return (
    <article className={cn("rounded-md border border-l-2 p-2.5", changeTone(change))} data-testid={`diff-block-${change.id}`}>
      <div className="mb-2 flex items-center gap-2 text-[11px]">
        <span className="font-mono font-semibold text-foreground">{nodeType}</span>
        <span className={cn("rounded px-1.5 py-0.5 font-medium", badgeTone(change))}>{changeLabel(change)}</span>
        <span className="ml-auto text-muted-foreground">
          {change.kind === "added" && typeof change.newIndex === "number" ? `line ${change.newIndex + 1}` : null}
          {change.kind === "removed" && typeof change.oldIndex === "number" ? `line ${change.oldIndex + 1}` : null}
          {change.kind !== "added" && change.kind !== "removed" && typeof change.newIndex === "number" ? `line ${change.newIndex + 1}` : null}
        </span>
      </div>

      {change.textDiff ? (
        <div className="grid gap-0.5 overflow-hidden rounded border border-border/50 bg-background/60">
          <DiffLine side="old"><InlineText tokens={change.textDiff.tokens} side="old" /></DiffLine>
          <DiffLine side="new"><InlineText tokens={change.textDiff.tokens} side="new" /></DiffLine>
        </div>
      ) : change.kind === "removed" ? (
        <DiffLine side="old"><span className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{change.oldText || "(empty block)"}</span></DiffLine>
      ) : change.kind === "added" ? (
        <DiffLine side="new"><span className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{change.newText || "(empty block)"}</span></DiffLine>
      ) : (
        <p className="text-[11px] text-muted-foreground">Block properties changed.</p>
      )}
    </article>
  )
}

function MetadataChange({ change }: { change: DocumentMetadataChange }) {
  const label = change.field === "title" ? "Title" : change.field === "publishing" ? "Publishing settings" : "Variables"
  return (
    <article className="rounded-md border border-l-2 border-sky-500/60 bg-sky-500/5 p-2.5" data-testid={`diff-metadata-${change.field}`}>
      <div className="mb-2 flex items-center gap-2 text-[11px]">
        <span className="font-medium text-foreground">{label}</span>
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-medium text-sky-700 dark:text-sky-300">Changed</span>
      </div>
      <div className="grid gap-0.5 overflow-hidden rounded border border-border/50 bg-background/60">
        <DiffLine side="old"><span className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{formatMetadataValue(change.oldValue)}</span></DiffLine>
        <DiffLine side="new"><span className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{formatMetadataValue(change.newValue)}</span></DiffLine>
      </div>
    </article>
  )
}

function Summary({ summary }: { summary: { added: number; removed: number; modified: number; moved: number } }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
      <span className="text-emerald-700 dark:text-emerald-300">+{summary.added} added</span>
      <span className="text-rose-700 dark:text-rose-300">-{summary.removed} removed</span>
      <span className="text-sky-700 dark:text-sky-300">{summary.modified} changed</span>
      {summary.moved > 0 && <span className="text-amber-700 dark:text-amber-300">{summary.moved} moved</span>}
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

  return (
    <div className="flex h-full min-h-0 flex-col bg-background" data-testid="document-diff">
      <header className="shrink-0 border-b border-border/60 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GitDiffIcon className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Diff</h2>
              <p className="text-[11px] text-muted-foreground">Review working changes against a saved snapshot.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRefreshIndex((i) => i + 1)}
            disabled={loading}
            title="Refresh snapshots"
            aria-label="Refresh snapshots"
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 transition-colors"
          >
            <ArrowsClockwiseIcon className={loading ? "size-4 animate-spin" : "size-4"} />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-3 p-4">
          <label className="grid gap-1.5 text-xs font-medium text-foreground" htmlFor="diff-snapshot-select">
            Compare with
            <select
              id="diff-snapshot-select"
              aria-label="Compare with snapshot"
              value={selectedSnapshotId}
              onChange={(event) => setSelectedSnapshotId(event.target.value)}
              disabled={loading || snapshots.length === 0}
              className="h-9 min-w-0 rounded-md border border-border bg-background px-2 text-xs font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {snapshots.length === 0 ? <option value="">No saved snapshots</option> : snapshots.map((snapshot) => <option key={snapshot.id} value={snapshot.id}>{snapshotLabel(snapshot)}</option>)}
            </select>
          </label>

          {loading && (
            <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border p-8 text-xs text-muted-foreground">
              <CircleNotchIcon className="size-4 animate-spin" /> Loading snapshots…
            </div>
          )}

          {!loading && error && (
            <div role="alert" className="flex gap-2 rounded-md border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-300">
              <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && snapshots.length === 0 && (
            <div className="grid justify-items-center gap-2 rounded-md border border-dashed border-border p-8 text-center">
              <GitDiffIcon className="size-5 text-muted-foreground/70" />
              <p className="text-xs font-medium text-foreground">No saved snapshots yet</p>
              <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">Snapshots are created automatically while editing, or press Save to create a version snapshot.</p>
            </div>
          )}

          {!loading && !error && selectedSnapshot && diff && !diff.valid && (
            <div role="alert" className="flex gap-2 rounded-md border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-300">
              <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{diff.error ?? "The selected snapshot could not be compared."}</span>
            </div>
          )}

          {!loading && !error && selectedSnapshot && diff?.valid && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-muted/20 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">Working tree</p>
                  <p className="text-[11px] text-muted-foreground">vs. {snapshotLabel(selectedSnapshot)}</p>
                </div>
                <Summary summary={diff.summary} />
              </div>

              {!diff.hasChanges ? (
                <div className="grid justify-items-center gap-2 rounded-md border border-dashed border-border p-8 text-center">
                  <CheckCircleIcon className="size-5 text-emerald-600 dark:text-emerald-300" />
                  <p className="text-xs font-medium text-foreground">No changes</p>
                  <p className="text-[11px] text-muted-foreground">The working document matches this snapshot.</p>
                </div>
              ) : (
                <div className="grid gap-3">
                  {diff.metadataChanges.length > 0 && (
                    <section className="grid gap-2" aria-label="Document metadata changes">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Document metadata</h3>
                      {diff.metadataChanges.map((change) => <MetadataChange key={change.field} change={change} />)}
                    </section>
                  )}
                  {diff.changes.length > 0 && (
                    <section className="grid gap-2" aria-label="Content changes">
                      <div className="flex items-center gap-1.5">
                        <ArrowsDownUpIcon className="size-3.5 text-muted-foreground" />
                        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Content changes</h3>
                      </div>
                      {diff.changes.map((change) => <BlockChange key={`${change.kind}-${change.id}`} change={change} />)}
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
