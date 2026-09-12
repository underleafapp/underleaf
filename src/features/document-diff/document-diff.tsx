"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretUpIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  ColumnsIcon,
  GitDiffIcon,
  RowsIcon,
  SlidersHorizontalIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"

import { getDocumentSnapshotKey, loadDocumentSnapshots, type DocumentVersionSnapshot } from "@/editor/document/storage"
import { createDocumentDiff } from "@/editor/document/diff"
import { reduceDiffNavigation } from "@/features/document-diff/navigation"
import { snapshotLabel } from "@/features/document-diff/snapshot-format"
import { useDocumentStore } from "@/editor/document/store"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { BlockChange, MetadataChange, Summary } from "@/features/document-diff/diff-blocks"

export interface DocumentDiffProps {
  editor: PlateEditor
  documentId?: string
  filePath?: string | null
  active?: boolean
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
        setError(message.includes("401") || message.toLowerCase().includes("authentication") ? "Sign in to view and compare saved document snapshots." : message)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [active, snapshotKey, snapshotRevision, refreshIndex])

  const currentData = React.useMemo(() => ({ content: editor.children, title, publishing, variables }), [editor, revision, title, publishing, variables])
  const selectedSnapshot = snapshots.find((snapshot) => snapshot.id === selectedSnapshotId)
  const diff = selectedSnapshot ? createDocumentDiff(currentData, selectedSnapshot.data) : null
  const activeHunkIndex = diffNavigation.activeIndex

  React.useEffect(() => {
    dispatchDiffNavigation({ type: "reset", count: diff?.changes.length ?? 0 })
  }, [diff?.changes.length, selectedSnapshotId])

  const jumpTo = React.useCallback((selector: string): boolean => {
    const element = document.querySelector(selector)
    if (!element) return false
    element.scrollIntoView({ behavior: "smooth", block: "center" })
    element.classList.add("ring-2", "ring-primary", "transition-all")
    window.setTimeout(() => element.classList.remove("ring-2", "ring-primary"), 2000)
    return true
  }, [])
  const handleJumpToEditor = React.useCallback((blockId: string) => {
    jumpTo(`[data-block-id="${blockId}"]`) || jumpTo(`#${blockId}`)
  }, [jumpTo])
  const moveHunk = (direction: "next" | "previous") => {
    if (!diff?.changes.length) return
    const nextState = reduceDiffNavigation(diffNavigation, { type: direction, count: diff.changes.length })
    dispatchDiffNavigation({ type: direction, count: diff.changes.length })
    jumpTo(`[data-testid="diff-block-${diff.changes[nextState.activeIndex]?.id}"]`)
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent" data-testid="document-diff">
      <header className="shrink-0 border-b border-border/60 px-4 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0"><GitDiffIcon className="size-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><h2 className="text-sm font-semibold text-foreground">Diff</h2><p className="text-[11px] text-muted-foreground">Review working changes against a saved snapshot.</p></div></div>
          <div className="flex items-center gap-1.5 shrink-0">
            {diff?.valid && diff.changes.length > 0 && <div className="flex items-center gap-1 text-[11px] text-muted-foreground"><span className="hidden sm:inline font-mono text-[10px]">{activeHunkIndex + 1}/{diff.changes.length}</span><button type="button" onClick={() => moveHunk("previous")} className="rounded p-1 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer" title="Previous change" aria-label="Previous change"><CaretUpIcon className="size-3.5" /></button><button type="button" onClick={() => moveHunk("next")} className="rounded p-1 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer" title="Next change" aria-label="Next change"><CaretDownIcon className="size-3.5" /></button></div>}
            <button type="button" onClick={() => setRefreshIndex((index) => index + 1)} disabled={loading} title="Refresh snapshots" aria-label="Refresh snapshots" className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 transition-colors cursor-pointer"><ArrowsClockwiseIcon className={loading ? "size-4 animate-spin" : "size-4"} /></button>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/30">
          <div className="relative flex-1 min-w-[200px] max-w-md"><select id="diff-snapshot-select" aria-label="Compare with snapshot" value={selectedSnapshotId} onChange={(event) => setSelectedSnapshotId(event.target.value)} disabled={loading || snapshots.length === 0} className="h-8 w-full appearance-none truncate rounded-lg border border-border/60 bg-muted/30 py-1 pr-7 pl-2.5 text-xs font-medium text-foreground outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50"><option value="">{snapshots.length === 0 ? "No saved snapshots" : "Select a snapshot"}</option>{snapshots.map((snapshot) => <option key={snapshot.id} value={snapshot.id}>{snapshotLabel(snapshot)}</option>)}</select><CaretDownIcon className="pointer-events-none absolute right-2 top-2.5 size-3.5 text-muted-foreground" /></div>
          <div className="flex items-center rounded-lg border border-border/50 bg-muted/30 p-0.5 text-xs"><button type="button" onClick={() => setViewMode("unified")} className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer", viewMode === "unified" ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground")} title="Unified inline view"><RowsIcon className="size-3.5" /><span>Unified</span></button><button type="button" onClick={() => setViewMode("split")} className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer", viewMode === "split" ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground")} title="Split side-by-side view"><ColumnsIcon className="size-3.5" /><span>Split</span></button></div>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto"><div className="grid gap-3 p-4">
        {loading && <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border/60 p-8 text-xs text-muted-foreground"><CircleNotchIcon className="size-4 animate-spin" /> Loading snapshots…</div>}
        {!loading && error && <div role="alert" className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-700 dark:text-rose-300"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><span>{error}</span></div>}
        {!loading && !error && snapshots.length === 0 && <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-border/60 p-8 text-center bg-muted/10"><GitDiffIcon className="size-6 text-muted-foreground/60" /><p className="text-xs font-medium text-foreground">No saved snapshots yet</p><p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">Snapshots are created automatically while editing, or press Save to create a version snapshot.</p></div>}
        {!loading && !error && selectedSnapshot && diff && !diff.valid && <div role="alert" className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-700 dark:text-rose-300"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><span>{diff.error ?? "The selected snapshot could not be compared."}</span></div>}
        {!loading && !error && selectedSnapshot && diff?.valid && <><div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-muted/20 px-3.5 py-2.5"><div className="min-w-0"><p className="truncate text-xs font-medium text-foreground">Working tree</p><p className="truncate text-[11px] text-muted-foreground">vs. {snapshotLabel(selectedSnapshot)}</p></div><Summary summary={diff.summary} /></div>{!diff.hasChanges ? <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-border/60 p-8 text-center bg-muted/5"><CheckCircleIcon className="size-6 text-emerald-600 dark:text-emerald-400" /><p className="text-xs font-medium text-foreground">No changes</p><p className="text-[11px] text-muted-foreground">The working document matches this snapshot.</p></div> : <div className="grid gap-4">{diff.metadataChanges.length > 0 && <section className="grid gap-2" aria-label="Document metadata changes"><div className="flex items-center gap-1.5 text-muted-foreground"><SlidersHorizontalIcon className="size-3.5" /><h3 className="text-[11px] font-semibold uppercase tracking-wider">Document metadata</h3></div>{diff.metadataChanges.map((change) => <MetadataChange key={change.field} change={change} />)}</section>}{diff.changes.length > 0 && <section className="grid gap-2.5" aria-label="Content changes"><div className="flex items-center justify-between"><div className="flex items-center gap-1.5 text-muted-foreground"><GitDiffIcon className="size-3.5" /><h3 className="text-[11px] font-semibold uppercase tracking-wider">Content changes</h3></div><span className="text-[11px] text-muted-foreground font-mono">{diff.changes.length} {diff.changes.length === 1 ? "block" : "blocks"}</span></div>{diff.changes.map((change, index) => { const showSectionHeading = change.sectionHeading && (index === 0 || diff.changes[index - 1]?.sectionHeading !== change.sectionHeading); return <React.Fragment key={`${change.kind}-${change.id}`}>{showSectionHeading && <div className="flex items-center gap-2 rounded-md border border-border/40 bg-muted/40 px-3 py-1 text-[11px] font-mono text-muted-foreground"><span className="text-primary/70 font-semibold select-none">@@</span><span className="font-sans font-medium text-foreground truncate">{change.sectionHeading}</span><span className="text-primary/70 font-semibold select-none">@@</span></div>}<BlockChange change={change} viewMode={viewMode} onJump={handleJumpToEditor} /></React.Fragment>})}</section>}</div>}</>}
        {!loading && !error && snapshots.length > 0 && !selectedSnapshot && <Button variant="outline" size="sm" onClick={() => setSelectedSnapshotId(snapshots[0]?.id ?? "")}>Select a snapshot</Button>}
      </div></div>
    </div>
  )
}
