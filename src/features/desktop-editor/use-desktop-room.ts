import { useEffect } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { canonicalJson } from "@underleaf/document-core/digest"
import { desktopApp, type EditorDocument } from "@/lib/desktop-app"
import { useDocumentStore } from "@/editor/document/store"
import { logger } from "@/lib/client-logger"
import { DeltaTracker } from "@/features/desktop-editor/document-delta"
import { baseDigests, desktopSessionPath, isDesktopSession } from "@/features/desktop-editor/desktop-session"

/** Edits are written this long after the last one. */
const SAVE_DELAY_MS = 300

/**
 * Keeps the open file and the editor together in the desktop app: the editor's state is saved through
 * the app a moment after each edit (it merges an outside change by block instead of overwriting it),
 * and a change made to the file meanwhile (an agent, git, another editor) is shown in the editor.
 */
export function useDesktopRoom(editor: PlateEditor): void {
  const documentId = useDocumentStore((state) => state.id)
  const loaded = useDocumentStore((state) => state.isLoaded)
  const failed = useDocumentStore((state) => state.errorReason !== null)
  const sessionId = useDocumentStore((state) => state.live.sessionId)

  useEffect(() => {
    const app = desktopApp()?.editor
    if (!app || !loaded || failed || !documentId || !sessionId || !isDesktopSession(sessionId)) return
    const path = desktopSessionPath(sessionId)
    const store = () => useDocumentStore.getState()
    const deltaTracker = new DeltaTracker()
    let base = baseDigests.get(sessionId) ?? ""
    let timer: ReturnType<typeof setTimeout> | undefined
    let saving = false
    let again = false
    let applying = false
    let closed = false

    const stateToSave = () => ({ content: editor.children, title: store().title, publishing: store().publishing, variables: store().variables })
    const dirty = () => store().globalRevision !== store().savedRevision

    const runSave = async (saveBase: string, doc: ReturnType<typeof stateToSave>) => {
      if (!app.saveDelta) return app.save(path, doc, saveBase)
      const { delta } = deltaTracker.compute(doc)
      try {
        return await app.saveDelta(path, delta, saveBase)
      } catch (error) {
        if (!String(error).includes("RESET_REQUIRED")) {
          deltaTracker.invalidate()
          throw error
        }
        deltaTracker.invalidate()
        const full = deltaTracker.compute(doc, { forceReset: true })
        return await app.saveDelta(path, full.delta, saveBase)
      }
    }

    const adopt = (document: EditorDocument) => {
      deltaTracker.invalidate()
      applying = true
      try {
        editor.tf.setValue(document.content as unknown as Value)
        useDocumentStore.setState({ title: document.title, publishing: document.publishing, variables: document.variables })
      } finally { applying = false }
    }

    const schedule = () => {
      if (closed) return
      clearTimeout(timer)
      timer = setTimeout(() => { void save() }, SAVE_DELAY_MS)
    }

    const save = async () => {
      if (saving) { again = true; return }
      saving = true
      const revision = store().globalRevision
      store().setSaveStatus("saving")
      try {
        const result = await runSave(base, stateToSave())
        const editedMeanwhile = store().globalRevision !== revision
        if (result.merged) deltaTracker.invalidate()
        if (result.merged && !editedMeanwhile) {
          // The file had moved on: show the merge, and take its digest as the new base.
          if (canonicalJson(result.merged.content) !== canonicalJson(editor.children)) adopt(result.merged)
          base = result.fileDigest
        } else if (!result.merged) {
          base = result.fileDigest
        }
        // Edits typed during a merge keep the old base, so the next save merges again.
        baseDigests.set(sessionId, base)
        store().setLive({ message: result.keptEditorBlocks.length > 0 ? "conflict" : null })
        if (!editedMeanwhile) store().markSaved(revision)
        else schedule()
      } catch (error) {
        deltaTracker.invalidate()
        logger.warn(`[desktop] save failed: ${error instanceof Error ? error.message : String(error)}`)
        store().setSaveStatus("error")
      } finally {
        saving = false
        if (again) { again = false; schedule() }
      }
    }

    store().setLiveMode("live")
    const unsubscribe = useDocumentStore.subscribe((state, previous) => {
      if (applying) return
      if (state.globalRevision !== previous.globalRevision) schedule()
    })
    const unlisten = app.onChanged((change) => {
      if (change.path !== path || closed) return
      if (dirty() || saving) {
        // Unsaved edits: saving merges the file's change into them.
        void save()
        return
      }
      base = change.fileDigest
      baseDigests.set(sessionId, base)
      adopt(change.document)
      store().markSaved()
    })
    const flush = () => { if (timer !== undefined) { clearTimeout(timer); void save() } }
    window.addEventListener("pagehide", flush)

    return () => {
      closed = true
      window.removeEventListener("pagehide", flush)
      unsubscribe()
      unlisten()
      if (dirty()) void runSave(base, stateToSave()).catch(() => undefined)
      clearTimeout(timer)
      void app.close(path)
      if (store().id === documentId) store().setLiveMode("off")
    }
  }, [documentId, editor, failed, loaded, sessionId])
}
