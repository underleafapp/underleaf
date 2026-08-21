import { memo, type ReactNode } from "react"
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  CornersInIcon,
  DotsSixVerticalIcon,
  FileTextIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { getOutlineTitle } from "@/lib/document-outline"
import { modDisplay } from "@/lib/platform"
import { cn } from "@/lib/utils"
import type { Block } from "@/types/block"

type SaveStatus = "idle" | "saving" | "saved" | "error"

export interface FocusModeEditorProps {
  blocks: Block[]
  activeBlockId: string | null
  title: string
  saveStatus: SaveStatus
  canUndo: boolean
  canRedo: boolean
  onTitleChange: (title: string) => void
  onSelect: (blockId: string) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onInsertAfter: (blockId: string) => void
  onAddFirstBlock: () => void
  onUndo: () => void
  onRedo: () => void
  onOpenPreview: () => void
  onExit: () => void
  renderEditor: (block: Block) => ReactNode
}

function textPreview(block: Block): string {
  const data = block.data as Record<string, unknown>
  const preferredKeys = ["content", "code", "text", "question", "solution", "description", "body", "expression"]
  for (const key of preferredKeys) {
    const value = data[key]
    if (typeof value === "string" && value.trim()) {
      const trimmed = value.trim()
      return trimmed.length > 1_600 ? `${trimmed.slice(0, 1_600)}…` : trimmed
    }
  }
  return ""
}

const BlockPreview = memo(function BlockPreview({ block }: { block: Block }) {
  const data = block.data as Record<string, unknown>
  const preview = textPreview(block)
  const title = getOutlineTitle(block)
  const imageSource = typeof data.preview === "string" && data.preview
    ? data.preview
    : typeof data.imageUrl === "string"
      ? data.imageUrl
      : null

  if (block.type === "hr") return <div className="my-4 h-px bg-border" />
  if (block.type === "pagebreak") {
    return <div className="my-4 flex items-center gap-3 text-[11px] uppercase tracking-[0.16em] text-muted-foreground"><span className="h-px flex-1 border-t border-dashed" />Page break<span className="h-px flex-1 border-t border-dashed" /></div>
  }
  if (block.type === "image" && imageSource) {
    return (
      <figure className="space-y-2">
        <img src={imageSource} alt={typeof data.alt === "string" ? data.alt : ""} loading="lazy" decoding="async" className="max-h-80 max-w-full rounded-lg object-contain" />
        {typeof data.caption === "string" && data.caption && <figcaption className="text-xs text-muted-foreground">{data.caption}</figcaption>}
      </figure>
    )
  }
  if (block.type === "code") {
    return <pre className="max-h-64 overflow-hidden rounded-lg bg-muted/60 p-3 font-mono text-xs leading-relaxed text-foreground/85"><code>{preview || "Empty code block"}</code></pre>
  }
  if (block.type === "blockquote") {
    return <blockquote className="border-l-2 border-foreground/25 pl-4 text-sm italic text-foreground/80 whitespace-pre-wrap">{preview || title}</blockquote>
  }
  if (block.type === "section" || block.type === "appendix") {
    const level = typeof data.level === "number" ? data.level : 1
    return (
      <div className="space-y-2">
        <p className={cn("font-semibold tracking-tight", level <= 1 ? "text-2xl" : level === 2 ? "text-xl" : "text-lg")}>{title}</p>
        <p className={cn("whitespace-pre-wrap text-sm leading-7 text-foreground/80", !preview && "italic text-muted-foreground")}>{preview || "Empty text block — click to write"}</p>
      </div>
    )
  }
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">{title}</p>
      <p className={cn("whitespace-pre-wrap text-sm leading-6 text-foreground/75", !preview && "text-muted-foreground")}>{preview || `${block.type.charAt(0).toUpperCase()}${block.type.slice(1)} block`}</p>
    </div>
  )
})

function statusLabel(status: SaveStatus): string {
  if (status === "saving") return "Saving…"
  if (status === "saved") return "Saved"
  if (status === "error") return "Save failed"
  return "Autosaved"
}

