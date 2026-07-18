import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { useState, useEffect, useCallback } from "react"
import { loadDraftMetas, deleteDraft, type DraftMeta } from "@/lib/draft-storage"
import { toast } from "sonner"
import { ArrowRight, ArrowUpRight, GripVertical, Plus } from "lucide-react"
import { isTauri } from "@/lib/is-tauri"
import { Button } from "@/components/ui/button"
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { cn } from "@/lib/utils"
import { CSS } from "@dnd-kit/utilities"

export const Route = createFileRoute("/")({
  component: Home,
})

const defaultItems = [
  { id: "cover", label: "Cover" },
  { id: "section", label: "Section" },
  { id: "screenshot", label: "Image" },
  { id: "code", label: "Code Block" },
]

function DraggableBlock({ id, label }: { id: string; label: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-3 p-3 rounded-lg bg-background border cursor-default transition-shadow",
        isDragging && "shadow-lg border-foreground/20 z-10"
      )}
    >
      <button {...attributes} {...listeners} className="touch-none cursor-grab active:cursor-grabbing shrink-0">
        <GripVertical className="size-4 text-muted-foreground/30 hover:text-muted-foreground/60 transition-colors" />
      </button>
      <span className="text-xs font-medium">{label}</span>
    </div>
  )
}

function SvgDoc() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-24 h-24 sm:w-32 sm:h-32 text-foreground/80">
      <rect x="8" y="6" width="72" height="68" rx="5" stroke="currentColor" strokeWidth="1" className="text-border" fill="url(#d1)" />
      <rect x="4" y="2" width="72" height="68" rx="5" stroke="currentColor" strokeWidth="1" className="text-border" fill="url(#d2)" />
      <rect y="0" width="72" height="68" rx="5" stroke="currentColor" strokeWidth="1" className="text-border fill-foreground/8" />
      <rect x="14" y="14" width="44" height="4" rx="2" className="fill-foreground/60" />
      <rect x="14" y="24" width="32" height="3" rx="1.5" className="fill-foreground/35" />
      <rect x="14" y="32" width="44" height="3" rx="1.5" className="fill-foreground/35" />
      <rect x="14" y="40" width="22" height="16" rx="2" className="fill-foreground/15" />
      <rect x="14" y="60" width="28" height="3" rx="1.5" className="fill-foreground/35" />
      <defs>
        <linearGradient id="d2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.08" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.15" /></linearGradient>
        <linearGradient id="d1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.15" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.25" /></linearGradient>
      </defs>
    </svg>
  )
}

function SvgArrange() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-24 h-24 sm:w-32 sm:h-32 text-foreground/80">
      <rect x="8" y="6" width="40" height="5" rx="2.5" className="fill-foreground/55" />
      <rect x="8" y="18" width="28" height="3" rx="1.5" className="fill-foreground/35" />
      <rect x="8" y="28" width="40" height="18" rx="3" className="fill-foreground/20" />
      <rect x="8" y="52" width="18" height="3" rx="1.5" className="fill-foreground/35" />
      <path d="M60 36l5-5 5 5M62 36V24" stroke="currentColor" strokeWidth="1" className="text-foreground/45" strokeLinecap="round" />
      <circle cx="60" cy="24" r="2" className="fill-foreground/45" />
      <path d="M44 64l-6-6-6 6M38 64V76" stroke="currentColor" strokeWidth="1" className="text-foreground/45" strokeLinecap="round" />
      <circle cx="38" cy="76" r="2" className="fill-foreground/45" />
      <circle cx="62" cy="24" r="2" className="fill-foreground/45" />
    </svg>
  )
}

function SvgPdf() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-24 h-24 sm:w-32 sm:h-32 text-foreground/80">
      <rect x="6" y="4" width="64" height="52" rx="5" stroke="currentColor" strokeWidth="1" className="text-border" fill="url(#pdf)" />
      <rect x="16" y="16" width="18" height="3" rx="1.5" className="fill-foreground/55" />
      <rect x="16" y="24" width="36" height="3" rx="1.5" className="fill-foreground/30" />
      <rect x="16" y="32" width="28" height="3" rx="1.5" className="fill-foreground/30" />
      <rect x="16" y="40" width="12" height="3" rx="1.5" className="fill-foreground/30" />
      <rect x="26" y="64" width="28" height="5" rx="2.5" className="fill-foreground" />
      <path d="M40 69v4a3 3 0 01-3 3h-8a3 3 0 01-3-3v-4" strokeWidth="1" stroke="currentColor" className="text-background" fill="none" />
      <path d="M40 69l-7-7-7 7" strokeWidth="1" stroke="currentColor" className="text-background" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <defs>
        <linearGradient id="pdf" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.04" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.1" /></linearGradient>
      </defs>
    </svg>
  )
}

