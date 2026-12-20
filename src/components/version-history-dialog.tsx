'use client'

import * as React from 'react'
import type { Value } from 'platejs'
import { Plate, type PlateEditor } from 'platejs/react'
import { BookmarkSimpleIcon, SpinnerGapIcon } from '@underleaf/document-export/product-icons'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Editor, EditorContainer } from '@/components/ui/editor'
import { useUnderleafEditor } from '@/editor/create-editor'
import { loadVersionHistory, type DocumentVersionSnapshot, type VersionHistoryItem } from '@/editor/document/version-history'
import { parseSnapshotData, restoreSnapshot, RestoreSnapshotError } from '@/editor/document/restore-snapshot'
import { compareVersion, describeChanges } from '@/editor/document/version-diff'
import { useDocumentStore } from '@/editor/document/store'
import { desktopPaths } from '@/features/desktop-editor/desktop-session'
import { describeNextSave, takeSaveReason } from '@/features/desktop-editor/save-reason'
import { desktopApp, type VersionChanges } from '@/lib/desktop-app'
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
  | { status: 'ready'; id: string; snapshot: DocumentVersionSnapshot; rustChanges?: VersionChanges | null }

const DAY = 86_400_000

function dayStart(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** "Today", "Yesterday", then the weekday and date. */
function dayLabel(time: number): string {
  const today = dayStart(Date.now())
  const day = dayStart(time)
  if (day === today) return 'Today'
  if (day === today - DAY) return 'Yesterday'
  const sameYear = new Date(time).getFullYear() === new Date().getFullYear()
  return new Date(time).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

const timeLabel = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

function groupByDay(items: VersionHistoryItem[]): { label: string; items: VersionHistoryItem[] }[] {
  const groups: { label: string; items: VersionHistoryItem[] }[] = []
  for (const item of items) {
    const label = dayLabel(item.timestamp)
    const last = groups[groups.length - 1]
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}

function SnapshotPreview({ content }: { content: Value }) {
  const previewEditor = useUnderleafEditor({ value: content })
  return (
    <Plate editor={previewEditor} readOnly>
      <EditorContainer>
        <Editor readOnly variant="none" aria-label="Version preview" className="px-8 py-6" />
      </EditorContainer>
    </Plate>
  )
}

function Status({ children, busy, alert }: { children: React.ReactNode; busy?: boolean; alert?: boolean }) {
  return (
    <p role={alert ? 'alert' : 'status'} className={cn('flex items-center gap-2 p-4 text-ui', alert ? 'text-destructive' : 'text-muted-foreground')}>
      {busy && <SpinnerGapIcon className="size-4 animate-spin" />}
      {children}
    </p>
  )
}

export function VersionHistoryDialog({ editor, documentId, open, onOpenChange }: VersionHistoryDialogProps) {
  const [list, setList] = React.useState<ListState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [preview, setPreview] = React.useState<PreviewState>({ status: 'idle' })
  const [restoring, setRestoring] = React.useState(false)
  const [restoreError, setRestoreError] = React.useState<string | null>(null)

  const select = React.useCallback((item: VersionHistoryItem) => {
    setSelectedId(item.id)
    setRestoreError(null)
    setPreview({ status: 'loading', id: item.id })
    const editorApp = desktopApp()?.editor
    const filePath = desktopPaths.get(documentId)
    const versionMatch = !item.current ? /^v?(\d+)$/.exec(item.id) : null
    const docState = useDocumentStore.getState()
    const dirty = docState.globalRevision !== docState.savedRevision
    const rustChangesPromise =
      editorApp?.compareVersion && filePath && versionMatch
        ? editorApp.compareVersion(filePath, Number(versionMatch[1]), dirty ? editor.children : undefined).catch(() => null)
        : Promise.resolve(null)
    Promise.all([item.load(), rustChangesPromise])
      .then(([snapshot, rustChanges]) =>
        setPreview((current) =>
          current.status === 'loading' && current.id === item.id ? { status: 'ready', id: item.id, snapshot, rustChanges } : current,
        ),
      )
      .catch(() => setPreview((current) => current.status === 'loading' && current.id === item.id ? { status: 'error', id: item.id } : current))
  }, [documentId, editor])

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setList({ status: 'loading' })
    loadVersionHistory(documentId)
      .then((page) => {
        if (cancelled) return
        setList({ status: 'ready', items: page.items, nextCursor: page.nextCursor })
        // Open on the version before the current one: the usual reason to look.
        const first = page.items[1] ?? page.items[0]
        if (first) select(first)
      })
      .catch(() => { if (!cancelled) setList({ status: 'error' }) })
    return () => { cancelled = true }
  }, [open, documentId, attempt, select])

  const items = list.status === 'ready' ? list.items : []
  const groups = React.useMemo(() => groupByDay(items), [items])
  const selected = items.find((item) => item.id === selectedId) ?? null
  const previewSnapshot = preview.status === 'ready' && preview.id === selectedId ? preview.snapshot : null
  const previewRustChanges = preview.status === 'ready' && preview.id === selectedId ? preview.rustChanges : undefined
  const previewData = React.useMemo(() => (previewSnapshot ? parseSnapshotData(previewSnapshot.data) : null), [previewSnapshot])
  const changes = React.useMemo(
    () =>
      !previewData || selected?.current
        ? null
        : previewRustChanges != null
          ? describeChanges(previewRustChanges)
          : describeChanges(compareVersion(previewData.content as unknown as unknown[], editor.children)),
    [previewData, previewRustChanges, selected?.current, editor],
  )

  const loadOlder = () => {
    if (list.status !== 'ready' || !list.nextCursor || list.loadingMore) return
    const cursor = list.nextCursor
    const firstNew = list.items.length
    setList({ ...list, loadingMore: true })
    loadVersionHistory(documentId, cursor)
      .then((page) => {
        setList((current) => current.status === 'ready'
          ? { status: 'ready', items: [...current.items, ...page.items.filter((item) => !current.items.some((known) => known.id === item.id))], nextCursor: page.nextCursor }
          : current)
        // When the button goes (nothing older is left), focus moves to the first version it brought, not to the body.
        requestAnimationFrame(() => {
          if (document.activeElement && document.activeElement !== document.body) return
          document.querySelectorAll<HTMLElement>('[id^="version-"]')[firstNew]?.focus()
        })
      })
      .catch(() => setList((current) => current.status === 'ready' ? { ...current, loadingMore: false } : current))
  }

  const move = (event: React.KeyboardEvent, step: number) => {
    const next = items[items.findIndex((item) => item.id === selectedId) + step]
    if (!next) return
    event.preventDefault()
    select(next)
    requestAnimationFrame(() => document.getElementById(`version-${next.id}`)?.focus())
  }

  // Restoring keeps the current document as a "Before restore" version first, so it needs no confirmation.
  const restore = async () => {
    if (!previewSnapshot || !selected) return
    setRestoring(true)
    setRestoreError(null)
    try {
      describeNextSave(`Restored the version from ${dayLabel(selected.timestamp).toLowerCase()}, ${timeLabel(selected.timestamp)}`)
      await restoreSnapshot(editor, previewSnapshot)
      toast.success(`Restored the version from ${dayLabel(selected.timestamp).toLowerCase()}, ${timeLabel(selected.timestamp)}. What you had is kept in history.`)
      onOpenChange(false)
    } catch (error) {
      takeSaveReason()
      setRestoreError(error instanceof RestoreSnapshotError ? error.message : 'Could not restore this version. Please try again.')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!restoring) onOpenChange(next) }}>
      <DialogContent className="flex h-[min(42rem,85vh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogTitle className="sr-only">Version history</DialogTitle>
        <DialogDescription className="sr-only">Every save is kept, including your agent's edits. Restoring never loses anything.</DialogDescription>
        <div className="grid min-h-0 flex-1 md:grid-cols-[17rem_1fr]">
          <nav aria-label="Saved versions" className="flex min-h-0 flex-col border-b md:border-r md:border-b-0">
            <h2 className="px-4 pt-4 pb-2 font-title text-base">Version history</h2>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
              {list.status === 'loading' && <Status busy>Loading versions…</Status>}
              {list.status === 'error' && (
                <div role="alert" className="space-y-2 p-2 text-ui">
                  <p>Could not load version history.</p>
                  <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
                </div>
              )}
              {list.status === 'ready' && items.length === 0 && (
                <p className="p-2 text-ui text-muted-foreground">Nothing saved yet. Versions appear here as you edit.</p>
              )}
              {groups.map((group) => (
                <section key={group.label} aria-label={group.label} className="mt-2 first:mt-0">
                  <h3 className="sticky top-0 z-10 bg-background/90 px-2 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur">{group.label}</h3>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          id={`version-${item.id}`}
                          aria-pressed={item.id === selectedId}
                          onClick={() => select(item)}
                          onKeyDown={(event) => { if (event.key === 'ArrowDown') move(event, 1); else if (event.key === 'ArrowUp') move(event, -1) }}
                          className={cn(
                            'flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors hover:bg-fill-hover',
                            item.id === selectedId && 'bg-fill-selected',
                          )}
                        >
                          <span className="flex items-center gap-1.5 text-ui font-medium">
                            {item.named && <BookmarkSimpleIcon className="size-3.5 shrink-0 text-brand" />}
                            <span className="truncate">{item.current ? 'Current version' : item.name}</span>
                          </span>
                          <time
                            dateTime={new Date(item.timestamp).toISOString()}
                            title={new Date(item.timestamp).toLocaleString()}
                            className="text-xs text-muted-foreground"
                          >
                            {timeLabel(item.timestamp)}{item.author ? ` · ${item.author}` : ''}
                          </time>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {list.status === 'ready' && list.nextCursor && (
                <Button size="sm" variant="ghost" className="mt-2 w-full" onClick={loadOlder} aria-disabled={list.loadingMore || undefined} aria-busy={list.loadingMore || undefined}>
                  {list.loadingMore ? 'Loading…' : 'Show older versions'}
                </Button>
              )}
            </div>
          </nav>
          <div className="flex min-h-0 min-w-0 flex-col bg-desk">
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {!selected && list.status === 'ready' && items.length > 0 && <Status>Choose a version to preview it.</Status>}
              {selected && preview.status === 'loading' && <Status busy>Loading this version…</Status>}
              {selected && preview.status === 'error' && <Status alert>Could not load this version. Choose it again to retry.</Status>}
              {selected && previewSnapshot && !previewData && <Status alert>This version is damaged and cannot be previewed or restored.</Status>}
              {selected && previewSnapshot && previewData && (
                <div key={selected.id} className="animate-in fade-in-0 duration-150 rounded-md bg-background shadow-page">
                  <SnapshotPreview content={previewData.content as unknown as Value} />
                </div>
              )}
            </div>
            <footer className="flex items-center gap-3 border-t bg-background px-4 py-3">
              <p className={cn('mr-auto min-w-0 truncate text-ui', restoreError ? 'text-destructive' : 'text-muted-foreground')} role={restoreError ? 'alert' : undefined}>
                {restoreError ?? (selected?.current ? 'This is the version you are editing.' : changes ?? (previewData ? 'Same content as the current version.' : ''))}
              </p>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={restoring}>Close</Button>
              <Button onClick={restore} disabled={!previewData || selected?.current || restoring}>{restoring ? 'Restoring…' : 'Restore this version'}</Button>
            </footer>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
