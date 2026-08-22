import { useState, useRef, useEffect, useCallback, memo, type ReactNode } from "react"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { DotsSixVerticalIcon, CopyIcon, TrashIcon, DotsThreeIcon, CodeIcon, ImageIcon, FileTextIcon, QuestionIcon, TableIcon, ListIcon, BookmarkIcon, MinusIcon, ArrowLineDownIcon, SigmaIcon, ChartBarHorizontalIcon, FlowArrowIcon, ScribbleLoopIcon, SquareIcon, CheckSquareIcon, EyeSlashIcon, EyeIcon, TerminalIcon, InfoIcon, WarningIcon, XCircleIcon, LightbulbIcon, NotePencilIcon, QuotesIcon, BookOpenIcon, UserIcon, BriefcaseIcon, GraduationCapIcon, GitForkIcon, RowsIcon, ListBulletsIcon, NumberCircleOneIcon, LinkIcon, BookOpenTextIcon, PencilIcon, ArrowFatLineUpIcon, ArrowFatLineDownIcon, ArrowUpIcon, ArrowDownIcon, ArticleIcon, TextHOneIcon } from "@phosphor-icons/react"
import { useDrag } from "@use-gesture/react"
import { motion, useMotionValue, useSpring } from "motion/react"
import { cn } from "@/lib/utils"
import { InputBorderless } from "@/components/ui/input-borderless"
import { Card, CardContent } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import type { Block, BlockType } from "@/types/block"
import { useUploadStore } from "@/lib/upload-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { canExportBlock, canExportBlockSvg } from "@/lib/export-block"

export const icons: Record<BlockType, typeof FileTextIcon> = {
  heading: TextHOneIcon,
  paragraph: ArticleIcon,
  section: FileTextIcon,
  code: CodeIcon,
  image: ImageIcon,
  problem: QuestionIcon,
  table: TableIcon,
  toc: ListIcon,
  appendix: BookmarkIcon,
  hr: MinusIcon,
  pagebreak: ArrowLineDownIcon,
  math: SigmaIcon,
  barchart: ChartBarHorizontalIcon,
  mermaid: FlowArrowIcon,
  drawing: ScribbleLoopIcon,
  callout: WarningIcon,
  blockquote: QuotesIcon,
  definition: BookOpenIcon,
  contact: UserIcon,
  experience: BriefcaseIcon,
  education: GraduationCapIcon,
  project: GitForkIcon,
  shape: RowsIcon,
  list: ListBulletsIcon,
  footnote: NumberCircleOneIcon,
  ref: LinkIcon,
  bibliography: BookOpenTextIcon,
}

export const labels: Record<BlockType, string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  section: "Section",
  code: "Code Block",
  image: "Image",
  problem: "Problem",
  table: "Table",
  toc: "Table of Contents",
  appendix: "Appendix",
  hr: "Horizontal Rule",
  pagebreak: "Page Break",
  math: "Math Equation",
  barchart: "Bar Chart",
  mermaid: "Mermaid Diagram",
  drawing: "Drawing",
  callout: "Callout",
  blockquote: "Block Quote",
  definition: "Definition",
  contact: "Contact",
  experience: "Experience",
  education: "Education",
  project: "Project",
  shape: "Shape",
  list: "List",
  footnote: "Footnote",
  ref: "Reference",
  bibliography: "Bibliography",
}

export const blockColors: Record<BlockType, string> = {
  heading: "text-indigo-500",
  paragraph: "text-blue-500",
  section: "text-blue-500",
  code: "text-green-500",
  image: "text-purple-500",
  problem: "text-yellow-500",
  table: "text-orange-500",
  toc: "text-pink-500",
  appendix: "text-indigo-500",
  hr: "text-slate-400",
  pagebreak: "text-gray-400",
  math: "text-red-500",
  barchart: "text-cyan-500",
  mermaid: "text-fuchsia-500",
  drawing: "text-pink-400",
  callout: "text-rose-500",
  blockquote: "text-emerald-500",
  definition: "text-sky-500",
  contact: "text-violet-500",
  experience: "text-stone-500",
  education: "text-fuchsia-500",
  project: "text-lime-500",
  shape: "text-neutral-400",
  list: "text-teal-500",
  footnote: "text-zinc-400",
  ref: "text-blue-400",
  bibliography: "text-violet-400",
}