function PdfPreview({ items }: { items: string[] }) {
  const heights: Record<string, number> = {
    cover: 48,
    section: 28,
    screenshot: 20,
    code: 30,
  }

  let cy = 18

  return (
    <svg viewBox="0 0 200 260" fill="none" className="w-full h-auto text-foreground/80" preserveAspectRatio="xMidYMid meet">
      <rect x="4" y="0" width="192" height="258" rx="6" stroke="currentColor" strokeWidth="1" className="text-border" fill="url(#pg)" />
      <rect x="14" y="10" width="172" height="238" rx="4" fill="white" />
      {items.map((id) => {
        const y = cy
        const h = heights[id] || 28
        cy += h + 8
        return (
          <g key={id} style={{ transform: `translateY(${y}px)`, transition: 'transform 0.15s ease' }}>
            {id === "cover" && (
              <>
                <rect x="22" y={0} width="80" height="5" rx="2" fill="rgba(0,0,0,0.25)" />
                <rect x="22" y={11} width="50" height="3" rx="1.5" fill="rgba(0,0,0,0.12)" />
                <rect x="22" y={19} width="120" height="3" rx="1.5" fill="rgba(0,0,0,0.08)" />
                <rect x="22" y={27} width="90" height="3" rx="1.5" fill="rgba(0,0,0,0.06)" />
                <rect x="22" y={35} width="60" height="2" rx="1" fill="rgba(0,0,0,0.04)" />
              </>
            )}
            {id === "section" && (
              <>
                <rect x="22" y={0} width="100" height="4" rx="2" fill="rgba(0,0,0,0.18)" />
                <rect x="22" y={9} width="140" height="2" rx="1" fill="rgba(0,0,0,0.08)" />
                <rect x="22" y={14} width="120" height="2" rx="1" fill="rgba(0,0,0,0.06)" />
                <rect x="22" y={19} width="130" height="2" rx="1" fill="rgba(0,0,0,0.05)" />
              </>
            )}
            {id === "screenshot" && (
              <>
                <rect x="22" y={0} width="140" height="6" rx="1" fill="rgba(0,0,0,0.10)" />
                <rect x="22" y={11} width="50" height="2" rx="1" fill="rgba(0,0,0,0.06)" />
              </>
            )}
            {id === "code" && (
              <>
                <rect x="22" y={0} width="140" height="3" rx="1.5" fill="rgba(0,0,0,0.18)" />
                <rect x="22" y={7} width="130" height="2" rx="1" fill="rgba(0,0,0,0.10)" />
                <rect x="22" y={12} width="120" height="2" rx="1" fill="rgba(0,0,0,0.08)" />
                <rect x="22" y={17} width="135" height="2" rx="1" fill="rgba(0,0,0,0.06)" />
                <rect x="22" y={22} width="100" height="2" rx="1" fill="rgba(0,0,0,0.05)" />
              </>
            )}
          </g>
        )
      })}
      <defs>
        <linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.08" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.16" /></linearGradient>
      </defs>
    </svg>
  )
}

