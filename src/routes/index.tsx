import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router"
import { isTauri } from "@/lib/is-tauri"
import { useState, useEffect, useCallback } from "react"
import { ArrowRight, ArrowUpRight, Check, GripVertical, LogIn, User, Terminal, Zap } from "lucide-react"
import { motion } from "motion/react"

import { useAuth } from "@/lib/auth"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { ContainerScroll } from "@/components/ui/container-scroll-animation"
import { MacbookScroll } from "@/components/ui/macbook-scroll"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card"
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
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
import { FluidGradientText } from "@/components/fluid-gradient-text"
import CompareUILib from "@/components/shadcn-studio/blocks/compare-07/compare-07"
import {
  Marquee,
  MarqueeContent,
  MarqueeFade,
  MarqueeItem,
} from "@/components/kibo-ui/marquee"
import {
  Testimonial,
  TestimonialAuthor,
  TestimonialAuthorName,
  TestimonialAuthorTagline,
  TestimonialAvatar,
  TestimonialAvatarImg,
  TestimonialAvatarRing,
  TestimonialQuote,
} from "@/components/testimonial"
import { LogosCarousel } from "@/components/logos-carousel"
import { SPONSORS } from "@/features/sponsor/data"
import { MultiStepLoader } from "@/components/ui/multi-step-loader"
import { TextFlip } from "@/components/text-flip"

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    // Redirect Tauri users immediately — they always go to the editor
    if (isTauri()) {
      throw redirect({ to: "/new", search: { draft: undefined } })
    }

    // Check auth before mounting: avoids flash of landing page for logged-in users
    try {
      const res = await fetch("/api/auth/me", { credentials: "same-origin" })
      const data = await res.json()
      if (data.user) {
        throw redirect({ to: "/new", search: { draft: undefined } })
      }
    } catch (e) {
      // If it's a redirect, re-throw it
      if (e instanceof Response || (e && typeof e === "object" && "to" in e)) throw e
      // Otherwise swallow fetch errors — let the landing page render
    }
  },
  component: Home,
})

const TESTIMONIALS = [
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Tanmay%20Aaglave",
    authorName: "Tanmay Aaglave",
    authorTagline: "My Friend",
    quote: "No more formatting hell. Doing college assignments actually feels clean now.",
  },
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Dhruv%20Jain",
    authorName: "Dhruv Jain",
    authorTagline: "My Roommate",
    quote: "Fuck MS Word. Underleaf is just so much better and more intuitive.",
  },
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Piyush%20Aggarwal",
    authorName: "Piyush Aggarwal",
    authorTagline: "My Friend",
    quote: "How the hell is this so smooth? The PDF compiles literally instantly.",
  },
]

const comparisonData = {
  column1Header: {
    title: "Underleaf",
  },
  column2Header: {
    title: "Overleaf",
  },
  features: [
    {
      name: "Speed",
      column1: "Instant preview — compiles in your browser as you work",
      column2: "Takes 5–30 seconds on their servers",
    },
    {
      name: "Getting Started",
      column1: "Just drag and drop blocks. No setup needed",
      column2: "You have to learn LaTeX before you can write anything",
    },
    {
      name: "Pricing",
      column1: "Free tier included, Premium at ₹99/mo",
      column2: "Limited free plan, Pro at $15/mo",
    },
    {
      name: "Design & Layout",
      column1: "Drag blocks to arrange. Add covers, code, images, charts",
      column2: "You write code to control the layout",
    },
    {
      name: "Built-in AI",
      column1: "AI agent included that writes, edits, and rearranges for you",
      column2: "No AI features available",
    },
    {
      name: "Templates",
      column1: "Custom covers and block-based layouts you can mix and match",
      column2: "Huge library of academic LaTeX templates",
    },
    {
      name: "Export",
      column1: "Clean, beautiful PDFs with great typography",
      column2: "PDF only",
    },
    {
      name: "Working Offline",
      column1: "Saves to your browser. Works without internet",
      column2: "Requires internet to use",
    },
    {
      name: "Collaboration",
      column1: "Coming soon — local-first with cloud sync on the way",
      column2: "Real-time editing with others",
    },
    {
      name: "Best For",
      column1: "Students who want great-looking PDFs fast and without the headache",
      column2: "Researchers who already know LaTeX",
    },
  ],
}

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
    <svg viewBox="0 0 96 96" fill="none" className="w-48 h-48 sm:w-32 sm:h-32 text-foreground/80">
      <rect x="8" y="6" width="72" height="68" rx="6" stroke="currentColor" strokeWidth="1.5" className="text-border" fill="url(#d1)" />
      <rect x="4" y="2" width="72" height="68" rx="6" stroke="currentColor" strokeWidth="1.5" className="text-border" fill="url(#d2)" />
      <rect y="0" width="72" height="68" rx="6" stroke="currentColor" strokeWidth="1.5" className="text-border fill-foreground/8" />
      <rect x="14" y="14" width="44" height="5" rx="2" className="fill-foreground/60" />
      <rect x="14" y="25" width="32" height="3" rx="1.5" className="fill-foreground/35" />
      <rect x="14" y="33" width="44" height="3" rx="1.5" className="fill-foreground/35" />
      <rect x="14" y="41" width="22" height="18" rx="3" className="fill-foreground/12 stroke-foreground/20" stroke="currentColor" strokeWidth="0.5" />
      <rect x="14" y="63" width="28" height="3" rx="1.5" className="fill-foreground/35" />
      <circle cx="74" cy="10" r="4" className="fill-primary/20 stroke-primary/40" strokeWidth="1.5" />
      <path d="M72 10h4M74 8v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-primary/60" />
      <defs>
        <linearGradient id="d2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.08" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.15" /></linearGradient>
        <linearGradient id="d1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.15" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.25" /></linearGradient>
      </defs>
    </svg>
  )
}

