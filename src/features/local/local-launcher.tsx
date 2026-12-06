import { useEffect, useState, type DragEvent, type ReactNode } from "react"
import { FileTextIcon, PlusIcon, SpinnerGapIcon, TrashIcon, TrayArrowDownIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { LocalDocument, LocalDocumentList } from "./local-home-client"
import { DocumentCard, type DocumentActions } from "./local-document-card"

interface LauncherProps {
  trashView: boolean
  list: LocalDocumentList | null
  error: string | null
  busy: string | null
  dragging: boolean
  dropHandlers: { onDragOver(event: DragEvent): void; onDragLeave(event: DragEvent): void; onDrop(event: DragEvent): void }
  picker: ReactNode
  version?: string | undefined
  actionsFor(document: LocalDocument): DocumentActions
  onCreate(): void
  onImport(): void
  onTour(): void
  onChangeView(trash: boolean): void
  onRetry(): void
}

const BLANK = "\0blank"

/** A row of the side list, as in Pages' template chooser. */
function SideRow({ icon: Glyph, label, selected, onClick }: { icon: typeof FileTextIcon; label: string; selected: boolean; onClick(): void }) {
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

/** The first choice: an empty page with a plus, in the same frame as a document's card. */
function BlankCard({ selected, busy, onSelect, onOpen }: { selected: boolean; busy: boolean; onSelect(): void; onOpen(): void }) {
  return (
    <li className="group relative flex min-w-0 flex-col">
      <button type="button" aria-pressed={selected} disabled={busy} onClick={onSelect} onDoubleClick={onOpen} className="block w-full cursor-default rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
        <span className={cn("relative block h-[124px] overflow-hidden rounded-xl border border-line bg-fill-hover px-3.5 pt-3.5 transition-colors group-hover:border-line-strong dark:bg-black/35", selected && "border-transparent ring-2 ring-brand ring-offset-2 ring-offset-background")}>
          <span className="flex h-full items-center justify-center rounded-t-[3px] bg-card shadow-sm dark:bg-foreground/[0.14] dark:shadow-md">
            <PlusIcon className="size-7 text-brand" />
          </span>
        </span>
      </button>
      <div className="min-w-0 px-0.5 pt-2.5">
        <h3 className="truncate text-ui font-medium leading-snug">Blank document</h3>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">Start from an empty page</p>
      </div>
    </li>
  )
}

/**
 * The desktop app's home screen as a New Document chooser, in the manner of the
 * template choosers in Pages and Keynote: a list on a translucent side, a grid
 * of choices (a blank page, then the documents already made), and a bar with a
 * default button. Click selects, double click or Return does it. The window has
 * no resize and no title; the traffic lights float over the side (`setWindowMode`
 * in `desktop-app.ts`).
 */
export function LocalLauncher({ trashView, list, error, busy, dragging, dropHandlers, picker, version, actionsFor, onCreate, onImport, onTour, onChangeView, onRetry }: LauncherProps) {
  const idle = busy === null
  const [choice, setChoice] = useState<string>(BLANK)
  useEffect(() => {
    document.documentElement.classList.add("launcher-window")
    return () => document.documentElement.classList.remove("launcher-window")
  }, [])
  const files = list?.files ?? []
  const chosen = trashView ? files.find((file) => file.path === choice) : choice === BLANK ? undefined : files.find((file) => file.path === choice)
  const blank = !trashView && !chosen
  const primary = trashView ? "Restore" : blank ? "Create" : "Open"
  const canAct = idle && (blank || chosen !== undefined)
  const act = () => {
    if (!canAct) return
    if (blank) onCreate()
    else if (chosen) {
      const actions = actionsFor(chosen)
      if (trashView) actions.onRestore(); else actions.onOpen()
    }
  }
  const show = (trash: boolean) => { setChoice(BLANK); onChangeView(trash) }

  return (
    <main
      className="flex h-screen cursor-default select-none overflow-hidden text-foreground"
      onKeyDown={(event) => { if (event.key === "Enter" && !(event.target instanceof HTMLInputElement)) { event.preventDefault(); act() } }}
      {...dropHandlers}
    >
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 z-10 h-12" />
      {picker}
      {/* On macOS this side paints nothing: the window's sidebar material shows through. */}
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-black/[0.08] bg-desk px-3 pb-4 pt-14 dark:border-white/[0.08] mac-app:bg-transparent">
        <div className="flex flex-col items-center px-2 text-center">
          <img src="/underleaf-app-icon.svg" alt="" draggable={false} className="size-[88px]" />
          <h1 className="mt-2 text-[17px] font-semibold leading-tight tracking-tight">Underleaf</h1>
          {version ? <p className="mt-0.5 text-xs text-muted-foreground">Version {version}</p> : null}
        </div>
        <nav aria-label="Library" className="mt-7 flex flex-col gap-0.5">
          <SideRow icon={FileTextIcon} label="Documents" selected={!trashView} onClick={() => show(false)} />
          <SideRow icon={TrashIcon} label="Trash" selected={trashView} onClick={() => show(true)} />
        </nav>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col bg-background">
        <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-4 pt-12", dragging && "ring-2 ring-inset ring-brand")}>
          <h2 className="mb-3.5 text-[13px] font-semibold">{trashView ? "Trash" : "New Document"}</h2>
          {error ? (
            <div className="py-6 text-ui">
              <p className="font-medium">The documents could not be listed.</p>
              <p className="mt-1 text-muted-foreground">{error}</p>
              <button type="button" className="mt-4 rounded-md border border-line px-3 py-1 text-xs" onClick={onRetry}>Try again</button>
            </div>
          ) : !list ? (
            <div className="flex justify-center py-16 text-muted-foreground"><SpinnerGapIcon className="size-5 animate-spin" aria-label="Loading documents" /></div>
          ) : trashView && files.length === 0 ? (
            <div className="flex flex-col items-center justify-center pt-16 text-center">
              <TrashIcon className="size-7 text-muted-foreground" />
              <p className="mt-3 font-medium">The trash is empty</p>
            </div>
          ) : (
            <ul aria-label={trashView ? "Trash" : "Documents"} className="grid grid-cols-3 gap-x-4 gap-y-5 p-1">
              {trashView ? null : <BlankCard selected={blank} busy={!idle} onSelect={() => setChoice(BLANK)} onOpen={onCreate} />}
              {files.map((file) => (
                <DocumentCard key={file.path} document={file} actions={actionsFor(file)} compact chooser={{ selected: file.path === choice, onSelect: () => setChoice(file.path) }} />
              ))}
            </ul>
          )}
        </div>
        <footer className="flex shrink-0 items-center gap-1 border-t border-line px-4 py-3">
          <Button variant="ghost" size="sm" disabled={!idle} onClick={onImport}>
            {busy === "import" ? <SpinnerGapIcon className="size-4 animate-spin" /> : <TrayArrowDownIcon className="size-4" />}Import…
          </Button>
          <Button variant="ghost" size="sm" disabled={!idle} onClick={onTour}>
            {busy === "tour" ? <SpinnerGapIcon className="size-4 animate-spin" /> : null}Take the tour
          </Button>
          <Button size="sm" className="ml-auto min-w-20" disabled={!canAct} onClick={act}>
            {busy === "new" || (chosen && busy === chosen.path) ? <SpinnerGapIcon className="size-4 animate-spin" /> : null}{primary}
          </Button>
        </footer>
      </section>
    </main>
  )
}
