import type { ElementType } from "react"
import { ChartBarIcon, FunctionIcon, QuotesIcon } from "@underleaf/document-export/product-icons"
import { StartCta } from "@/components/landing/start-cta"
import { TONES, type Tone } from "@/components/landing/landing-card"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

const TILES: ReadonlyArray<{ icon: ElementType; tone: Tone }> = [
  { icon: FunctionIcon, tone: "violet" },
  { icon: QuotesIcon, tone: "orange" },
  { icon: ChartBarIcon, tone: "green" },
]

/** The close: a dock of tiles, one large line and the install button, with two suns setting at the sides. */
export function CommunityCta() {
  return (
    <section className="relative w-full overflow-hidden rounded-[28px] bg-white px-6 py-20 text-center shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:py-28">
      <div aria-hidden className="pointer-events-none absolute -left-24 top-10 size-72 rounded-full bg-[radial-gradient(circle_at_40%_40%,#f3a64f,#e0583a_55%,transparent_72%)] opacity-70 blur-2xl md:-left-16" />
      <div aria-hidden className="pointer-events-none absolute -right-24 bottom-0 size-80 rounded-full bg-[radial-gradient(circle_at_60%_60%,#9b8cf0,#6fb3ea_55%,transparent_72%)] opacity-60 blur-2xl md:-right-16" />

      <div className="relative flex flex-col items-center">
        <Reveal className="flex items-center gap-1.5 rounded-[18px] bg-[#1f1e1c] p-1.5 shadow-[0_10px_30px_rgb(0_0_0/0.18)]">
          <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-12" />
          {TILES.map(({ icon: Icon, tone }) => (
            <span key={tone} className={cn("flex size-12 items-center justify-center rounded-[12px] text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.15)]", TONES[tone].tile)}>
              <Icon className="size-6" strokeWidth={2.3} />
            </span>
          ))}
        </Reveal>
        <Reveal as="h2" className="mt-8 font-display text-[clamp(2.5rem,6vw,4.75rem)] leading-[1.04] font-normal tracking-[-0.02em] text-foreground text-balance">
          Free. Private. Yours.
        </Reveal>
        <Reveal as="p" className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground text-balance">
          The document tool for every agent. Your documents stay on your computer until you share one.
        </Reveal>
        <Reveal className="mt-8">
          <StartCta />
        </Reveal>
        <Reveal as="p" className="mt-4 text-sm text-muted-foreground">
          Works with any agent <span aria-hidden className="mx-1 text-foreground/25">·</span> Mac, Windows and Linux <span aria-hidden className="mx-1 text-foreground/25">·</span> Free and open source
        </Reveal>
      </div>
    </section>
  )
}
