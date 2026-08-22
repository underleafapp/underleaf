import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { BlockPickerContent } from "@/components/block-picker-popover"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

export const UNIFIED_BLOCK_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(["section", "blockquote", "callout", "definition", "list", "contact", "experience", "education", "project", "bibliography", "image", "code", "table", "barchart", "math", "mermaid", "problem", "toc", "appendix", "hr", "pagebreak", "drawing", "shape", "footnote", "ref"])

const BlockSettingsContext = createContext<((node: ReactNode | null) => void) | null>(null)

export function InsertBlockPicker({ ariaLabel, className, children, onInsert }: {
  ariaLabel: string
  className?: string
  children: ReactNode
  onInsert: (type: BlockType) => void
}) {
  const [open, setOpen] = useState(false)
  const pinnedTypes = useEditorUIStore((s) => s.pinnedBlockTypes)
  const onTogglePin = useEditorUIStore((s) => s.togglePinnedType)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className={className} aria-label={ariaLabel}>{children}</Button>} />
      <PopoverContent align="start" className="w-56 max-h-[70vh] overflow-y-auto p-2 pb-3" sideOffset={6}>
        <BlockPickerContent onAdd={onInsert} onClose={() => setOpen(false)} pinnedTypes={pinnedTypes} onTogglePin={onTogglePin} />
      </PopoverContent>
    </Popover>
  )
}

/**
 * Rendered inside a block editor to contribute sections to the block's
 * floating settings popover (opened from the gutter). Outside a BlockShell
 * (standalone renders, tests) it falls back to rendering its content inline.
 */
export function BlockSettings({ children }: { children: ReactNode }) {
  const register = useContext(BlockSettingsContext)
  const standalone = register === null
  useEffect(() => {
    if (standalone) return
    register!(children)
    return () => register!(null)
  }, [register, children, standalone])
  if (standalone) return <div className="space-y-4 py-2">{children}</div>
  return null
}

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</p>
      {children}
    </div>
  )
}

export function SettingsRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center justify-end gap-1">{children}</div>
    </div>
  )
}

export interface BlockShellProps {
  id: string
  title: string
  index: number
  count: number
  active?: boolean
  disabled?: boolean
  menuOpen: boolean
  onMenuOpenChange: (blockId: string | null) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  rowRef?: (element: HTMLElement | null) => void
  className?: string
  children: ReactNode
}

export function BlockShell({
  id,
  title,
  index,
  count,
  active = false,
  disabled,
  menuOpen,
  onMenuOpenChange,
  onMove,
  onDuplicate,
  onDelete,
  onInsertAfter,
  rowRef,
  className,
  children,
}: BlockShellProps) {
  const settingsRef = useRef<ReactNode | null>(null)
  const [hasSettings, setHasSettings] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsVersion, setSettingsVersion] = useState(0)
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const registerSettings = useCallback((node: ReactNode | null) => {
    const wasNull = settingsRef.current === null
    settingsRef.current = node
    if (wasNull !== (node === null)) setHasSettings(node !== null)
    else if (settingsOpenRef.current) setSettingsVersion((v) => v + 1)
  }, [])
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  return (
    <BlockSettingsContext.Provider value={registerSettings}>
      <article
        ref={(element) => {
          setNodeRef(element)
          rowRef?.(element)
        }}
        data-canvas-block-id={id}
        data-active={active || undefined}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={cn(
          "group/canvas-block relative rounded-xl py-3 pl-2 pr-12 transition-colors outline-none",
          "md:focus-within:bg-muted/35 md:focus-within:ring-1 md:focus-within:ring-border/50",
          active ? "bg-muted/35 ring-1 ring-border/50" : "hover:bg-muted/25",
          disabled && "opacity-55",
          isDragging && "z-20 bg-background shadow-lg ring-1 ring-border opacity-90",
          className,
        )}
      >
        <div className="absolute right-1 top-2 flex items-center gap-0.5 transition-opacity md:-left-8 md:right-auto md:top-3 md:opacity-0 md:group-hover/canvas-block:opacity-100 md:group-focus-within/canvas-block:opacity-100">
          <InsertBlockPicker
            ariaLabel={`Insert block after ${title}`}
            className="size-7 p-0"
            onInsert={(type) => onInsertAfter(id, type)}
          >
            <PlusIcon className="size-3.5" />
          </InsertBlockPicker>
          {hasSettings && (
            <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
              <PopoverTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={`Settings for ${title}`}>
                    <SlidersHorizontalIcon className="size-3.5" />
                  </Button>
                }
              />
              <PopoverContent align="start" className="w-64 space-y-4 p-3 text-sm" sideOffset={6} key={settingsVersion}>
                {settingsRef.current}
              </PopoverContent>
            </Popover>
          )}
          <DropdownMenu open={menuOpen} onOpenChange={(open) => onMenuOpenChange(open ? id : null)}>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${title}, block ${index + 1} of ${count}`}
                  className={cn(isDragging ? "cursor-grabbing" : "cursor-grab touch-none")}
                  {...attributes}
                  {...listeners}
                >
                  <DotsSixVerticalIcon className="size-4" />
                </Button>
              }
            />
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuItem disabled={index === 0} onClick={() => onMove(id, -1)}><ArrowUpIcon className="size-4" />Move up</DropdownMenuItem>
              <DropdownMenuItem disabled={index === count - 1} onClick={() => onMove(id, 1)}><ArrowDownIcon className="size-4" />Move down</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDuplicate(id)}><CopyIcon className="size-4" />Duplicate</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => onDelete(id)}><TrashIcon className="size-4" />Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {children}

        <div className="mt-2 flex justify-center md:hidden">
          <InsertBlockPicker
            ariaLabel={`Add block below ${title}`}
            className="gap-1"
            onInsert={(type) => onInsertAfter(id, type)}
          >
            <PlusIcon className="size-3" />Add below
          </InsertBlockPicker>
        </div>
      </article>
    </BlockSettingsContext.Provider>
  )
}
