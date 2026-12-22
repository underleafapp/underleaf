import { Spinner } from "@/components/ui/spinner"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { FileTextIcon, LeafIcon, ListIcon, SquaresFourIcon, TrashIcon, TrayArrowDownIcon, XIcon } from "@underleaf/document-export/product-icons"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  createLocalDocument, deleteLocalDocument, IMPORTABLE, isImportable, listLocalTemplates, exportLocalDocument, importLocalDocument, inDesktopApp, listLocalDocuments,
  duplicateLocalDocument, openLocalDocument, renameLocalDocument, restoreLocalDocument, trashLocalDocument, type LocalDocument, type LocalDocumentList, type LocalTemplate,
} from "./local-home-client"
import { DocumentCard, DocumentRow, type DocumentActions } from "./local-document-card"
import { NewDocumentButton } from "./new-document-button"
import { LocalLauncher, type LauncherView } from "./local-launcher"
import { desktopApp } from "@/lib/desktop-app"
import { localTelemetry } from "@/lib/product-mode"
import { WelcomeFlow } from "@/features/onboarding/welcome-flow"
import { useWelcomeStore } from "@/features/onboarding/welcome-store"
import { HomeWelcome, TOUR_DOCUMENT_TITLE, beginTour } from "@/features/onboarding/home-welcome"
import { errorText } from "@/lib/error-text"
import { confirmAction } from "@/lib/native-ui"

