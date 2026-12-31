import { Spinner } from "@/components/ui/spinner"
import * as React from 'react'
import { BookmarkSimpleIcon } from '@underleaf/document-export/product-icons'

import { Button } from '@/components/ui/button'
import type { DocumentSnapshotData } from '@/editor/document/apply-agent-snapshot'
import { loadVersionHistory, type DocumentVersionSnapshot, type VersionHistoryItem } from '@/editor/document/version-history'
import { groupByDay, timeLabel } from '@/editor/document/version-history-format'
import { parseSnapshotData } from '@/editor/document/restore-snapshot'
import { useDocumentStore } from '@/editor/document/store'
import { cn } from '@/lib/utils'

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: VersionHistoryItem[]; nextCursor?: string; loadingMore?: boolean }

/** A saved version opened on the page. */
export interface OpenedVersion {
  id: string
  timestamp: number
  snapshot: DocumentVersionSnapshot
  data: DocumentSnapshotData
}

/**
 * The document's saved versions, in the sidebar's History tab. Pressing one shows it on the page, in the document's
 * place (version-view.tsx); Now goes back to the document.
 */
export function HistoryTab({
  documentId,
  openedId,
  onOpenVersion,
}: {
  documentId: string
  /** The version on the page, or nothing while the document is. */
  openedId?: string
  onOpenVersion?: (version: OpenedVersion | null) => void
}) {
  const savedRevision = useDocumentStore((s) => s.savedRevision)
  const [list, setList] = React.useState<ListState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [loadingId, setLoadingId] = React.useState<string | null>(null)
  const [failed, setFailed] = React.useState<{ id: string; message: string } | null>(null)
  const asked = React.useRef('')

  const select = React.useCallback((item: VersionHistoryItem) => {
    asked.current = item.id
    setFailed(null)
    if (item.current) {
      setLoadingId(null)
      onOpenVersion?.(null)
      return
    }
    setLoadingId(item.id)
    item.load().then((snapshot) => {
      if (asked.current !== item.id) return
      const data = parseSnapshotData(snapshot.data)
      if (data) onOpenVersion?.({ id: item.id, timestamp: item.timestamp, snapshot, data })
      else setFailed({ id: item.id, message: 'This version is damaged and can’t be opened.' })
    }).catch(() => {
      if (asked.current === item.id) setFailed({ id: item.id, message: 'This version didn’t open. Press it to try again.' })
    }).finally(() => { if (asked.current === item.id) setLoadingId(null) })
  }, [onOpenVersion])

  const loadedFor = React.useRef<{ documentId: string; attempt: number } | undefined>(undefined)
  const refreshTimer = React.useRef<number | undefined>(undefined)
  const lastLoadAt = React.useRef(0)
  React.useEffect(() => {
    let cancelled = false
    const first = loadedFor.current?.documentId !== documentId || loadedFor.current?.attempt !== attempt
    const load = () => {
      refreshTimer.current = undefined
      lastLoadAt.current = Date.now()
      loadedFor.current = { documentId, attempt }
      setList((current) => (current.status === 'ready' ? current : { status: 'loading' }))
      loadVersionHistory(documentId)
        .then((page) => {
          if (cancelled) return
          setList({ status: 'ready', items: page.items, nextCursor: page.nextCursor })
        })
        .catch(() => {
          if (!cancelled) setList({ status: 'error' })
        })
    }
    if (first) {
      if (refreshTimer.current !== undefined) window.clearTimeout(refreshTimer.current)
      load()
      return () => { cancelled = true }
    }
    // Throttle autosave refreshes (max once every 2s, plus a trailing load) so continuous typing never starves History.
    const elapsed = Date.now() - lastLoadAt.current
    const delay = Math.max(0, 2000 - elapsed)
    if (refreshTimer.current === undefined) {
      refreshTimer.current = window.setTimeout(load, delay)
    }
    return () => {
      cancelled = true
      if (refreshTimer.current !== undefined) {
        window.clearTimeout(refreshTimer.current)
        refreshTimer.current = undefined
      }
    }
  }, [documentId, savedRevision, attempt])

  const items = list.status === 'ready' ? list.items : []
  const groups = React.useMemo(() => groupByDay(items), [items])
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

  const shownId = loadingId ?? openedId ?? items.find((item) => item.current)?.id
  const move = (event: React.KeyboardEvent, item: VersionHistoryItem) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const next = step && items[items.indexOf(item) + step]
    if (!next) return
    event.preventDefault()
    select(next)
    document.getElementById(`version-${next.id}`)?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav aria-label="Saved versions" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-3 [scrollbar-width:thin]">
        {list.status === 'loading' && (
          <p role="status" className="flex items-center gap-2 p-2 text-ui text-muted-foreground">
            <Spinner size="sm" aria-hidden />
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
                const isSelected = item.id === shownId
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      id={`version-${item.id}`}
                      aria-pressed={isSelected}
                      aria-busy={item.id === loadingId || undefined}
                      onClick={() => select(item)}
                      onKeyDown={(event) => move(event, item)}
                      className={cn(
                        'flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors',
                        isSelected ? 'bg-fill-selected' : 'hover:bg-fill-hover',
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-ui font-medium">
                        {item.named && <BookmarkSimpleIcon className="size-3.5 shrink-0 text-brand" />}
                        <span className="truncate">{item.current ? 'Now' : item.name}</span>
                      </span>
                      <time
                        dateTime={new Date(item.timestamp).toISOString()}
                        title={new Date(item.timestamp).toLocaleString()}
                        className="text-xs text-muted-foreground"
                      >
                        {timeLabel(item.timestamp)}{item.author ? ` · ${item.author}` : ''}
                      </time>
                    </button>
                    {failed?.id === item.id && <p role="alert" className="px-2 py-1 text-xs text-destructive">{failed.message}</p>}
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
    </div>
  )
}