function Home() {
  const navigate = useNavigate()
  const [items, setItems] = useState(defaultItems.map((i) => i.id))
  const [dragPreviewIds, setDragPreviewIds] = useState<string[] | null>(null)
  const [drafts, setDrafts] = useState<DraftMeta[]>([])

  useEffect(() => {
    if (isTauri()) {
      navigate({ to: "/new", search: { draft: undefined } })
    }
  }, [navigate])

  useEffect(() => {
    loadDraftMetas().then(setDrafts).catch(() => {
      toast.error("Failed to load recent drafts")
    })
  }, [])

  const handleDeleteDraft = useCallback(async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    try {
      await deleteDraft(id)
      setDrafts((prev) => prev.filter((d) => d.id !== id))
      toast.success("Draft deleted")
    } catch {
      toast.error("Failed to delete draft")
    }
  }, [])

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragStart = useCallback((_event: DragStartEvent) => {
    setDragPreviewIds([...items])
  }, [items])

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    setDragPreviewIds((prev) => {
      if (!prev) return prev
      const oldIndex = prev.indexOf(active.id as string)
      const newIndex = prev.indexOf(over.id as string)
      if (oldIndex === -1 || newIndex === -1) return prev
      const result = [...prev]
      const [removed] = result.splice(oldIndex, 1)
      result.splice(newIndex, 0, removed)
      return result
    })
  }, [])

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setDragPreviewIds(null)
    const { active, over } = event
    if (!over || active.id === over.id) return
    setItems((prev) => {
      const oldIndex = prev.indexOf(active.id as string)
      const newIndex = prev.indexOf(over.id as string)
      const result = [...prev]
      const [removed] = result.splice(oldIndex, 1)
      result.splice(newIndex, 0, removed)
      return result
    })
  }, [])

  return (
    <div className="relative flex flex-col items-center min-h-screen bg-background overflow-hidden">

      <nav className="relative z-10 flex items-center justify-between w-full max-w-5xl px-6 py-5 mx-auto">
        <div className="flex items-center gap-2">
          <img src="/talex-icon.png" alt="talex" className="h-5" />
          <span className="text-sm font-medium tracking-tight">talex</span>
        </div>
        <Link
          to="/new"
          search={{ draft: undefined }}
          className="inline-flex items-center gap-1.5 text-sm text-foreground/50 hover:text-foreground transition-colors"
        >
          New assignment
          <ArrowUpRight className="size-3.5" />
        </Link>
      </nav>

      <main className="relative z-10 flex flex-col items-center w-full max-w-5xl px-6 pb-20 mx-auto">
          <div className="flex flex-col items-center max-w-2xl mx-auto text-center space-y-6 mt-12 sm:mt-16 md:mt-24">
          <img src="/talex-icon.png" alt="talex" className="h-12 sm:h-14" />
          <h1 className="font-pixel text-3xl leading-snug tracking-normal sm:text-5xl sm:leading-snug text-foreground">
            Turn your work into
            <br />
            beautiful PDFs
          </h1>

          <p className="text-xs sm:text-sm text-foreground/60 max-w-sm leading-relaxed">
            Add screenshots, code, and notes.
            <br />
            Arrange them on a visual canvas.
            <br />
            Export a polished PDF instantly.
          </p>

          <div className="pt-2">
            <Link to="/new" search={{ draft: undefined }}>
              <Button size="lg" className="h-10 px-5 text-sm rounded-xl">
                Create your first assignment
                <ArrowRight data-icon="inline-end" />
              </Button>
            </Link>
          </div>
        </div>

        <div className="relative w-full max-w-2xl mx-auto mt-12 md:mt-24 mb-8 md:mb-16">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-stretch">
            <div className="rounded-2xl border bg-card text-card-foreground shadow-xs p-4">
              <div className="flex items-center gap-2 pb-3 mb-3 border-b">
                <span className="text-[0.6rem] tracking-widest text-foreground/50 uppercase font-medium">Canvas</span>
                <span className="ml-auto text-[0.55rem] text-foreground/50">{items.length} blocks</span>
              </div>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
                <SortableContext items={items} strategy={verticalListSortingStrategy}>
                  <div className="space-y-2">
                    {items.map((id) => {
                      const item = defaultItems.find((i) => i.id === id)!
                      return <DraggableBlock key={id} id={id} label={item.label} />
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            </div>
            <div className="rounded-2xl border bg-card text-card-foreground shadow-xs p-4 md:w-44 flex flex-col">
              <div className="flex items-center gap-2 pb-3 mb-3 border-b">
                <span className="text-[0.6rem] tracking-widest text-foreground/50 uppercase font-medium">Preview</span>
              </div>
              <div className="flex-1 flex items-center">
                <PdfPreview items={dragPreviewIds ?? items} />
              </div>
            </div>
          </div>
        </div>

        <div className="w-full max-w-lg mx-auto mt-12 md:mt-20">
          <div className="relative mb-10">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-4 text-xs text-foreground/60 tracking-widest uppercase font-pixel">How it works</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-10 w-full">
            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center justify-center text-foreground/60">
                <SvgDoc />
              </div>
              <span className="font-pixel text-xs text-foreground/60 tracking-wider uppercase">Add blocks</span>
            </div>
            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center justify-center text-foreground/60">
                <SvgArrange />
              </div>
              <span className="font-pixel text-xs text-foreground/60 tracking-wider uppercase">Arrange</span>
            </div>
            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center justify-center text-foreground/60">
                <SvgPdf />
              </div>
              <span className="font-pixel text-xs text-foreground/60 tracking-wider uppercase">Export</span>
            </div>
          </div>
        </div>
        <div className="w-full max-w-lg mx-auto mt-12 md:mt-20">
          <div className="relative mb-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-4 text-xs text-foreground/60 tracking-widest uppercase font-pixel">Recent drafts</span>
            </div>
          </div>
          {drafts.length > 0 ? (
            <div className="space-y-2">
              {drafts.slice(0, 5).map((d) => (
                <Link
                  key={d.id}
                  to="/new"
                  search={{ draft: d.id }}
                  className="flex items-center justify-between p-3 rounded-lg border hover:bg-muted/50 transition-colors group"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{d.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {d.blockCount} block{d.blockCount !== 1 ? "s" : ""} &middot; {new Date(d.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    onClick={(e) => handleDeleteDraft(d.id, e)}
                    className="text-xs text-muted-foreground hover:text-destructive md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0 ml-2"
                  >
                    Delete
                  </button>
                </Link>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-sm text-muted-foreground">No drafts yet</p>
              <p className="text-xs text-muted-foreground/60 max-w-56">Create your first document and start building with blocks</p>
              <Link to="/new" search={{ draft: undefined }}>
                <Button variant="outline" size="sm">
                  <Plus className="size-4" data-icon="inline-start" />
                  New draft
                </Button>
              </Link>
            </div>
          )}
        </div>
      </main>

      <footer className="relative z-10 w-full max-w-5xl px-6 py-8 mx-auto border-t">
        <div className="flex items-center justify-between">
          <span className="text-xs text-foreground/60 font-pixel">talex</span>
          <span className="text-xs text-foreground/60 font-pixel">Built with Typst</span>
        </div>
      </footer>
    </div>
  )
}
