"use client"

import { memo, useCallback, useMemo, useState, type DragEvent, type FormEvent } from "react"
import { MagnifyingGlassIcon } from "@phosphor-icons/react"
import { Input } from "@/components/ui/input"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import type { Value } from "platejs"

import { scrollToBlock } from "@/components/editor-blocks-nav"
import { insertDroppedFiles } from "@/components/editor/plugins/dnd-kit"
import { firstNodeString, nodeId } from "@/editor/document/node-utils"
import { useDocumentStore } from "@/editor/document/store"
import { cn } from "@/lib/utils"
import { BlockCardRow } from "./block-card-row"
import { extractBlockCards, type BlockCardData } from "./block-card-data"

export { BlockCardIcon } from "./block-card-row"
export { extractBlockCards, type BlockCardData } from "./block-card-data"

function selectedTopLevelBlockId(nodes: Value, selection: PlateEditor["selection"]): string | null {
  const index = selection?.anchor.path[0]
  if (typeof index !== "number") return null
  return nodeId(nodes[index]) ?? `block-${index}`
}

function cardMatchesQuery(card: BlockCardData, query: string): boolean {
  return [card.name, card.type, card.typeLabel, card.description]
    .some((value) => value.toLowerCase().includes(query))
}

function hasFilePayload(dataTransfer: DataTransfer): boolean {
  const types = dataTransfer.types ? Array.from(dataTransfer.types) : []
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : []
  return types.includes("Files")
    || items.some((item) => item.kind === "file")
    || (dataTransfer.files?.length ?? 0) > 0
}

export function calculateDestinationIndex(
  sourceIndex: number,
  targetIndex: number,
  position: "before" | "after"
): number {
  if (sourceIndex === targetIndex) return sourceIndex
  if (sourceIndex < targetIndex) {
    return position === "before" ? targetIndex - 1 : targetIndex
  } else {
    return position === "before" ? targetIndex : targetIndex + 1
  }
}

export interface BlocksPanelProps {
  editor: PlateEditor
  nodes?: Value
  active?: boolean
  isMutationLocked?: boolean
  className?: string
}

interface BlocksPanelStaticProps extends BlocksPanelProps {
  nodes: Value
  selectedBlockId?: string | null
  live?: boolean
}

