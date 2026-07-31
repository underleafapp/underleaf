import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import { isTauri } from "@/lib/is-tauri"
import { getInitialAuthCheck, claimSession } from "@/lib/auth"
import { useState, useEffect } from "react"
import {
  ArrowRightIcon,
  CheckIcon,
  UserPlusIcon,
  LightningIcon,
  CursorIcon,
  FileTextIcon,
  StackSimpleIcon,
  CodeSimpleIcon,
  CalculatorIcon,
  ChartBarHorizontalIcon,
  BookOpenIcon,
  TableIcon,
  ImageIcon,
  BriefcaseIcon,
  GraduationCapIcon,
  GitForkIcon,
  UserIcon,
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
  EyeIcon,
  CropIcon,
  CommandIcon,
  FileDocIcon,
  RulerIcon,
  ScanIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { motion } from "motion/react"

import { useAuth } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { PixelHero } from "@/components/ui/pixel-perfect-hero"
import { MacbookScroll } from "@/components/ui/macbook-scroll"
import { MultiStepLoader } from "@/components/ui/multi-step-loader"
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { cn } from "@/lib/utils"
import { FluidGradientText } from "@/components/fluid-gradient-text"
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
          .catch(() => null)
      : getInitialAuthCheck())

    if (user) {
      const me = await fetch("/api/auth/me", { credentials: "same-origin" })
        .then(async (r) => {
          if (!r.ok) return { user: null, waitlist: null }
          return r.json() as Promise<{ user: unknown; waitlist: { access_granted: boolean } }>
        })
        .catch(() => ({ user: null, waitlist: null }))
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
    description: "Info, warning, tip, danger, and note banners that highlight what matters.",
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
    description: "Term/definition pairs for glossaries, in inline or card format.",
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
    description: "Link to figures, tables, or sections with automatic numbering.",
  },
  {
    id: "bibliography",
    icon: BooksIcon,
    title: "Bibliography",
    description: "Full citations with author, title, DOI, and URL, auto-formatted.",
  },
  {
    id: "problem",
    icon: LightbulbIcon,
    title: "Problem/Solution",
    description: "Numbered problems with separate solutions, perfect for assignments.",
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
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [position, setPosition] = useState<number | null>(null)
  const [showSignIn, setShowSignIn] = useState(false)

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
        const joinRes = await fetch("/api/waitlist/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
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
  const [downloadOpen, setDownloadOpen] = useState(false)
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
          <Link
            to="/pricing"
            className="hidden sm:inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors"
          >
            Pricing
          </Link>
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
                Pick a pre-built template such as Lab Report, Research Paper, or Resume, or start from scratch.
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
                Compile to PDF or DOCX and adjust paper size and margins before you export.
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
              { icon: BookOpenIcon, title: "Lab Report", description: "Abstract, methods, results, references. Academic-ready." },
              { icon: FileTextIcon, title: "Research Paper", description: "Structured sections with auto-bibliography." },
              { icon: BriefcaseIcon, title: "Resume", description: "Professional layout with skills and experience." },
              { icon: GraduationCapIcon, title: "Thesis Chapter", description: "Full chapter scaffold with headings and TOC." },
            ].map((t) => (
              <div key={t.title} className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5 hover:bg-card/60 transition-colors">
                <t.icon className="size-5 text-primary" weight="regular" />
                <h3 className="text-sm font-semibold text-foreground">{t.title}</h3>
                <p className="text-[0.65rem] text-muted-foreground leading-relaxed">{t.description}</p>
              </div>
            ))}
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

          <div className="flex flex-wrap justify-center gap-2">
            {BLOCK_TYPES_SHOWCASE.map((block) => (
              <div
                key={block.id}
                title={block.description}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card/40 text-xs text-foreground/70 hover:bg-card/60 hover:text-foreground transition-colors"
              >
                <block.icon className="size-3.5 text-primary shrink-0" weight="regular" />
                {block.title}
              </div>
            ))}
          </div>
        </div>

        {/* Import, Export & Images Section */}
        <div className="w-full max-w-4xl mx-auto mt-24 md:mt-48">
          <div className="relative mb-12">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
                Import, Export &amp; Images
              </span>
            </div>
          </div>

          <p className="text-center text-xs sm:text-sm text-muted-foreground max-w-xl mx-auto mb-10 leading-relaxed">
            Bring in existing work, export it your way, and let the editor handle images for you.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <FileDocIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">DOCX Export</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Download as a fully formatted Word document with headings, tables, headers, footers, and page numbers.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <LightningIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">PDF Compression</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Shrink your PDF file size with a quality slider, great for submitting to portals with size limits.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <RulerIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Paper Size &amp; Margins</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                A4, US Letter, Legal, and more, from compact to wide margins.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <FileTextIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Import .docx, PDF &amp; Code</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Convert Word documents and PDFs into editable blocks, with auto-detected code languages.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <UploadSimpleIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Drag &amp; Drop Everything</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Drop files or images straight onto your canvas and start editing instantly.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <CursorIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">AI Descriptions</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Auto-generate captions from your images with a single click.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <ScanIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Image Vision</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Understands screenshots, photos, and scanned pages, extracting content straight into your document.
              </p>
            </div>
            <div className="rounded-2xl bg-card/40 backdrop-blur-xs p-5 space-y-2.5">
              <CropIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Crop &amp; Style</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                Built-in cropping, borders, and rounded corners without external tools.
              </p>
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
              Describe changes in English and the AI builds, rewrites,
              <br />
              and fixes your document so you don&apos;t have to.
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border bg-card/20 backdrop-blur-xs p-5 space-y-2.5">
              <CursorIcon className="size-5 text-primary" weight="regular" />
              <h3 className="text-sm font-semibold text-foreground">Describe in English</h3>
              <p className="text-[0.65rem] text-muted-foreground leading-relaxed">
                &ldquo;Make this a two-column layout&rdquo; or &ldquo;Add a bibliography from these references&rdquo;. The AI understands.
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
                Highlight text to rewrite, fix grammar, summarize, or make it formal, without opening chat.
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
                    A native macOS app built for Apple Silicon that runs code inline (Python, JavaScript, C, C++, Rust, Go), with full keyboard control, automatic updates, and native menu bar integration.
                  </p>
                </div>
              }
            />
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
                Your documents, uploaded images, and version history are stored securely in the cloud with live sync.
                Every edit auto-saves continuously, and version snapshots are created automatically so you can undo
                or restore past progress at any time.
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
                Yes! Underleaf supports DOCX export with full formatting, preserving headings, tables, headers, footers, and page numbers.
                DOCX export is available on Premium and Ultra plans.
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
                Premium users get higher daily limits and continued access when the shared promotional pool is exhausted.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="cost">
              <AccordionTrigger>Is Underleaf free?</AccordionTrigger>
              <AccordionContent>
                Underleaf has a free plan with up to 50 blocks, 30 images per document, and 10 saved documents.
                Premium at ₹99/month unlocks unlimited blocks, unlimited images, DOCX export, and custom templates, with a 7-day free trial.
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
              <li><Link to="/pricing" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Pricing</Link></li>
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
              A native macOS app built for Apple Silicon with inline code, full keyboard control, and auto-updating.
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
