import { useRef, useState, type MouseEvent as ReactMouseEvent } from "react"
import { ArrowCounterClockwiseIcon, CopyIcon, DotsThreeIcon, DownloadSimpleIcon, PencilSimpleIcon, TrashIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { formatRelativeTime } from "@/lib/use-relative-time"
import { hasNativeMenus, showNativeMenu, type NativeMenuAnchor, type NativeMenuEntry } from "@/lib/native-ui"
import { cn } from "@/lib/utils"
import { CardPreview, DocumentPreview } from "./card-preview"
import { CardTitle } from "./card-title"
import type { LocalDocument } from "./local-home-client"

export interface DocumentActions {
  trashView: boolean
  busy: boolean
  loading: boolean
  showPath: boolean
  renaming: boolean
  onOpen(): void
  onStartRename(): void
  onRename(title: string): void
  onCancelRename(): void
  onDuplicate(): void
  onExport(): void
  onTrash(): void
  onRestore(): void
  onDestroy(): void
}

function documentMenuEntries(actions: DocumentActions): NativeMenuEntry[] {
  return actions.trashView
    ? [{ label: "Restore", run: actions.onRestore }, { separator: true }, { label: "Delete…", run: actions.onDestroy }]
    : [
      { label: "Rename", run: actions.onStartRename },
      { label: "Duplicate", run: actions.onDuplicate },
      { label: "Export .uleaf", run: actions.onExport },
      { separator: true },
      { label: "Move to trash", run: actions.onTrash },
    ]
}

/** In the app a right-click on a document opens the same menu as its ⋯ button, as a system menu. */
function showDocumentMenu(actions: DocumentActions, anchor: NativeMenuAnchor): boolean {
  if (!hasNativeMenus() || actions.busy) return false
  void showNativeMenu(documentMenuEntries(actions), anchor)
  return true
}

export function onDocumentContextMenu(actions: DocumentActions) {
  return (event: ReactMouseEvent) => {
    if (actions.renaming) return
    if (showDocumentMenu(actions, { x: event.clientX, y: event.clientY })) event.preventDefault()
  }
}

function DocumentMenu({ document, actions, className }: { document: LocalDocument; actions: DocumentActions; className?: string }) {
  if (hasNativeMenus()) {
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`More for ${document.title}`}
        className={cn("opacity-0 group-hover:opacity-100 focus-visible:opacity-100", className)}
        onClick={(event) => { event.stopPropagation(); showDocumentMenu(actions, event.currentTarget) }}
      >
        <DotsThreeIcon className="size-4" />
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${document.title}`} onClick={(event) => event.stopPropagation()} className={cn("opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100", className)} />}>
        <DotsThreeIcon className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {actions.trashView ? (
          <>
            <DropdownMenuItem onClick={actions.onRestore}><ArrowCounterClockwiseIcon className="size-4" />Restore</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={actions.onDestroy}><TrashIcon className="size-4" />Delete…</DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem onClick={actions.onStartRename}><PencilSimpleIcon className="size-4" />Rename</DropdownMenuItem>
            <DropdownMenuItem onClick={actions.onDuplicate}><CopyIcon className="size-4" />Duplicate</DropdownMenuItem>
            <DropdownMenuItem onClick={actions.onExport}><DownloadSimpleIcon className="size-4" />Export .uleaf</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={actions.onTrash}><TrashIcon className="size-4" />Move to trash</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The title as a field: Enter or leaving it saves, Escape cancels. */
function TitleField({ document, actions, className }: { document: LocalDocument; actions: DocumentActions; className?: string }) {
  const [value, setValue] = useState(document.title)
  const done = useRef(false)
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save && value.trim() && value.trim() !== document.title) actions.onRename(value.trim()); else actions.onCancelRename()
  }
  return (
    <input
      autoFocus
      aria-label="Document title"
      value={value}
      maxLength={200}
      // Selected from the end back, so a long title shows its start.
      onFocus={(event) => event.currentTarget.setSelectionRange(0, event.currentTarget.value.length, "backward")}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => { if (event.key === "Enter") finish(true); else if (event.key === "Escape") finish(false) }}
      className={cn("w-full min-w-0 rounded-sm bg-background px-1 text-ui font-medium outline-none ring-1 ring-ring", className)}
    />
  )
}

/** A chooser (the launcher) selects on a click and opens on a double click; elsewhere a click opens. */
export interface CardChooser {
  selected: boolean
  onSelect(): void
}

/** The opening blocks of a document, then the title and when it was edited. */
export function DocumentCard({ document, actions, snippet, chooser }: { document: LocalDocument; actions: DocumentActions; /** The words around a search's match in the text. */ snippet?: string | undefined; chooser?: CardChooser }) {
  return (
    <li data-document-path={document.path} className="group relative flex min-w-0 flex-col" onContextMenu={onDocumentContextMenu(actions)}>
      <button
        type="button"
        aria-label={document.title}
        aria-pressed={chooser?.selected}
        // A disabled button drops focus to the page's body while another action runs.
        aria-disabled={actions.busy || undefined}
        data-open-area
        className={cn("block w-full cursor-default rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40", actions.loading && "opacity-60", actions.trashView && !chooser && "pointer-events-none")}
        onClick={() => { if (actions.busy) return; if (chooser) chooser.onSelect(); else if (!actions.trashView) actions.onOpen() }}
        onDoubleClick={() => { if (!actions.busy && chooser && !actions.trashView) actions.onOpen() }}
      >
        <CardPreview selected={chooser?.selected} opening={actions.loading}>
          <DocumentPreview path={document.path} modifiedAt={document.modifiedAt} />
        </CardPreview>
      </button>
      <div className="flex min-w-0 items-start gap-1 px-0.5 pt-2.5">
        <div className="min-w-0 flex-1">
          {actions.renaming ? <TitleField document={document} actions={actions} /> : <CardTitle title={document.title} onDoubleClick={actions.trashView ? undefined : actions.onStartRename} />}
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {actions.showPath && document.path.includes("/") ? `${document.path} · ` : null}Edited {formatRelativeTime(document.modifiedAt)}{document.shareId ? " · Shared" : null}
          </p>
          {snippet ? <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground" data-testid="search-snippet">{snippet}</p> : null}
        </div>
        <DocumentMenu document={document} actions={actions} className="-mt-0.5 max-md:opacity-100" />
      </div>
    </li>
  )
}
