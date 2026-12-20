import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react"
import { ClockIcon, FileTextIcon, SquaresFourIcon, LeafIcon, MagnifyingGlassIcon, PlusIcon, SpinnerGapIcon, TrashIcon, TrayArrowDownIcon, type Icon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { UpdateCorner } from "@/features/app-update/update-corner"
import { appIconImage, useAppIcon } from "@/lib/app-icon"
import { cn } from "@/lib/utils"
import { groupTemplates, type LocalDocument, type LocalDocumentList, type LocalTemplate } from "./local-home-client"
import { DraftComposer } from "./draft-composer"
import { TemplateCard } from "./template-card"
import { DocumentCard, type DocumentActions } from "./local-document-card"

export type LauncherView = "recents" | "templates" | "trash"

/** An action as a welcome window lists it: a tinted glyph, a title and a line under it. */
function LauncherAction({ icon: Glyph, title, hint, busy, disabled, onClick }: { icon: Icon; title: string; hint: string; busy: boolean; disabled: boolean; onClick(): void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="group flex w-full cursor-default items-center gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-foreground/[0.07] active:bg-foreground/[0.11] disabled:opacity-50">
      <span className="flex size-7 shrink-0 items-center justify-center text-brand">
        {busy ? <SpinnerGapIcon className="size-[22px] animate-spin" /> : <Glyph className="size-[22px]" />}
      </span>
      <span className="min-w-0">
        <span className="block text-ui font-semibold leading-tight">{title}</span>
        <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground">{hint}</span>
      </span>
    </button>
  )
}

/** How many documents Recents shows. */
const RECENT_COUNT = 12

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
  onImport(): void
  onTour(): void
  onChangeView(view: LauncherView): void
  onRetry(): void
}

/** A row of the side list, as in Pages' document browser. */
function SideRow({ icon: Glyph, label, selected, onClick }: { icon: Icon; label: string; selected: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onClick}
      className={cn("flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-ui font-medium transition-colors", selected ? "bg-foreground/10" : "hover:bg-foreground/[0.06]")}
    >
      <Glyph className={cn("size-4 shrink-0", selected ? "text-brand" : "text-muted-foreground")} />
      {label}
    </button>
  )
}

/**
 * The desktop app's home screen as a document browser, in the manner of the one
 * Pages and Keynote show on launch: a translucent side (Recents, Templates,
 * Trash), a search field, the documents as cards, and a bar with New Document.
 * Click selects, double click or Return opens. The window has no resize and no
 * title; the traffic lights float over the side (`setWindowMode` in `desktop-app.ts`).
 */