const message = errorText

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
  const [layout, setLayout] = useState<"cards" | "list">(() => (typeof localStorage !== "undefined" && localStorage.getItem("underleaf-home-layout") === "list" ? "list" : "cards"))
  const cards = layout === "cards"
  const chooseLayout = (next: "cards" | "list") => { setLayout(next); try { localStorage.setItem("underleaf-home-layout", next) } catch { /* private mode */ } }
  const [renaming, setRenaming] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const app = inDesktopApp()
  // The desktop app shows the home screen as the Open browser, a window of its own;
  // each document opens in an editor window.
  const launcher = typeof desktopApp()?.openEditor === "function"
  const welcomed = useWelcomeStore((state) => state.done)

  const trashed = view === "trash"
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      setList(await listLocalDocuments({ trashed, ...(signal ? { signal } : {}) }))
      setError(null)
    } catch (caught) {
      if (!signal?.aborted) setError(message(caught))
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
    const controller = new AbortController()
    listLocalTemplates(controller.signal).then(setTemplates, (caught: unknown) => { if (!controller.signal.aborted) toast.error(message(caught)) })
    return () => controller.abort()
  }, [view, templates])

  const go = (url: string) => {
    const bridge = desktopApp()
    if (bridge?.openEditor) bridge.openEditor(new URL(url, window.location.origin).href).catch((caught: unknown) => toast.error(typeof caught === "string" ? caught : message(caught)))
    else void navigate({ to: url })
  }
  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key)
    try { await action() }
    catch (caught) { toast.error(message(caught)) }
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
    for (const candidate of chosen) last = (await importLocalDocument(candidate)).url
    if (chosen.length === 1 && last) go(last)
    else { toast.success(`Imported ${chosen.length} documents`); await refresh() }
  })
  const trash = (document: LocalDocument) => run(document.path, async () => {
    await trashLocalDocument(document.path)
    toast.success(`Moved “${document.title}” to the trash`, { action: { label: "Undo", onClick: () => { void restoreLocalDocument(document.path).then(() => refresh()) } } })
    await refresh()
    keepFocusAt(document.path)
  })
  const rename = (document: LocalDocument, title: string) => { setRenaming(null); keepFocusAt(document.path); return run(document.path, async () => { await renameLocalDocument(document.path, title); await refresh(); keepFocusAt(document.path) }) }
  const duplicate = (document: LocalDocument) => run(document.path, async () => { await duplicateLocalDocument(document.path); await refresh(); toast.success(`Duplicated “${document.title}”`) })
  const restore = (document: LocalDocument) => run(document.path, async () => { await restoreLocalDocument(document.path); await refresh(); keepFocusAt(document.path) })
  const destroy = (document: LocalDocument) => run(document.path, async () => {
    if (!await confirmAction({ title: `Delete “${document.title}” for good?`, message: "This can't be undone.", confirm: "Delete", destructive: true })) return
    await deleteLocalDocument(document.path)
    await refresh()
    keepFocusAt(document.path)
  })

  const emptyTrash = () => run("empty", async () => {
    const files = list?.files ?? []
    if (!await confirmAction({ title: files.length === 1 ? `Delete “${files[0]!.title}” for good?` : `Delete ${files.length} documents for good?`, message: "This can't be undone.", confirm: "Empty Trash", destructive: true })) return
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

  // Native app menu items (File > New Document, Import…) call these.
  useEffect(() => {
    const target = window as { underleafHome?: { create(): void; import(): void } }
    target.underleafHome = { create: () => { void create() }, import: () => picker.current?.click() }
    return () => { delete target.underleafHome }
  })

  const trashView = view === "trash"
  const actionsFor = (document: LocalDocument): DocumentActions => ({
    trashView, busy: busy !== null, loading: busy === document.path, showPath: !app,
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

  if (launcher && !welcomed) {
    return (
      <WelcomeFlow onDone={(next) => {
        useWelcomeStore.getState().finish()
        if (next === "blank") void create()
        else if (next === "tour") void startTour()
      }} />
    )
  }
  if (launcher) {
    return (
      <LocalLauncher
        version={localTelemetry()?.version}
        view={view} list={list} error={error} busy={busy} dragging={dragging} dropHandlers={dropHandlers} picker={picked}
        actionsFor={actionsFor} templates={templates} onUseTemplate={(template) => { void useTemplate(template) }}
        onCreate={() => { void create() }} onImport={() => picker.current?.click()} onEmptyTrash={() => { void emptyTrash() }}
        onChangeView={setView} onRetry={() => { void refresh() }}
      />
    )
  }
  return (
    <main
      className="min-h-screen bg-desk text-foreground"
      {...dropHandlers}
    >
      {app ? <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 h-13" /> : null}
      {picked}
      <div className="mx-auto w-full max-w-5xl px-6 pb-16 pt-14">
        <header className="mb-8 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-title text-2xl font-normal">{trashView ? "Trash" : "Your documents"}</h1>
            {!app && list && !trashView ? <p className="mt-1 truncate text-ui text-muted-foreground">{list.folder}</p> : null}
          </div>
          {trashView ? (
            <Button variant="secondary" onClick={() => setView("recents")}><XIcon className="size-4" />Close trash</Button>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 rounded-md bg-fill-hover p-0.5">
                <Button variant="ghost" size="icon-sm" aria-label="Card view" aria-pressed={cards} className={cn(cards && "bg-background shadow-xs hover:bg-background")} onClick={() => chooseLayout("cards")}><SquaresFourIcon className="size-4" /></Button>
                <Button variant="ghost" size="icon-sm" aria-label="List view" aria-pressed={!cards} className={cn(!cards && "bg-background shadow-xs hover:bg-background")} onClick={() => chooseLayout("list")}><ListIcon className="size-4" /></Button>
              </div>
              <Button variant="ghost" size="icon-sm" title="Take the tour" aria-label="Take the tour" onClick={() => { void startTour() }} disabled={busy !== null}><LeafIcon className="size-4" /></Button>
              <Button variant="ghost" size="icon-sm" title="Trash" aria-label="Trash" onClick={() => setView("trash")}><TrashIcon className="size-4" /></Button>
              <Button variant="secondary" onClick={() => picker.current?.click()} disabled={busy !== null}>
                {busy === "import" ? <Spinner size="sm" aria-hidden /> : <TrayArrowDownIcon className="size-4" />}
                Import
              </Button>
              <NewDocumentButton busy={busy === "new"} disabled={busy !== null} onCreate={() => { void create() }} />
            </div>
          )}
        </header>

        {!trashView ? <HomeWelcome busy={busy === "tour"} onStart={() => { void startTour() }} /> : null}

        {error ? (
          <div className="surface-panel p-6 text-ui">
            <p className="font-medium">The documents could not be listed.</p>
            <p className="mt-1 text-muted-foreground">{error}</p>
            <Button className="mt-4" variant="secondary" onClick={() => { void refresh() }}>Try again</Button>
          </div>
        ) : !list ? (
          <div className="flex justify-center py-16 text-muted-foreground"><Spinner size="md" aria-label="Loading documents" /></div>
        ) : list.files.length === 0 ? (
          <div className={cn("surface-panel flex flex-col items-center px-6 py-14 text-center", dragging && "ring-2 ring-brand")}>
            {trashView ? <TrashIcon className="size-8 text-muted-foreground" /> : <FileTextIcon className="size-8 text-muted-foreground" />}
            <p className="mt-3 font-medium">{trashView ? "The trash is empty" : "No documents yet"}</p>
            {!trashView ? <p className="mt-1 max-w-sm text-ui text-muted-foreground">Start a new document, import a Markdown or Word file, or ask Claude or Codex to write one for you.</p> : null}
          </div>
        ) : (
          <ul
            className={cn(cards ? "grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4" : "surface-panel divide-y divide-line overflow-hidden", dragging && "rounded-xl ring-2 ring-brand")}
            aria-label={trashView ? "Trash" : "Documents"}
          >
            {list.files.map((document) => cards
              ? <DocumentCard key={document.path} document={document} actions={actionsFor(document)} />
              : <DocumentRow key={document.path} document={document} actions={actionsFor(document)} />)}
          </ul>
        )}
        {list?.truncated ? <p className="mt-3 text-xs text-muted-foreground">Showing the 500 most recent documents.</p> : null}
      </div>
    </main>
  )
}
