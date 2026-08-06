import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip"
import { icons, labels, blockColors } from "@/components/sortable-block"
import { cn } from "@/lib/utils"
import { PlusIcon, XIcon } from "@phosphor-icons/react"
import type { Block, BlockType } from "@/types/block"
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu"
import { useDraftStore } from "@/lib/draft-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"

interface BlockPickerDockProps {
  onAdd: (type: BlockType) => void
  visible: boolean
  canAddBlocks: (current: Block[], adding: number) => boolean
  canAddImages: (current: Block[], adding: number) => boolean
}

import { useState, useRef, useCallback } from "react"

export function BlockPickerDock({
  onAdd,
  visible,
  canAddBlocks: _canAddBlocks,
  canAddImages: _canAddImages,
}: BlockPickerDockProps) {
  const pinnedTypes = useEditorUIStore((s) => s.pinnedBlockTypes)
  const onTogglePin = useEditorUIStore((s) => s.togglePinnedType)
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const blocks = useDraftStore((s) => s.blocks)
  const canAddAny = _canAddBlocks(blocks, 1)
  const [draggedType, setDraggedType] = useState<BlockType | null>(null)
  const dragTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleDragStart = useCallback((e: React.DragEvent, type: BlockType) => {
    e.dataTransfer.setData("text/plain", type)
    e.dataTransfer.effectAllowed = "copy"
    setDraggedType(type)
    if (dragTimeoutRef.current) clearTimeout(dragTimeoutRef.current)
  }, [])

  const handleDragEnd = useCallback(() => {
    dragTimeoutRef.current = setTimeout(() => {
      setDraggedType(null)
    }, 100)
  }, [])

  return (
    <div
      className={cn(
        "hidden md:flex flex-col shrink-0 items-center py-2 gap-0.5 bg-muted dark:bg-card border-r overflow-hidden mb-3 mac:bg-transparent mac:dark:bg-transparent mac:mb-0",
        "transition-all duration-200 ease-out",
        visible ? "w-12 opacity-100" : "w-0 opacity-0 border-r-0",
      )}
    >
      <TooltipProvider>
        <div
          className={cn(
            "flex-1 flex flex-col items-center gap-0.5 w-full overflow-y-auto",
            !visible && "invisible",
          )}
        >
          {pinnedTypes.length === 0 ? (
            <div className="text-[10px] text-muted-foreground px-1 text-center leading-tight mt-4">
              No pinned blocks<br />Use Add Block
            </div>
          ) : (
            pinnedTypes.map((type) => {
              const Icon = icons[type]
              const disabled =
                !canAddAny ||
                (type === "image" && !_canAddImages(blocks, 1))

              let reason: string | null = null
              if (!canAddAny) {
                reason = "Block limit reached"
              } else if (type === "image" && !_canAddImages(blocks, 1)) {
                reason = "Image limit reached"
              }

              return (
                <ContextMenu key={type}>
                  <ContextMenuTrigger>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                        <button
                          type="button"
                          disabled={disabled}
                          draggable={!disabled}
                          onClick={() => onAdd(type)}
                          onDragStart={(e) => handleDragStart(e, type)}
                          onDragEnd={handleDragEnd}
                          className={cn(
                            "p-1.5 rounded-md hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70 transition-colors cursor-grab active:cursor-grabbing",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            "active:scale-[0.92]",
                            disabled && "opacity-40 cursor-not-allowed hover:bg-transparent",
                            draggedType === type && "opacity-30",
                          )}
                          aria-label={labels[type]}
                        >
                          <Icon className={cn("size-4", showBlockIconColors ? (blockColors[type] ?? "") : "")} />
                        </button>
                      }
                    />
                    <TooltipContent side="right" sideOffset={8}>
                      <p>{labels[type]}</p>
                      {reason && (
                        <p className="text-muted-foreground/70 text-[10px]">
                          {reason}
                        </p>
                      )}
                    </TooltipContent>
                  </Tooltip>
                  </ContextMenuTrigger>
                  <ContextMenuContent align="start" className="w-40">
                    <ContextMenuItem onClick={() => onAdd(type)}>
                      <PlusIcon className="size-4" />
                      Add Block
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onClick={() => onTogglePin?.(type)}>
                      <XIcon className="size-4" />
                      Unpin from Dock
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )
            })
          )}
        </div>
      </TooltipProvider>
    </div>
  )
}
