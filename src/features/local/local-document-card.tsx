import { Spinner } from "@/components/ui/spinner"
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react"
import { ArrowCounterClockwiseIcon, CopyIcon, DotsThreeIcon, DownloadSimpleIcon, FileTextIcon, PencilSimpleIcon, TrashIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { formatRelativeTime } from "@/lib/use-relative-time"
import { hasNativeMenus, showNativeMenu, type NativeMenuAnchor, type NativeMenuEntry } from "@/lib/native-ui"
import { cn } from "@/lib/utils"
import { loadLocalPreview, type LocalDocument, type LocalPreviewBlock } from "./local-home-client"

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

/**
 * The paper in a card's frame. It runs past the frame's clipped bottom edge, so lifting it on
 * hover never shows its edge or the frame behind it, and its text fades out with a mask (not a
 * gradient drawn over it in the frame's color, which reads as a seam once the paper moves).
 */
export const PAPER = "block h-[calc(100%+16px)] overflow-hidden rounded-t-[3px] bg-card px-3.5 pt-3.5 shadow-sm transition-transform duration-200 [mask-image:linear-gradient(to_bottom,black_55%,transparent_92%)] group-hover:-translate-y-1 dark:bg-foreground/[0.14] dark:shadow-md"

export function PreviewBlock({ block }: { block: LocalPreviewBlock }) {
  if (block.kind === "divider") return <div className="my-1 h-px bg-foreground/10" />
  if (block.kind === "media") return <div className="my-1 h-8 rounded-sm bg-foreground/[0.06]" />
  // The preview is a miniature page, so its type is deliberately below the UI scale.
  if (!block.text) return block.kind === "table" ? <div className="my-1 h-4 border-y border-foreground/10" /> : null
  if (block.kind === "heading") return <div className="line-clamp-1 text-[9.5px] font-semibold leading-snug text-foreground/85">{block.text}</div>
  if (block.kind === "code") return <div className="line-clamp-2 whitespace-pre-line rounded-sm bg-foreground/[0.05] px-1 py-0.5 font-mono text-[7px] leading-snug text-foreground/60">{block.text}</div>
  if (block.kind === "table") return <div className="line-clamp-1 border-y border-foreground/10 py-0.5 text-[7px] text-foreground/55">{block.text}</div>
  return <p className="line-clamp-3 text-[7.5px] leading-[1.45] text-foreground/55">{block.text}</p>
}

/** The first blocks of a document as a tiny page; read once the card scrolls into view. */
function Preview({ path, modifiedAt }: { path: string; modifiedAt: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [blocks, setBlocks] = useState<LocalPreviewBlock[] | null>(null)

  useEffect(() => {
    const element = host.current
    if (!element || typeof IntersectionObserver === "undefined") { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() } }, { rootMargin: "200px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    loadLocalPreview(path, controller.signal).then(setBlocks, () => { if (!controller.signal.aborted) setBlocks([]) })
    return () => controller.abort()
  }, [visible, path, modifiedAt])

  return (
    <div ref={host} className="h-full">
      {blocks === null ? (
        <div className="animate-pulse space-y-1.5" aria-label="Loading preview">
          <div className="h-2 w-3/5 rounded-full bg-foreground/10" />
          <div className="h-1 w-full rounded-full bg-foreground/[0.06]" />
          <div className="h-1 w-4/5 rounded-full bg-foreground/[0.06]" />
        </div>
      ) : blocks.length === 0 ? (
        <div className="flex h-full items-center justify-center pb-4 text-2xs text-muted-foreground/60">Empty</div>
      ) : (
        <div className="space-y-1">{blocks.map((block, index) => <PreviewBlock key={index} block={block} />)}</div>
      )}
    </div>
  )
}

function documentMenuEntries(actions: DocumentActions): NativeMenuEntry[] {
  return actions.trashView
    ? [{ label: "Restore", run: actions.onRestore }, { separator: true }, { label: "Delete forever", run: actions.onDestroy }]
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

function onDocumentContextMenu(actions: DocumentActions) {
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
            <DropdownMenuItem variant="destructive" onClick={actions.onDestroy}><TrashIcon className="size-4" />Delete forever</DropdownMenuItem>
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
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => { if (event.key === "Enter") finish(true); else if (event.key === "Escape") finish(false) }}
      className={cn("w-full min-w-0 rounded-sm bg-background px-1 text-ui font-medium outline-none ring-2 ring-brand", className)}
    />
  )
}

/** A chooser (the launcher) selects on a click and opens on a double click; elsewhere a click opens. */
export interface CardChooser {
  selected: boolean
  onSelect(): void
}

function OpenArea({ actions, chooser, className, children }: { actions: DocumentActions; chooser?: CardChooser | undefined; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={chooser ? chooser.selected : undefined}
      data-open-area
      className={cn("cursor-default text-left", actions.loading && "opacity-60", actions.trashView && !chooser && "pointer-events-none", className)}
      onClick={() => { if (actions.busy) return; if (chooser) chooser.onSelect(); else if (!actions.trashView) actions.onOpen() }}
      onDoubleClick={() => { if (!actions.busy && chooser && !actions.trashView) actions.onOpen() }}
      // Not `disabled`: a disabled button drops focus to the page's body while another action runs.
      aria-disabled={actions.busy || undefined}
    >
      {children}
    </button>
  )
}

/** A page-shaped card: a preview of the first blocks, then the title and when it was edited. */
export function DocumentCard({ document, actions, compact = false, snippet, chooser }: { document: LocalDocument; actions: DocumentActions; compact?: boolean; /** The words around a search's match in the text. */ snippet?: string | undefined; chooser?: CardChooser }) {
  return (
    <li data-document-path={document.path} className="group relative flex min-w-0 flex-col" onContextMenu={onDocumentContextMenu(actions)}>
      <OpenArea actions={actions} chooser={chooser} className="block w-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
        <span className={cn("relative block overflow-hidden rounded-xl border border-line bg-fill-hover transition-colors group-hover:border-line-strong dark:bg-black/35", compact ? "h-[124px] px-3.5 pt-3.5" : "h-[168px] px-5 pt-5", chooser?.selected && "border-transparent ring-2 ring-brand ring-offset-2 ring-offset-background")}>
          <span className={PAPER}>
            <Preview path={document.path} modifiedAt={document.modifiedAt} />
          </span>
          {actions.loading ? <span className="absolute inset-0 flex items-center justify-center bg-background/40"><Spinner size="md" aria-hidden /></span> : null}
        </span>
      </OpenArea>
      <div className="flex min-w-0 items-start gap-1 px-0.5 pt-2.5">
        <div className="min-w-0 flex-1">
          {actions.renaming ? <TitleField document={document} actions={actions} /> : <h3 className="truncate text-ui font-medium leading-snug" title={document.title} onDoubleClick={actions.trashView ? undefined : actions.onStartRename}>{document.title}</h3>}
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {actions.showPath && document.path.includes("/") ? `${document.path} · ` : null}Edited {formatRelativeTime(document.modifiedAt)}
          </p>
          {snippet ? <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground" data-testid="search-snippet">{snippet}</p> : null}
        </div>
        <DocumentMenu document={document} actions={actions} className="-mt-0.5 max-md:opacity-100" />
      </div>
    </li>
  )
}

/** A list row. The hover covers the whole row, menu button included. */
export function DocumentRow({ document, actions }: { document: LocalDocument; actions: DocumentActions }) {
  return (
    <li data-document-path={document.path} className="group flex items-center pr-1 hover:bg-fill-hover has-[[aria-expanded=true]]:bg-fill-hover" onContextMenu={onDocumentContextMenu(actions)}>
      {actions.renaming ? (
        <div className="menu-row min-h-12 flex-1 rounded-none px-3">
          <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
          <TitleField document={document} actions={actions} className="py-1" />
        </div>
      ) : null}
      <OpenArea actions={actions} className={cn("menu-row min-h-12 flex-1 rounded-none px-3 hover:bg-transparent", actions.renaming && "hidden")}>
        {actions.loading ? <Spinner size="sm" aria-hidden /> : <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{document.title}</span>
          {actions.showPath && document.path.includes("/") ? <span className="block truncate text-xs text-muted-foreground">{document.path}</span> : null}
        </span>
        <span className="shrink-0 whitespace-nowrap pl-3 text-right text-xs text-muted-foreground">{formatRelativeTime(document.modifiedAt)}</span>
      </OpenArea>
      <DocumentMenu document={document} actions={actions} />
    </li>
  )
}
