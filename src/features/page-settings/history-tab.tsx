import * as React from 'react'
import { useEditorRef } from 'platejs/react'
import { BookmarkSimpleIcon, SpinnerGapIcon } from '@underleaf/document-export/product-icons'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { loadVersionHistory, type DocumentVersionSnapshot, type VersionHistoryItem } from '@/editor/document/version-history'
import { dayLabel, groupByDay, timeLabel } from '@/editor/document/version-history-format'
import { parseSnapshotData, restoreSnapshot, RestoreSnapshotError } from '@/editor/document/restore-snapshot'
import { compareVersion, describeChanges } from '@/editor/document/version-diff'
import { useDocumentStore } from '@/editor/document/store'
import { desktopPaths } from '@/features/desktop-editor/desktop-session'
import { describeNextSave, takeSaveReason } from '@/features/desktop-editor/save-reason'
import { desktopApp, type VersionChanges } from '@/lib/desktop-app'
import { cn } from '@/lib/utils'

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: VersionHistoryItem[]; nextCursor?: string; loadingMore?: boolean }

type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; id: string }
  | { status: 'error'; id: string }
  | { status: 'ready'; id: string; snapshot: DocumentVersionSnapshot; rustChanges?: VersionChanges | null }

/**
 * Saved version list inside the right sidebar's History tab.
 * Selecting a version loads its summary beside the row with quick Preview and
 * Restore actions (restoring saves the current document as a checkpoint first).
 */
