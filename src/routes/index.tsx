import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router"
import { isTauri } from "@/lib/is-tauri"
import { getInitialAuthCheck, claimSession } from "@/lib/auth"
import { useState, useEffect } from "react"
import {
  ArrowRightIcon,
  CheckIcon,
  DotsSixVerticalIcon,
  UserPlusIcon,
  LightningIcon,
  SparkleIcon,
  CpuIcon,
  DatabaseIcon,
  FileTextIcon,
  StackSimpleIcon,
  CodeSimpleIcon,
  CalculatorIcon,
  ChartBarHorizontalIcon,
  BookOpenIcon,
  TableIcon,
  FileCodeIcon,
  PlusIcon,
  CheckSquareIcon,
  LayoutIcon,
  PlayIcon,
  ListIcon,
  ImageIcon,
  BriefcaseIcon,
  GraduationCapIcon,
  GitForkIcon,
  UserIcon,
  RocketIcon,
  TwitterLogo,
  GithubLogo,
  InstagramLogo,
  MegaphoneSimpleIcon,
  WarningCircleIcon,
  QuotesIcon,
  BookBookmarkIcon,
  ListNumbersIcon,
  NotePencilIcon,
  ArrowSquareOutIcon,
  BooksIcon,
  LightbulbIcon,
  MinusIcon,
  ShapesIcon,
  UploadSimpleIcon,
  UsersThreeIcon,
  ChatCircleTextIcon,
  EyeIcon,
  CropIcon,
  StorefrontIcon,
  ClockClockwiseIcon,
  CommandIcon,
  GlobeIcon,
  FileDocIcon,
  RulerIcon,
  ShareNetworkIcon,
  ScanIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { motion } from "motion/react"

import { useAuth } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Marker, MarkerIcon, MarkerContent } from "@/components/ui/marker"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { PixelHero } from "@/components/ui/pixel-perfect-hero"
import { MacbookScroll } from "@/components/ui/macbook-scroll"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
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
import { cn } from "@/lib/utils"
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
import { TextFlip } from "@/components/text-flip"
import { SignInDialog } from "@/components/sign-in-dialog"
import { CTASection } from "@/components/ui/cta-section"

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    if (isTauri()) {
      throw redirect({ to: "/new", search: { draft: undefined } })
    }

    const params = new URLSearchParams(window.location.search)
    const sessionToken = params.get("session")

    if (sessionToken) {
      await claimSession(sessionToken)
      sessionStorage.setItem("underleaf_just_signed_in", "true")
      const url = new URL(window.location.href)
      url.searchParams.delete("session")
      url.searchParams.delete("is_new")
      window.history.replaceState({}, "", url.toString())
    }

    const user = await (sessionToken
      ? fetch("/api/auth/me", { credentials: "same-origin" })
          .then(async (r) => {
            if (!r.ok) return { user: null, waitlist: null }
            return r.json() as Promise<{ user: unknown; waitlist: unknown }>
          })
          .then((d) => d.user)
      : getInitialAuthCheck())

    if (user) {
      const me = await fetch("/api/auth/me", { credentials: "same-origin" })
        .then(async (r) => {
          if (!r.ok) return { user: null, waitlist: null }
          return r.json() as Promise<{ user: unknown; waitlist: { access_granted: boolean } }>
        })
      if (me.waitlist?.access_granted !== false) {
        throw redirect({ to: "/home" })
      }
      throw redirect({ to: "/waitlist" })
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
      name: "Compilation",
      column1: "Instant in-browser via Typst",
      column2: "Remote server queues via LaTeX",
    },
    {
      name: "Editor",
      column1: "Visual block canvas, drag & drop",
      column2: "File-based LaTeX editor",
    },
    {
      name: "Pricing",
      column1: "Free tier, Premium at ₹99/mo, Ultra (coming soon)",
      column2: "Limited free, Pro at $15/mo",
    },
    {
      name: "AI Agent",
      column1: "Autonomous block & layout assistant",
      column2: "Basic text completion",
    },

    {
      name: "Privacy",
      column1: "Local storage with auto versioning",
      column2: "Cloud-only storage",
    },
    {
      name: "Templates",
      column1: "Curated academic + custom themes",
      column2: "Large LaTeX template library",
    },
  ],
}

const BLOCK_TYPES_SHOWCASE = [
  {
    id: "cover",
    icon: BookOpenIcon,
    title: "Cover Pages",
    description: "Academic title pages with college name, subject, registration number, and design variants.",
  },
  {
    id: "section",
    icon: FileTextIcon,
    title: "Rich Text & Sections",
    description: "Markdown editor with callout banners, block quotes, and structured headings.",
  },
  {
    id: "code",
    icon: CodeSimpleIcon,
    title: "Syntax Highlighting",
    description: "Multi-language code snippets with line numbers and syntax color themes.",
  },
  {
    id: "math",
    icon: CalculatorIcon,
    title: "Math & Equations",
    description: "Inline and block equations rendered with publication-grade precision.",
  },
  {
    id: "chart",
    icon: ChartBarHorizontalIcon,
    title: "Charts & Visuals",
    description: "Native Bar, Line, Pie, and Doughnut charts built into your canvas.",
  },
  {
    id: "table",
    icon: TableIcon,
    title: "Data Tables",
    description: "Structured data tables with custom headers, cell alignment, and captions.",
  },
  {
    id: "contact",
    icon: UserIcon,
    title: "Contact Header",
    description: "Professional header block with name, title, and linked profiles for your resume.",
  },
  {
    id: "experience",
    icon: BriefcaseIcon,
    title: "Work Experience",
    description: "Timeline entries with bullet points, descriptions, and technology tags.",
  },
  {
    id: "education",
    icon: GraduationCapIcon,
    title: "Education",
    description: "Degree entries with institution, GPA, honors, and relevant coursework.",
  },
  {
    id: "project",
    icon: GitForkIcon,
    title: "Projects",
    description: "Portfolio project cards with descriptions, tech stacks, and links.",
  },
  {
    id: "structure",
    icon: StackSimpleIcon,
    title: "TOC & Appendix",
    description: "Auto-generated Table of Contents and formatted Appendix sections.",
  },
  {
    id: "image",
    icon: ImageIcon,
    title: "Image Attachments",
    description: "Drag-and-drop image uploads with custom sizing, AI captions, and figure styling.",
  },
  {
    id: "sell-copy",
    icon: MegaphoneSimpleIcon,
    title: "Sell Copy",
    description: "Persuasive sales and marketing copy blocks with headline, body, and CTA sections.",
  },
  {
    id: "callout",
    icon: WarningCircleIcon,
    title: "Callouts",
    description: "Info, warning, tip, danger, and note banners — highlight what matters.",
  },
  {
    id: "blockquote",
    icon: QuotesIcon,
    title: "Blockquotes",
    description: "Pull quotes with citations and custom accent colors.",
  },
  {
    id: "definition",
    icon: BookBookmarkIcon,
    title: "Definition Lists",
    description: "Term/definition pairs for glossaries — inline or card format.",
  },
  {
    id: "lists",
    icon: ListNumbersIcon,
    title: "Lists",
    description: "Full bullet and numbered lists with custom start numbers.",
  },
  {
    id: "footnotes",
    icon: NotePencilIcon,
    title: "Footnotes",
    description: "Add numbered footnotes anywhere in your document.",
  },
  {
    id: "cross-refs",
    icon: ArrowSquareOutIcon,
    title: "Cross-References",
    description: "Link to figures, tables, or sections — auto-numbered.",
  },
  {
    id: "bibliography",
    icon: BooksIcon,
    title: "Bibliography",
    description: "Full citations with author, title, DOI, URL — auto-formatted.",
  },
  {
    id: "problem",
    icon: LightbulbIcon,
    title: "Problem/Solution",
    description: "Numbered problems with separate solutions — perfect for assignments.",
  },
  {
    id: "dividers",
    icon: MinusIcon,
    title: "Dividers & Page Breaks",
    description: "Control document flow with spacers, dividers, and explicit page breaks.",
  },
  {
    id: "shapes",
    icon: ShapesIcon,
    title: "Shapes",
    description: "Rectangles, circles, and lines to decorate or annotate.",
  },
]

