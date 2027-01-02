import { useEffect } from "react"
import type { PlateEditor } from "platejs/react"
import { canonicalJson } from "@underleaf/document-core/digest"
import { desktopApp, type EditorDocument } from "@/lib/desktop-app"
import { useDocumentStore } from "@/editor/document/store"
import { toast } from "sonner"
import { takeSaveReason } from "./save-reason"
import { logger } from "@/lib/client-logger"
import { DeltaTracker } from "@/features/desktop-editor/document-delta"
import { applyOutsideDocument } from "@/features/desktop-editor/apply-outside"
import { baseDigests, desktopSessionPath, isDesktopSession } from "@/features/desktop-editor/desktop-session"

/** Edits are written this long after the last one. */
const SAVE_DELAY_MS = 300

/** Steady typing never pauses for the delay above, so a save goes out at least this often while it goes on. */
const SAVE_MAX_WAIT_MS = 1_500

/** Gives up waiting for a save after this long. */
const FLUSH_TIMEOUT_MS = 15_000

let activeFlush: (() => Promise<void>) | undefined

/**
 * Writes the editor's pending edits to the file now and resolves once the file holds them (rejects if the
 * save fails), for what reads the file right after, such as a share link. Resolves at once with no open file.
 */
export function flushDesktopSave(): Promise<void> {
  return activeFlush ? activeFlush() : Promise.resolve()
}