export const BlocksPanelStatic = memo(function BlocksPanelStatic({
  editor,
  nodes,
  active: _active = true,
  isMutationLocked = false,
  className,
  selectedBlockId,
  live = false,
}: BlocksPanelStaticProps) {
  const [searchQuery, setSearchQuery] = useState("")
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<{ index: number; position: "before" | "after" } | null>(null)
  const [renamingBlockId, setRenamingBlockId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState("")
  const [panelRevision, setPanelRevision] = useState(0)

  const markMutation = useCallback(() => {
    useDocumentStore.getState().touchContent()
    setPanelRevision((revision) => revision + 1)
  }, [])

  const cardNodes = live || panelRevision > 0 ? editor.children as Value : nodes
  const cards = useMemo(() => extractBlockCards(cardNodes), [cardNodes, panelRevision])

  const selectionBlockId = useMemo(
    () => selectedTopLevelBlockId(editor.children as Value, editor.selection),
    [editor],
  )
  const activeBlockId = selectedBlockId ?? selectionBlockId

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return cards
    return cards.filter((card) => cardMatchesQuery(card, q))
  }, [cards, searchQuery])

  const handleCardClick = useCallback((cardId: string, index: number) => {
    scrollToBlock(cardId)
    try {
      editor.tf.select([index])
      editor.tf.focus()
    } catch {
      // Best-effort selection
    }
  }, [editor])

  const handleMoveBlock = useCallback((fromIndex: number, direction: "up" | "down") => {
    if (isMutationLocked) return
    const targetIndex = fromIndex + (direction === "up" ? -1 : 1)
    if (targetIndex < 0 || targetIndex >= editor.children.length) return

    editor.tf.moveNodes({ at: [fromIndex], to: [targetIndex] })
    markMutation()
  }, [editor, isMutationLocked, markMutation])

  const handleRenameBlock = useCallback((card: BlockCardData) => {
    if (isMutationLocked) return
    const currentLabel = firstNodeString(editor.children[card.index], ["label"])?.trim() || card.name
    setRenamingBlockId(card.id)
    setRenameValue(currentLabel)
  }, [editor, isMutationLocked])

  const handleCommitRename = useCallback((event: FormEvent<HTMLFormElement>, card: BlockCardData) => {
    event.preventDefault()
    if (isMutationLocked) return

    const nextLabel = renameValue.trim()
    if (nextLabel) {
      editor.tf.setNodes({ label: nextLabel }, { at: [card.index] })
    } else {
      editor.tf.unsetNodes("label", { at: [card.index] })
    }
    markMutation()
    setRenamingBlockId(null)
    setRenameValue("")
  }, [editor, isMutationLocked, markMutation, renameValue])

  const handleCancelRename = useCallback(() => {
    setRenamingBlockId(null)
    setRenameValue("")
  }, [])

  const handleToggleDisabled = useCallback((card: BlockCardData) => {
    if (isMutationLocked) return
    editor.tf.setNodes({ disabled: !card.isDisabled }, { at: [card.index] })
    markMutation()
  }, [editor, isMutationLocked, markMutation])

  const handleDeleteBlock = useCallback((card: BlockCardData) => {
    if (isMutationLocked) return
    editor.tf.removeNodes({ at: [card.index] })
    markMutation()
    if (renamingBlockId === card.id) handleCancelRename()
  }, [editor, handleCancelRename, isMutationLocked, markMutation, renamingBlockId])

  const handleDragStart = useCallback((event: DragEvent<HTMLDivElement>, index: number, cardId: string) => {
    if (isMutationLocked) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData("text/plain", String(index))
    event.dataTransfer.setData("application/x-underleaf-block-id", cardId)
    event.dataTransfer.effectAllowed = "move"
    setDraggedIndex(index)
  }, [isMutationLocked])

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    if (isMutationLocked || hasFilePayload(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"

    const rect = event.currentTarget.getBoundingClientRect()
    const midY = rect.top + rect.height / 2
    const position: "before" | "after" = event.clientY < midY ? "before" : "after"

    setDropTarget((current) => {
      if (current?.index === index && current.position === position) return current
      return { index, position }
    })
  }, [isMutationLocked])

  const handleDragLeave = useCallback(() => {
    // Drop target cleared on parent or drag end
  }, [])

  const clearDragState = useCallback(() => {
    setDraggedIndex(null)
    setDropTarget(null)
  }, [])

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()

    if (hasFilePayload(event.dataTransfer)) {
      event.stopPropagation()
      clearDragState()
      if (!isMutationLocked) {
        const files = Array.from(event.dataTransfer.files)
        if (files.length > 0) insertDroppedFiles(editor, files)
      }
      return
    }

    if (isMutationLocked || draggedIndex === null || !dropTarget) {
      clearDragState()
      return
    }

    const destinationIndex = calculateDestinationIndex(draggedIndex, dropTarget.index, dropTarget.position)

    if (draggedIndex !== destinationIndex) {
      editor.tf.moveNodes({ at: [draggedIndex], to: [destinationIndex] })
      markMutation()
    }

    clearDragState()
  }, [clearDragState, draggedIndex, dropTarget, editor, isMutationLocked, markMutation])

  return (
    <div
      className={cn("flex h-full w-full flex-col overflow-hidden bg-transparent select-none", className)}
      onDragOver={(e) => {
        if (hasFilePayload(e.dataTransfer)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = isMutationLocked ? "none" : "copy"
          return
        }
        if (draggedIndex !== null) e.preventDefault()
      }}
      onDrop={handleDrop}
    >
      {/* Keep the surrounding panel chrome stable; only block rows are restyled. */}
      {cards.length > 3 && (
        <div className="shrink-0 border-b border-border/40 p-2.5 sm:px-3">
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Filter blocks…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-7 pl-8 pr-2 text-xs"
              aria-label="Filter blocks"
            />
          </div>
        </div>
      )}

      {/* Cards List */}
      <div
        role="list"
        aria-label="Document blocks list"
        className="flex-1 min-h-0 space-y-2 overflow-y-auto p-2"
      >
        {filteredCards.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center text-center text-xs text-muted-foreground">
            {cards.length === 0 ? "No blocks in document." : "No matching blocks found."}
          </div>
        ) : (
          filteredCards.map((card) => {
            const isDragging = draggedIndex === card.index
            const isTarget = dropTarget?.index === card.index
            const showDropBefore = isTarget && dropTarget.position === "before" && draggedIndex !== card.index
            const showDropAfter = isTarget && dropTarget.position === "after" && draggedIndex !== card.index
            const isActive = activeBlockId === card.id

            return (
              <BlockCardRow
                key={card.id}
                card={card}
                cardCount={cards.length}
                isActive={isActive}
                isDragging={isDragging}
                showDropBefore={showDropBefore}
                showDropAfter={showDropAfter}
                isMutationLocked={isMutationLocked}
                isRenaming={renamingBlockId === card.id}
                renameValue={renameValue}
                onCardClick={() => handleCardClick(card.id, card.index)}
                onDragStart={(event) => handleDragStart(event, card.index, card.id)}
                onDragOver={(event) => handleDragOver(event, card.index)}
                onDragLeave={handleDragLeave}
                onDragEnd={clearDragState}
                onMoveBlock={(direction) => handleMoveBlock(card.index, direction)}
                onRenameBlock={() => handleRenameBlock(card)}
                onRenameValueChange={setRenameValue}
                onCommitRename={(event) => handleCommitRename(event, card)}
                onCancelRename={handleCancelRename}
                onToggleDisabled={() => handleToggleDisabled(card)}
                onDeleteBlock={() => handleDeleteBlock(card)}
              />
            )
          })
        )}
      </div>
    </div>
  )
})

function LiveBlocksPanel(props: BlocksPanelProps) {
  const children = useEditorSelector((currentEditor) => currentEditor.children, []) as Value
  const selection = useEditorSelector((currentEditor) => currentEditor.selection, [])
  const selectedBlockId = useMemo(
    () => selectedTopLevelBlockId(children, selection),
    [children, selection],
  )

  return <BlocksPanelStatic {...props} nodes={children} selectedBlockId={selectedBlockId} live />
}

export const BlocksPanel = memo(function BlocksPanel(props: BlocksPanelProps) {
  if (props.nodes) {
    return <BlocksPanelStatic {...props} nodes={props.nodes} />
  }
  return <LiveBlocksPanel {...props} />
})