export function HistoryTab({
  documentId,
  onPreviewVersion,
}: {
  documentId: string
  onPreviewVersion?: (versionId: string) => void
}) {
  const editor = useEditorRef()
  const savedRevision = useDocumentStore((s) => s.savedRevision)
  const [list, setList] = React.useState<ListState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [detail, setDetail] = React.useState<DetailState>({ status: 'idle' })
  const [restoring, setRestoring] = React.useState(false)
  const [restoreError, setRestoreError] = React.useState<string | null>(null)

  const select = React.useCallback((item: VersionHistoryItem) => {
    setSelectedId(item.id)
    setRestoreError(null)
    setDetail({ status: 'loading', id: item.id })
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
        setDetail((current) =>
          current.status === 'loading' && current.id === item.id ? { status: 'ready', id: item.id, snapshot, rustChanges } : current,
        ),
      )
      .catch(() =>
        setDetail((current) => (current.status === 'loading' && current.id === item.id ? { status: 'error', id: item.id } : current)),
      )
  }, [documentId, editor])

  React.useEffect(() => {
    let cancelled = false
    setList((current) => (current.status === 'ready' ? current : { status: 'loading' }))
    loadVersionHistory(documentId)
      .then((page) => {
        if (cancelled) return
        setList({ status: 'ready', items: page.items, nextCursor: page.nextCursor })
        setSelectedId((current) => (current && page.items.some((item) => item.id === current) ? current : null))
      })
      .catch(() => {
        if (!cancelled) setList({ status: 'error' })
      })
    return () => { cancelled = true }
  }, [documentId, savedRevision, attempt])

  const items = list.status === 'ready' ? list.items : []
  const groups = React.useMemo(() => groupByDay(items), [items])
  const selected = items.find((item) => item.id === selectedId) ?? null
  const snapshot = detail.status === 'ready' && detail.id === selectedId ? detail.snapshot : null
  const rustChanges = detail.status === 'ready' && detail.id === selectedId ? detail.rustChanges : undefined
  const parsed = React.useMemo(() => (snapshot ? parseSnapshotData(snapshot.data) : null), [snapshot])
  const changes = React.useMemo(
    () =>
      !parsed || selected?.current
        ? null
        : rustChanges != null
          ? describeChanges(rustChanges)
          : describeChanges(compareVersion(parsed.content as unknown as unknown[], editor.children)),
    [parsed, rustChanges, selected?.current, editor],
  )

  const loadOlder = () => {
    if (list.status !== 'ready' || !list.nextCursor || list.loadingMore) return
    const cursor = list.nextCursor
    setList({ ...list, loadingMore: true })
    loadVersionHistory(documentId, cursor)
      .then((page) => {
        setList((current) =>
          current.status === 'ready'
            ? {
                status: 'ready',
                items: [...current.items, ...page.items.filter((item) => !current.items.some((known) => known.id === item.id))],
                nextCursor: page.nextCursor,
              }
            : current,
        )
      })
      .catch(() => setList((current) => (current.status === 'ready' ? { ...current, loadingMore: false } : current)))
  }

  const restore = async () => {
    if (!snapshot || !selected) return
    setRestoring(true)
    setRestoreError(null)
    try {
      describeNextSave(`Restored the version from ${dayLabel(selected.timestamp).toLowerCase()}, ${timeLabel(selected.timestamp)}`)
      await restoreSnapshot(editor, snapshot)
      toast.success(`Restored the version from ${dayLabel(selected.timestamp).toLowerCase()}, ${timeLabel(selected.timestamp)}. What you had is kept in history.`)
      setAttempt((n) => n + 1)
    } catch (error) {
      takeSaveReason()
      setRestoreError(error instanceof RestoreSnapshotError ? error.message : 'Could not restore this version. Please try again.')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav aria-label="Saved versions" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-3 [scrollbar-width:thin]">
        {list.status === 'loading' && (
          <p role="status" className="flex items-center gap-2 p-2 text-ui text-muted-foreground">
            <SpinnerGapIcon className="size-4 animate-spin" />
            Loading versions…
          </p>
        )}
        {list.status === 'error' && (
          <div role="alert" className="space-y-2 p-2 text-ui">
            <p className="text-muted-foreground">Could not load version history.</p>
            <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        )}
        {list.status === 'ready' && items.length === 0 && (
          <p className="px-1.5 py-3 text-ui text-muted-foreground">Nothing saved yet. Versions appear here as you edit.</p>
        )}
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label} className="mt-2 first:mt-1">
            <h3 className="px-1.5 py-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const isSelected = item.id === selectedId
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => select(item)}
                      className={cn(
                        'flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors hover:bg-fill-hover',
                        isSelected && 'bg-fill-selected',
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
                )
              })}
            </ul>
          </section>
        ))}
        {list.status === 'ready' && list.nextCursor && (
          <Button
            size="sm"
            variant="ghost"
            className="mt-2 w-full"
            onClick={loadOlder}
            aria-disabled={list.loadingMore || undefined}
            aria-busy={list.loadingMore || undefined}
          >
            {list.loadingMore ? 'Loading…' : 'Show older versions'}
          </Button>
        )}
      </nav>

      {selected && (
        <div className="shrink-0 space-y-2 border-t border-black/[0.07] px-3 py-2.5 dark:border-white/[0.07]">
          <p className={cn('text-xs', restoreError ? 'text-destructive' : 'text-muted-foreground')} role={restoreError ? 'alert' : undefined}>
            {restoreError
              ? restoreError
              : detail.status === 'loading'
                ? 'Loading version details…'
                : detail.status === 'error'
                  ? 'Could not load this version.'
                  : snapshot && !parsed
                    ? 'This version is damaged and cannot be restored.'
                    : selected.current
                      ? 'This is the version you are editing.'
                      : (changes ?? (parsed ? 'Same content as the current version.' : ''))}
          </p>
          <div className="flex items-center gap-1.5">
            {onPreviewVersion && (
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => onPreviewVersion(selected.id)}
                disabled={detail.status === 'loading' || restoring}
              >
                Preview
              </Button>
            )}
            <Button
              size="sm"
              className="flex-1"
              onClick={restore}
              disabled={!parsed || selected.current || restoring}
            >
              {restoring ? 'Restoring…' : 'Restore'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