export function LocalLauncher({ view, list, error, busy, dragging, dropHandlers, picker, version, templates, actionsFor, onUseTemplate, onCreate, onImport, onTour, onChangeView, onRetry }: LauncherProps) {
  const [drafting, setDrafting] = useState(false)
  const idle = busy === null && !drafting
  const trashView = view === "trash"
  const templatesView = view === "templates"
  const [choice, setChoice] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  useEffect(() => {
    document.documentElement.classList.add("launcher-window")
    return () => document.documentElement.classList.remove("launcher-window")
  }, [])
  const files = useMemo(() => {
    const all = list?.files ?? []
    const needle = query.trim().toLowerCase()
    // Recents is the latest few; a search looks through every document.
    if (needle) return all.filter((file) => file.title.toLowerCase().includes(needle))
    return view === "recents" ? all.slice(0, RECENT_COUNT) : all
  }, [list, view, query])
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
  const empty = !templatesView && list !== null && files.length === 0
  const searching = query.trim() !== ""
  const title = trashView ? "Trash" : templatesView ? "Templates" : "Recents"
  const [appIcon] = useAppIcon()
  const sideRows: { id: LauncherView; icon: Icon; label: string }[] = [
    { id: "recents", icon: ClockIcon, label: "Recents" },
    { id: "templates", icon: SquaresFourIcon, label: "Templates" },
    { id: "trash", icon: TrashIcon, label: "Trash" },
  ]

  return (
    <main
      className="flex h-screen cursor-default select-none overflow-hidden text-foreground"
      onKeyDown={(event) => { if (event.key === "Enter" && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); act() } }}
      {...dropHandlers}
    >
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 z-10 h-12" />
      {picker}
      {/* With a window material this side paints nothing: the material shows through. */}
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-black/[0.08] bg-desk px-3 pb-4 pt-14 dark:border-white/[0.08] material:bg-transparent">
        <div className="flex flex-col items-center px-2 text-center">
          <img src={appIconImage(appIcon)} alt="" draggable={false} className="size-[72px]" />
          <h1 className="mt-1.5 text-lg font-semibold leading-tight tracking-tight">Underleaf</h1>
          {version ? <p className="mt-0.5 text-xs text-muted-foreground">Version {version}</p> : null}
        </div>
        <nav aria-label="Library" className="mt-5 flex flex-col gap-0.5">
          {sideRows.map((row) => <SideRow key={row.id} icon={row.icon} label={row.label} selected={view === row.id} onClick={() => show(row.id)} />)}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5">
          <LauncherAction icon={TrayArrowDownIcon} title="Import a document…" hint="Open a .uleaf file" busy={busy === "import"} disabled={!idle} onClick={onImport} />
          <LauncherAction icon={LeafIcon} title="Take the tour" hint="Learn Underleaf with Chipi" busy={busy === "tour"} disabled={!idle} onClick={onTour} />
        </div>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col bg-background">
        <div className="flex shrink-0 items-center gap-3 px-6 pb-2 pt-12">
          <h2 className="text-sm font-semibold">{title}</h2>
          <span className="flex-1" />
          <UpdateCorner />
          <label className="relative block w-56">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") setQuery("") }}
              placeholder="Search"
              aria-label={templatesView ? "Search templates" : "Search documents"}
              className="h-7 w-full select-text rounded-md border border-line bg-fill-hover pl-8 pr-2 text-ui outline-none placeholder:text-muted-foreground focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
            />
          </label>
        </div>
        <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2", dragging && "ring-2 ring-inset ring-brand")}>
          {view === "recents" && !searching && (
            <DraftComposer disabled={!idle} onBusy={setDrafting} />
          )}
          {templatesView ? (
            !templates ? (
              <div className="flex justify-center py-16 text-muted-foreground"><SpinnerGapIcon className="size-5 animate-spin" aria-label="Loading templates" /></div>
            ) : shownTemplates.length === 0 ? (
              <p className="pt-14 text-center font-medium">No templates match</p>
            ) : (
              <div className="space-y-6">
                {templateGroups.map(([category, group]) => (
                  <section key={category} aria-label={category}>
                    {templateGroups.length > 1 ? <h2 className="px-1 pb-2 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{category}</h2> : null}
                    <ul aria-label={`${category} templates`} className="grid grid-cols-3 gap-x-4 gap-y-5 p-1">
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
              <button type="button" className="mt-4 rounded-md border border-line px-3 py-1 text-xs" onClick={onRetry}>Try again</button>
            </div>
          ) : !list ? (
            <div className="flex justify-center py-16 text-muted-foreground"><SpinnerGapIcon className="size-5 animate-spin" aria-label="Loading documents" /></div>
          ) : empty ? (
            <div className="flex flex-col items-center justify-center pt-10 text-center">
              {trashView ? <TrashIcon className="size-7 text-muted-foreground" /> : searching ? <MagnifyingGlassIcon className="size-7 text-muted-foreground" /> : <FileTextIcon className="size-7 text-muted-foreground" />}
              <p className="mt-3 font-medium">{trashView && !searching ? "The trash is empty" : searching ? "No documents match" : "No documents yet"}</p>
              {!trashView && !searching ? (
                <>
                  <p className="mt-1 text-ui text-muted-foreground">Describe a draft above, start blank, or drop a .uleaf file here.</p>
                  <Button variant="outline" size="sm" className="mt-4" disabled={!idle} onClick={onCreate}><PlusIcon className="size-4" />Blank document</Button>
                </>
              ) : null}
            </div>
          ) : (
            <>
              {view === "recents" && !searching && (
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <span className="text-xs font-medium text-muted-foreground">Recent documents</span>
                  <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => show("templates")}>
                    Browse templates
                  </button>
                </div>
              )}
              <ul aria-label={title} className="grid grid-cols-3 gap-x-4 gap-y-5 p-1">
                {files.map((file) => (
                  <DocumentCard key={file.path} document={file} actions={actionsFor(file)} compact chooser={{ selected: file.path === choice, onSelect: () => setChoice(file.path) }} />
                ))}
              </ul>
            </>
          )}
        </div>
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">
          <Button variant={trashView ? "brand" : "outline"} size="sm" className="min-w-16" disabled={!idle || !(templatesView ? chosenTemplate : chosen)} onClick={act}>
            {chosen && busy === chosen.path ? <SpinnerGapIcon className="size-4 animate-spin" /> : null}{trashView ? "Restore" : templatesView ? "Use Template" : "Open"}
          </Button>
          {trashView ? null : (
            <Button variant="brand" size="sm" disabled={!idle} onClick={onCreate}>
              {busy === "new" ? <SpinnerGapIcon className="size-4 animate-spin" /> : <PlusIcon className="size-4" />}New Document
            </Button>
          )}
        </footer>
      </section>
    </main>
  )
}
