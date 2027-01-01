import { Spinner } from "@/components/ui/spinner"
import { EmptyState, PanelHeader, SidebarItem } from "@/components/ui/panel"
import { SearchField } from "@/components/ui/search-field"
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react"
import { ClockIcon, FilesIcon, FileTextIcon, LinkIcon, SquaresFourIcon, MagnifyingGlassIcon, PlusIcon, TrashIcon, type Icon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { UpdateCorner } from "@/features/app-update/update-corner"
import { SharedView } from "@/features/share/shared-links"
import { desktopApp } from "@/lib/desktop-app"
import { appIconImage, useAppIcon } from "@/lib/app-icon"
import { cn } from "@/lib/utils"
import { groupTemplates, searchLocalDocuments, type LocalDocument, type LocalDocumentList, type LocalTemplate } from "./local-home-client"
import { NewMenu } from "./new-menu"
import { TemplateCard } from "./template-card"
import { DocumentCard, type DocumentActions } from "./local-document-card"
import { TrashList } from "./trash-list"

export type LauncherView = "recents" | "all" | "shared" | "templates" | "trash"

/** How many documents Recents shows. */
const RECENT_COUNT = 12
/** As many cards across as fit, so a larger window shows more of them. */
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-x-5 gap-y-6 p-1"
const SEARCH_DELAY_MS = 150
const NOTHING: ReadonlyMap<string, string | undefined> = new Map()

interface LauncherProps {
  view: LauncherView
  list: LocalDocumentList | null
  error: string | null
  busy: string | null
  dragging: boolean
  dropHandlers: { onDragOver(event: DragEvent): void; onDragLeave(event: DragEvent): void; onDrop(event: DragEvent): void }
  picker: ReactNode
  version?: string | undefined
  templates: LocalTemplate[] | null
  actionsFor(document: LocalDocument): DocumentActions
  onUseTemplate(template: LocalTemplate): void
  onCreate(): void
  newMenuOpen: boolean
  onNewMenuOpenChange(open: boolean): void
  onImport(): void
  onEmptyTrash(): void
  onChangeView(view: LauncherView): void
  onRetry(): void
}

/** A row of the side list, as in Pages' document browser. */
function SideRow({ icon: Glyph, label, selected, onClick }: { icon: Icon; label: string; selected: boolean; onClick(): void }) {
  return (
    <SidebarItem
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onClick}
    >
      <Glyph className={cn("size-4 shrink-0", selected ? "text-brand" : "text-muted-foreground")} />
      {label}
    </SidebarItem>
  )
}

/**
 * The desktop app's home screen as a document browser, in the manner of the one
 * Pages and Keynote show on launch: a translucent side (Recents, All Documents, Templates,
 * Trash), and document previews under a search field and the New menu.
 * Click selects, double click or Return opens. The trash and templates have a bar with what
 * to do with the chosen one. The window has no title; the traffic lights float over the side.
 */