function AbstractBlockDiagram({ id }: { id: string }) {
  if (id === "cover") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center space-y-2 select-none pointer-events-none">
        <div className="h-1.5 w-10 rounded bg-primary/70" />
        <div className="h-3 w-32 rounded bg-foreground/40" />
        <div className="h-2 w-20 rounded bg-foreground/20" />
        <div className="h-1.5 w-24 rounded bg-foreground/15" />
        <div className="h-[1px] w-full bg-border/60 mt-1" />
      </div>
    )
  }

  if (id === "section") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-between select-none pointer-events-none">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <div className="h-3 w-1 rounded bg-primary" />
            <div className="h-2.5 w-24 rounded bg-foreground/50 font-semibold" />
          </div>
          <div className="h-1.5 w-full rounded bg-foreground/15" />
          <div className="h-1.5 w-3/4 rounded bg-foreground/10" />
        </div>
        <div className="p-1.5 rounded-md bg-primary/10 border-l-2 border-primary text-[0.6rem] font-mono text-primary flex items-center gap-1">
          <span className="font-bold">!</span> Note: Important callout block
        </div>
      </div>
    )
  }

  if (id === "code") {
    return (
      <div className="rounded-xl border bg-card p-3 h-28 font-mono text-[0.6rem] flex flex-col justify-between select-none pointer-events-none shadow-xs">
        <div className="rounded-lg border bg-muted/40 p-2 flex gap-2">
          {/* Line Numbers */}
          <div className="flex flex-col text-muted-foreground/40 select-none text-right pr-1.5 border-r border-border/40 font-mono text-[0.55rem]">
            <span>1</span>
            <span>2</span>
            <span>3</span>
          </div>
          {/* Code Syntax */}
          <div className="space-y-0.5 overflow-hidden">
            <div><span className="text-purple-500 dark:text-purple-400 font-semibold">fn</span> <span className="text-blue-500 dark:text-blue-400 font-semibold">compute</span>() -&gt; <span className="text-amber-500 font-semibold">Result</span> &#123;</div>
            <div className="pl-2"><span className="text-muted-foreground/70">// document code listing</span></div>
            <div className="pl-2"><span className="text-purple-500 dark:text-purple-400 font-semibold">Ok</span>(<span className="text-amber-500">42</span>) &#125;</div>
          </div>
        </div>
        <div className="text-[0.55rem] text-muted-foreground/80 font-mono text-center">
          Listing 1.1: Core Implementation
        </div>
      </div>
    )
  }

  if (id === "math") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col items-center justify-center space-y-2 select-none pointer-events-none">
        <div className="px-3 py-2 rounded-lg bg-card border border-primary/20 text-[0.7rem] font-serif text-foreground shadow-xs tracking-wider flex items-center justify-center gap-1">
          <span>f(x) =</span>
          <span className="text-primary font-sans font-bold">∫</span>
          <span>e⁻ˣ² dx = √π/2</span>
        </div>
        <span className="text-[0.6rem] text-muted-foreground font-mono">Equation (1.1)</span>
      </div>
    )
  }

  if (id === "chart") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-between select-none pointer-events-none">
        <div className="flex items-end justify-around h-16 pt-2 border-b border-border/40 pb-1">
          <div className="w-3.5 h-8 rounded-t bg-primary/40" />
          <div className="w-3.5 h-14 rounded-t bg-primary" />
          <div className="w-3.5 h-6 rounded-t bg-primary/30" />
          <div className="w-3.5 h-11 rounded-t bg-primary/70" />
        </div>
        <div className="flex items-center justify-between text-[0.55rem] text-muted-foreground font-mono">
          <span>Q1</span>
          <span>Q2</span>
          <span>Q3</span>
          <span>Q4</span>
        </div>
      </div>
    )
  }

  if (id === "table") {
    return (
      <div className="rounded-xl border bg-muted/20 p-2 h-28 flex flex-col justify-center select-none pointer-events-none">
        <div className="rounded border border-border/60 overflow-hidden text-[0.55rem]">
          <div className="grid grid-cols-3 gap-1 bg-primary/10 p-1 font-semibold text-primary border-b border-border/40">
            <span>Name</span>
            <span>Status</span>
            <span>Val</span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 border-b border-border/20 text-muted-foreground">
            <span>Item A</span>
            <span className="text-primary font-medium">Active</span>
            <span>120</span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 text-muted-foreground">
            <span>Item B</span>
            <span className="text-primary font-medium">Done</span>
            <span>340</span>
          </div>
        </div>
      </div>
    )
  }

  if (id === "problem") {
    return (
      <div className="rounded-xl border bg-muted/20 p-2.5 h-28 flex flex-col justify-between text-[0.6rem] select-none pointer-events-none">
        <div className="space-y-1">
          <span className="font-mono font-semibold text-foreground block text-[0.65rem]">Problem 1.1</span>
          <p className="text-muted-foreground text-[0.58rem] leading-tight">Find the optimal parameters for the system...</p>
        </div>
        <div className="p-1.5 rounded bg-primary/10 border border-primary/20 text-primary font-mono text-[0.58rem] flex items-center justify-between">
          <span>Solution:</span>
          <span className="font-bold">x = 42.8</span>
        </div>
      </div>
    )
  }

  if (id === "structure") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center space-y-1.5 text-[0.58rem] font-mono text-muted-foreground select-none pointer-events-none">
        <div className="flex justify-between items-center"><span className="text-foreground font-medium">1. Introduction</span><span className="border-b border-dotted border-border flex-1 mx-1.5" /><span>01</span></div>
        <div className="flex justify-between items-center"><span className="text-foreground font-medium">2. Architecture</span><span className="border-b border-dotted border-border flex-1 mx-1.5" /><span>04</span></div>
        <div className="flex justify-between items-center"><span className="text-primary font-medium">Appendix A</span><span className="border-b border-dotted border-border flex-1 mx-1.5" /><span>12</span></div>
      </div>
    )
  }

  if (id === "contact") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-between select-none pointer-events-none">
        <div className="flex items-center gap-2">
          <div className="size-8 rounded-full bg-primary/20 flex items-center justify-center">
            <UserIcon className="size-4 text-primary" />
          </div>
          <div className="space-y-0.5">
            <div className="h-2.5 w-20 rounded bg-foreground/60" />
            <div className="h-1.5 w-28 rounded bg-foreground/20" />
          </div>
        </div>
        <div className="flex gap-2 text-[0.55rem] text-muted-foreground/60">
          <span className="flex items-center gap-1">&#x2709; ayush@email.com</span>
          <span className="flex items-center gap-1">&#x1F517; github.com/user</span>
        </div>
        <div className="text-[0.5rem] text-muted-foreground/40 text-center">Linkedin  |  Portfolio  |  Website</div>
      </div>
    )
  }

  if (id === "experience") {
    return (
      <div className="rounded-xl border bg-muted/20 p-2.5 h-28 flex flex-col justify-between text-[0.6rem] select-none pointer-events-none">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-foreground">Software Engineer</span>
          <span className="text-muted-foreground/50 text-[0.55rem]">2022 &mdash; Present</span>
        </div>
        <span className="text-muted-foreground/70 text-[0.55rem]">TechCorp &middot; San Francisco, CA</span>
        <div className="space-y-0.5">
          <div className="h-1 w-full rounded bg-foreground/10" />
          <div className="h-1 w-3/4 rounded bg-foreground/8" />
        </div>
        <div className="flex gap-1 flex-wrap">
          <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[0.5rem]">React</span>
          <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[0.5rem]">TypeScript</span>
          <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[0.5rem]">AWS</span>
        </div>
      </div>
    )
  }

  if (id === "education") {
    return (
      <div className="rounded-xl border bg-muted/20 p-2.5 h-28 flex flex-col justify-between text-[0.6rem] select-none pointer-events-none">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-foreground">B.S. Computer Science</span>
          <span className="text-muted-foreground/50 text-[0.55rem]">2018 &mdash; 2022</span>
        </div>
        <span className="text-muted-foreground/70 text-[0.55rem]">Stanford University &middot; GPA: 3.8</span>
        <div className="space-y-0.5">
          <span className="text-foreground/60 text-[0.55rem] font-medium">Honors: Dean&apos;s List, Tau Beta Pi</span>
          <span className="text-muted-foreground/40 text-[0.5rem]">Coursework: ML, Distributed Systems, Compilers, Algos</span>
        </div>
      </div>
    )
  }

  if (id === "project") {
    return (
      <div className="rounded-xl border bg-muted/20 p-2.5 h-28 flex flex-col justify-between text-[0.6rem] select-none pointer-events-none">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-foreground">OpenAPI Generator</span>
          <span className="text-primary/50 text-[0.55rem] font-mono">github.io/proj</span>
        </div>
        <div className="h-1 w-full rounded bg-foreground/10" />
        <div className="h-1 w-2/3 rounded bg-foreground/8" />
        <div className="flex gap-1 flex-wrap">
          <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[0.5rem]">Rust</span>
          <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[0.5rem]">PostgreSQL</span>
          <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[0.5rem]">K8s</span>
        </div>
      </div>
    )
  }

  if (id === "sell-copy") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center space-y-2 select-none pointer-events-none">
        <div className="h-2 w-28 rounded bg-foreground/60" />
        <div className="h-1.5 w-full rounded bg-foreground/15" />
        <div className="h-1.5 w-3/4 rounded bg-foreground/10" />
        <div className="flex gap-1.5 mt-1">
          <div className="h-5 w-16 rounded-md bg-primary/20 border border-primary/30 flex items-center justify-center text-[0.45rem] font-semibold text-primary">CTA</div>
        </div>
      </div>
    )
  }

  if (id === "callout") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center select-none pointer-events-none">
        <div className="p-2 rounded-md bg-yellow-500/10 border-l-2 border-yellow-500 text-[0.55rem] text-yellow-600 dark:text-yellow-400 flex items-start gap-1.5">
          <span className="font-bold text-base leading-none">&#9888;</span>
          <span>Warning: Review your configuration before deployment.</span>
        </div>
        <div className="mt-1.5 p-2 rounded-md bg-blue-500/10 border-l-2 border-blue-500 text-[0.55rem] text-blue-600 dark:text-blue-400 flex items-start gap-1.5">
          <span className="font-bold text-base leading-none">&#8505;</span>
          <span>Note: This feature is experimental.</span>
        </div>
      </div>
    )
  }

  if (id === "blockquote") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center select-none pointer-events-none">
        <div className="border-l-2 border-primary/40 pl-3 space-y-0.5">
          <p className="text-[0.6rem] text-foreground/80 italic leading-tight">&ldquo;The best way to predict the future is to invent it.&rdquo;</p>
          <p className="text-[0.5rem] text-muted-foreground">&mdash; Alan Kay</p>
        </div>
      </div>
    )
  }

  if (id === "definition") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center space-y-1.5 select-none pointer-events-none text-[0.55rem]">
        <div className="flex gap-2">
          <span className="font-semibold text-foreground w-16">Typst:</span>
          <span className="text-muted-foreground">A modern typesetting engine.</span>
        </div>
        <div className="flex gap-2">
          <span className="font-semibold text-foreground w-16">WASM:</span>
          <span className="text-muted-foreground">WebAssembly binary format.</span>
        </div>
      </div>
    )
  }

  if (id === "lists") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center select-none pointer-events-none text-[0.55rem]">
        <div className="flex items-center gap-1.5 text-foreground/80"><span className="font-mono text-primary">1.</span> <span>First item</span></div>
        <div className="flex items-center gap-1.5 text-foreground/80"><span className="font-mono text-primary">2.</span> <span>Second item with detail</span></div>
        <div className="flex items-center gap-1.5 text-muted-foreground/60"><span className="font-mono text-primary/40">3.</span> <span>Third item</span></div>
      </div>
    )
  }

  if (id === "footnotes") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center select-none pointer-events-none text-[0.55rem]">
        <div className="space-y-1">
          <p className="text-foreground/80">This is a statement that needs citation.<span className="text-primary align-super text-[0.45rem]">1</span></p>
          <p className="text-muted-foreground">Another referenced claim.<span className="text-primary align-super text-[0.45rem]">2</span></p>
        </div>
        <div className="mt-1.5 pt-1 border-t border-border/40 text-[0.5rem] text-muted-foreground/60">
          <span className="text-primary">1</span> Author, Title (2024) &nbsp; <span className="text-primary">2</span> Ibid.
        </div>
      </div>
    )
  }

  if (id === "cross-refs") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center select-none pointer-events-none text-[0.55rem]">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-foreground/80">
            <ArrowSquareOutIcon className="size-2.5 text-primary" />
            <span>See <span className="text-primary font-medium">Figure 3</span> for results</span>
          </div>
          <div className="flex items-center gap-1.5 text-foreground/70">
            <ArrowSquareOutIcon className="size-2.5 text-primary" />
            <span>Refer to <span className="text-primary font-medium">Section 2.1</span></span>
          </div>
        </div>
      </div>
    )
  }

  if (id === "bibliography") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center space-y-1 select-none pointer-events-none text-[0.5rem]">
        <div className="p-1.5 rounded bg-card border border-border/30">
          <span className="text-foreground/80 font-medium">[1]</span>
          <span className="text-muted-foreground ml-1">J. Smith. &ldquo;Deep Learning&rdquo;. MIT Press, 2024.</span>
        </div>
        <div className="p-1.5 rounded bg-card border border-border/30">
          <span className="text-foreground/80 font-medium">[2]</span>
          <span className="text-muted-foreground ml-1">A. Kumar et al. &ldquo;Typst in Practice&rdquo;. arXiv, 2023.</span>
        </div>
      </div>
    )
  }

  if (id === "dividers") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex flex-col justify-center space-y-2 select-none pointer-events-none">
        <div className="w-full h-px bg-gradient-to-r from-transparent via-foreground/20 to-transparent" />
        <div className="flex items-center gap-2 text-foreground/20 text-[0.4rem] font-mono tracking-widest justify-center">
          <span>&#9679; &#9679; &#9679;</span>
        </div>
        <div className="w-full h-px bg-border/60" />
        <div className="w-full h-1 rounded bg-red-500/20 flex items-center justify-center text-[0.45rem] text-red-500/60 font-mono">Page Break</div>
      </div>
    )
  }

  if (id === "shapes") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3 h-28 flex items-center justify-center gap-3 select-none pointer-events-none">
        <div className="size-6 rounded-sm border-2 border-primary/40 bg-primary/10" />
        <div className="size-6 rounded-full border-2 border-blue-500/40 bg-blue-500/10" />
        <div className="w-10 h-[1px] bg-foreground/30 rotate-45" />
        <div className="size-5 rotate-45 border-2 border-amber-500/40 bg-amber-500/10" />
      </div>
    )
  }

  return (
    <div className="rounded-xl border bg-muted/20 p-2 h-28 flex flex-col items-center justify-center space-y-1 select-none pointer-events-none">
      <div className="w-full h-16 rounded-lg bg-muted/40 border border-dashed border-border/60 flex items-center justify-center bg-gradient-to-br from-primary/5 to-transparent">
        <ImageIcon className="size-6 text-primary/40" />
      </div>
      <span className="text-[0.55rem] text-muted-foreground italic">Fig 1: System Diagram</span>
    </div>
  )
}

