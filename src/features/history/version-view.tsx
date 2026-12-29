import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Value } from 'platejs'
import { Plate, type PlateEditor } from 'platejs/react'
import { toast } from 'sonner'

import { DocumentEditorCanvas } from '@/components/document-editor-canvas'
import { HEADER_PX } from '@/components/header-height'
import { Button } from '@/components/ui/button'
import { useUnderleafEditor } from '@/editor/create-editor'
import { restoreSnapshot } from '@/editor/document/restore-snapshot'
import { flushDesktopSave } from '@/features/desktop-editor/use-desktop-room'
import { useDocumentStore } from '@/editor/document/store'
import { dayLabel, timeLabel } from '@/editor/document/version-history-format'
import { jumpToBlock } from '@/features/block-jump/block-jump'
import { describeNextSave, takeSaveReason } from '@/features/desktop-editor/save-reason'
import { diffBlocks, sameValue, type BlockNode } from '@/features/local-agent/turn-changes'
import { SIDEBAR_EASE, type SidebarSide } from '@/features/page-settings/sidebar-side'
import { changeStyles, showChanges } from '@/features/review/change-marks-kit'
import { cn } from '@/lib/utils'
import type { OpenedVersion } from './history-tab'

const BAR_PX = 48

/**
 * A saved version in the document's place and look, with what Restore would change marked on it: words that would come
 * back on green, words that would go struck through.
 */
export function VersionView({ version, editor: current, onClose, outlinePx, panelPx, panelSide, instant }: {
  version: OpenedVersion
  /** The document as it is now. */
  editor: PlateEditor
  onClose: () => void
  outlinePx: number
  panelPx: number
  panelSide: SidebarSide
  instant: boolean
}) {
  const content = version.data.content as unknown as Value
  const editor = useUnderleafEditor({ value: content })
  const root = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const setScrollRef = useCallback((node: HTMLDivElement | null) => { scrollRef.current = node }, [])
  const settingsChange = useDocumentStore((state) => state.title !== version.data.title || !sameValue(state.publishing, version.data.publishing))
  const [restoring, setRestoring] = useState(false)
  const at = useRef(-1)

  const { changes, originals, removed } = useMemo(() => {
    const changes = diffBlocks(current.children as BlockNode[], content as BlockNode[])
    return {
      changes,
      originals: new Map(changes.filter((change) => change.kind !== 'removed').map((change) => [change.id, change.before ?? null])),
      removed: changes.flatMap((change) => change.kind === 'removed' && change.before ? [{ node: change.before, ...(change.prev ? { prev: change.prev } : {}) }] : []),
    }
  }, [content, current])
  useEffect(() => { showChanges(editor, originals) }, [editor, originals])

  const spots = useMemo(() => {
    const order = new Map((content as BlockNode[]).map((node, index) => [node.id, index]))
    const ids = changes.map((change) => change.kind === 'removed' ? change.prev ?? (content[0] as BlockNode | undefined)?.id : change.id)
    return [...new Set(ids)].filter((id): id is string => Boolean(id) && order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!)
  }, [changes, content])
  const next = useCallback(() => {
    if (spots.length === 0 || !root.current) return
    at.current = (at.current + 1) % spots.length
    jumpToBlock(spots[at.current]!, root.current)
  }, [spots])
  useEffect(() => {
    const frame = requestAnimationFrame(next)
    return () => cancelAnimationFrame(frame)
  }, [next])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const when = `${dayLabel(version.timestamp)}, ${timeLabel(version.timestamp)}`
  // Restoring keeps the document as it is as a version first, so it needs no confirmation.
  const restore = async () => {
    setRestoring(true)
    try {
      // What is still unwritten goes into the file first: the "Before restore" version is made from the file.
      await flushDesktopSave()
      describeNextSave(`Restored the version from ${when}`)
      await restoreSnapshot(current, version.snapshot)
      toast.success(`Restored the version from ${when}. What you had is kept in History.`)
      onClose()
    } catch (error) {
      takeSaveReason()
      toast.error(error instanceof Error ? error.message : 'Could not restore this version. Please try again.')
      setRestoring(false)
    }
  }

  const count = changes.length
  const summary = count === 0 && !settingsChange ? 'Same as now'
    : [count > 0 ? `${count} ${count === 1 ? 'change' : 'changes'}` : '', settingsChange ? 'different settings' : ''].filter(Boolean).join(', ')
  return (
    <div ref={root} data-editor-view="version" className="absolute inset-0 animate-in fade-in-0 duration-150 motion-reduce:animate-none">
      <div
        role="toolbar"
        aria-label="Saved version"
        data-underleaf-ui
        className={cn('absolute z-40 flex items-center gap-2 border-b border-line bg-desk px-4', !instant && SIDEBAR_EASE)}
        style={{ top: HEADER_PX, height: BAR_PX, left: panelSide === 'left' ? panelPx : 0, right: panelSide === 'right' ? panelPx : 0 }}
      >
        <p className="truncate text-ui font-medium">{when}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={spots.length === 0}
          title={spots.length > 0 ? 'Restore would bring back what is green and take out what is struck through. Press for the next change.' : undefined}
          onClick={next}
          className="mr-auto min-w-0 shrink justify-start px-1.5 font-normal text-muted-foreground disabled:opacity-100"
        >
          <span className="truncate">{summary}</span>
        </Button>
        <Button size="sm" variant="outline" onClick={onClose} disabled={restoring}>Done</Button>
        <Button size="sm" variant="brand" onClick={() => void restore()} loading={restoring}>Restore</Button>
      </div>
      <div className="absolute inset-x-0 bottom-0" style={{ top: BAR_PX }}>
        <Plate editor={editor} readOnly>
          <style>{changeStyles('version', content as BlockNode[], originals, removed)}</style>
          <DocumentEditorCanvas
            editor={editor}
            scrollContainerRef={scrollRef}
            setScrollContainerRef={setScrollRef}
            onEditorPaste={() => undefined}
            readOnly
            outlinePx={outlinePx}
            panelPx={panelPx}
            panelSide={panelSide}
            instant={instant}
            version={version.data}
          />
        </Plate>
      </div>
    </div>
  )
}
