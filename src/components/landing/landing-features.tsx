import { Fragment, type ElementType, type ReactNode } from "react"
import { ChartBarIcon, FunctionIcon, ImageSquareIcon, QuotesIcon } from "@underleaf/document-export/product-icons"
import { HistoryArt, LiveArt, MarkdownArt } from "@/components/landing/feature-art"
import { BrowserArt, ShareArt, ViewsArt } from "@/components/landing/agent-docs-art"
import { StyleDemo } from "@/components/landing/style-demo/style-demo"
import { ImportExport } from "@/components/landing/import-export"
import { LandingCard, TONES, type Tone } from "@/components/landing/landing-card"
import { Reveal } from "@/components/landing/motion"
import { GalleryPicture, MatchPicture } from "@/components/landing/story/story-sections"
import { cn } from "@/lib/utils"
import { FEATURES, PROMISES } from "@/components/landing/landing-copy"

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
        <Icon className="size-[0.52em]" strokeWidth={2.3} />
      </span>
      {label}
    </span>
  )
}


/** The headline with its colored words, and three plain promises under it. */
function Essentials() {
  return (
    <div className="w-full">
      <Reveal as="h2" className="max-w-5xl font-display text-[clamp(2.25rem,4.6vw,3.9rem)] leading-[1.12] font-normal tracking-[-0.02em] text-foreground text-balance">
        Your agent brings the{" "}
        {INKED.slice(0, 3).map((item, index) => (
          <Fragment key={item.label}><span className="whitespace-nowrap"><Inked {...item} />{index < 2 ? "," : ""}</span>{" "}</Fragment>
        ))}
        and <span className="whitespace-nowrap"><Inked {...INKED[3]!} />.</span> Underleaf sets the page.
      </Reveal>
      <div className="mt-12 grid gap-8 md:mt-16 md:grid-cols-3 md:gap-10">
        {PROMISES.map((promise) => (
          <Reveal key={promise.title}>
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

/** A feature card, its words from FEATURES. */
function Card({ id, tone, art, className, artClassName }: { id: keyof typeof FEATURES; tone: Tone; art: ReactNode; className?: string; artClassName?: string }) {
  const feature = FEATURES[id]
  return (
    <LandingCard className={className} label={feature.label} tone={tone} title={feature.title} art={art} artClassName={artClassName}>
      {feature.body}
    </LandingCard>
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
        <Card id="agent" tone="violet" className="md:col-span-2" art={<Cropped height="h-[420px] md:h-[560px]"><GalleryPicture /></Cropped>} artClassName="pb-0 md:pb-0" />
        <Card id="share" tone="sky" art={<ShareArt />} />
        <Card id="views" tone="green" art={<ViewsArt />} />
        <Card id="browser" tone="orange" art={<BrowserArt />} />
        <Card id="live" tone="violet" art={<div className="w-full max-w-[420px]"><LiveArt /></div>} />
        <Card id="markdown" tone="green" art={<div className="w-full max-w-[420px]"><MarkdownArt /></div>} />
        <Card id="history" tone="amber" art={<div className="w-full max-w-[420px]"><HistoryArt /></div>} />
        <Card id="look" tone="rose" art={<div className="w-full max-w-[440px]"><StyleDemo /></div>} />
        <Card id="pdf" tone="teal" art={<Cropped height="h-[300px] md:h-[340px]"><div className="mx-auto w-[150%] origin-top-left scale-[0.667]"><MatchPicture /></div></Cropped>} artClassName="pb-0 md:pb-0" />
        <Card id="files" tone="sky" className="md:col-span-2" art={<ImportExport />} />
      </div>
    </section>
  )
}