const CORE_PILLARS = [
  {
    id: "compiler",
    icon: CpuIcon,
    title: "Instant In-Browser Compiler",
    subtitle: "Zero Waiting Time",
    description: "Renders documents directly inside your browser for instant previews without server queues.",
  },
  {
    id: "storage",
    icon: DatabaseIcon,
    title: "Private & Auto-Saved",
    subtitle: "Never Lose Progress",
    description: "Documents, images, and edit history stay private on your device with continuous auto-save.",
  },
  {
    id: "agent",
    icon: SparkleIcon,
    title: "Autonomous AI Assistant",
    subtitle: "Smart Writing & Layout",
    description: "Describe what you need in plain English and the assistant formats or adds blocks for you.",
  },
  {
    id: "source",
    icon: FileCodeIcon,
    title: "Source View Mode",
    subtitle: "Full Transparency",
    description: "Toggle source view at any point to inspect or copy the underlying markup.",
  },
  {
    id: "history",
    icon: ClockClockwiseIcon,
    title: "Version History",
    subtitle: "Never Lose Work",
    description: "Auto-saves every second, version snapshots with every compile, and 50 levels of undo — browse and restore any past version.",
  },
]

function PillarDiagram({ id }: { id: string }) {
  if (id === "compiler") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3.5 h-32 flex flex-col justify-between select-none pointer-events-none text-[0.6rem] font-mono">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="text-foreground font-semibold">Compilation Architecture</span>
        </div>
        <div className="space-y-1.5 my-auto">
          <div className="flex items-center justify-between p-1.5 rounded bg-card border border-border/40 text-muted-foreground">
            <span>Remote Cloud Engine</span>
            <span>Server Queue</span>
          </div>
          <div className="flex items-center justify-between p-1.5 rounded bg-primary/10 border border-primary/30 text-primary font-medium">
            <span>Local Browser Compiler</span>
            <span>Direct Render</span>
          </div>
        </div>
      </div>
    )
  }

  if (id === "storage") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3.5 h-32 flex flex-col justify-between select-none pointer-events-none text-[0.6rem] font-mono">
        <div className="flex items-center justify-between">
          <span className="text-foreground font-semibold">On-Device Vault</span>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between p-1 px-2 rounded bg-card border border-border/30 text-muted-foreground">
            <span>Latest Document Snapshot</span>
            <span className="text-primary font-medium">Current</span>
          </div>
          <div className="flex items-center justify-between p-1 px-2 rounded bg-card/60 border border-border/20 text-muted-foreground/70">
            <span>Previous Snapshot</span>
            <span>Saved</span>
          </div>
          <div className="flex items-center justify-between p-1 px-2 rounded bg-card/40 text-muted-foreground/40">
            <span>Initial Snapshot</span>
            <span>Saved</span>
          </div>
        </div>
      </div>
    )
  }

  if (id === "agent") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3.5 h-32 flex flex-col justify-between select-none pointer-events-none text-[0.6rem] font-mono">
        <div className="flex items-center justify-between">
          <span className="text-foreground font-semibold">AI Assistant Context</span>
        </div>
        <div className="space-y-2 my-auto">
          <div className="p-2 rounded-lg bg-primary/10 border border-primary/20 text-primary font-sans text-[0.62rem]">
            "Format math equation &amp; add table block"
          </div>
          <div className="flex items-center gap-2 text-[0.58rem] text-muted-foreground">
            <span className="text-primary font-bold">&#10003;</span> <span>Added Table</span> &#10132; <span className="text-primary font-bold">&#10003;</span> <span>Typeset Math</span>
          </div>
        </div>
      </div>
    )
  }

  if (id === "history") {
    return (
      <div className="rounded-xl border bg-muted/20 p-3.5 h-32 flex flex-col justify-between select-none pointer-events-none text-[0.6rem] font-mono">
        <div className="flex items-center justify-between">
          <span className="text-foreground font-semibold">Version Timeline</span>
        </div>
        <div className="space-y-1.5 my-auto">
          <div className="flex items-center justify-between p-1 px-2 rounded bg-card border border-border/30 text-muted-foreground">
            <span className="flex items-center gap-1.5"><ClockClockwiseIcon className="size-2.5 text-primary" weight="regular" /> v2.4 — Added charts</span>
            <span className="text-[0.5rem] text-muted-foreground/50">12:30</span>
          </div>
          <div className="flex items-center justify-between p-1 px-2 rounded bg-card/60 border border-border/20 text-muted-foreground/70">
            <span className="flex items-center gap-1.5"><ClockClockwiseIcon className="size-2.5" weight="regular" /> v2.3 — Updated refs</span>
            <span className="text-[0.5rem] text-muted-foreground/50">12:28</span>
          </div>
          <div className="flex items-center justify-between p-1 px-2 rounded bg-card/40 text-muted-foreground/40">
            <span className="flex items-center gap-1.5"><ClockClockwiseIcon className="size-2.5" weight="regular" /> v2.2 — Initial draft</span>
            <span className="text-[0.5rem] text-muted-foreground/50">12:25</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border bg-muted/20 p-3.5 h-32 font-mono text-[0.6rem] flex flex-col justify-between select-none pointer-events-none overflow-hidden">
      <div className="flex items-center justify-between border-b border-border/40 pb-1.5 text-[0.55rem]">
        <span className="text-foreground font-semibold">Typst Source View</span>
      </div>
      <div className="space-y-1 py-1 text-muted-foreground/80">
        <div><span className="text-purple-500 dark:text-purple-400 font-semibold">#set</span> <span className="text-blue-500 dark:text-blue-400">page</span>(paper: <span className="text-amber-500">"a4"</span>)</div>
        <div><span className="text-purple-500 dark:text-purple-400 font-semibold">#show</span> <span className="text-blue-500 dark:text-blue-400">heading</span>: it =&gt; <span className="text-muted-foreground">align</span>(center)</div>
        <div><span className="text-muted-foreground/60">// Generated Document Source</span></div>
      </div>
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

  function renderPage(offsetY: number, pageItems: string[], startY: number) {
    let cy = startY
    return (
      <g key={offsetY}>
        <rect x="4" y={offsetY} width="192" height="258" rx="6" className="text-border" stroke="currentColor" strokeWidth="1" fill="url(#pg)" filter="url(#outerShadow)" />
        <rect x="14" y={offsetY + 10} width="172" height="238" rx="4" className="text-card" fill="currentColor" filter="url(#pageShadow)" />
        <rect x="14" y={offsetY + 10} width="172" height="238" rx="4" fill="url(#paper)" />
        {pageItems.map((id) => {
          const y = cy + offsetY + 10
          const h = heights[id] || 28
          cy += h + 8
          return (
            <g key={id}>
              {id === "cover" && (
                <>
                  <rect x="22" y={y} width="80" height="5" rx="2" className="fill-foreground/20" />
                  <rect x="22" y={y + 11} width="50" height="3" rx="1.5" className="fill-foreground/10" />
                  <rect x="22" y={y + 19} width="120" height="3" rx="1.5" className="fill-foreground/8" />
                  <rect x="22" y={y + 27} width="90" height="3" rx="1.5" className="fill-foreground/6" />
                  <rect x="22" y={y + 35} width="60" height="2" rx="1" className="fill-foreground/5" />
                </>
              )}
              {id === "section" && (
                <>
                  <rect x="22" y={y} width="4" height="18" rx="1" className="fill-primary/20" />
                  <rect x="30" y={y} width="100" height="4" rx="2" className="fill-foreground/18" />
                  <rect x="30" y={y + 9} width="140" height="2" rx="1" className="fill-foreground/8" />
                  <rect x="30" y={y + 14} width="120" height="2" rx="1" className="fill-foreground/6" />
                </>
              )}
              {id === "screenshot" && (
                <>
                  <rect x="22" y={y} width="140" height="16" rx="2" className="fill-foreground/8 stroke-foreground/10" stroke="currentColor" strokeWidth="0.5" />
                  <circle cx="30" cy={y + 8} r="2" className="fill-foreground/15" />
                </>
              )}
              {id === "code" && (
                <>
                  <rect x="22" y={y} width="140" height="3" rx="1.5" className="fill-foreground/18" />
                  <rect x="22" y={y + 7} width="130" height="2" rx="1" className="fill-foreground/10" />
                  <rect x="22" y={y + 12} width="120" height="2" rx="1" className="fill-foreground/8" />
                  <rect x="22" y={y + 17} width="135" height="2" rx="1" className="fill-foreground/6" />
                  <rect x="22" y={y + 22} width="100" height="2" rx="1" className="fill-foreground/5" />
                  <rect x="28" y={y} width="3" height="26" rx="1" className="fill-foreground/8" />
                </>
              )}
            </g>
          )
        })}
      </g>
    )
  }

  const mid = Math.ceil(items.length / 2)

  return (
    <svg viewBox="0 0 200 530" fill="none" className="w-full h-auto" preserveAspectRatio="xMidYMid meet">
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
      {renderPage(0, items.slice(0, mid), 18)}
      {renderPage(270, items.slice(mid), 18)}
    </svg>
  )
}

function SubscribeButton({ user, onSignIn }: { user: ReturnType<typeof useAuth>["user"]; onSignIn: () => void }) {
  const navigate = useNavigate()

  if (user?.plan === "premium") {
    return (
      <Link to="/home" className="w-full">
        <Button variant="default" className="w-full text-xs">Go to Editor</Button>
      </Link>
    )
  }

  return (
    <Button variant="default" className="w-full text-xs" onClick={() => {
      if (user) {
        navigate({ to: "/home" })
      } else {
        onSignIn()
      }
    }}>
      {user ? "Start free trial" : "Sign in"}
    </Button>
  )
}

const previewItems = ["cover", "section", "screenshot", "code"]

type MockEntry = { type: "message"; role: "user" | "assistant"; text: string } | { type: "marker"; tool: string; icon: typeof CheckSquareIcon; label: string }

const MOCK_AGENT_MESSAGES: MockEntry[] = [
  { type: "message", role: "assistant", text: "Hi! I can help you format your document. Try asking me to add a section, format some math, or change the layout." },
  { type: "message", role: "user", text: "Add a section about machine learning" },
  { type: "marker", tool: "addBlock", icon: PlusIcon, label: "Added block" },
  { type: "marker", tool: "setBlocks", icon: LayoutIcon, label: "Updated document structure" },
  { type: "marker", tool: "compileDocument", icon: PlayIcon, label: "Compiled document" },
  { type: "message", role: "assistant", text: "I've added a new section titled \"Machine Learning\" with an introduction paragraph. You can edit it further in the editor." },
]

function ScreenshotTilt() {
  return (
    <div className="relative w-full max-w-6xl mx-auto -mt-16 z-10 px-6 pb-24 md:pb-48">
      <img
        src="/screenshot.jpeg"
        alt="Underleaf Editor Preview"
        className="mx-auto rounded-xl object-contain w-full max-h-[700px] object-top shadow-2xl"
        draggable={false}
      />
    </div>
  )
}

function WaitlistCta() {
  const { user } = useAuth()
  const [email, setEmail] = useState("")
  const [referralInput, setReferralInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [position, setPosition] = useState<number | null>(null)
  const [showSignIn, setShowSignIn] = useState(false)
  const [showReferral, setShowReferral] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const ref = params.get("ref")
    if (ref) setReferralInput(ref)
  }, [])

  const handleSubmit = async () => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email")
      return
    }
    setLoading(true)
    try {
      const statusRes = await fetch(`/api/waitlist/status?email=${encodeURIComponent(email)}`)
      const statusData = await statusRes.json()
      if (statusData.on_waitlist) {
        setDone(true)
        setPosition(statusData.position)
        toast.success(`You're #${statusData.position} on the waitlist!`)
      } else {
        const body: Record<string, string> = { email }
        if (referralInput.trim()) body.referralCode = referralInput.trim().toUpperCase()

        const joinRes = await fetch("/api/waitlist/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        const joinData = await joinRes.json()
        if (joinRes.ok) {
          setDone(true)
          setPosition(joinData.position)
          toast.success(`You're #${joinData.position} on the waitlist!`)
        } else {
          toast.error(joinData.error || "Failed to join")
        }
      }
    } catch {
      toast.error("Something went wrong")
    } finally {
      setLoading(false)
    }
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3 pt-2">
        <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary">
          <CheckIcon className="size-4" weight="regular" />
          <span className="text-sm font-medium">You're #{position} on the waitlist!</span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center gap-3 pt-2">
        <div className="flex w-full max-w-sm flex-col gap-2">
          <div className="flex gap-2">
            <Input
              type="email"
              placeholder="you@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              className="h-10 text-base border-input/60 dark:border-input/50 bg-muted/80 dark:bg-input/60"
            />
            <Button size="lg" className="h-10 px-5 text-sm rounded-xl shrink-0" onClick={handleSubmit} disabled={loading}>
              {loading ? "..." : "Join Waitlist"}
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </div>
          {showReferral || referralInput ? (
            <Input
              type="text"
              placeholder="Referral code (optional)"
              value={referralInput}
              onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
              className="h-8 text-xs border-input/60 dark:border-input/50 bg-muted/80 dark:bg-input/60"
            />
          ) : (
            <button type="button" onClick={() => setShowReferral(true)} className="text-xs text-muted-foreground/50 hover:text-muted-foreground transition-colors text-left w-fit cursor-pointer">
              Have a referral code?
            </button>
          )}
        </div>
      <div className="flex items-center gap-4">
        <Link to={user ? "/home" : "/new"} className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2">
          Try it now
        </Link>
        <span className="text-sm text-muted-foreground/60">|</span>
        <button type="button"
          onClick={() => setShowSignIn(true)}
          className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
        >
          Already have access? Sign in
        </button>
        <SignInDialog open={showSignIn} onOpenChange={setShowSignIn} title="Sign in to Underleaf" />
      </div>
    </div>
  )
}

