import type { DragEvent, ReactNode } from "react"
import { ArrowLeftIcon, FileTextIcon, LeafIcon, PlusIcon, SpinnerGapIcon, TrashIcon, TrayArrowDownIcon } from "@phosphor-icons/react"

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
  actionsFor(document: LocalDocument): DocumentActions
  onCreate(): void
  onImport(): void
  onTour(): void
  onToggleTrash(): void
  onRetry(): void
}

/**
 * The desktop app's home screen as a small fixed window, like the welcome
 * window of an IDE: actions on the left, recent documents on the right.
 * Opening a document turns the window into the editor (see `setWindowMode`).
 */
export function LocalLauncher({ trashView, list, error, busy, dragging, dropHandlers, picker, actionsFor, onCreate, onImport, onTour, onToggleTrash, onRetry }: LauncherProps) {
  const idle = busy === null
  return (
    <main className="flex h-screen select-none overflow-hidden bg-desk text-foreground" {...dropHandlers}>
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 h-10" />
      {picker}
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-line px-5 pb-5 pt-14">
        <LeafIcon weight="fill" className="size-11 text-brand" />
        <h1 className="mt-3 font-title text-2xl font-normal leading-tight">Underleaf</h1>
        <p className="mt-1 text-ui text-muted-foreground">Local-first documents, laid out by Typst.</p>
        <div className="mt-6 flex flex-col gap-2">
          <Button variant="brand" className="justify-start" onClick={onCreate} disabled={!idle}>
            {busy === "new" ? <SpinnerGapIcon className="size-4 animate-spin" /> : <PlusIcon className="size-4" />}
            New document
          </Button>
          <Button variant="secondary" className="justify-start" onClick={onImport} disabled={!idle}>
            {busy === "import" ? <SpinnerGapIcon className="size-4 animate-spin" /> : <TrayArrowDownIcon className="size-4" />}
            Import…
          </Button>
          <Button variant="ghost" className="justify-start" onClick={onTour} disabled={!idle}>
            {busy === "tour" ? <SpinnerGapIcon className="size-4 animate-spin" /> : <LeafIcon className="size-4" />}
            Take the tour
          </Button>
        </div>
        <Button variant="ghost" className="mt-auto justify-start text-muted-foreground" onClick={onToggleTrash}>
          {trashView ? <ArrowLeftIcon className="size-4" /> : <TrashIcon className="size-4" />}
          {trashView ? "Back to documents" : "Trash"}
        </Button>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col bg-background pt-12">
        <h2 className="px-5 pb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{trashView ? "Trash" : "Recent documents"}</h2>
        <div className={cn("min-h-0 flex-1 overflow-y-auto pb-3", dragging && "ring-2 ring-inset ring-brand")}>
          {error ? (
            <div className="px-5 py-6 text-ui">
              <p className="font-medium">The documents could not be listed.</p>
              <p className="mt-1 text-muted-foreground">{error}</p>
              <Button className="mt-4" variant="secondary" onClick={onRetry}>Try again</Button>
            </div>
          ) : !list ? (
            <div className="flex justify-center py-16 text-muted-foreground"><SpinnerGapIcon className="size-5 animate-spin" aria-label="Loading documents" /></div>
          ) : list.files.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-8 pb-10 text-center">
              {trashView ? <TrashIcon className="size-7 text-muted-foreground" /> : <FileTextIcon className="size-7 text-muted-foreground" />}
              <p className="mt-3 font-medium">{trashView ? "The trash is empty" : "No documents yet"}</p>
              {!trashView ? <p className="mt-1 text-ui text-muted-foreground">Start a new document or drop a .uleaf file here.</p> : null}
            </div>
          ) : (
            <ul aria-label={trashView ? "Trash" : "Documents"} className="grid grid-cols-3 gap-x-4 gap-y-5 px-5 pt-1">
              {list.files.map((document) => <DocumentCard key={document.path} document={document} actions={actionsFor(document)} compact />)}
            </ul>
          )}
        </div>
      </section>
    </main>
  )
}
