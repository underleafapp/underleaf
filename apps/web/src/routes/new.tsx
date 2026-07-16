import { createFileRoute } from "@tanstack/react-router"
import { useState, useCallback } from "react"
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Block, BlockType } from "@/types/block"
import { SortableBlock } from "@/components/sortable-block"
import { BlockEditor } from "@/components/block-editor"

export const Route = createFileRoute("/new")({
  component: NewAssignment,
})

const defaultBlocks: Block[] = [
  {
    id: "1",
    type: "cover",
    data: { title: "", author: "", subject: "", date: new Date().toISOString().split("T")[0], college: "" },
  },
  {
    id: "2",
    type: "section",
    data: { heading: "Problem Statement", content: "" },
  },
  {
    id: "3",
    type: "code",
    data: { language: "python", code: "", caption: "" },
  },
  {
    id: "4",
    type: "section",
    data: { heading: "Output", content: "" },
  },
  {
    id: "5",
    type: "problem",
    data: { number: 1, question: "", solution: "" },
  },
]

function getDefaultData(type: BlockType): Block["data"] {
  switch (type) {
    case "cover":
      return { title: "", author: "", subject: "", date: "", college: "" }
    case "section":
      return { heading: "", content: "" }
    case "code":
      return { language: "python", code: "", caption: "" }
    case "image":
      return { file: null, preview: "", caption: "" }
    case "problem":
      return { number: 1, question: "", solution: "" }
    case "table":
      return { caption: "", headers: [""], rows: [[""]] }
  }
}

function NewAssignment() {
  const [blocks, setBlocks] = useState<Block[]>(defaultBlocks)
  const [selectedId, setSelectedId] = useState<string>(blocks[0]?.id)
  const [title, setTitle] = useState("Untitled Assignment")

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    setBlocks((prev) => {
      const oldIndex = prev.findIndex((b) => b.id === active.id)
      const newIndex = prev.findIndex((b) => b.id === over.id)
      const result = [...prev]
      const [removed] = result.splice(oldIndex, 1)
      result.splice(newIndex, 0, removed)
      return result
    })
  }, [])

  const updateBlock = useCallback((id: string, data: Partial<Block["data"]>) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, data: { ...b.data, ...data } } : b))
    )
  }, [])

  const removeBlock = useCallback((id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id))
    setSelectedId((prev) => (prev === id ? blocks[0]?.id ?? "" : prev))
  }, [blocks])

  const addBlock = useCallback((type: BlockType) => {
    const id = crypto.randomUUID()
    setBlocks((prev) => [...prev, { id, type, data: getDefaultData(type) }])
    setSelectedId(id)
  }, [])

  const selected = blocks.find((b) => b.id === selectedId)

  return (
    <div className="flex h-screen">
      <aside className="w-[320px] border-r flex flex-col">
        <div className="p-4 border-b">
          <p className="text-xs text-muted-foreground">
            {blocks.length} block{blocks.length !== 1 ? "s" : ""} &middot; drag to reorder
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              {blocks.map((block) => (
                <SortableBlock
                  key={block.id}
                  block={block}
                  isSelected={block.id === selectedId}
                  onSelect={() => setSelectedId(block.id)}
                  onRemove={() => removeBlock(block.id)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>

        <div className="p-3 border-t flex gap-2 flex-wrap">
          {(["cover", "section", "code", "image", "problem", "table"] as const).map((type) => (
            <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
              <Plus data-icon="inline-start" />
              {type.charAt(0).toUpperCase() + type.slice(1)}
            </Button>
          ))}
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <header className="p-4 border-b flex items-center justify-between gap-4">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="text-lg font-semibold border-none bg-transparent h-auto p-0 shadow-none focus-visible:ring-0"
          />
          <Button>Generate PDF</Button>
        </header>

        <div className="flex-1 overflow-y-auto p-6">
          {selected ? (
            <BlockEditor block={selected} onUpdate={updateBlock} />
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              Select a block to edit
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