export function renderRichPreview(block: Block): ReactNode {
  const d = block.data as any
  switch (block.type) {
    case "image":
      if (d.preview || d.imageUrl) {
        return (
          <div className="size-5 shrink-0 rounded overflow-hidden bg-muted ring-1 ring-border/50 flex items-center justify-center">
            <img src={d.preview || d.imageUrl} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none" }} />
          </div>
        )
      }
      return null
    case "code":
      return null
    case "callout": {
      const variantIcon: Record<string, ReactNode> = {
        info: <InfoIcon className="size-3.5 text-blue-500" />,
        warning: <WarningIcon className="size-3.5 text-amber-500" />,
        danger: <XCircleIcon className="size-3.5 text-red-500" />,
        tip: <LightbulbIcon className="size-3.5 text-emerald-500" />,
        note: <NotePencilIcon className="size-3.5 text-muted-foreground" />,
      }
      return <span className="shrink-0 flex">{variantIcon[d.variant] || <InfoIcon className="size-3.5 text-muted-foreground" />}</span>
    }
    case "barchart": {
      const c = block.data as any
      const ds = c.datasets?.[0]?.data as number[] | undefined
      const colors = c.colors || ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7"]
      if (!ds?.length) return null
      const max = Math.max(...ds, 1)
      return (
        <div className="flex items-end gap-[1.5px] shrink-0 h-3.5">
          {ds.slice(0, 5).map((v: number, i: number) => (
            <span
              key={i}
              className="w-[3px] rounded-t-[1px]"
              style={{ height: `${(v / max) * 100}%`, backgroundColor: colors[i % colors.length] }}
            />
          ))}
        </div>
      )
    }
    default:
      return null
  }
}

export function BlockCardContent({ block, nameSlot, showRichPreview }: { block: Block; nameSlot?: ReactNode; showRichPreview?: boolean }) {
  const Icon = icons[block.type] ?? FileTextIcon
  const displayName = block.name || labels[block.type]
  const blockLabel = labels[block.type]
  const preview = getPreview(block)
  const richPreview = showRichPreview ? renderRichPreview(block) : null
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  return (
    <>
      {richPreview ?? <Icon className={cn("size-4 shrink-0", showBlockIconColors ? (blockColors[block.type] ?? "text-muted-foreground") : "text-muted-foreground")} />}
      <div className="flex-1 min-w-0">
        {nameSlot ?? <span className="text-sm font-medium truncate block">{displayName}</span>}
        <p className="text-xs text-muted-foreground truncate">
          {blockLabel}{preview ? ` · ${preview}` : ""}
        </p>
      </div>
    </>
  )
}

export interface BlockRowActions {
  select: (id: string, event: React.MouseEvent) => void
  remove: (id: string) => void
  duplicate?: (id: string) => void
  rename?: (id: string, name: string) => void
  toggleDisabled?: (id: string) => void
  runCodeBlock?: (id: string, code: string, language: string) => void
  exportBlock?: (id: string, format: "png" | "svg") => void
  toggleCheck?: (id: string) => void
  menuOpen?: (id: string) => void
  moveToTop?: (id: string) => void
  moveToBottom?: (id: string) => void
  insertAbove?: (id: string) => void
  insertBelow?: (id: string) => void
}

interface SortableBlockProps {
  block: Block
  isSelected: boolean
  actions?: BlockRowActions
  /** @deprecated Prefer the stable, ID-based actions interface. */
  onSelect?: (e: React.MouseEvent) => void
  /** @deprecated Prefer the stable, ID-based actions interface. */
  onRemove?: () => void
  onDuplicate?: () => void
  onRename?: (id: string, name: string) => void
  onToggleDisabled?: () => void
  onRunCodeBlock?: (code: string, language: string) => void
  onExportBlock?: (block: Block, format: "png" | "svg") => void
  showCheckbox?: boolean
  isChecked?: boolean
  onToggleCheck?: () => void
  validationError?: string
  isModified?: boolean
  isCulprit?: boolean
  isMultiSelected?: boolean
  isBeingMultiDragged?: boolean
  isInSelection?: boolean
  selectionCount?: number
  onMenuOpen?: () => void
  onMoveToTop?: () => void
  onMoveToBottom?: () => void
  onInsertAbove?: () => void
  onInsertBelow?: () => void
}

