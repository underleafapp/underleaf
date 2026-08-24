import type { ReactNode } from "react"
import { PlateDocumentEditor } from "@/components/plate-document-editor"
import { useDraftStore } from "@/lib/draft-store"
import type { Block, BlockType } from "@/types/block"

/**
 * Compatibility props kept while the route/sidebar/agent layer is migrated.
 *
 * The old canvas used these callbacks to coordinate dozens of independent
 * TipTap instances. The Plate editor intentionally does not use that
 * navigation/split/merge machinery: Slate owns selection, Enter, Backspace,
 * block-to-block caret movement and history inside one document tree.
 */
export interface DocumentCanvasProps {
  blocks: Block[]
  activeBlockId: string | null
  onScrollActivate: (blockId: string) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  onSplitBlock?: (blockId: string, remainingText: string, newBlockText: string, type?: BlockType) => void
  onMergeBlock?: (blockId: string, currentText?: string) => void
  onTransformBlock?: (blockId: string, newType: BlockType, initialData?: Record<string, unknown>) => void
  onNavigateVertical?: (blockId: string, direction: -1 | 1) => void
  onSelect: (blockId: string) => void
  onReorder: (activeId: string, overId: string) => void
  onDeleteEmpty: (blockId: string) => void
  onAddFirstBlock: () => void
  onOpenTemplates?: () => void
  onPasteMultiBlock?: (blocks: Block[]) => void
  renderEditor: (block: Block) => ReactNode
}

/**
 * The primary Underleaf editing surface.
 *
 * This component deliberately keeps the old name for one migration step so
 * the very large /new route can retain its import/export/AI/sidebar plumbing
 * while the editing architecture is replaced underneath it.
 *
 * Plate is now the editor. Block[] remains the application-domain projection
 * consumed by persistence, the agent, Typst and DOCX until the document-v2
 * migration is intentionally undertaken.
 */
export function DocumentCanvas(props: DocumentCanvasProps) {
  const draftId = useDraftStore((state) => state.draftId)
  const title = useDraftStore((state) => state.title)
  const setTitle = useDraftStore((state) => state.setTitle)
  const setBlocks = useDraftStore((state) => state.setBlocks)

  return (
    <section className="h-full min-h-0 w-full overflow-hidden bg-background" data-testid="document-canvas">
      <PlateDocumentEditor
        draftId={draftId || "local"}
        blocks={props.blocks}
        title={title}
        onTitleChange={setTitle}
        onBlocksChange={setBlocks}
        onSelectBlock={props.onSelect}
        renderLegacyBlock={props.renderEditor}
      />
    </section>
  )
}
