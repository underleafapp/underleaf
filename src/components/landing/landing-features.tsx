import { Fragment, type ElementType, type ReactNode } from "react"
import { ChartBarIcon, FunctionIcon, ImageSquareIcon, QuotesIcon } from "@phosphor-icons/react"
import { HistoryArt, LiveArt, MarkdownArt } from "@/components/landing/feature-art"
import { StyleDemo } from "@/components/landing/style-demo/style-demo"
import { ImportExport } from "@/components/landing/import-export"
import { LandingCard, TONES, type Tone } from "@/components/landing/landing-card"
import { Reveal } from "@/components/landing/motion"
import { GalleryPicture, MatchPicture, OnboardingPicture } from "@/components/landing/story/story-sections"
import { cn } from "@/lib/utils"

const INKED: ReadonlyArray<{ label: string; tone: Tone; icon: ElementType }> = [
  { label: "equations", tone: "violet", icon: FunctionIcon },
  { label: "figures", tone: "sky", icon: ImageSquareIcon },
  { label: "citations", tone: "orange", icon: QuotesIcon },
  { label: "charts", tone: "green", icon: ChartBarIcon },
]

/** A word of the headline with its own small colored tile, like an app's icon beside its name. */
function Inked({ label, tone, icon: Icon }: { label: string; tone: Tone; icon: ElementType }) {
  return (
    <span className={cn("inline-flex items-baseline gap-[0.18em] whitespace-nowrap", TONES[tone].ink)}>
      <span className={cn("inline-flex size-[0.8em] translate-y-[0.08em] items-center justify-center self-center rounded-[0.2em] text-white shadow-[inset_0_-0.04em_0_rgb(0_0_0/0.15)]", TONES[tone].tile)}>
        <Icon className="size-[0.52em]" weight="bold" />
      </span>
      {label}
    </span>
  )
}

const PROMISES: ReadonlyArray<{ title: string; body: string }> = [
  { title: "Laid out as you type", body: "Every page looks the way it will print, from the first line. No compile step and no surprises in the PDF." },
  { title: "The AI you already pay for", body: "Claude, Codex, Antigravity or OpenCode, signed in with your own account. Underleaf sets them up for you." },
  { title: "Files, not accounts", body: "Documents are files on your computer, with every version kept beside them. Nothing is uploaded." },
]

/** The headline with its colored words, and three plain promises under it. */
function Essentials() {
  return (
    <div className="w-full">
      <Reveal as="h2" className="max-w-5xl font-display text-[clamp(2.25rem,4.6vw,3.9rem)] leading-[1.12] font-normal tracking-[-0.02em] text-foreground text-balance">
        A writing desk that handles the{" "}
        {INKED.slice(0, 3).map((item, index) => (
          <Fragment key={item.label}><span className="whitespace-nowrap"><Inked {...item} />{index < 2 ? "," : ""}</span>{" "}</Fragment>
        ))}
        and <Inked {...INKED[3]!} /> for you.
      </Reveal>
      <div className="mt-12 grid gap-8 md:mt-16 md:grid-cols-3 md:gap-10">
        {PROMISES.map((promise, index) => (
          <Reveal key={promise.title} delay={index * 120}>
            <h3 className="text-lg font-medium text-foreground">{promise.title}</h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground text-pretty">{promise.body}</p>
          </Reveal>
        ))}
      </div>
    </div>
  )
}

/** Fades the foot of a tall picture into its tray, so it reads as a page that carries on. */
function Cropped({ children, height }: { children: ReactNode; height: string }) {
  return (
    <div className={cn("relative w-full overflow-hidden", height)} style={{ maskImage: "linear-gradient(to bottom, black 70%, transparent)" }}>
      {children}
    </div>
  )
}

/**
 * The feature grid: one wide card, then pairs, then one wide card again,
 * each with a label, a line and the thing itself.
 */
export function LandingFeatures() {
  return (
    <section id="features" className="w-full scroll-mt-28">
      <Essentials />

      <div className="mt-16 grid gap-4 md:mt-20 md:grid-cols-2 md:gap-5">
        <LandingCard
          className="md:col-span-2"
          label="Page"
          tone="orange"
          title="Set like a journal page."
          art={<Cropped height="h-[420px] md:h-[560px]"><GalleryPicture /></Cropped>}
          artClassName="pb-0 md:pb-0"
        >
          Numbered, cross-referenced and set like a journal page, whether you write them or your AI does.
        </LandingCard>

        <LandingCard label="Agent" tone="violet" title="Use the AI you already pay for." art={<OnboardingPicture />}>
          Pick Claude, Codex, Antigravity or OpenCode the first time you open Underleaf. It installs the ones you choose and signs you in.
        </LandingCard>

        <LandingCard label="Live" tone="sky" title="Write alongside your agent." art={<div className="w-full max-w-[420px]"><LiveArt /></div>} delay={120}>
          Watch its edits land on the page as it makes them, and keep typing while it works.
        </LandingCard>

        <LandingCard label="Markdown" tone="green" title="Type Markdown, get the page." art={<div className="w-full max-w-[420px]"><MarkdownArt /></div>}>
          Markdown becomes the finished page as you type or paste it. Your agent writes the same Markdown, so you both work on the same text.
        </LandingCard>

        <LandingCard label="History" tone="amber" title="Every version, kept." art={<div className="w-full max-w-[420px]"><HistoryArt /></div>} delay={120}>
          Every change, yours or your agent’s, is saved. Go back to any version in one click.
        </LandingCard>

        <LandingCard label="Look" tone="rose" title="Change the whole look at once." art={<div className="w-full max-w-[440px]"><StyleDemo /></div>}>
          Pick a typeface, a color and a layout in the side panel, and every page follows.
        </LandingCard>

        <LandingCard label="PDF" tone="teal" title="The page on screen is the PDF." art={<Cropped height="h-[300px] md:h-[340px]"><div className="mx-auto w-[150%] origin-top-left scale-[0.667]"><MatchPicture /></div></Cropped>} artClassName="pb-0 md:pb-0" delay={120}>
          The editor and the PDF come from the same layout, so what you see is exactly what prints.
        </LandingCard>

        <LandingCard className="md:col-span-2" label="Files" tone="sky" title="Bring it in, take it out." art={<ImportExport />}>
          Paste Markdown, drop in images, import a BibTeX library or an Underleaf file. Take out a PDF, or the file itself with its images.
        </LandingCard>
      </div>
    </section>
  )
}
