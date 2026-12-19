import { BlockSelectionPlugin } from '@platejs/selection/react'
import equal from 'fast-deep-equal'
import { useEditorRef, useEditorSelector, usePluginOption } from 'platejs/react'
import { useEffect, useRef } from 'react'

import { readEditorSelection, type EditorSelection } from '@/editor/read-selection'
import { desktopApp } from '@/lib/desktop-app'

import { desktopSessionPath, isDesktopSession } from './desktop-session'

export function ServedSelection({ sessionId }: { sessionId?: string }) {
  const publish = desktopApp()?.editor?.setSelection
  if (!publish || !sessionId || !isDesktopSession(sessionId)) return null
  return <PublishSelection key={sessionId} path={desktopSessionPath(sessionId)} publish={publish} />
}

function PublishSelection({ path, publish }: {
  path: string
  publish(path: string, selection: EditorSelection | null): Promise<void>
}) {
  const editor = useEditorRef()
  const selectedIds = usePluginOption(BlockSelectionPlugin, 'selectedIds')
  const selection = useEditorSelector(readEditorSelection, [selectedIds], { equalityFn: equal })
  useEffect(() => {
    const update = desktopApp()?.editor?.setContext
    if (!update) return
    let timer: number | undefined
    const report = () => {
      if (document.hidden) return
      const ids: string[] = []
      for (const block of document.querySelectorAll<HTMLElement>('[data-slate-editor] [data-block-id]')) {
        const rect = block.getBoundingClientRect()
        if (rect.top > innerHeight || ids.length >= 50) break
        if (rect.bottom > 0 && block.dataset.blockId) ids.push(block.dataset.blockId)
      }
      void update(path, ids).catch(() => {})
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = window.setTimeout(report, 450)
    }
    const clear = () => { clearTimeout(timer); void update(path, null).catch(() => {}) }
    schedule()
    const heartbeat = window.setInterval(report, 30000)
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('input', schedule)
    window.addEventListener('resize', schedule)
    window.addEventListener('focus', schedule)
    window.addEventListener('pagehide', clear)
    return () => {
      clear()
      window.clearInterval(heartbeat)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('input', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('focus', schedule)
      window.removeEventListener('pagehide', clear)
    }
  }, [path])

  const active = useRef<EditorSelection | null>(null)

  useEffect(() => {
    // Switching to the chat can blur the editor. Keep the highlight available there.
    if (!selection && (!active.current || !document.hasFocus())) return
    active.current = selection
    void publish(path, selection).catch(() => {})
  }, [path, publish, selection])

  useEffect(() => {
    const clear = () => {
      if (active.current) void publish(path, null).catch(() => {})
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && active.current) void publish(path, active.current).catch(() => {})
    }
    const checkAfterBlur = () => {
      if (active.current && !readEditorSelection(editor)) {
        clear()
        active.current = null
      }
    }
    window.addEventListener('pagehide', clear)
    window.addEventListener('pageshow', restore)
    window.addEventListener('focus', checkAfterBlur)
    return () => {
      clear()
      active.current = null
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('focus', checkAfterBlur)
    }
  }, [editor, path, publish])

  return null
}