/** Try Again beside the document's name: saves now rather than at the next retry. A failure shows there again. */
export function retryDesktopSave(): void {
  useDocumentStore.getState().setSaveStatus("saving")
  void flushDesktopSave().catch(() => undefined)
}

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
    let waitingSince = 0
    let saving: Promise<void> | undefined
    let again = false
    let applying = false
    let closed = false
    let failures = 0
    let retrySummary: string | undefined

    const stateToSave = () => ({ content: editor.children, title: store().title, publishing: store().publishing, variables: store().variables })
    const dirty = () => store().globalRevision !== store().savedRevision
    const stillOpen = () => store().id === documentId && store().live.sessionId === sessionId

    const runSave = async (saveBase: string, doc: ReturnType<typeof stateToSave>, fullReset = false) => {
      if (fullReset) deltaTracker.invalidate()
      const delta = deltaTracker.compute(doc)
      const summary = takeSaveReason() ?? (saving ? undefined : retrySummary)
      if (summary) {
        delta.summary = summary
        retrySummary = summary
      }
      try {
        const result = await app.saveDelta(path, delta, saveBase)
        retrySummary = undefined
        return result
      } catch (error) {
        if (!String(error).includes("RESET_REQUIRED")) {
          deltaTracker.invalidate()
          throw error
        }
        deltaTracker.invalidate()
        const full = deltaTracker.compute(doc)
        if (summary) full.summary = summary
        const result = await app.saveDelta(path, full, saveBase)
        retrySummary = undefined
        return result
      }
    }

    const adopt = (document: EditorDocument) => {
      deltaTracker.invalidate()
      applying = true
      try {
        applyOutsideDocument(editor, document)
      } finally { applying = false }
    }

    const schedule = () => {
      if (closed) return
      const now = Date.now()
      if (timer === undefined) waitingSince = now
      clearTimeout(timer)
      const delay = Math.max(0, Math.min(SAVE_DELAY_MS, waitingSince + SAVE_MAX_WAIT_MS - now))
      timer = setTimeout(() => { timer = undefined; void save() }, delay)
    }

    const performSave = async () => {
      const revision = store().globalRevision
      store().setSaveStatus("saving")
      try {
        const result = await runSave(base, stateToSave())
        if (closed || !stillOpen()) return
        const editedMeanwhile = store().globalRevision !== revision
        if (result.merged) deltaTracker.invalidate()
        if (result.merged && !editedMeanwhile) {
          // The file had moved on: show the merge, and take its digest as the new base.
          const merged = result.merged
          const changed = canonicalJson(merged.content) !== canonicalJson(editor.children)
            || merged.title !== store().title
            || canonicalJson(merged.publishing) !== canonicalJson(store().publishing)
            || canonicalJson(merged.variables) !== canonicalJson(store().variables)
          if (changed) adopt(merged)
          base = result.fileDigest
        } else if (!result.merged) {
          base = result.fileDigest
        }
        // Edits typed during a merge keep the old base, so the next save merges again.
        baseDigests.set(sessionId, base)
        store().setLive({ message: result.keptEditorBlocks.length > 0 ? "conflict" : null })
        if (result.keptEditorBlocks.length > 0) {
          const count = result.keptEditorBlocks.length
          toast.info(count === 1 ? "Your edit replaced a change made outside the editor" : `Your edits replaced ${count} changes made outside the editor`, {
            id: "underleaf-merge-conflict",
            description: "You and another app changed the same text at the same time. The other version is in Version history.",
          })
        }
        if (!editedMeanwhile) store().markSaved(revision)
        else schedule()
        failures = 0
      } catch (error) {
        deltaTracker.invalidate()
        if (closed || !stillOpen()) return
        const message = error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String((error as { message: unknown }).message) : String(error)
        logger.warn(`[desktop] save failed: ${message}`)
        // The header says so beside the name until a save works again (SaveNotice). Keep trying: the edits are only on this page.
        store().setSaveError(message)
        failures += 1
        if (!closed) { clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void save() }, Math.min(30_000, 2_000 * failures)) }
      } finally {
        saving = undefined
        if (again) { again = false; schedule() }
      }
    }

    const save = () => {
      if (saving) { again = true; return saving }
      saving = performSave()
      return saving
    }

    store().setLiveMode("live")
    const unsubscribe = useDocumentStore.subscribe((state, previous) => {
      if (applying) return
      if (state.globalRevision !== previous.globalRevision) schedule()
    })
    const unlisten = app.onChanged((change) => {
      if (change.path !== path || closed) return
      // The file as this editor last wrote it (its own save, seen by the watcher): nothing to take in.
      if (change.fileDigest === base) return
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
    // The page is going away: what is not yet written goes out now, even while another save is on its way
    // (waiting for that one to finish would lose it).
    const flush = () => {
      if (!stillOpen() || (timer === undefined && !again)) return
      clearTimeout(timer)
      timer = undefined
      if (saving) void runSave(base, stateToSave(), true).catch(() => undefined)
      else void save()
    }
    window.addEventListener("pagehide", flush)
    const drain = async (signal: AbortSignal) => {
      while (dirty() || saving || timer !== undefined) {
        signal.throwIfAborted()
        if (closed) throw new Error("The document was closed before your latest edits were saved.")
        if (store().saveStatus === "error") throw new Error("Your latest edits aren't saved yet. Try again once they are.")
        // While a write is in flight, pagehide needs the timer to see newer edits.
        if (saving) {
          await saving
          continue
        }
        clearTimeout(timer)
        timer = undefined
        await save()
      }
      if (closed) throw new Error("The document closed during the save.")
    }
    const flushNow = async () => {
      const controller = new AbortController()
      let timeout: ReturnType<typeof setTimeout> | undefined
      const deadline = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort()
          reject(new Error("Saving your latest edits is taking too long. Try again in a moment."))
        }, FLUSH_TIMEOUT_MS)
      })
      try { await Promise.race([drain(controller.signal), deadline]) }
      finally { clearTimeout(timeout) }
    }
    activeFlush = flushNow
    const unregisterFlush = app.onFlush?.(flushNow)

    return () => {
      closed = true
      unregisterFlush?.()
      if (activeFlush === flushNow) activeFlush = undefined
      window.removeEventListener("pagehide", flush)
      unsubscribe()
      unlisten()
      if (stillOpen() && dirty() && (!saving || timer !== undefined || again)) {
        void runSave(base, stateToSave(), Boolean(saving)).catch(() => undefined)
      }
      clearTimeout(timer)
      void app.close(path)
      if (store().id === documentId) store().setLiveMode("off")
    }
  }, [documentId, editor, failed, loaded, sessionId])
}
