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
import { loadVersionHistory, type VersionHistoryItem } from '@/editor/document/version-history'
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
  | { status: 'ready'; items: VersionHistoryItem[]; nextCursor?: string; loadingMore?: boolean }

type PreviewState =
  | { status: 'idle' }
  | { status: 'loading'; id: string }
  | { status: 'error'; id: string }
  | { status: 'ready'; id: string; snapshot: DocumentVersionSnapshot }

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
  const [list, setList] = React.useState<ListState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [preview, setPreview] = React.useState<PreviewState>({ status: 'idle' })
  const [confirming, setConfirming] = React.useState(false)
  const [restoring, setRestoring] = React.useState(false)
  const [restoreError, setRestoreError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setList({ status: 'loading' })
    loadVersionHistory(documentId)
      .then((page) => { if (!cancelled) setList({ status: 'ready', items: page.items, nextCursor: page.nextCursor }) })
      .catch(() => { if (!cancelled) setList({ status: 'error' }) })
    return () => { cancelled = true }
  }, [open, documentId, attempt])

  const items = list.status === 'ready' ? list.items : []
  const selected = items.find((item) => item.id === selectedId) ?? null
  const previewSnapshot = preview.status === 'ready' && preview.id === selectedId ? preview.snapshot : null
  const previewData = React.useMemo(() => (previewSnapshot ? parseSnapshotData(previewSnapshot.data) : null), [previewSnapshot])

  const select = (item: VersionHistoryItem) => {
    setSelectedId(item.id)
    setConfirming(false)
    setRestoreError(null)
    setPreview({ status: 'loading', id: item.id })
    item.load()
      .then((snapshot) => setPreview((current) => current.status === 'loading' && current.id === item.id ? { status: 'ready', id: item.id, snapshot } : current))
      .catch(() => setPreview((current) => current.status === 'loading' && current.id === item.id ? { status: 'error', id: item.id } : current))
  }

  const loadOlder = () => {
    if (list.status !== 'ready' || !list.nextCursor || list.loadingMore) return
    const cursor = list.nextCursor
    setList({ ...list, loadingMore: true })
    loadVersionHistory(documentId, cursor)
      .then((page) => setList((current) => current.status === 'ready'
        ? { status: 'ready', items: [...current.items, ...page.items.filter((item) => !current.items.some((known) => known.id === item.id))], nextCursor: page.nextCursor }
        : current))
      .catch(() => setList((current) => current.status === 'ready' ? { ...current, loadingMore: false } : current))
  }

  const confirmRestore = async () => {
    if (!previewSnapshot) return
    setRestoring(true)
    setRestoreError(null)
    try {
      await restoreSnapshot(editor, previewSnapshot)
      toast.success('Restored the selected version. It is saved as a new version, so you can go back.')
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
          <DialogDescription>Every save is kept, including agent edits and live co-editing. Restoring adds a new version, so nothing is lost.</DialogDescription>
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
            {list.status === 'ready' && items.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">No saved versions yet. Versions are saved automatically as you edit.</p>
            )}
            {list.status === 'ready' && items.length > 0 && (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={item.id === selectedId}
                      onClick={() => select(item)}
                      className={cn(
                        'w-full border-b px-3 py-2 text-left text-xs transition-colors hover:bg-accent',
                        item.id === selectedId && 'bg-accent',
                      )}
                    >
                      <time
                        dateTime={new Date(item.timestamp).toISOString()}
                        title={new Date(item.timestamp).toLocaleString()}
                        className="block text-sm font-medium"
                      >
                        {formatRelativeTime(item.timestamp)}
                        {item.current && <span className="ml-1.5 font-normal text-muted-foreground">· Current</span>}
                      </time>
                      <span className="block truncate">{item.name}</span>
                      {item.author && <span className="block text-muted-foreground">{item.author}</span>}
                      {item.detail && <span className="block text-muted-foreground">{item.detail}</span>}
                    </button>
                  </li>
                ))}
                {list.nextCursor && (
                  <li className="p-2">
                    <Button size="sm" variant="ghost" className="w-full" onClick={loadOlder} disabled={list.loadingMore}>
                      {list.loadingMore ? 'Loading…' : 'Show older versions'}
                    </Button>
                  </li>
                )}
              </ul>
            )}
          </div>
          <div className="min-h-40 min-w-0 overflow-y-auto rounded-md border bg-background">
            {!selected && <p className="p-4 text-sm text-muted-foreground">Select a version to preview it.</p>}
            {selected && preview.status === 'loading' && (
              <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><SpinnerGapIcon className="size-4 animate-spin" />Loading this version…</p>
            )}
            {selected && preview.status === 'error' && (
              <p role="alert" className="p-4 text-sm text-destructive">Could not load this version. Select it again to retry.</p>
            )}
            {selected && previewSnapshot && !previewData && (
              <p role="alert" className="p-4 text-sm text-destructive">This version is corrupted and cannot be previewed or restored.</p>
            )}
            {selected && previewSnapshot && previewData && <SnapshotPreview key={selected.id} content={previewData.content as unknown as Value} />}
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
              <Button onClick={() => setConfirming(true)} disabled={!previewData || selected?.current}>Restore this version</Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
