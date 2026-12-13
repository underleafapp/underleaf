import type { ElementType, ReactNode } from "react"
import { FileTextIcon, SparkleIcon } from "@phosphor-icons/react"
import { TONES, type Tone } from "@/components/landing/landing-card"
import { cn } from "@/lib/utils"
import { Reveal } from "@/components/landing/motion"

interface LandingHeroProps {
  /** The calls to action under the headline. */
  children?: ReactNode
  /** The product demo, set on the same sheet just below the text. */
  scene?: ReactNode
}

/** A ruled grid on the top of the sheet, fading out before the demo, like graph paper. */
const RULED = {
  backgroundImage: [
    "linear-gradient(to right, rgb(15 15 25 / 0.05) 1px, transparent 1px)",
    "linear-gradient(to bottom, rgb(15 15 25 / 0.05) 1px, transparent 1px)",
  ].join(", "),
  backgroundSize: "40px 40px",
  backgroundPosition: "center top",
  maskImage: "linear-gradient(to bottom, black, transparent 85%)",
}

/** A word of the headline in its own color, after a small tile with its icon. */
function Word({ tone, icon: Icon, children }: { tone: Tone; icon: ElementType; children: ReactNode }) {
  return (
    <span className={cn("whitespace-nowrap", TONES[tone].ink)}>
      <span className={cn("mr-[0.14em] inline-flex size-[0.78em] -translate-y-[0.06em] items-center justify-center rounded-[0.2em] align-middle text-white shadow-[inset_0_-0.05em_0_rgb(0_0_0/0.15),0_0.06em_0.16em_rgb(0_0_0/0.12)]", TONES[tone].tile, tone === "violet" ? "-rotate-[6deg]" : "rotate-[5deg]")}>
        <Icon className="size-[0.5em]" weight="fill" />
      </span>
      {children}
    </span>
  )
}

/**
 * The hero: one white sheet laid on the desk, with the headline, the calls to
 * action and the product demo at its foot, two printed pages behind it.
 */
export function LandingHero({ children, scene }: LandingHeroProps) {
  return (
    <section className="relative w-full px-3 pt-3 sm:px-6 sm:pt-6">
      <div className="relative mx-auto w-full max-w-[82rem] overflow-hidden rounded-[28px] bg-white shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)]">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[560px]" style={RULED} />

        <div className="relative flex flex-col items-center gap-5 px-5 pt-28 text-center sm:px-8 md:pt-36">
          <Reveal as="h1" delay={120} className="max-w-4xl font-display text-[clamp(2.75rem,6.4vw,5.75rem)] font-medium leading-[1.04] tracking-[-0.02em] text-foreground text-balance">
            Let your <Word tone="violet" icon={SparkleIcon}>agent</Word> write it.<br className="max-sm:hidden" /> Get a <Word tone="orange" icon={FileTextIcon}>finished page.</Word>
          </Reveal>

          <Reveal as="p" delay={240} className="max-w-xl text-base leading-relaxed text-muted-foreground text-balance sm:text-lg">
            Underleaf is a document editor for Mac, Windows and Linux. Your AI writes, and every page comes out ready to print.
          </Reveal>

          {children && <Reveal delay={360} className="pt-1">{children}</Reveal>}

          <Reveal as="p" delay={420} className="text-sm text-muted-foreground">
            Free and open source <span aria-hidden className="mx-1 text-foreground/25">·</span> No account
          </Reveal>
        </div>

        {scene && <div className="relative px-2 pt-14 sm:px-6 md:px-12 md:pt-20">{scene}</div>}
      </div>
    </section>
  )
}