function Home() {
  const { user } = useAuth()
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [centerTab, setCenterTab] = useState<"editor" | "agent">("editor")
  const [mobileBlocksOpen, setMobileBlocksOpen] = useState(false)
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false)
  const [agentInView, setAgentInView] = useState(false)
  const [agentLoading, setAgentLoading] = useState(false)
  const agentRef = (node: HTMLDivElement | null) => {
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
    return () => observer.disconnect()
  }

  useEffect(() => {
    if (agentInView && !agentLoading) {
      const timer = setTimeout(() => setAgentLoading(true), 300)
      return () => clearTimeout(timer)
    }
  }, [agentInView, agentLoading])

  return (
    <div className="dark relative flex flex-col items-center min-h-screen bg-background text-foreground overflow-hidden">

      <nav className="relative z-10 flex items-center justify-between w-full max-w-5xl px-6 py-3 md:py-5 mx-auto">
        <div className="flex items-center gap-2">
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium tracking-tight">Underleaf</span>
        </div>
        <div className="flex items-center gap-3">
          <button type="button"
            onClick={() => setDownloadOpen(true)}
            className="hidden sm:inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors cursor-pointer"
          >
            Download
          </button>
          <span className="hidden sm:inline text-foreground/20">|</span>
          <a
            href="#pricing"
            className="hidden sm:inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors cursor-pointer"
          >
            Pricing
          </a>
          <span className="hidden sm:inline text-foreground/20">|</span>
          <Link
            to="/blog"
            className="inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors"
          >
            Blog
          </Link>
          <span className="text-foreground/20">|</span>
          <button type="button"
            onClick={() => { window.location.href = "/waitlist" }}
            className="inline-flex items-center gap-1.5 text-sm text-foreground/50 hover:text-foreground transition-colors"
          >
            <UserPlusIcon className="size-3.5" />
            Join waitlist
          </button>
        </div>
      </nav>

      <PixelHero
        word1="Turn your work into"
        word2="beautiful PDFs"
        badge="Early Access"
        description={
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
        }
      >
        <WaitlistCta />
      </PixelHero>

      <main className="relative z-10 flex flex-col items-center w-full max-w-5xl px-6 pb-20 mx-auto">
        <ScreenshotTilt />

        <div className="w-full max-w-xl mx-auto mt-16 md:mt-32 space-y-4">
          <p className="text-center text-xs sm:text-sm tracking-widest text-foreground/60 uppercase font-pixel font-medium">
            used by people who also use
          </p>
          <LogosCarousel className="w-full h-10 sm:h-12 text-foreground" columnCount={4}>
            {SPONSORS.map((sponsor, index) => (
              <sponsor.logo key={index} className="h-auto w-full scale-90 sm:scale-105" />
            ))}
          </LogosCarousel>
        </div>

        {/* Interactive Canvas Preview */}
        <div className="relative w-full max-w-2xl mx-auto mt-16 md:mt-48 mb-6 md:mb-16">
          <div className="relative mb-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Interactive Canvas
              </span>
            </div>
          </div>
          <p className="text-center text-xs sm:text-sm text-muted-foreground max-w-md mx-auto mb-8 leading-relaxed">
            Drag blocks, edit content, and preview your PDF.
            <br />
            Or let the AI agent do it.
          </p>
          <div className="rounded-2xl border bg-muted dark:bg-card relative overflow-hidden min-h-[22rem]">
            <div className="absolute inset-0 bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:16px_16px] opacity-[0.03] dark:opacity-[0.05] pointer-events-none" />
            <div className="flex flex-col sm:grid sm:grid-cols-[auto_1fr_auto] items-stretch relative">
              <div className="hidden sm:block w-44 border-r border-border/40 p-3 space-y-3">
                <div className="h-7 rounded-md bg-muted/60 flex items-center px-2.5">
                  <span className="text-[0.6rem] text-muted-foreground/50">Search blocks...</span>
                </div>
                <div className="flex sm:flex-col gap-1 overflow-x-auto">
                  {[
                    { icon: BookOpenIcon, label: "Cover" },
                    { icon: FileTextIcon, label: "Section" },
                    { icon: CodeSimpleIcon, label: "Code" },
                    { icon: ImageIcon, label: "Image" },
                    { icon: CalculatorIcon, label: "Math" },
                    { icon: TableIcon, label: "Table" },
                    { icon: ChartBarHorizontalIcon, label: "Chart" },
                    { icon: StackSimpleIcon, label: "Appendix" },
                    { icon: UserIcon, label: "Contact" },
                    { icon: BriefcaseIcon, label: "Experience" },
                    { icon: GraduationCapIcon, label: "Education" },
                    { icon: GitForkIcon, label: "Project" },
                  ].map((b) => (
                    <div key={b.label} className="flex items-center gap-2 p-2 rounded-md hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50 transition-colors shrink-0">
                      <DotsSixVerticalIcon weight="regular" className="size-3 text-muted-foreground/20 shrink-0" />
                      <b.icon className="size-3.5 text-muted-foreground/40" />
                      <span className="text-[0.65rem] text-muted-foreground/60 whitespace-nowrap">{b.label}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-1 border-t border-border/20 hidden sm:block">
                  <div className="flex items-center justify-center gap-1 p-1.5 rounded-md hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50 transition-colors cursor-default">
                    <PlusIcon weight="regular" className="size-3 text-muted-foreground/40" />
                    <span className="text-[0.6rem] text-muted-foreground/40">New Block</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-col min-h-0">
                <div className="flex items-center px-4 border-b border-border/40 shrink-0 min-h-[36px]">
                  <div className="flex sm:hidden items-center gap-1">
                    <Sheet open={mobileBlocksOpen} onOpenChange={setMobileBlocksOpen}>
                      <SheetTrigger render={<button className="inline-flex items-center justify-center size-7 rounded-md hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70 transition-colors" />}>
                        <ListIcon className="size-4 text-muted-foreground/60" />
                      </SheetTrigger>
                      <SheetContent side="left" className="p-0 flex flex-col" showCloseButton={false}>
                        <div className="p-3 space-y-3 flex-1 overflow-y-auto">
                          <div className="h-7 rounded-md bg-muted/60 flex items-center px-2.5">
                            <span className="text-[0.6rem] text-muted-foreground/50">Search blocks...</span>
                          </div>
                          <div className="space-y-1">
                            {[
                              { icon: BookOpenIcon, label: "Cover" },
                              { icon: FileTextIcon, label: "Section" },
                              { icon: CodeSimpleIcon, label: "Code" },
                              { icon: ImageIcon, label: "Image" },
                              { icon: CalculatorIcon, label: "Math" },
                              { icon: TableIcon, label: "Table" },
                              { icon: ChartBarHorizontalIcon, label: "Chart" },
                              { icon: StackSimpleIcon, label: "Appendix" },
                            ].map((b) => (
                              <div key={b.label} className="flex items-center gap-2 p-2 rounded-md hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50 transition-colors">
                                <DotsSixVerticalIcon weight="regular" className="size-3 text-muted-foreground/20 shrink-0" />
                                <b.icon className="size-3.5 text-muted-foreground/40" />
                                <span className="text-[0.65rem] text-muted-foreground/60">{b.label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </SheetContent>
                    </Sheet>
                  </div>
                  <div className="flex flex-1 items-center justify-center gap-0.5">
                    <button type="button" onClick={() => setCenterTab("editor")} className={cn("text-xs px-2 py-1 rounded-t-md transition-colors", centerTab === "editor" ? "border-b-2 border-foreground/60 text-foreground/80 font-medium" : "text-muted-foreground/40 hover:text-muted-foreground/60")}>Editor</button>
                    <button type="button" onClick={() => setCenterTab("agent")} className={cn("text-xs px-2 py-1 rounded-t-md transition-colors", centerTab === "agent" ? "bg-cyan-100 text-cyan-950 dark:bg-cyan-950 dark:text-cyan-100 font-medium" : "text-muted-foreground/40 hover:text-muted-foreground/60")}>AI Agent</button>
                  </div>
                  <div className="flex sm:hidden items-center gap-1">
                    <Sheet open={mobilePreviewOpen} onOpenChange={setMobilePreviewOpen}>
                      <SheetTrigger render={<button className="inline-flex items-center justify-center size-7 rounded-md hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70 transition-colors" />}>
                        <FileTextIcon className="size-4 text-muted-foreground/60" />
                      </SheetTrigger>
                      <SheetContent side="right" className="p-0 flex flex-col" showCloseButton={false}>
                        <div className="p-3 flex-1 flex items-center justify-center">
                          <PdfPreview items={previewItems} />
                        </div>
                      </SheetContent>
                    </Sheet>
                  </div>
                </div>
                {centerTab === "editor" ? (
                <div className="flex flex-col items-center justify-center flex-1 text-center gap-3 p-6">
                  <BookOpenIcon className="size-10 text-muted-foreground/20" />
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground/40 font-medium">Select a block to edit</p>
                    <p className="text-[0.6rem] text-muted-foreground/30 max-w-40 mx-auto">Choose a block from the sidebar or add one to get started</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-1">
                    {[
                      { icon: BookOpenIcon, label: "Cover" },
                      { icon: FileTextIcon, label: "Section" },
                      { icon: CodeSimpleIcon, label: "Code" },
                      { icon: UserIcon, label: "Contact" },
                      { icon: BriefcaseIcon, label: "Experience" },
                      { icon: GraduationCapIcon, label: "Education" },
                    ].map((b) => (
                      <div key={b.label} className="flex items-center justify-center gap-1 p-1.5 rounded-md border border-border/20 bg-muted/20 text-muted-foreground/40 cursor-default pointer-events-none">
                        <b.icon className="size-3" />
                        <span className="text-[0.55rem]">{b.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
                ) : (
                <div className="flex flex-col flex-1">
                  <div className="flex-1 space-y-0 overflow-y-auto">
                    {MOCK_AGENT_MESSAGES.map((entry, i) => (
                      entry.type === "marker" ? (
                        <Marker key={i} role="status" className="px-4 py-2">
                          <MarkerIcon>
                            <entry.icon weight="regular" className="size-3" />
                          </MarkerIcon>
                          <MarkerContent className="text-[0.65rem]">{entry.label}</MarkerContent>
                        </Marker>
                      ) : (
                        <div key={i} className={cn("px-4 py-3 text-[0.7rem] leading-relaxed", entry.role === "assistant" ? "bg-background" : entry.role === "user" ? "flex justify-end" : "")}>
                          {entry.role === "user" ? (
                            <div className="inline-block rounded-xl bg-primary/10 px-3 py-2 text-foreground/80">{entry.text}</div>
                          ) : (
                            entry.text
                          )}
                        </div>
                      )
                    ))}
                  </div>
                  <div className="px-3 py-2 border-t border-border/20">
                    <div className="h-7 rounded-md border border-border/20 bg-muted/30 flex items-center px-2.5">
                      <span className="text-[0.6rem] text-muted-foreground/40">Ask the AI agent...</span>
                    </div>
                  </div>
                </div>
                )}
              </div>
              <div className="hidden sm:flex w-40 border-l border-border/40 p-3 flex-col">
                <PdfPreview items={previewItems} />
              </div>
            </div>
          </div>
        </div>

        {/* How It Works Section */}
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
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="flex items-center justify-center text-foreground/60">
                <SvgDoc />
              </div>
              <span className="font-pixel text-xs text-foreground/60 tracking-wider uppercase">01 / Start from a template</span>
              <p className="text-[11px] text-muted-foreground leading-relaxed max-w-[200px]">
                Pick a pre-built template — Lab Report, Research Paper, or Resume — or start from scratch.
              </p>
            </div>
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="flex items-center justify-center text-foreground/60">
                <SvgArrange />
              </div>
              <span className="font-pixel text-xs text-foreground/60 tracking-wider uppercase">02 / Add &amp; arrange blocks</span>
              <p className="text-[11px] text-muted-foreground leading-relaxed max-w-[200px]">
                Drag in cover pages, sections, code, math, or charts. Reorder freely on a visual canvas.
              </p>
            </div>
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="flex items-center justify-center text-foreground/60">
                <SvgPdf />
              </div>
              <span className="font-pixel text-xs text-foreground/60 tracking-wider uppercase">03 / Export</span>
              <p className="text-[11px] text-muted-foreground leading-relaxed max-w-[200px]">
                Compile to PDF or DOCX, adjust paper size and margins, or inspect the raw Typst markup.
              </p>
            </div>
          </div>
        </div>

        {/* Templates Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Start from a Template
              </span>
            </div>
          </div>

          <p className="text-center text-xs sm:text-sm text-muted-foreground max-w-xl mx-auto mb-10 leading-relaxed">
            Jump-start any document with pre-built templates. Save your own layouts to reuse later.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { icon: BookOpenIcon, title: "Lab Report", description: "Abstract, methods, results, references — academic-ready." },
              { icon: FileTextIcon, title: "Research Paper", description: "Structured sections with auto-bibliography." },
              { icon: BriefcaseIcon, title: "Resume", description: "Professional layout with skills and experience." },
              { icon: GraduationCapIcon, title: "Thesis Chapter", description: "Full chapter scaffold with headings and TOC." },
            ].map((t) => (
              <div key={t.title} className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5 hover:bg-card/40 transition-colors">
                <t.icon className="size-5 text-primary" weight="regular" />
                <h3 className="text-sm font-semibold text-foreground">{t.title}</h3>
                <p className="text-[0.65rem] text-muted-foreground leading-relaxed">{t.description}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 p-4 rounded-2xl border border-dashed border-border/50 bg-muted/10 text-center">
            <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <StorefrontIcon className="size-4 text-primary/60" weight="regular" />
              <span>Community marketplace coming soon — search, preview, and upvote templates.</span>
            </div>
          </div>
        </div>

        {/* Complete Block Types Library Grid */}
        <div className="w-full max-w-5xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Complete Block Library
              </span>
            </div>
          </div>

          <p className="text-center text-xs sm:text-sm text-muted-foreground max-w-xl mx-auto mb-10 leading-relaxed">
            Compose documents, resumes, and reports using 23 specialized, composable block types.
          </p>

          <div className="space-y-6 md:space-y-8">
            {BLOCK_TYPES_SHOWCASE.map((block, index) => {
              const isEven = index % 2 === 0
              return (
                <div
                  key={block.title}
                  className={cn(
                    "rounded-3xl bg-card/30 backdrop-blur-xs p-6 sm:p-8 flex flex-col md:flex-row gap-6 md:gap-10 items-center justify-between group transition-all duration-300",
                    !isEven && "md:flex-row-reverse"
                  )}
                >
                  <div className="flex-1 space-y-3">
                    <h3 className="text-base sm:text-xl font-semibold text-foreground tracking-tight">{block.title}</h3>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      {block.description}
                    </p>
                  </div>

                  <div className="w-full md:w-1/2 shrink-0">
                    <AbstractBlockDiagram id={block.id} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Export Your Way Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Export Your Way
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <FileDocIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">DOCX Export</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Download as a fully formatted Word document with headings, tables, headers, footers, and page numbers.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <LightningIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">PDF Compression</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Shrink your PDF file size with a quality slider — great for submitting to portals with size limits.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <RulerIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Paper Size &amp; Margins</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                A4, US Letter, Legal, and more — compact to wide margins.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <FileCodeIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Typst Source</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Export or inspect the raw Typst markup at any time.
              </p>
            </div>
          </div>
        </div>

        {/* Import Anything Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Import Anything
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <FileDocIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Word Documents</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Import .docx files and convert them into editable blocks automatically.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <FileTextIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">PDF Import</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Extract text and content from existing PDFs into your canvas.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <CodeSimpleIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Code Files</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Drop in code files — language is auto-detected with syntax highlighting.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <UploadSimpleIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Drag &amp; Drop</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Drag files straight onto your dashboard and start editing instantly.
              </p>
            </div>
          </div>
        </div>

        {/* Collaborate in Real Time Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Collaborate in Real Time
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <UsersThreeIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Share with Anyone</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Share by email with view, comment, or edit permissions.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <ShareNetworkIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Link Sharing</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Generate a shareable link in one click — no account needed for viewers.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <ChatCircleTextIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Comment on Anything</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Threaded comments pinned to specific blocks for clear feedback.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <EyeIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Shared Documents</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                A dedicated view for documents others have shared with you.
              </p>
            </div>
          </div>
        </div>

        {/* Smart Image Handling Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Smart Image Handling
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <SparkleIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">AI Descriptions</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Auto-generate captions from your images with a single click.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <ScanIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">OCR Text Extraction</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Pull text out of screenshots and photos automatically.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <CropIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Crop &amp; Style</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Built-in cropping, borders, and rounded corners — no external tools.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <ImageIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Drag &amp; Drop Upload</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Drag images directly onto your canvas with instant sizing controls.
              </p>
            </div>
          </div>
        </div>

        {/* Core Pillars Feature Spotlight */}
        <div id="features" className="w-full max-w-5xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-16">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Built For Performance &amp; Privacy
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-14 lg:gap-16">
            {CORE_PILLARS.map((pillar) => {
              return (
                <div
                  key={pillar.title}
                  className="flex flex-col justify-between space-y-8"
                >
                  <div className="space-y-4">
                    <div>
                      <span className="font-pixel text-[0.65rem] uppercase tracking-wider text-primary block mb-1">{pillar.subtitle}</span>
                      <h3 className="text-base sm:text-xl font-semibold text-foreground">{pillar.title}</h3>
                    </div>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      {pillar.description}
                    </p>
                  </div>

                  <div className="w-full mt-auto">
                    <PillarDiagram id={pillar.id} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Keyboard Shortcuts Power User Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Built For Power Users
              </span>
            </div>
          </div>

          <div className="flex flex-col md:flex-row items-center justify-between gap-8 sm:gap-12">
            <div className="space-y-3 text-left max-w-md">
              <span className="font-pixel text-[0.65rem] uppercase tracking-wider text-primary">Keyboard First Workflow</span>
              <h3 className="text-lg sm:text-2xl font-semibold text-foreground tracking-tight">Full Keyboard Navigation</h3>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Control your document workflow directly from the keyboard for maximum editing speed. Press <kbd className="font-pixel text-[0.55rem] px-1 py-0.5 rounded border bg-muted/60">Cmd+K</kbd> to open the command palette and search any action — just like VS Code.
              </p>
            </div>

            <div className="w-full md:w-auto shrink-0 space-y-3 font-mono text-xs min-w-[280px]">
              <div className="flex items-center justify-between gap-6 pb-2.5 border-b border-border/40">
                <span className="text-muted-foreground font-sans">Command Palette</span>
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <Kbd>K</Kbd>
                </KbdGroup>
              </div>
              <div className="flex items-center justify-between gap-6 pb-2.5 border-b border-border/40">
                <span className="text-muted-foreground font-sans">Compile &amp; Preview PDF</span>
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <Kbd>⏎</Kbd>
                </KbdGroup>
              </div>
              <div className="flex items-center justify-between gap-6 pb-2.5 border-b border-border/40">
                <span className="text-muted-foreground font-sans">Undo / Redo History</span>
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <Kbd>Z</Kbd>
                  <span className="text-muted-foreground/40 text-[0.65rem] font-sans">/</span>
                  <Kbd>⌘</Kbd>
                  <Kbd>⇧</Kbd>
                  <Kbd>Z</Kbd>
                </KbdGroup>
              </div>
              <div className="flex items-center justify-between gap-6 pb-2.5 border-b border-border/40">
                <span className="text-muted-foreground font-sans">Create New Document</span>
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <Kbd>N</Kbd>
                </KbdGroup>
              </div>
              <div className="flex items-center justify-between gap-6">
                <span className="text-muted-foreground font-sans">Save Document State</span>
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <Kbd>S</Kbd>
                </KbdGroup>
              </div>
            </div>
          </div>
        </div>

        {/* AI Agent Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                AI Agent That Understands You
              </span>
            </div>
          </div>

          <div ref={agentRef} className="flex flex-col items-center text-center max-w-xl mx-auto mb-10">
            <p className="text-sm text-foreground/60 leading-relaxed">
              Describe changes in English — the AI builds, rewrites, and fixes your document so you don't have to.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <SparkleIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Describe in English</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                &ldquo;Make this a two-column layout&rdquo; or &ldquo;Add a bibliography from these references&rdquo; — the AI understands.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <EyeIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Review Before Applying</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                See what the AI changed and accept or reject individual edits.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <QuotesIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Inline AI Writing</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Highlight text to rewrite, fix grammar, summarize, or make it formal — no chat needed.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <LightningIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Auto-Repair</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                If your layout breaks, the AI fixes it automatically.
              </p>
            </div>
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <GlobeIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Choose Your Model</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Pick between OpenAI and Gemini, or bring your own API key.
              </p>
            </div>
          </div>
        </div>

        {/* Download Section (macOS App Coming Soon) */}
        <div id="download" className="relative w-full max-w-6xl mx-auto mt-24 md:mt-48">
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
                  <p className="text-sm md:text-base font-light text-foreground/50 max-w-lg mx-auto leading-relaxed">
                    A native macOS app built for Apple Silicon — run code inline (Python, JavaScript, C, C++, Rust, Go), enjoy full keyboard control, automatic updates, and native menu bar integration.
                  </p>
                </div>
              }
            />
          </div>
        </div>

        {/* Pricing Section */}
        <div id="pricing" className="relative w-full max-w-5xl mx-auto mt-24 md:mt-48">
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
            <div>
              <Card size="sm" className="relative h-full flex flex-col ring-primary/20">
                <CardHeader>
                  <CardTitle className="font-pixel text-xs tracking-wider uppercase text-muted-foreground/80">
                    Free
                  </CardTitle>
                  <CardDescription className="mt-1">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">0 INR</span>
                    <span className="text-xs text-muted-foreground ml-1 font-medium">/month</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Up to 50 blocks per document",
                    "Up to 30 images per document",
                    "10 saved documents",
                    "Unlimited PDF downloads",
                    "50 DOCX exports / week",
                    "4x higher AI Agent usage",
                    "Access to intelligent OpenAI models",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                       <CheckIcon className="mt-0.5 size-3.5 text-primary/70 shrink-0" weight="regular" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter>
                  <Button variant="outline" className="w-full text-xs" onClick={() => { window.location.href = "/waitlist" }}>
                    Join the waitlist
                  </Button>
                </CardFooter>
              </Card>
            </div>

            <div>
              <Card size="sm" className="ring-primary/30 relative h-full flex flex-col overflow-hidden">
                <div className="absolute inset-0 bg-[radial-gradient(var(--primary)_1px,transparent_1px)] [background-size:20px_20px] opacity-[0.12] dark:opacity-[0.15] pointer-events-none" />
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="font-pixel text-xs tracking-wider uppercase text-primary">
                      Premium
                    </CardTitle>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-600 dark:text-orange-400 dark:bg-orange-500/15 border-none inline-flex items-center shrink-0">7-day free trial</span>
                  </div>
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
                    "Unlimited blocks & images",
                    "5x higher daily AI Agent usage",
                    "BYOK to access the most powerful AI models",
                    "200 DOCX exports / week",
                    "Custom Templates",
                    "Priority support",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                       <CheckIcon className="mt-0.5 size-3.5 text-primary shrink-0" weight="regular" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter>
                  <SubscribeButton user={user} onSignIn={() => { window.location.href = "/waitlist" }} />
                </CardFooter>
              </Card>
            </div>

            <div>
              <Card size="sm" className="relative h-full flex flex-col overflow-hidden ring-1 ring-primary/20 shadow-lg shadow-primary/5">
                <div className="absolute inset-0 bg-[radial-gradient(var(--primary)_1px,transparent_1px)] [background-size:16px_16px] opacity-[0.06] dark:opacity-[0.08] pointer-events-none" />
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,oklch(0.65_0.15_280/0.12),oklch(0.65_0.15_330/0.06),transparent_60%)] pointer-events-none" />
                <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="font-pixel text-xs tracking-wider uppercase text-foreground/80">
                      Ultra
                    </CardTitle>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 dark:bg-emerald-500/15 inline-flex items-center shrink-0">Coming Soon</span>
                  </div>
                  <CardDescription className="mt-1">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">XXX INR</span>
                    <span className="text-xs text-muted-foreground font-medium ml-1">/month</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Everything in Premium",
                    "10× higher AI Agent limits",
                    "Unlimited saved drafts & version history",
                    "Unlimited DOCX export",
                    "Dedicated support with 24h response SLA",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                      <CheckIcon className="mt-0.5 size-3.5 text-primary/60 shrink-0" weight="regular" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter>
                  <Button variant="outline" className="w-full text-xs" onClick={() => toast.info("Ultra is coming soon! We'll announce when it's ready.")}>
                    <RocketIcon data-icon="inline-start" className="size-3" />
                    Coming Soon
                  </Button>
                </CardFooter>
              </Card>
            </div>
          </div>
        </div>

        {/* Testimonials Carousel */}
        <div className="w-full max-w-5xl mx-auto mt-24 md:mt-48">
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

        {/* Comparison Section */}
        <div className="w-full max-w-5xl mx-auto mt-24 md:mt-48">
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

        {/* FAQ Accordion */}
        <div className="w-full max-w-lg mx-auto mt-24 md:mt-48">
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
                Underleaf is an in-browser document editor for creating beautiful, polished PDFs.
                You compose documents using 14 modular blocks (cover pages, sections, code blocks, images,
                math, charts, tables, and more), arrange them on a visual canvas, and generate beautiful PDFs.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="how-pdf">
              <AccordionTrigger>How does PDF compilation work?</AccordionTrigger>
              <AccordionContent>
                PDF compilation happens entirely inside your browser. No files are sent to a remote server for
                rendering. Document generation is done locally on your machine for instant live previews and total privacy.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="storage">
              <AccordionTrigger>Where is my data stored?</AccordionTrigger>
              <AccordionContent>
                Your documents, uploaded images, and version history stay stored privately on your device.
                Every edit auto-saves continuously, and version snapshots are created automatically so you can undo
                or restore past progress at any time.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="source-view">
              <AccordionTrigger>Can I view the raw document source code?</AccordionTrigger>
              <AccordionContent>
                Yes! Underleaf features a built-in Source View mode that lets you toggle between your visual block canvas
                and the underlying document markup whenever you want to inspect or copy it.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="export">
              <AccordionTrigger>What format can I export?</AccordionTrigger>
              <AccordionContent>
                Underleaf compiles your document into a crisp, high-resolution vector PDF with professional document typography.
                You can also export to fully formatted DOCX with headings, tables, headers, and page numbers.
                Adjust paper size (A4, US Letter, Legal), margins, and compression before download.
                You can preview the compiled PDF directly alongside your editor canvas before downloading.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="export-docx">
              <AccordionTrigger>Can I export to Word?</AccordionTrigger>
              <AccordionContent>
                Yes! Underleaf supports DOCX export with full formatting — headings, tables, headers, footers, and page numbers are all preserved.
                DOCX export is available on Premium and Ultra plans.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="collaborate">
              <AccordionTrigger>Can I collaborate with others?</AccordionTrigger>
              <AccordionContent>
                Yes. You can share documents by email with view, comment, or edit permissions, or generate a shareable link in one click.
                Threaded comments are pinned to specific blocks for clear feedback.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="import">
              <AccordionTrigger>Can I import existing documents?</AccordionTrigger>
              <AccordionContent>
                Yes! You can import .docx files, extract text from PDFs, or drop in code files with auto-detected languages.
                Drag and drop files straight onto your dashboard to get started instantly.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="ai-models">
              <AccordionTrigger>What AI models does the agent use?</AccordionTrigger>
              <AccordionContent>
                The AI agent supports OpenAI and Gemini models. You can choose which model to use for each session,
                or bring your own API key to access the most capable models.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="cost">
              <AccordionTrigger>Is Underleaf free?</AccordionTrigger>
              <AccordionContent>
                Underleaf has a free plan with up to 50 blocks, 30 images per document, and 10 saved documents.
                Premium at ₹99/month unlocks unlimited blocks, unlimited images, DOCX export, and custom templates — with a 7-day free trial.
                Ultra (coming soon) offers 10× higher AI limits, white-label PDFs, and dedicated support.
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>

        {/* Call to Action Section */}
        <CTASection
          badge={{ text: "Start Writing" }}
          title="Ready to compile your next document?"
          description="No LaTeX setup. No formatting hell. Just drag blocks, write content, and get a gorgeous PDF in seconds."
        >
          <WaitlistCta />
        </CTASection>

      </main>

      <footer className="relative z-10 w-full max-w-5xl px-6 py-16 mx-auto">
        <div className="relative w-full text-foreground mb-12">
          <div className="w-full h-32 md:h-48 flex items-end select-none">
            <FluidGradientText text="Underleaf" />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-12">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-foreground/80 font-pixel uppercase tracking-wider">Product</h4>
            <ul className="space-y-2">
              <li><a href="#pricing" className="text-xs text-foreground/50 hover:text-foreground transition-colors cursor-pointer">Pricing</a></li>
              <li><a className="text-xs text-foreground/50 hover:text-foreground transition-colors cursor-pointer">Changelog</a></li>
              <li><a href="mailto:contact@underleaf.xyz" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Contact</a></li>
              <li><a href="mailto:support@underleaf.xyz" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Support</a></li>
            </ul>
          </div>
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-foreground/80 font-pixel uppercase tracking-wider">Resources</h4>
            <ul className="space-y-2">
              <li><Link to="/help" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Help Center</Link></li>
              <li><Link to="/blog" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Blog</Link></li>
            </ul>
          </div>
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-foreground/80 font-pixel uppercase tracking-wider">Legal</h4>
            <ul className="space-y-2">
              <li><Link to="/privacy" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Privacy Policy</Link></li>
              <li><Link to="/terms" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Terms of Service</Link></li>
            </ul>
          </div>
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-foreground/80 font-pixel uppercase tracking-wider">Social</h4>
            <ul className="space-y-2">
              <li><a href="https://x.com/underleafapp" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Twitter</a></li>
              <li><a href="https://github.com/underleafapp" className="text-xs text-foreground/50 hover:text-foreground transition-colors">GitHub</a></li>
              <li><a href="https://instagram.com/underleafapp" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Instagram</a></li>
            </ul>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-8 border-t border-border/50">
          <div className="flex items-center gap-4 text-xs text-foreground/40 font-pixel">
            <span>&copy; {new Date().getFullYear()} Underleaf. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-2">
            <a href="https://x.com/underleafapp" className="size-7 flex items-center justify-center rounded-lg text-foreground/40 hover:text-foreground hover:bg-foreground/5 transition-colors">
              <TwitterLogo weight="fill" className="size-3.5" />
            </a>
            <a href="https://github.com/underleafapp" className="size-7 flex items-center justify-center rounded-lg text-foreground/40 hover:text-foreground hover:bg-foreground/5 transition-colors">
              <GithubLogo weight="fill" className="size-3.5" />
            </a>
            <a href="https://instagram.com/underleafapp" className="size-7 flex items-center justify-center rounded-lg text-foreground/40 hover:text-foreground hover:bg-foreground/5 transition-colors">
              <InstagramLogo weight="fill" className="size-3.5" />
            </a>
          </div>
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
              A native macOS app built for Apple Silicon — run code inline, full keyboard control, auto-updating.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="p-4 rounded-xl border bg-muted/40">
              <div className="grid grid-cols-2 gap-2 text-[0.7rem] text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <CodeSimpleIcon className="size-3 text-primary shrink-0" />
                  Run Code Inline
                </div>
                <div className="flex items-center gap-1.5">
                  <LightningIcon className="size-3 text-primary shrink-0" />
                  Apple Silicon Native
                </div>
                <div className="flex items-center gap-1.5">
                  <CommandIcon className="size-3 text-primary shrink-0" />
                  Full Keyboard Control
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckIcon className="size-3 text-primary shrink-0" weight="regular" />
                  Auto-Updating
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
