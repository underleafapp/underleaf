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