function SvgArrange() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-48 h-48 sm:w-32 sm:h-32 text-foreground/80">
      <rect x="8" y="6" width="44" height="6" rx="3" className="fill-foreground/55" />
      <rect x="8" y="18" width="30" height="4" rx="2" className="fill-foreground/35" />
      <rect x="8" y="28" width="44" height="20" rx="4" className="fill-foreground/15 stroke-foreground/20" stroke="currentColor" strokeWidth="0.5" />
      <rect x="8" y="54" width="20" height="4" rx="2" className="fill-foreground/35" />
      <path d="M64 18l6-6 6 6M70 18V46" stroke="currentColor" strokeWidth="1.5" className="text-foreground/40" strokeLinecap="round" />
      <circle cx="70" cy="48" r="3" className="fill-foreground/40" />
      <path d="M46 76l-6 6-6-6M40 76V52" stroke="currentColor" strokeWidth="1.5" className="text-foreground/40" strokeLinecap="round" />
      <circle cx="40" cy="50" r="3" className="fill-foreground/40" />

    </svg>
  )
}

function AppleLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 384 512" fill="currentColor" className={cn("size-4 shrink-0", className)}>
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 52.3-12 69.5-34.3z" />
    </svg>
  )
}

function SvgPdf() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-48 h-48 sm:w-32 sm:h-32 text-foreground/80">
      <rect x="8" y="4" width="64" height="54" rx="6" stroke="currentColor" strokeWidth="1.5" className="text-border" fill="url(#pdf)" />
      <rect x="18" y="16" width="20" height="4" rx="2" className="fill-foreground/55" />
      <rect x="18" y="25" width="40" height="3" rx="1.5" className="fill-foreground/30" />
      <rect x="18" y="33" width="30" height="3" rx="1.5" className="fill-foreground/30" />
      <rect x="18" y="41" width="14" height="3" rx="1.5" className="fill-foreground/30" />

      <rect x="66" y="4" width="20" height="12" rx="3" className="fill-primary/15 stroke-primary/40" strokeWidth="1.5" />
      <text x="70" y="13" fontSize="7" fontWeight="700" fill="currentColor" className="text-primary/60" fontFamily="system-ui">PDF</text>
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
    <svg viewBox="0 0 200 260" fill="none" className="w-full h-auto" preserveAspectRatio="xMidYMid meet">
      <defs>
        <filter id="pageShadow">
          <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="currentColor" floodOpacity="0.15" />
        </filter>
        <filter id="outerShadow">
          <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="currentColor" floodOpacity="0.2" />
        </filter>
        <linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.08" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.18" /></linearGradient>
        <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.04" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.01" /></linearGradient>
      </defs>
      <rect x="4" y="0" width="192" height="258" rx="6" className="text-border" stroke="currentColor" strokeWidth="1" fill="url(#pg)" filter="url(#outerShadow)" />
      <rect x="14" y="10" width="172" height="238" rx="4" className="text-card" fill="currentColor" filter="url(#pageShadow)" />
      <rect x="14" y="10" width="172" height="238" rx="4" fill="url(#paper)" />
      {items.map((id) => {
        const y = cy
        const h = heights[id] || 28
        cy += h + 8
        return (
          <g key={id} style={{ transform: `translateY(${y}px)`, transition: 'transform 0.15s ease' }}>
            {id === "cover" && (
              <>
                <rect x="22" y={0} width="80" height="5" rx="2" className="fill-foreground/20" />
                <rect x="22" y={11} width="50" height="3" rx="1.5" className="fill-foreground/10" />
                <rect x="22" y={19} width="120" height="3" rx="1.5" className="fill-foreground/8" />
                <rect x="22" y={27} width="90" height="3" rx="1.5" className="fill-foreground/6" />
                <rect x="22" y={35} width="60" height="2" rx="1" className="fill-foreground/5" />
              </>
            )}
            {id === "section" && (
              <>
                <rect x="22" y={0} width="4" height="18" rx="1" className="fill-primary/20" />
                <rect x="30" y={1} width="100" height="4" rx="2" className="fill-foreground/18" />
                <rect x="30" y={9} width="140" height="2" rx="1" className="fill-foreground/8" />
                <rect x="30" y={14} width="120" height="2" rx="1" className="fill-foreground/6" />
              </>
            )}
            {id === "screenshot" && (
              <>
                <rect x="22" y={0} width="140" height="16" rx="2" className="fill-foreground/8 stroke-foreground/10" stroke="currentColor" strokeWidth="0.5" />
                <circle cx="30" cy="8" r="2" className="fill-foreground/15" />
              </>
            )}
            {id === "code" && (
              <>
                <rect x="22" y={0} width="140" height="3" rx="1.5" className="fill-foreground/18" />
                <rect x="22" y={7} width="130" height="2" rx="1" className="fill-foreground/10" />
                <rect x="22" y={12} width="120" height="2" rx="1" className="fill-foreground/8" />
                <rect x="22" y={17} width="135" height="2" rx="1" className="fill-foreground/6" />
                <rect x="22" y={22} width="100" height="2" rx="1" className="fill-foreground/5" />
                <rect x="28" y={0} width="3" height="26" rx="1" className="fill-foreground/8" />
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function SubscribeButton({ user }: { user: ReturnType<typeof useAuth>["user"] }) {
  const navigate = useNavigate()

  if (user?.plan === "premium") {
    return (
      <Link to="/new" search={{ draft: undefined }} className="w-full">
        <Button variant="default" className="w-full text-xs">Go to Editor</Button>
      </Link>
    )
  }

  return (
    <Button variant="default" className="w-full text-xs" onClick={() => {
      const params = new URLSearchParams()
      if (user) params.set("upgrade", "1")
      navigate({ to: "/new", search: { draft: undefined, upgrade: user ? "1" : undefined } })
    }}>
      {user ? "Subscribe" : "Sign in to Subscribe"}
    </Button>
  )
}

function Home() {
  const { user } = useAuth()
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [items, setItems] = useState(defaultItems.map((i) => i.id))
  const [dragPreviewIds, setDragPreviewIds] = useState<string[] | null>(null)
  const [agentInView, setAgentInView] = useState(false)
  const [agentLoading, setAgentLoading] = useState(false)
  const agentRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setAgentInView(true)
          observer.disconnect()
        }
      },
      { threshold: 0 }
    )
    observer.observe(node)
  }, [])

  useEffect(() => {
    if (agentInView && !agentLoading) {
      const timer = setTimeout(() => setAgentLoading(true), 300)
      return () => clearTimeout(timer)
    }
  }, [agentInView, agentLoading])
  // Auth redirect is now handled by beforeLoad — no useEffect needed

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
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium tracking-tight">Underleaf</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setDownloadOpen(true)}
            className="hidden sm:inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors cursor-pointer"
          >
            Download
          </button>
          <span className="hidden sm:inline text-foreground/20">|</span>
          <Link
            to="/new"
            search={{ draft: undefined }}
            className="inline-flex items-center gap-1.5 text-sm text-foreground/50 hover:text-foreground transition-colors"
          >
            New document
            <ArrowUpRight className="size-3.5" />
          </Link>
          <span className="text-foreground/20">|</span>
          {user ? (
            <Link
              to="/new"
              search={{ draft: undefined }}
              className="inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors"
            >
              <Avatar size="sm">
                {user.avatar_url ? (
                  <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                ) : (
                  <AvatarFallback><User className="size-3" /></AvatarFallback>
                )}
              </Avatar>
            </Link>
          ) : (
            <button
              onClick={() => window.location.href = "/api/auth/google"}
              className="inline-flex items-center gap-1.5 text-sm text-foreground/50 hover:text-foreground transition-colors"
            >
              <LogIn className="size-3.5" />
              Sign in
            </button>
          )}
        </div>
      </nav>

      <main className="relative z-10 flex flex-col items-center w-full max-w-5xl px-6 pb-20 mx-auto">
        <ContainerScroll
          titleComponent={
            <div className="flex flex-col items-center max-w-2xl mx-auto text-center space-y-6">
              <img src="/underleaf-icon.png" alt="Underleaf" className="h-12 sm:h-14" />
              <h1 className="font-pixel text-3xl leading-snug tracking-normal sm:text-5xl sm:leading-snug text-foreground">
                Turn your work into
                <br />
                beautiful PDFs
              </h1>

              <div className="text-xs sm:text-sm text-foreground/60 leading-relaxed">
                <TextFlip
                  as={motion.span}
                  className="text-foreground/60"
                  interval={2.5}
                  transition={{ duration: 0.25, ease: "easeInOut" }}
                >
                  <span>Drag in screenshots, code, and notes.</span>
                  <span>Arrange blocks on a visual canvas.</span>
                  <span>Export a polished PDF instantly.</span>
                  <span>Or let the AI Agent handle it.</span>
                </TextFlip>
              </div>

              <div className="pt-2">
                <Link to="/new" search={{ draft: undefined }}>
                  <Button size="lg" className="h-10 px-5 text-sm rounded-xl">
                    Create your first document
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </Link>
              </div>
            </div>
          }
        >
          <img
            src="/screenshot.jpeg"
            alt="Underleaf Editor Preview"
            className="mx-auto rounded-lg sm:rounded-xl object-contain w-full h-auto object-top"
            draggable={false}
          />
        </ContainerScroll>

        <div className="w-full max-w-xl mx-auto mt-16 md:mt-48 space-y-4">
          <p className="text-center text-xs sm:text-sm tracking-widest text-foreground/60 uppercase font-pixel font-medium">
            used by people who also use
          </p>
          <LogosCarousel className="w-full h-10 sm:h-12 text-foreground" columnCount={4}>
            {SPONSORS.map((sponsor, index) => (
              <sponsor.logo key={index} className="h-auto w-full scale-90 sm:scale-105" />
            ))}
          </LogosCarousel>
        </div>

        <div className="relative w-full max-w-2xl mx-auto mt-16 md:mt-48 mb-6 md:mb-16">
          <div className="absolute -inset-6 bg-gradient-to-b from-primary/5 via-transparent to-transparent rounded-3xl blur-2xl pointer-events-none" />
          <div className="grid grid-cols-[1fr_auto] gap-4 items-stretch relative">
            <div className="rounded-2xl border bg-card text-card-foreground shadow-md p-4 relative overflow-hidden">
              <div className="absolute inset-0 bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:16px_16px] opacity-[0.03] dark:opacity-[0.05] pointer-events-none" />
              <div className="flex items-center gap-2 pb-3 mb-3 border-b relative">
                <span className="text-[0.6rem] tracking-widest text-foreground/50 uppercase font-medium">Canvas</span>
                
              </div>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
                <SortableContext items={items} strategy={verticalListSortingStrategy}>
                  <div className="space-y-2 relative">
                    {items.map((id) => {
                      const item = defaultItems.find((i) => i.id === id)!
                      return <DraggableBlock key={id} id={id} label={item.label} />
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            </div>
            <div className="rounded-2xl border bg-card text-card-foreground shadow-md p-4 max-w-44 md:w-44 flex flex-col">
              <div className="flex items-center gap-2 pb-3 mb-3 border-b">
                <span className="text-[0.6rem] tracking-widest text-foreground/50 uppercase font-medium">Preview</span>
              </div>
              <div className="flex-1 flex items-center">
                <PdfPreview items={dragPreviewIds ?? items} />
              </div>
            </div>
          </div>
        </div>

        <div className="w-full max-w-lg mx-auto mt-16 md:mt-48">
          <div className="relative mb-10">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">How it works</span>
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

        {/* Blocks Showcase Section */}
        <div className="w-full max-w-4xl mx-auto mt-16 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Rich Elements
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, ease: "easeOut" }}
              className="rounded-2xl border bg-card/30 backdrop-blur-xs p-4 sm:p-6 flex flex-col justify-between group cursor-default transition-all duration-300 hover:border-foreground/20 hover:shadow-md"
            >
              <div className="mb-4 sm:mb-6">
                <span className="font-pixel text-[0.65rem] sm:text-xs tracking-wider text-primary uppercase">01 / Formatting</span>
                <h4 className="text-sm sm:text-base font-semibold text-foreground mt-1">Quotes & Callouts</h4>
                <p className="text-[11px] sm:text-xs text-muted-foreground mt-2 leading-relaxed">
                  Emphasize key quotes, warnings, definitions, or notes. Underleaf formats borders, backgrounds, and margins cleanly.
                </p>
              </div>
              <div className="relative rounded-xl border bg-muted/20 p-1 sm:p-2 overflow-hidden flex items-center justify-start sm:justify-center w-fit sm:w-full self-start sm:self-auto">
                <img
                  src="/quote-callout-definition.png"
                  alt="Quotes and Callouts screenshot"
                  className="max-w-[260px] sm:max-w-full w-full h-auto rounded-lg border object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
              className="rounded-2xl border bg-card/30 backdrop-blur-xs p-4 sm:p-6 flex flex-col justify-between group cursor-default transition-all duration-300 hover:border-foreground/20 hover:shadow-md"
            >
              <div className="mb-4 sm:mb-6">
                <span className="font-pixel text-[0.65rem] sm:text-xs tracking-wider text-primary uppercase">02 / Science</span>
                <h4 className="text-sm sm:text-base font-semibold text-foreground mt-1">Tables & Math</h4>
                <p className="text-[11px] sm:text-xs text-muted-foreground mt-2 leading-relaxed">
                  Compose complex mathematical expressions and tables instantly without wrestling with difficult LaTeX syntax.
                </p>
              </div>
              <div className="relative rounded-xl border bg-muted/20 p-1 sm:p-2 overflow-hidden flex items-center justify-start sm:justify-center w-fit sm:w-full self-start sm:self-auto">
                <img
                  src="/table-math.png"
                  alt="Tables and Math equations screenshot"
                  className="max-w-[260px] sm:max-w-full w-full h-auto rounded-lg border object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, ease: "easeOut" }}
              className="rounded-2xl border bg-card/30 backdrop-blur-xs p-4 sm:p-6 flex flex-col justify-between group cursor-default transition-all duration-300 hover:border-foreground/20 hover:shadow-md"
            >
              <div className="mb-4 sm:mb-6">
                <span className="font-pixel text-[0.65rem] sm:text-xs tracking-wider text-primary uppercase">03 / Code</span>
                <h4 className="text-sm sm:text-base font-semibold text-foreground mt-1">Syntax Highlighting</h4>
                <p className="text-[11px] sm:text-xs text-muted-foreground mt-2 leading-relaxed">
                  Add clean code snippets with custom syntax coloring, captions, line numbers, and borders for over 50 programming languages.
                </p>
              </div>
              <div className="relative rounded-xl border bg-muted/20 p-1 sm:p-2 overflow-hidden flex items-center justify-start sm:justify-center w-fit sm:w-full self-start sm:self-auto">
                <img
                  src="/code-block.png"
                  alt="Code syntax highlighting screenshot"
                  className="max-w-[260px] sm:max-w-full w-full h-auto rounded-lg border object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
              className="rounded-2xl border bg-card/30 backdrop-blur-xs p-4 sm:p-6 flex flex-col justify-between group cursor-default transition-all duration-300 hover:border-foreground/20 hover:shadow-md"
            >
              <div className="mb-4 sm:mb-6">
                <span className="font-pixel text-[0.65rem] sm:text-xs tracking-wider text-primary uppercase">04 / Visuals</span>
                <h4 className="text-sm sm:text-base font-semibold text-foreground mt-1">Charts & Graphs</h4>
                <p className="text-[11px] sm:text-xs text-muted-foreground mt-2 leading-relaxed">
                  Create clean visual representations of raw data directly on your canvas. Supported styles include bar, line, and pie charts.
                </p>
              </div>
              <div className="relative rounded-xl border bg-muted/20 p-1 sm:p-2 overflow-hidden flex items-center justify-start sm:justify-center w-fit sm:w-full self-start sm:self-auto">
                <img
                  src="/bar-chart.png"
                  alt="Bar chart screenshot"
                  className="max-w-[260px] sm:max-w-full w-full h-auto rounded-lg border object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
              </div>
            </motion.div>
          </div>
        </div>

        <div className="w-full max-w-lg mx-auto mt-16 md:mt-48">
          <div className="relative mb-10">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">AI Agent</span>
            </div>
          </div>

          <div ref={agentRef} className="flex flex-col items-center text-center max-w-sm mx-auto">
            <p className="text-sm text-foreground/60 mb-6 leading-relaxed">
              Describe what you want. The AI Agent adds blocks, rewrites content, and adjusts layout — no prompts to craft.
            </p>
            <div className="relative h-36 w-full pt-8 overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-background to-transparent z-10 pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-b from-transparent to-background z-10 pointer-events-none" />
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: agentInView ? 1 : 0 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
              >
                <MultiStepLoader
                loadingStates={[
                  { text: "Reading your document..." },
                  { text: "Adding blocks to canvas..." },
                  { text: "Arranging content..." },
                  { text: "Polishing typography..." },
                  { text: "Ready!" },
                ]}
                loading={agentLoading}
                duration={1800}
              />
            </motion.div>
          </div>
        </div>
      </div>

        {/* Download Section */}
        <div id="download" className="relative w-full max-w-6xl mx-auto mt-12 md:mt-32">
          <div className="relative mb-6 max-w-lg mx-auto">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Desktop App
              </span>
            </div>
          </div>

          <div className="w-full flex flex-col items-center justify-center">
            <MacbookScroll
              src="/macos-screenshot.png"
              showGradient={false}
              title={
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-2">
                    <Badge variant="outline" className="text-xs border-primary/40 text-primary font-pixel uppercase tracking-wider">
                      Coming Soon
                    </Badge>
                  </div>
                  <h3 className="font-pixel text-2xl sm:text-4xl text-foreground">
                    Underleaf for macOS
                  </h3>
                  <p className="text-sm md:text-base text-foreground/60 max-w-lg mx-auto leading-relaxed">
                    A native macOS app built for Apple Silicon featuring an embedded terminal, native menu bar integration, and better performance.
                  </p>
                </div>
              }
            />
          </div>
        </div>

        <div className="relative w-full max-w-5xl mx-auto mt-16 md:mt-48">
          <div className="absolute -inset-12 bg-gradient-to-b from-primary/[0.03] via-transparent to-transparent rounded-3xl blur-3xl pointer-events-none" />
          <div className="relative mb-10 max-w-lg mx-auto">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">Pricing</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, ease: "easeOut" }}
            >
              <Card size="sm" className="relative h-full flex flex-col">
                <CardHeader>
                  <CardTitle className="font-pixel text-xs tracking-wider uppercase text-muted-foreground/80">
                    Anonymous
                  </CardTitle>
                  <CardDescription className="mt-1">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">0 INR</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Up to 50 blocks per document",
                    "5 saved drafts",
                    "AI Agent (limited)",
                    "10 saved agent chats",
                    "No login required",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 size-3.5 text-muted-foreground/50 shrink-0" />
                      <span className="text-xs text-muted-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter>
                  <Link to="/new" search={{ draft: undefined }} className="w-full">
                    <Button variant="outline" className="w-full text-xs">
                      Try it out
                    </Button>
                  </Link>
                </CardFooter>
              </Card>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: 0.1, ease: "easeOut" }}
            >
              <Card size="sm" className="relative h-full flex flex-col ring-primary/20">
                <CardHeader>
                  <CardTitle className="font-pixel text-xs tracking-wider uppercase text-muted-foreground/80">
                    Free
                  </CardTitle>
                  <CardDescription className="mt-1">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">0 INR</span>
                    <span className="text-xs text-muted-foreground ml-1 font-medium">with account</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Everything in Anonymous",
                    "10 saved drafts",
                    "Higher AI Agent limits",
                    "10 saved agent chats",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 size-3.5 text-primary/70 shrink-0" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter>
                  <Button variant="outline" className="w-full text-xs">
                    Sign up free
                  </Button>
                </CardFooter>
              </Card>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: 0.15, ease: "easeOut" }}
            >
              <Card size="sm" className="ring-primary/30 relative h-full flex flex-col overflow-hidden">
                <div className="absolute inset-0 bg-[radial-gradient(var(--primary)_1px,transparent_1px)] [background-size:20px_20px] opacity-[0.12] dark:opacity-[0.15] pointer-events-none" />
                <CardHeader>
                  <CardTitle className="font-pixel text-xs tracking-wider uppercase text-primary">
                    Premium
                  </CardTitle>
                  <CardDescription className="mt-1 flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="font-pixel text-3xl tracking-tight text-foreground">99 INR</span>
                      <span className="text-xs text-muted-foreground font-medium">/month</span>
                    </div>

                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Everything in Free",
                    "Unlimited blocks",
                    "Higher AI Agent limits & better model",
                    "Unlimited agent chat history",
                    "Priority support",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 size-3.5 text-primary shrink-0" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                  <CardFooter>
                    <SubscribeButton user={user} />
                  </CardFooter>
              </Card>
            </motion.div>
          </div>
        </div>

        <div className="w-full max-w-5xl mx-auto mt-16 md:mt-48">
          <div className="relative mb-10 max-w-lg mx-auto">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">Testimonials</span>
            </div>
          </div>

          <div className="w-full bg-background [&_.rfm-initial-child-container]:items-stretch! [&_.rfm-marquee]:items-stretch!">
            <Marquee className="border-y border-border/40">
              <MarqueeFade side="left" />
              <MarqueeFade side="right" />

              <MarqueeContent>
                {TESTIMONIALS.map((item) => (
                  <MarqueeItem
                    key={item.authorName}
                    className="mx-0 h-full w-xs border-r border-border/40"
                  >
                    <div className="flex h-full flex-col">
                      <Testimonial>
                        <TestimonialQuote className="font-sans">
                          <p className="text-sm leading-relaxed">{item.quote}</p>
                        </TestimonialQuote>

                        <TestimonialAuthor>
                          <TestimonialAvatar>
                            <TestimonialAvatarImg src={item.authorAvatar} />
                            <TestimonialAvatarRing />
                          </TestimonialAvatar>

                          <TestimonialAuthorName>
                            {item.authorName}
                          </TestimonialAuthorName>

                          <TestimonialAuthorTagline>
                            {item.authorTagline}
                          </TestimonialAuthorTagline>
                        </TestimonialAuthor>
                      </Testimonial>
                    </div>
                  </MarqueeItem>
                ))}
              </MarqueeContent>
            </Marquee>
          </div>
        </div>

        <div className="w-full max-w-5xl mx-auto mt-16 md:mt-48">
          <div className="relative mb-10">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">Comparison</span>
            </div>
          </div>
          <CompareUILib data={comparisonData} />
        </div>

        <div className="w-full max-w-lg mx-auto mt-16 md:mt-48">
          <div className="relative mb-10">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">FAQ</span>
            </div>
          </div>

          <Accordion className="w-full">
            <AccordionItem value="what-is">
              <AccordionTrigger>What is Underleaf?</AccordionTrigger>
              <AccordionContent>
                Underleaf is an in-browser document editor that turns assignments into polished PDFs.
                You compose documents using blocks — cover pages, sections, code blocks, images,
                math, charts, and more — arrange them on a visual canvas, and compile to PDF
                directly in your browser using Typst.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="how-pdf">
              <AccordionTrigger>How does PDF compilation work?</AccordionTrigger>
              <AccordionContent>
                PDF compilation happens entirely in your browser via a WebAssembly build of Typst.
                No files are sent to a server — everything stays on your machine. The compiler is
                warmed up on page load so compilation is fast when you need it.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="storage">
              <AccordionTrigger>Where is my data stored?</AccordionTrigger>
              <AccordionContent>
                Your drafts are saved locally in your browser's IndexedDB. Nothing is uploaded
                to a server unless you explicitly share it. Version snapshots are created
                automatically every 30 seconds so you never lose work.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="offline">
              <AccordionTrigger>Can I use Underleaf offline?</AccordionTrigger>
              <AccordionContent>
                Underleaf requires an internet connection to load the app and compile PDFs.
                The Typst compiler and font assets are fetched from a CDN each session.
                Your drafts are saved locally in your browser between visits.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="export">
              <AccordionTrigger>What can I export?</AccordionTrigger>
              <AccordionContent>
                Underleaf compiles your document into a PDF. You can preview it directly in the
                browser before downloading. The generated PDFs are professional-grade, with
                support for custom templates, cover pages, tables of contents, and more.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="cost">
              <AccordionTrigger>Is Underleaf free?</AccordionTrigger>
              <AccordionContent>
                Underleaf has a free plan that includes up to 50 blocks per document and 10 saved drafts.
                A Premium plan with unlimited blocks, all templates, and AI Agent access is now available.
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>

        {/* Call to Action Section */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="w-full max-w-4xl mx-auto mt-24 md:mt-48 relative rounded-3xl border border-border/50 bg-card/40 backdrop-blur-sm p-8 md:p-12 overflow-hidden text-center"
        >
          <div className="absolute -inset-12 bg-gradient-to-b from-primary/[0.04] via-transparent to-transparent rounded-3xl blur-3xl pointer-events-none" />
          <div className="absolute inset-0 bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:24px_24px] opacity-[0.25] dark:opacity-[0.15] pointer-events-none" />
          
          <div className="relative z-10 flex flex-col items-center space-y-6 max-w-xl mx-auto">
            <Badge variant="outline" className="text-[0.65rem] border-primary/30 text-primary font-pixel uppercase tracking-widest px-3 py-1">
              Start Writing
            </Badge>
            
            <h2 className="font-pixel text-2xl sm:text-4xl leading-tight text-foreground tracking-normal">
              Ready to compile
              <br />
              your next assignment?
            </h2>
            
            <p className="text-sm text-foreground/60 leading-relaxed max-w-md">
              No LaTeX setup. No formatting hell. Just drag blocks, write content, and get a gorgeous PDF in seconds.
            </p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 w-full sm:w-auto pt-4">
              <Link to="/new" search={{ draft: undefined }} className="w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto h-10 px-5 text-sm rounded-xl">
                  Create document
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </Link>
              
              <button
                onClick={() => setDownloadOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 text-xs text-foreground/50 hover:text-foreground transition-colors py-2 px-4 cursor-pointer font-pixel uppercase tracking-wider"
              >
                Desktop App
                <ArrowUpRight className="size-3.5" />
              </button>
            </div>
          </div>
        </motion.div>

      </main>

      <footer className="relative z-10 w-full max-w-5xl px-6 py-12 mx-auto">
        <div className="relative w-full text-foreground mb-8">
          <div className="w-full h-32 md:h-48 flex items-end select-none">
            <FluidGradientText text="Underleaf" />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-foreground/50 font-pixel">
          <span>Underleaf</span>
          <span>Built with Typst</span>
        </div>
      </footer>

      <Dialog open={downloadOpen} onOpenChange={setDownloadOpen}>
        <DialogContent className="sm:max-w-md p-6">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <Badge variant="outline" className="text-[0.65rem] border-primary/40 text-primary font-pixel uppercase tracking-wider">
                Coming Soon
              </Badge>
            </div>
            <DialogTitle className="font-pixel text-base flex items-center gap-2 mt-1">
              <AppleLogo className="size-4 text-primary" />
              Underleaf for macOS
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              A native macOS app featuring an embedded terminal, native menu bar, and better performance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="p-4 rounded-xl border bg-muted/40">
              <div className="grid grid-cols-2 gap-2 text-[0.7rem] text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Terminal className="size-3 text-primary shrink-0" />
                  Embedded Terminal
                </div>
                <div className="flex items-center gap-1.5">
                  <Check className="size-3 text-primary shrink-0" />
                  Native Menu Bar
                </div>
                <div className="flex items-center gap-1.5">
                  <Zap className="size-3 text-primary shrink-0" />
                  Better Performance
                </div>
                <div className="flex items-center gap-1.5">
                  <AppleLogo className="size-3 text-primary shrink-0" />
                  Apple Silicon Native
                </div>
              </div>
            </div>

            <Button disabled className="w-full gap-2 text-xs opacity-90 cursor-not-allowed" size="sm">
              <AppleLogo className="size-3.5" />
              Coming Soon to macOS
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
