import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import {
  createLocalDocument, deleteLocalDocument, IMPORTABLE, isImportable, listLocalTemplates, exportLocalDocument, importLocalDocument, inDesktopApp, listLocalDocuments,
  duplicateLocalDocument, openLocalDocument, renameLocalDocument, restoreLocalDocument, trashLocalDocument, type LocalDocument, type LocalDocumentList, type LocalTemplate,
} from "./local-home-client"
import type { DocumentActions } from "./local-document-card"
import { LocalLauncher, type LauncherView } from "./local-launcher"
import { confirmTurnOff } from "@/features/share/shared-links"
import { desktopApp } from "@/lib/desktop-app"
import { localTelemetry } from "@/lib/product-mode"
import { WelcomeFlow } from "@/features/onboarding/welcome-flow"
import { useWelcomeStore } from "@/features/onboarding/welcome-store"
import { TOUR_DOCUMENT_TITLE, beginTour } from "@/features/onboarding/home-welcome"
import { errorText } from "@/lib/error-text"
import { confirmAction } from "@/lib/native-ui"

/**
 * The app's home screen: every document in the library, newest first, plus
 * the trash. Underleaf, Markdown and Word files come in; documents go out as `.uleaf`.
 */
export function LocalHome() {
  const navigate = useNavigate()
  const [view, setView] = useState<LauncherView>("recents")
  const [list, setList] = useState<LocalDocumentList | null>(null)
  const [templates, setTemplates] = useState<LocalTemplate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const [showLibrary, setShowLibrary] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const app = inDesktopApp()
  // The desktop library lives in a window of its own;
  // each document opens in an editor window.
  const launcher = typeof desktopApp()?.openEditor === "function"
  const welcomed = useWelcomeStore((state) => state.done)

  const trashed = view === "trash"
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await listLocalDocuments({ trashed })
      if (signal?.aborted) return
      setList(next)
      setError(null)
    } catch (caught) {
      if (!signal?.aborted) setError(errorText(caught))
    }
  }, [trashed])

  useEffect(() => {
    const controller = new AbortController()
    setList(null)
    void refresh(controller.signal)
    // Agents and the CLI change documents too: look again when the window comes back.
    const onFocus = () => { void refresh() }
    window.addEventListener("focus", onFocus)
    return () => { controller.abort(); window.removeEventListener("focus", onFocus) }
  }, [refresh])

  useEffect(() => {
    if (view !== "templates" || templates) return
    let current = true
    listLocalTemplates().then((next) => { if (current) setTemplates(next) }, (caught: unknown) => { if (current) toast.error(errorText(caught)) })
    return () => { current = false }
  }, [view, templates])

  const go = (url: string) => {
    const bridge = desktopApp()
    if (bridge?.openEditor) bridge.openEditor(new URL(url, window.location.origin).href).catch((caught: unknown) => toast.error(typeof caught === "string" ? caught : errorText(caught)))
    else void navigate({ to: url })
  }
  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key)
    try { await action() }
    catch (caught) { toast.error(errorText(caught)) }
    finally { setBusy(null) }
  }
  /**
   * After a rename, trash or restore the card it started from may be gone or redrawn: focus goes to the card at the
   * same place in the list (or the last one), not to the page's body.
   */
  const keepFocusAt = (path: string) => {
    const cards = Array.from(window.document.querySelectorAll<HTMLElement>("[data-open-area]"))
    const at = Math.max(0, cards.findIndex((card) => card.closest("[data-document-path]")?.getAttribute("data-document-path") === path))
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const active = window.document.activeElement
      if (active && active !== window.document.body) return
      const now = Array.from(window.document.querySelectorAll<HTMLElement>("[data-open-area]"))
      const same = now.find((card) => card.closest("[data-document-path]")?.getAttribute("data-document-path") === path)
      ;(same ?? now[Math.min(at, now.length - 1)])?.focus()
    }))
  }

  const create = () => run("new", async () => go((await createLocalDocument("Untitled")).url))
  const useTemplate = (template: LocalTemplate) => run(`template:${template.id}`, async () => go((await createLocalDocument("", template.id)).url))
  const startTour = () => run("tour", async () => {
    const created = await createLocalDocument(TOUR_DOCUMENT_TITLE)
    beginTour()
    go(created.url)
  })
  const open = (document: LocalDocument) => run(document.path, async () => go((await openLocalDocument(document.path)).url))
  const importFiles = (files: FileList | File[]) => run("import", async () => {
    const chosen = [...files].filter((candidate) => isImportable(candidate.name))
    if (chosen.length === 0) { toast.error("Choose an Underleaf, Markdown or Word (.docx) file."); return }
    let last: string | undefined
    const failed: string[] = []
    // One file that can't be read doesn't stop the rest.
    for (const candidate of chosen) {
      try { last = (await importLocalDocument(candidate)).url }
      catch (caught) { failed.push(`${candidate.name}: ${errorText(caught)}`) }
    }
    const imported = chosen.length - failed.length
    if (failed.length) toast.error(`${imported ? `Imported ${imported}. ` : ""}Could not import ${failed.join("; ")}`)
    if (chosen.length === 1 && last) go(last)
    else if (imported) { if (!failed.length) toast.success(`Imported ${imported} documents`); await refresh() }
  })
  const turnOffLink = async (document: LocalDocument) => {
    if (!await confirmTurnOff(document.title)) return
    try { await desktopApp()!.share!.turnOff!(document.shareId!); toast.success("The link is turned off"); await refresh() }
    catch (caught) { toast.error(errorText(caught)) }
  }
  const trash = (document: LocalDocument) => run(document.path, async () => {
    await trashLocalDocument(document.path)
    toast.success(`Moved “${document.title}” to the trash`, {
      action: { label: "Undo", onClick: () => { void restoreLocalDocument(document.path).then(() => refresh()) } },
      // Trashing the file leaves the copy on the web readable: say so, and offer to take it down.
      ...(document.shareId ? { description: "Its shared link still works.", duration: 10_000, cancel: { label: "Turn off link", onClick: () => { void turnOffLink(document) } } } : {}),
    })
    await refresh()
    keepFocusAt(document.path)
  })
  const rename = (document: LocalDocument, title: string) => { setRenaming(null); keepFocusAt(document.path); return run(document.path, async () => { await renameLocalDocument(document.path, title); await refresh(); keepFocusAt(document.path) }) }
  const duplicate = (document: LocalDocument) => run(document.path, async () => { await duplicateLocalDocument(document.path); await refresh(); toast.success(`Duplicated “${document.title}”`) })
  const restore = (document: LocalDocument) => run(document.path, async () => { await restoreLocalDocument(document.path); await refresh(); keepFocusAt(document.path) })
  const destroy = (document: LocalDocument) => run(document.path, async () => {
    if (!await confirmAction({ title: `Delete “${document.title}” for good?`, message: `This can't be undone.${document.shareId ? " Its shared link keeps working until you turn it off in Shared." : ""}`, confirm: "Delete", destructive: true })) return
    await deleteLocalDocument(document.path)
    await refresh()
    keepFocusAt(document.path)
  })

  const emptyTrash = () => run("empty", async () => {
    const files = list?.files ?? []
    if (!await confirmAction({ title: files.length === 1 ? `Delete “${files[0]!.title}” for good?` : `Delete ${files.length} documents for good?`, message: `This can't be undone.${files.some((file) => file.shareId) ? " Shared links keep working until you turn them off in Shared." : ""}`, confirm: "Empty Trash", destructive: true })) return
    try { for (const file of files) await deleteLocalDocument(file.path) }
    finally { await refresh() }
  })

  // Help > Take the Tour, from this window's menu or, with `#tour`, from any other.
  useEffect(() => {
    const tour = () => { void startTour() }
    window.addEventListener("underleaf:take-tour", tour)
    if (window.location.hash === "#tour") {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
      tour()
    }
    return () => window.removeEventListener("underleaf:take-tour", tour)
  }, [])

  // File > New Document can open this window or bring it forward.
  useEffect(() => {
    const openNewMenu = () => {
      if (window.location.hash !== "#new") return
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
      setShowLibrary(true)
      setView((current) => current === "trash" ? "recents" : current)
      setNewMenuOpen(true)
    }
    openNewMenu()
    window.addEventListener("hashchange", openNewMenu)
    return () => window.removeEventListener("hashchange", openNewMenu)
  }, [])

  const actionsFor = (document: LocalDocument): DocumentActions => ({
    trashView: trashed, busy: busy !== null, loading: busy === document.path, showPath: !app,
    renaming: renaming === document.path,
    onOpen: () => { void open(document) },
    onStartRename: () => setRenaming(document.path),
    onRename: (title) => { void rename(document, title) },
    onCancelRename: () => { setRenaming(null); keepFocusAt(document.path) },
    onDuplicate: () => { void duplicate(document) },
    onExport: () => { void exportLocalDocument({ path: document.path }) },
    onTrash: () => { void trash(document) },
    onRestore: () => { void restore(document) },
    onDestroy: () => { void destroy(document) },
  })
  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true) } },
    onDragLeave: (event: React.DragEvent) => { if (event.currentTarget === event.target) setDragging(false) },
    onDrop: (event: React.DragEvent) => { event.preventDefault(); setDragging(false); if (event.dataTransfer.files.length) void importFiles(event.dataTransfer.files) },
  }
  const picked = <input ref={picker} type="file" accept={IMPORTABLE.join(",")} multiple hidden onChange={(event) => { if (event.target.files?.length) void importFiles(event.target.files); event.target.value = "" }} />

  if (launcher && !welcomed && !showLibrary) {
    return (
      <WelcomeFlow onDone={(next) => {
        useWelcomeStore.getState().finish()
        if (next === "blank") void create()
        else if (next === "tour") void startTour()
      }} />
    )
  }
  return (
    <LocalLauncher
      version={localTelemetry()?.version}
      view={view} list={list} error={error} busy={busy} dragging={dragging} dropHandlers={dropHandlers} picker={picked}
      actionsFor={actionsFor} templates={templates} onUseTemplate={(template) => { void useTemplate(template) }}
      onCreate={() => { void create() }} onImport={() => picker.current?.click()} onEmptyTrash={() => { void emptyTrash() }}
      newMenuOpen={newMenuOpen} onNewMenuOpenChange={setNewMenuOpen}
      onChangeView={setView} onRetry={() => { void refresh() }}
    />
  )
}
