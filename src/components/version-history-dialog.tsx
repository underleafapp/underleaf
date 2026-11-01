'use client'

import * as React from 'react'
import type { Value } from 'platejs'
import { Plate, type PlateEditor } from 'platejs/react'
import { ClockCounterClockwiseIcon, SpinnerGapIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Editor, EditorContainer } from '@/components/ui/editor'
import { useUnderleafEditor } from '@/editor/create-editor'
import { getDocumentSnapshotKey, loadDocumentSnapshots } from '@/editor/document/storage'
import { useDocumentStore } from '@/editor/document/store'
import { parseSnapshotData, restoreSnapshot, RestoreSnapshotError } from '@/editor/document/restore-snapshot'
import type { DocumentVersionSnapshot } from '@/editor/document/snapshot-repository'
import { formatRelativeTime } from '@/lib/use-relative-time'
import { cn } from '@/lib/utils'

interface VersionHistoryDialogProps {
  editor: PlateEditor
  documentId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; snapshots: DocumentVersionSnapshot[] }

function snapshotName(snapshot: DocumentVersionSnapshot): string {
  return snapshot.label || (snapshot.type === 'manual_save' ? 'Saved version' : 'Autosave')
}

function SnapshotPreview({ content }: { content: Value }) {
  const previewEditor = useUnderleafEditor({ value: content })
  return (
    <Plate editor={previewEditor} readOnly>
      <EditorContainer>
        <Editor readOnly variant="none" aria-label="Version preview" className="px-6 py-4" />
      </EditorContainer>
    </Plate>
  )
}

export function VersionHistoryDialog({ editor, documentId, open, onOpenChange }: VersionHistoryDialogProps) {
  const filePath = useDocumentStore((state) => state.filePath)
  const [list, setList] = React.useState<ListState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [confirming, setConfirming] = React.useState(false)
  const [restoring, setRestoring] = React.useState(false)
  const [restoreError, setRestoreError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setList({ status: 'loading' })
    loadDocumentSnapshots(getDocumentSnapshotKey(filePath, documentId))
      .then((snapshots) => {
        if (cancelled) return
        const sorted = [...snapshots].sort((a, b) => b.timestamp - a.timestamp)
        setList({ status: 'ready', snapshots: sorted })
      })
      .catch(() => { if (!cancelled) setList({ status: 'error' }) })
    return () => { cancelled = true }
  }, [open, filePath, documentId, attempt])

  const snapshots = list.status === 'ready' ? list.snapshots : []
  const selected = snapshots.find((snapshot) => snapshot.id === selectedId) ?? null
  const previewData = React.useMemo(() => (selected ? parseSnapshotData(selected.data) : null), [selected])

  const select = (id: string) => {
    setSelectedId(id)
    setConfirming(false)
    setRestoreError(null)
  }

  const confirmRestore = async () => {
    if (!selected) return
    setRestoring(true)
    setRestoreError(null)
    try {
      await restoreSnapshot(editor, selected)
      toast.success('Restored the selected version. Undo to go back.')
      setConfirming(false)
      onOpenChange(false)
    } catch (error) {
      setRestoreError(error instanceof RestoreSnapshotError ? error.message : 'Could not restore this version. Please try again.')
      setConfirming(false)
    } finally {
      setRestoring(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!restoring) onOpenChange(next) }}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ClockCounterClockwiseIcon className="size-4" />Version history</DialogTitle>
          <DialogDescription>Select a saved version to preview it. Restoring keeps your current version in this list.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[16rem_1fr]">
          <div className="min-h-40 overflow-y-auto rounded-md border" aria-label="Saved versions">
            {list.status === 'loading' && (
              <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><SpinnerGapIcon className="size-4 animate-spin" />Loading versions…</p>
            )}
            {list.status === 'error' && (
              <div role="alert" className="space-y-2 p-4 text-sm">
                <p>Could not load version history.</p>
                <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
              </div>
            )}
            {list.status === 'ready' && snapshots.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">No saved versions yet. Versions are saved automatically as you edit.</p>
            )}
            {list.status === 'ready' && snapshots.length > 0 && (
              <ul>
                {snapshots.map((snapshot) => (
                  <li key={snapshot.id}>
                    <button
                      type="button"
                      aria-pressed={snapshot.id === selectedId}
                      onClick={() => select(snapshot.id)}
                      className={cn(
                        'w-full border-b px-3 py-2 text-left text-xs transition-colors hover:bg-accent',
                        snapshot.id === selectedId && 'bg-accent',
                      )}
                    >
                      <time
                        dateTime={new Date(snapshot.timestamp).toISOString()}
                        title={new Date(snapshot.timestamp).toLocaleString()}
                        className="block text-sm font-medium"
                      >
                        {formatRelativeTime(snapshot.timestamp)}
                      </time>
                      <span className="block text-muted-foreground">{snapshotName(snapshot)}</span>
                      <span className="block truncate">{snapshot.title || 'Untitled document'}</span>
                      <span className="block text-muted-foreground">{snapshot.nodeCount} {snapshot.nodeCount === 1 ? 'block' : 'blocks'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="min-h-40 min-w-0 overflow-y-auto rounded-md border bg-background">
            {!selected && <p className="p-4 text-sm text-muted-foreground">Select a version to preview it.</p>}
            {selected && !previewData && (
              <p role="alert" className="p-4 text-sm text-destructive">This version is corrupted and cannot be previewed or restored.</p>
            )}
            {selected && previewData && <SnapshotPreview key={selected.id} content={previewData.content as unknown as Value} />}
          </div>
        </div>
        {restoreError && <p role="alert" className="text-sm text-destructive">{restoreError}</p>}
        <div className="flex items-center justify-end gap-2">
          {confirming ? (
            <>
              <span className="mr-auto text-sm">Replace the current document with this version?</span>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={restoring}>Cancel</Button>
              <Button onClick={confirmRestore} disabled={restoring}>{restoring ? 'Restoring…' : 'Confirm restore'}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Close</Button>
              <Button onClick={() => setConfirming(true)} disabled={!previewData}>Restore this version</Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