export function LocalLauncher({ view, list, error, busy, dragging, dropHandlers, picker, version, templates, actionsFor, onUseTemplate, onCreate, onImport, onEmptyTrash, onChangeView, onRetry, newMenuOpen, onNewMenuOpenChange }: LauncherProps) {
  const [drafting, setDrafting] = useState(false)
  const idle = busy === null && !drafting
  const trashView = view === "trash"
  const templatesView = view === "templates"
  const sharedView = view === "shared"
  const [choice, setChoice] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.documentElement.classList.add("launcher-window")
    return () => document.documentElement.classList.remove("launcher-window")
  }, [])
  useEffect(() => {
    const onFind = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        if (!searchRef.current) return
        // Leave Find alone when an overlay/dialog is open above the launcher.
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
        event.preventDefault()
        searchRef.current.focus()
        searchRef.current.select()
      }
    }
    window.addEventListener("keydown", onFind)
    return () => window.removeEventListener("keydown", onFind)
  }, [])
  const [inText, setInText] = useState<ReadonlyMap<string, string | undefined>>(NOTHING)
  const [reading, setReading] = useState(false)
  // Titles match as you type; the documents' text a moment later, when the app has read it.
  useEffect(() => {
    const words = query.trim()
    if (!words || trashView || templatesView || sharedView) { setInText(NOTHING); setReading(false); return }
    let current = true
    setReading(true)
    const timer = window.setTimeout(() => {
      searchLocalDocuments(words).then((found) => { if (current) setInText(found) }, () => undefined).finally(() => { if (current) setReading(false) })
    }, SEARCH_DELAY_MS)
    return () => { current = false; window.clearTimeout(timer) }
  }, [query, trashView, templatesView, sharedView, list])
  const files = useMemo(() => {
    const all = list?.files ?? []
    const needle = query.trim().toLowerCase()
    // Recents is the latest few; a search looks through every document, in its title and in its text.
    if (needle) return all.filter((file) => file.title.toLowerCase().includes(needle) || (!trashView && inText.has(file.path)))
    return view === "recents" ? all.slice(0, RECENT_COUNT) : all
  }, [list, view, query, trashView, inText])
  const shownTemplates = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (templates ?? []).filter((template) => !needle || `${template.name} ${template.description} ${template.category ?? ""}`.toLowerCase().includes(needle))
  }, [templates, query])
  const templateGroups = useMemo(() => groupTemplates(shownTemplates), [shownTemplates])
  const chosen = files.find((file) => file.path === choice)
  const chosenTemplate = shownTemplates.find((template) => template.id === choice)
  const act = () => {
    if (templatesView) { if (idle && chosenTemplate) onUseTemplate(chosenTemplate); return }
    if (!idle || !chosen) return
    const actions = actionsFor(chosen)
    if (trashView) actions.onRestore(); else actions.onOpen()
  }
  const show = (next: LauncherView) => { setChoice(null); onChangeView(next) }
  const empty = !templatesView && !sharedView && list !== null && files.length === 0 && !reading
  const searching = query.trim() !== ""
  const title = trashView ? "Trash" : templatesView ? "Templates" : sharedView ? "Shared" : view === "all" ? "All Documents" : "Recents"
  const [appIcon] = useAppIcon()
  const sideRows: { id: LauncherView; icon: Icon; label: string }[] = [
    { id: "recents", icon: ClockIcon, label: "Recents" },
    { id: "all", icon: FilesIcon, label: "All Documents" },
    ...(desktopApp()?.share?.list ? [{ id: "shared" as const, icon: LinkIcon, label: "Shared" }] : []),
    { id: "templates", icon: SquaresFourIcon, label: "Templates" },
    { id: "trash", icon: TrashIcon, label: "Trash" },
  ]

  return (
    <main
      className="flex h-screen cursor-default select-none overflow-hidden text-foreground"
      // Keys in a menu or dialog opened from here reach this too, through React.
      // Card buttons (`data-open-area`) select on click and open on double-click or Enter.
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !event.currentTarget.contains(event.target as Node)) return
        const target = event.target
        if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return
        const button = target instanceof Element ? target.closest("button") : null
        if (button && !button.hasAttribute("data-open-area")) return
        event.preventDefault()
        act()
      }}
      {...dropHandlers}
    >
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 z-10 h-12" />
      {picker}
      {/* With a window material this side paints nothing: the material shows through. */}
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-line bg-desk px-3 pb-4 pt-14 material:bg-transparent">
        <div className="flex flex-col items-center px-2 text-center">
          <img src={appIconImage(appIcon)} alt="" draggable={false} className="size-[72px]" />
          <h1 className="mt-1.5 text-lg font-semibold leading-tight tracking-tight">Underleaf</h1>
          {version ? <p className="mt-0.5 text-xs text-muted-foreground">Version {version}</p> : null}
        </div>
        <nav aria-label="Library" className="mt-5 flex flex-col gap-0.5">
          {sideRows.map((row) => <SideRow key={row.id} icon={row.icon} label={row.label} selected={view === row.id} onClick={() => show(row.id)} />)}
        </nav>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col bg-background">
        <PanelHeader title={title} className="px-6 pb-2 pt-12">
          <UpdateCorner />
          {sharedView ? null : <SearchField ref={searchRef} className="w-56 min-w-0 shrink"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") setQuery("") }}
              placeholder="Search"
              aria-label={templatesView ? "Search templates" : "Search documents"}
          />}
          {trashView
            ? <Button variant="outline" size="sm" disabled={!idle || !list?.files.length} onClick={onEmptyTrash}>Empty Trash…</Button>
            : <NewMenu open={newMenuOpen} onOpenChange={onNewMenuOpenChange} busy={busy === "new" || busy === "import"} disabled={!idle} onCreate={onCreate} onTemplates={() => show("templates")} onImport={onImport} onDrafting={setDrafting} />}
        </PanelHeader>
        <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-4 pt-2", dragging && "ring-2 ring-inset ring-brand")}>
          {sharedView ? <SharedView /> : templatesView ? (
            !templates ? (
              <div className="flex justify-center py-16 text-muted-foreground"><Spinner size="md" aria-label="Loading templates" /></div>
            ) : shownTemplates.length === 0 ? (
              <p className="pt-14 text-center font-medium">No templates match</p>
            ) : (
              <div className="space-y-6">
                {templateGroups.map(([category, group]) => (
                  <section key={category} aria-label={category}>
                    {templateGroups.length > 1 ? <h2 className="px-1 pb-2 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{category}</h2> : null}
                    <ul aria-label={`${category} templates`} className={GRID}>
                      {group.map((template) => (
                        <TemplateCard key={template.id} template={template} selected={template.id === choice} loading={busy === `template:${template.id}`} disabled={!idle} onSelect={() => setChoice(template.id)} onUse={() => onUseTemplate(template)} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )
          ) : error ? (
            <div className="py-6 text-ui">
              <p className="font-medium">The documents could not be listed.</p>
              <p className="mt-1 text-muted-foreground">{error}</p>
              <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}>Try again</Button>
            </div>
          ) : !list ? (
            <div className="flex justify-center py-16 text-muted-foreground"><Spinner size="md" aria-label="Loading documents" /></div>
          ) : empty ? (
            <EmptyState icon={trashView ? <TrashIcon className="size-7 text-muted-foreground" /> : searching ? <MagnifyingGlassIcon className="size-7 text-muted-foreground" /> : <FileTextIcon className="size-7 text-muted-foreground" />} title={trashView && !searching ? "The trash is empty" : searching ? "No documents match" : "No documents yet"}>
              {!trashView && !searching ? (
                <>
                  <p className="mt-1 text-ui text-muted-foreground">Make your first one, or drop a Markdown or Word file here.</p>
                  <Button variant="brand" size="sm" className="mt-4" disabled={!idle} onClick={onCreate}><PlusIcon className="size-4" />New Document</Button>
                </>
              ) : null}
            </EmptyState>
          ) : trashView ? (
            <TrashList files={files} choice={choice} actionsFor={actionsFor} onChoose={setChoice} />
          ) : (
            <ul aria-label={title} className={GRID}>
              {files.map((file) => (
                <DocumentCard key={file.path} document={file} actions={actionsFor(file)} snippet={searching ? inText.get(file.path) : undefined} chooser={{ selected: file.path === choice, onSelect: () => setChoice(file.path) }} />
              ))}
            </ul>
          )}
          {view === "recents" && !searching && (list?.files.length ?? 0) > RECENT_COUNT ? (
            <div className="flex justify-center pt-4"><Button size="sm" variant="ghost" onClick={() => show("all")}>Show all {list?.files.length} documents</Button></div>
          ) : null}
        </div>
        {trashView || templatesView ? (
          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">
            {trashView ? (
              <Button variant="outline" size="sm" className="text-destructive" disabled={!idle || !chosen} onClick={() => chosen && actionsFor(chosen).onDestroy()}>Delete…</Button>
            ) : null}
            <Button variant="brand" size="sm" disabled={!idle || !(templatesView ? chosenTemplate : chosen)} onClick={act}>
              {chosen && busy === chosen.path ? <Spinner size="sm" aria-hidden /> : null}{trashView ? "Restore" : "Use Template"}
            </Button>
          </footer>
        ) : null}
      </section>
    </main>
  )
}
