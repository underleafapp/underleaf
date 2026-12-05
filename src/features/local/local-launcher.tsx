import { useEffect, type DragEvent, type ReactNode } from "react"
import { ArrowLeftIcon, FileTextIcon, LeafIcon, PlusIcon, SpinnerGapIcon, TrashIcon, TrayArrowDownIcon, type Icon } from "@phosphor-icons/react"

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
  version?: string
  actionsFor(document: LocalDocument): DocumentActions
  onCreate(): void
  onImport(): void
  onTour(): void
  onToggleTrash(): void
  onRetry(): void
}

/** An action as a welcome window lists it: a tinted glyph, a title and a line under it. */
function LauncherAction({ icon: Glyph, title, hint, busy, disabled, onClick }: { icon: Icon; title: string; hint: string; busy: boolean; disabled: boolean; onClick(): void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="group flex w-full cursor-default items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-foreground/[0.07] active:bg-foreground/[0.11] disabled:opacity-50">
      <span className="flex size-7 shrink-0 items-center justify-center text-brand">
        {busy ? <SpinnerGapIcon className="size-[22px] animate-spin" /> : <Glyph className="size-[22px]" />}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold leading-tight">{title}</span>
        <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground">{hint}</span>
      </span>
    </button>
  )
}

/**
 * The desktop app's home screen as a welcome window, in the manner of Xcode's:
 * the app's name and the things to start with on a translucent side, recent
 * documents as cards on the other. The window has no resize and no title; the
 * traffic lights float over the side (`setWindowMode` in `desktop-app.ts`).
 */
export function LocalLauncher({ trashView, list, error, busy, dragging, dropHandlers, picker, version, actionsFor, onCreate, onImport, onTour, onToggleTrash, onRetry }: LauncherProps) {
  const idle = busy === null
  useEffect(() => {
    document.documentElement.classList.add("launcher-window")
    return () => document.documentElement.classList.remove("launcher-window")
  }, [])
  return (
    <main className="flex h-screen cursor-default select-none overflow-hidden text-foreground" {...dropHandlers}>
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 z-10 h-12" />
      {picker}
      {/* On macOS this side paints nothing: the window's sidebar material shows through. */}
      <aside className="flex w-[300px] shrink-0 flex-col border-r border-black/[0.08] bg-desk px-5 pb-4 pt-16 dark:border-white/[0.08] mac-app:bg-transparent">
        <div className="flex flex-col items-center text-center">
          <span className="flex size-[84px] items-center justify-center rounded-[22px] bg-brand text-white shadow-md"><LeafIcon weight="fill" className="size-12" /></span>
          <h1 className="mt-4 text-[26px] font-semibold leading-tight tracking-tight">Welcome to Underleaf</h1>
          {version ? <p className="mt-1 text-xs text-muted-foreground">Version {version}</p> : null}
        </div>
        <div className="mt-7 flex flex-col gap-0.5">
          <LauncherAction icon={PlusIcon} title="Create a new document" hint="Start from a blank page" busy={busy === "new"} disabled={!idle} onClick={onCreate} />
          <LauncherAction icon={TrayArrowDownIcon} title="Import a document…" hint="Open a .uleaf file" busy={busy === "import"} disabled={!idle} onClick={onImport} />
          <LauncherAction icon={LeafIcon} title="Take the tour" hint="Learn Underleaf with Pip" busy={busy === "tour"} disabled={!idle} onClick={onTour} />
        </div>
        <button type="button" onClick={onToggleTrash} className="mt-auto flex w-fit cursor-default items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground">
          {trashView ? <ArrowLeftIcon className="size-3.5" /> : <TrashIcon className="size-3.5" />}
          {trashView ? "Back to documents" : "Trash"}
        </button>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col bg-background">
        <div className={cn("min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-12", dragging && "ring-2 ring-inset ring-brand")}>
          {trashView ? <h2 className="mb-3 text-[13px] font-semibold">Trash</h2> : null}
          {error ? (
            <div className="py-6 text-ui">
              <p className="font-medium">The documents could not be listed.</p>
              <p className="mt-1 text-muted-foreground">{error}</p>
              <button type="button" className="mt-4 rounded-md border border-line px-3 py-1 text-xs" onClick={onRetry}>Try again</button>
            </div>
          ) : !list ? (
            <div className="flex justify-center py-16 text-muted-foreground"><SpinnerGapIcon className="size-5 animate-spin" aria-label="Loading documents" /></div>
          ) : list.files.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center pb-10 text-center">
              {trashView ? <TrashIcon className="size-7 text-muted-foreground" /> : <FileTextIcon className="size-7 text-muted-foreground" />}
              <p className="mt-3 font-medium">{trashView ? "The trash is empty" : "No documents yet"}</p>
              {!trashView ? <p className="mt-1 text-ui text-muted-foreground">Create one, or drop a .uleaf file here.</p> : null}
            </div>
          ) : (
            <ul aria-label={trashView ? "Trash" : "Documents"} className="grid grid-cols-3 gap-x-4 gap-y-5">
              {list.files.map((document) => <DocumentCard key={document.path} document={document} actions={actionsFor(document)} compact />)}
            </ul>
          )}
        </div>
      </section>
    </main>
  )
}