export function FocusModeEditor({
  blocks,
  activeBlockId,
  title,
  saveStatus,
  canUndo,
  canRedo,
  onTitleChange,
  onSelect,
  onMove,
  onDuplicate,
  onDelete,
  onInsertAfter,
  onAddFirstBlock,
  onUndo,
  onRedo,
  onOpenPreview,
  onExit,
  renderEditor,
}: FocusModeEditorProps) {
  return (
    <section aria-label="Focus mode editor" className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center border-b border-border/50 bg-background/90 px-3 backdrop-blur md:px-5">
        <Button variant="ghost" size="sm" onClick={onExit} className="gap-1.5" aria-label="Exit focus mode">
          <CornersInIcon className="size-4" />
          <span className="hidden sm:inline">Exit focus</span>
        </Button>
        <div className="ml-2 min-w-0 flex-1 text-center">
          <p className="truncate text-xs font-medium">{title || "Untitled"}</p>
          <p className={cn("text-[10px] text-muted-foreground", saveStatus === "error" && "text-destructive")}>{statusLabel(saveStatus)}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onOpenPreview} className="gap-1.5" aria-label="Open PDF preview"><FileTextIcon className="size-4" /><span className="hidden sm:inline">Preview</span></Button>
          <Button variant="ghost" size="icon-sm" onClick={onUndo} disabled={!canUndo} aria-label="Undo"><ArrowCounterClockwiseIcon className="size-4" /></Button>
          <Button variant="ghost" size="icon-sm" onClick={onRedo} disabled={!canRedo} aria-label="Redo"><ArrowClockwiseIcon className="size-4" /></Button>
          <kbd className="ml-1 hidden rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground md:inline">{modDisplay("Cmd+Shift+F")}</kbd>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain scroll-smooth px-4 pb-32 pt-10 md:px-8 md:pt-16">
        <div className="mx-auto w-full max-w-3xl">
          <input
            value={title}
            onChange={(event) => onTitleChange(event.target.value.slice(0, 100))}
            placeholder="Untitled"
            aria-label="Document title"
            className="mb-10 w-full border-0 bg-transparent px-2 text-4xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/50 md:text-5xl"
          />

          {blocks.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center">
              <p className="text-sm font-medium">Start writing</p>
              <p className="mt-1 text-xs text-muted-foreground">Add a text block, then type / on an empty line to insert anything.</p>
              <Button className="mt-5 gap-1.5" onClick={onAddFirstBlock}><PlusIcon className="size-4" />Add text block</Button>
            </div>
          ) : (
            <div className="space-y-1">
              {blocks.map((block, index) => {
                const active = block.id === activeBlockId
                const blockTitle = getOutlineTitle(block)
                return (
                  <article
                    key={block.id}
                    data-focus-block-id={block.id}
                    data-active={active || undefined}
                    className={cn("group/focus-block relative rounded-xl py-3 pl-2 pr-12 transition-colors md:px-4", active ? "bg-muted/35 ring-1 ring-border/50" : "hover:bg-muted/25", block.disabled && "opacity-55")}
                  >
                    <div className="absolute right-1 top-2 flex items-center gap-0.5 opacity-100 transition-opacity md:-left-8 md:right-auto md:top-3 md:opacity-0 md:group-hover/focus-block:opacity-100 md:group-focus-within/focus-block:opacity-100">
                      <Button variant="ghost" size="icon-sm" onClick={() => onInsertAfter(block.id)} aria-label={`Insert block after ${blockTitle}`}><PlusIcon className="size-3.5" /></Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${blockTitle}, block ${index + 1} of ${blocks.length}`}><DotsSixVerticalIcon className="size-4" /></Button>} />
                        <DropdownMenuContent align="start" className="w-44">
                          <DropdownMenuItem disabled={index === 0} onClick={() => onMove(block.id, -1)}><ArrowUpIcon className="size-4" />Move up</DropdownMenuItem>
                          <DropdownMenuItem disabled={index === blocks.length - 1} onClick={() => onMove(block.id, 1)}><ArrowDownIcon className="size-4" />Move down</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => onDuplicate(block.id)}><CopyIcon className="size-4" />Duplicate</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => onDelete(block.id)}><TrashIcon className="size-4" />Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {active ? <div key={block.id}>{renderEditor(block)}</div> : (
                      <button type="button" aria-label={`Edit ${blockTitle}, block ${index + 1} of ${blocks.length}`} className="block w-full rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50" onClick={() => onSelect(block.id)}>
                        <BlockPreview block={block} />
                      </button>
                    )}

                    <div className="mt-2 flex justify-center opacity-0 transition-opacity group-hover/focus-block:opacity-100 md:hidden">
                      <Button variant="ghost" size="xs" className="gap-1" onClick={() => onInsertAfter(block.id)}><PlusIcon className="size-3" />Add below</Button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
