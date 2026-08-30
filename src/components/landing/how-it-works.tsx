import { SectionHeading } from "@/components/landing/section-heading"

function SvgDoc() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-40 h-40 sm:w-48 sm:h-48 text-foreground/70">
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
    <svg viewBox="0 0 96 96" fill="none" className="w-40 h-40 sm:w-48 sm:h-48 text-foreground/70">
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

function SvgPdf() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-40 h-40 sm:w-48 sm:h-48 text-foreground/70">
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

function SvgAi() {
  return (
    <svg viewBox="0 0 96 96" fill="none" className="w-40 h-40 sm:w-48 sm:h-48 text-foreground/70">
      <rect x="8" y="14" width="56" height="52" rx="6" className="fill-foreground/8 stroke-border" stroke="currentColor" strokeWidth="1.5" />
      <rect x="18" y="25" width="34" height="4" rx="2" className="fill-foreground/45" />
      <rect x="18" y="36" width="42" height="3" rx="1.5" className="fill-foreground/25" />
      <rect x="18" y="44" width="30" height="3" rx="1.5" className="fill-foreground/25" />
      <path d="M73 16l2.7 7.3L83 26l-7.3 2.7L73 36l-2.7-7.3L63 26l7.3-2.7L73 16Z" className="fill-primary/20 stroke-primary/60" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M78 48l1.6 4.4L84 54l-4.4 1.6L78 60l-1.6-4.4L72 54l4.4-1.6L78 48Z" className="fill-primary/15 stroke-primary/50" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M64 72h20" stroke="currentColor" strokeWidth="1.5" className="text-primary/50" strokeLinecap="round" />
    </svg>
  )
}

const STEPS = [
  {
    svg: SvgDoc,
    label: "Start from a template",
    description: "Pick a pre-built template or start from scratch.",
  },
  {
    svg: SvgArrange,
    label: "Add & arrange blocks",
    description: "Drop in text, code, math, or charts, and reorder them freely.",
  },
  {
    svg: SvgAi,
    label: "Shape it with AI",
    description: "Ask for a rewrite, a new section, or a formatting pass, then review the proposed changes.",
  },
  {
    svg: SvgPdf,
    label: "Preview & publish",
    description: "See the finished page as you work, then export to PDF, DOCX, Markdown, or HTML.",
  },
]

export function HowItWorks() {
  return (
    <section id="how-it-works" className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="From rough idea to finished work"
        description="A focused workflow for the parts of academic writing that usually take the most time."
      />

      <div className="mt-12 md:mt-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 md:gap-6">
        {STEPS.map((step, index) => (
          <div key={step.label} className="flex flex-col items-center gap-5 text-center">
            <div className="flex items-center justify-center text-foreground/60">
              <step.svg />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
                0{index + 1}
              </p>
              <h3 className="font-display text-base md:text-lg font-medium text-foreground">
                {step.label}
              </h3>
              <p className="text-sm md:text-base text-muted-foreground leading-relaxed max-w-[320px]">
                {step.description}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