export const SortableBlock = memo(function SortableBlock(props: SortableBlockProps) {
  const propsRef = useRef(props)
  propsRef.current = props

  const { block, isSelected, isMultiSelected, isBeingMultiDragged, showCheckbox, isChecked, validationError, isModified, isCulprit, isInSelection, selectionCount } = props

  const onSelect = useCallback((e: React.MouseEvent) => {
    const current = propsRef.current
    if (current.actions) current.actions.select(current.block.id, e)
    else current.onSelect?.(e)
  }, [])
  const onRemove = useCallback(() => {
    const current = propsRef.current
    if (current.actions) current.actions.remove(current.block.id)
    else current.onRemove?.()
  }, [])
  const onDuplicate = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.duplicate) current.actions.duplicate(current.block.id)
    else current.onDuplicate?.()
  }, [])
  const onRename = useCallback((id: string, name: string) => {
    const current = propsRef.current
    if (current.actions?.rename) current.actions.rename(id, name)
    else current.onRename?.(id, name)
  }, [])
  const onToggleDisabled = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.toggleDisabled) current.actions.toggleDisabled(current.block.id)
    else current.onToggleDisabled?.()
  }, [])
  const onRunCodeBlock = useCallback((code: string, language: string) => {
    const current = propsRef.current
    if (current.actions?.runCodeBlock) current.actions.runCodeBlock(current.block.id, code, language)
    else current.onRunCodeBlock?.(code, language)
  }, [])
  const onExportBlock = useCallback((format: "png" | "svg") => {
    const current = propsRef.current
    if (current.actions?.exportBlock) current.actions.exportBlock(current.block.id, format)
    else current.onExportBlock?.(current.block, format)
  }, [])
  const onToggleCheck = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.toggleCheck) current.actions.toggleCheck(current.block.id)
    else current.onToggleCheck?.()
  }, [])
  const onMenuOpen = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.menuOpen) current.actions.menuOpen(current.block.id)
    else current.onMenuOpen?.()
  }, [])
  const onMoveToTop = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.moveToTop) current.actions.moveToTop(current.block.id)
    else current.onMoveToTop?.()
  }, [])
  const onMoveToBottom = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.moveToBottom) current.actions.moveToBottom(current.block.id)
    else current.onMoveToBottom?.()
  }, [])
  const onInsertAbove = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.insertAbove) current.actions.insertAbove(current.block.id)
    else current.onInsertAbove?.()
  }, [])
  const onInsertBelow = useCallback(() => {
    const current = propsRef.current
    if (current.actions?.insertBelow) current.actions.insertBelow(current.block.id)
    else current.onInsertBelow?.()
  }, [])

  const canDuplicate = Boolean(props.actions?.duplicate || props.onDuplicate)
  const canToggleDisabled = Boolean(props.actions?.toggleDisabled || props.onToggleDisabled)
  const canRunCodeBlock = Boolean(props.actions?.runCodeBlock || props.onRunCodeBlock)
  const canExport = Boolean(props.actions?.exportBlock || props.onExportBlock)
  const canMoveToTop = Boolean(props.actions?.moveToTop || props.onMoveToTop)
  const canMoveToBottom = Boolean(props.actions?.moveToBottom || props.onMoveToBottom)
  const canInsertAbove = Boolean(props.actions?.insertAbove || props.onInsertAbove)
  const canInsertBelow = Boolean(props.actions?.insertBelow || props.onInsertBelow)

  const multi = (selectionCount ?? 0) > 1 && Boolean(isInSelection)

  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({
    id: block.id,
  })

  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(block.name || labels[block.type])
  const inputRef = useRef<HTMLInputElement>(null)
  const [contextMenuOpen, setContextMenuOpen] = useState(false)
  const upload = useUploadStore((s) => s.uploads[block.id])

  useEffect(() => {
    if (editingName && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editingName])

  useEffect(() => {
    setDraftName(block.name || labels[block.type])
  }, [block.name])

  const commitRename = () => {
    setEditingName(false)
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== block.name && onRename) {
      onRename(block.id, trimmed)
    } else {
      setDraftName(block.name || labels[block.type])
    }
  }

  const displayName = block.name || labels[block.type]

  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform) }}>
      <DropdownMenu
        open={contextMenuOpen}
        onOpenChange={(open) => {
          if (open) onMenuOpen()
          setContextMenuOpen(open)
        }}
      >
        <div
          onContextMenu={(e) => {
            e.preventDefault()
            onMenuOpen()
            setContextMenuOpen(true)
          }}
        >
          <Card
            size="sm"
            data-dragging={isDragging || undefined}
            className={cn(
              "cursor-pointer transition-all duration-200 group/card bg-card dark:bg-neutral-800 dark:hover:bg-neutral-800 dark:border-neutral-700/80 py-1.5 relative overflow-hidden [content-visibility:auto] [contain-intrinsic-size:auto_38px]",
              isSelected && "ring-2 ring-primary bg-card dark:bg-neutral-800 opacity-100 mac:ring-[color-mix(in_srgb,var(--mac-accent)_80%,transparent)]",
              isMultiSelected && "ring-2 ring-primary/60 dark:ring-primary/40 mac:ring-[color-mix(in_srgb,var(--mac-accent)_50%,transparent)]",
              isDragging && "invisible",
              isBeingMultiDragged && "invisible",
              isCulprit && !isSelected && "ring-2 ring-red-400 dark:ring-red-500"
            )}
            onClick={onSelect}
          >
            <CardContent className={cn(
              "flex items-center gap-1.5 px-2 min-h-[38px]",
              // Keep the card background opaque so mobile swipe actions cannot
              // bleed through; dim the controls and text instead.
              block.disabled && "opacity-50",
            )}>
              {showCheckbox && (
                <button type="button"
                  onClick={(e) => { e.stopPropagation(); onToggleCheck?.() }}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  {isChecked ? <CheckSquareIcon className="size-4" /> : <SquareIcon className="size-4" />}
                </button>
              )}

              <button type="button"
                {...attributes}
                {...listeners}
                data-no-swipe
                onTouchStart={() => { try { navigator.vibrate?.(10) } catch {} }}
                className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors shrink-0 flex items-center justify-center min-h-[40px] min-w-[32px] touch-manipulation"
              >
                <DotsSixVerticalIcon weight="regular" className="size-4" />
              </button>

              <BlockCardContent
                block={block}
                showRichPreview
                nameSlot={editingName ? (
                <InputBorderless
                  ref={inputRef}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === "Enter") commitRename()
                    if (e.key === "Escape") {
                      setDraftName(block.name || labels[block.type])
                      setEditingName(false)
                    }
                  }}
                  className="h-6 text-sm font-medium px-1 py-0"
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <button type="button"
                  className="block w-full text-left"
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    setEditingName(true)
                  }}
                >
                  <span className="text-sm font-medium truncate block">{displayName}</span>
                </button>
              )}
              />

              {(validationError || isModified) && (
                <span
                  className={cn("size-1.5 rounded-full shrink-0", validationError ? "bg-red-400" : "bg-amber-400")}
                  title={validationError || "Modified since last compile"}
                />
              )}

              <DropdownMenuTrigger
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  "hidden md:inline-flex shrink-0 transition-opacity items-center justify-center size-6 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                <DotsThreeIcon weight="regular" className="size-4" />
              </DropdownMenuTrigger>
            </CardContent>
            {block.type === "image" && upload && (upload.status === "compressing" || upload.status === "uploading") && (
              <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-foreground/5">
                <div
                  className="h-full bg-foreground/40 transition-all duration-300 ease-out"
                  style={{ width: `${upload.status === "compressing" ? 10 : upload.progress}%` }}
                />
              </div>
            )}
          </Card>
        </div>

        <DropdownMenuContent align="end" className="min-w-40">
          {!multi && (
            <>
              <DropdownMenuItem onClick={() => { setEditingName(true); setContextMenuOpen(false) }}>
                <PencilIcon className="size-4" />
                Rename
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              {canInsertAbove && (
                <DropdownMenuItem onClick={() => { onInsertAbove(); setContextMenuOpen(false) }}>
                  <ArrowUpIcon className="size-4" />
                  Insert Above
                </DropdownMenuItem>
              )}
              {canInsertBelow && (
                <DropdownMenuItem onClick={() => { onInsertBelow(); setContextMenuOpen(false) }}>
                  <ArrowDownIcon className="size-4" />
                  Insert Below
                </DropdownMenuItem>
              )}

              {block.type === "code" && canRunCodeBlock && (
                <DropdownMenuItem onClick={() => { const d = block.data as any; onRunCodeBlock(d.code || "", d.language || "python"); setContextMenuOpen(false) }}>
                  <TerminalIcon className="size-4" />
                  Run in Terminal
                </DropdownMenuItem>
              )}

              {canExport && canExportBlock(block) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => { onExportBlock("png"); setContextMenuOpen(false) }}>
                    <ImageIcon className="size-4" />
                    Export as PNG
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!canExportBlockSvg(block)} onClick={() => { if (canExportBlockSvg(block)) { onExportBlock("svg"); setContextMenuOpen(false) } }}>
                    <CodeIcon className="size-4" />
                    Export as SVG
                  </DropdownMenuItem>
                </>
              )}

              <DropdownMenuSeparator />
            </>
          )}

          {canDuplicate && (
            <DropdownMenuItem onClick={() => { onDuplicate(); setContextMenuOpen(false) }}>
              <CopyIcon className="size-4" />
              {multi ? `Duplicate (${selectionCount})` : "Duplicate"}
            </DropdownMenuItem>
          )}
          {canToggleDisabled && (
            <DropdownMenuItem onClick={() => { onToggleDisabled(); setContextMenuOpen(false) }}>
              {block.disabled
                ? <><EyeIcon className="size-4" /> Enable</>
                : <><EyeSlashIcon className="size-4" /> Disable</>}
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          {canMoveToTop && (
            <DropdownMenuItem onClick={() => { onMoveToTop(); setContextMenuOpen(false) }}>
              <ArrowFatLineUpIcon className="size-4" />
              Move to Top
            </DropdownMenuItem>
          )}
          {canMoveToBottom && (
            <DropdownMenuItem onClick={() => { onMoveToBottom(); setContextMenuOpen(false) }}>
              <ArrowFatLineDownIcon className="size-4" />
              Move to Bottom
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem
            variant="destructive"
            onClick={() => { onRemove(); setContextMenuOpen(false) }}
          >
            <TrashIcon className="size-4" />
            {multi ? `Delete (${selectionCount})` : "Delete"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}, (prev, next) => {
  if (prev.actions !== next.actions) return false
  if (prev.block.id !== next.block.id) return false
  if (prev.block.type !== next.block.type) return false
  if (prev.block.name !== next.block.name) return false
  if (prev.isSelected !== next.isSelected) return false
  if (prev.isChecked !== next.isChecked) return false
  if (prev.isMultiSelected !== next.isMultiSelected) return false
  if (prev.isInSelection !== next.isInSelection) return false
  if (prev.selectionCount !== next.selectionCount) return false
  if (prev.validationError !== next.validationError) return false
  if (prev.isModified !== next.isModified) return false
  if (prev.isCulprit !== next.isCulprit) return false
  if (prev.block.disabled !== next.block.disabled) return false
  if (prev.showCheckbox !== next.showCheckbox) return false
  if (prev.isBeingMultiDragged !== next.isBeingMultiDragged) return false
  const prevData = prev.block.data as Record<string, unknown>
  const nextData = next.block.data as Record<string, unknown>
  const prevKeys = Object.keys(prevData)
  const nextKeys = Object.keys(nextData)
  if (prevKeys.length !== nextKeys.length) return false
  for (const key of prevKeys) {
    if (prevData[key] !== nextData[key]) return false
  }
  return true
})

function ActionButton({
  onClick,
  destructive,
  children,
}: {
  onClick: () => void
  destructive?: boolean
  children: ReactNode
}) {
  return (
    <button type="button"
      onClick={(e) => { e.stopPropagation(); onClick() }}
      className={cn(
        "flex items-center justify-center size-9 rounded-lg transition-colors",
        destructive
          ? "bg-red-500/10 text-red-500 hover:bg-red-500/20 active:bg-red-500/30"
          : "bg-muted/80 text-muted-foreground hover:text-foreground hover:bg-muted active:bg-muted/60"
      )}
    >
      {children}
    </button>
  )
}

export const SwipeableBlock = memo(function SwipeableBlock(props: SortableBlockProps) {
  const { block, showCheckbox, actions, onDuplicate, onToggleDisabled, onRemove } = props

  const x = useMotionValue(0)
  const springX = useSpring(x, { stiffness: 300, damping: 30 })

  const bind = useDrag(
    ({ active, offset: [ox], event }) => {
      const target = event?.target as HTMLElement | null
      if (target?.closest("[data-no-swipe]")) return

      if (active) {
        x.set(Math.max(-120, Math.min(0, ox)))
      } else {
        if (ox < -60) {
          x.set(-120)
          try { navigator.vibrate?.(15) } catch {}
        } else {
          x.set(0)
        }
      }
    },
    {
      axis: "x",
      rubberband: 0.15,
      from: () => [x.get(), 0],
      bounds: { left: -120, right: 0 },
      threshold: 10,
    },
  )

  if (showCheckbox) {
    return <SortableBlock {...props} />
  }

  const handleAction = (action: () => void) => {
    action()
    x.set(0)
  }

  const duplicate = actions?.duplicate ? () => actions.duplicate?.(block.id) : onDuplicate
  const toggleDisabled = actions?.toggleDisabled ? () => actions.toggleDisabled?.(block.id) : onToggleDisabled
  const remove = actions ? () => actions.remove(block.id) : onRemove

  return (
    <div className="relative">
      <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-1 z-0">
        {duplicate && (
          <ActionButton onClick={() => handleAction(duplicate)}>
            <CopyIcon className="size-4" />
          </ActionButton>
        )}
        {toggleDisabled && (
          <ActionButton onClick={() => handleAction(toggleDisabled)}>
            {block.disabled ? <EyeIcon className="size-4" /> : <EyeSlashIcon className="size-4" />}
          </ActionButton>
        )}
        {remove && (
          <ActionButton onClick={() => handleAction(remove)} destructive>
            <TrashIcon className="size-4" />
          </ActionButton>
        )}
      </div>
      <div className="relative z-10 touch-pan-y" {...bind()}>
        <motion.div style={{ x: springX }}>
          <SortableBlock {...props} />
        </motion.div>
      </div>
    </div>
  )
})

export function getPreview(block: Block): string {
  const d = block.data as any
  switch (block.type) {
    case "section": return d.heading || "No heading"
    case "code": return `${d.language}`
    case "image": return d.caption || ""
    case "problem": return `Q${d.number}`
    case "table": return d.headers?.filter(Boolean).join(", ") || "New table"
    case "toc": return d.title || "Table of Contents"
    case "appendix": return d.title || "Untitled"
    case "hr": return ""
    case "pagebreak": return "── Page Break ──"
    case "math": return d.equation || "New equation"
    case "barchart": {
      const c = block.data as any
      return c.title || c.caption || `${c.labels?.length || 0} labels`
    }
    case "mermaid": {
      const c = block.data as any
      const firstLine = c.source?.trim()?.split("\n")?.[0]
      return firstLine || "New diagram"
    }
    case "drawing": {
      const c = block.data as any
      const count = Array.isArray(c.strokes) ? c.strokes.length : 0
      return count > 0 ? `${count} stroke${count === 1 ? "" : "s"}` : "Blank drawing"
    }
    case "callout": {
      const c = block.data as any
      return c.variant ? `${c.variant.charAt(0).toUpperCase() + c.variant.slice(1)} · ${c.content?.slice(0, 40) || ""}` : c.content?.slice(0, 40) || "Empty callout"
    }
    case "blockquote": {
      const d = block.data as any
      return (d.quote?.slice(0, 50) || "Empty quote") + (d.citation ? ` · ${d.citation}` : "")
    }
    case "definition": {
      const d = block.data as any
      return d.term ? `${d.term} · ${d.definition?.slice(0, 40) || ""}` : "New definition"
    }
    case "contact": {
      const d = block.data as any
      return d.name || d.email || "Contact info"
    }
    case "experience": {
      const d = block.data as any
      return d.role ? `${d.role} @ ${d.company}` : d.company || "New experience"
    }
    case "education": {
      const d = block.data as any
      return d.degree && d.school ? `${d.degree} @ ${d.school}` : d.degree || d.school || "New education"
    }
    case "project": {
      const d = block.data as any
      return d.name || "New project"
    }
    case "shape": {
      const d = block.data as any
      return `${d.shapeType || "rect"} · ${d.width || "100%"}`
    }
    case "list": {
      const d = block.data as any
      return d.ordered ? "Numbered list" : "Bullet list"
    }
    case "footnote": {
      const d = block.data as any
      return d.content?.slice(0, 50) || "New footnote"
    }
    case "ref": {
      const d = block.data as any
      return `→ ${d.target || "target"}`
    }
    case "bibliography": {
      const d = block.data as any
      return `${d.entries?.length || 0} entries`
    }
    default: return "Unknown block"
  }
}
