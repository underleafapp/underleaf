import type { ReactNode } from "react"
import { ChipiGlyph, PageGlyph } from "@/components/landing/hero-icons"
import { cn } from "@/lib/utils"
import { HERO_LINE } from "@/components/landing/landing-copy"
import "./landing-motion.css"

interface LandingHeroProps {
  /** The calls to action under the headline. */
  children?: ReactNode
  /** The product demo, set on the same sheet just below the text. */
  scene?: ReactNode
}

/** A word of the headline in its own color, after a small drawn icon. */
function Word({ ink, icon, iconClass, children }: { ink: string; icon: ReactNode; iconClass?: string; children: ReactNode }) {
  return (
    <span className={cn("whitespace-nowrap", ink)}>
      <span className="mr-[0.12em] inline-block size-[0.86em] -translate-y-[0.05em] align-middle"><span className={cn("block size-full", iconClass)}>{icon}</span></span>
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
        <div className="relative flex flex-col items-center gap-5 px-5 pt-28 text-center sm:px-8 md:pt-36">
          <h1 className="max-w-4xl font-display text-[clamp(2.25rem,6.4vw,5.75rem)] max-[360px]:text-[2rem] font-normal leading-[1.04] tracking-[-0.02em] text-foreground text-balance">
            <span className="hero-enter inline-block whitespace-nowrap">The <Word ink="text-[#d96a2b]" icon={<PageGlyph className="size-full rotate-[4deg]" />}>document</Word> tool</span><br className="max-sm:hidden" />{" "}
            <span className="hero-enter inline-block whitespace-nowrap [--enter-delay:120ms]">for every <Word ink="text-[#6b58d3]" iconClass="hero-chipi-flip" icon={<ChipiGlyph className="size-full -rotate-[5deg]" />}>agent.</Word></span>
          </h1>

          <p className="hero-enter-soft [--enter-delay:320ms] max-w-xl text-base leading-relaxed text-muted-foreground text-balance sm:text-lg">
            {HERO_LINE}
          </p>

          {children && <div className="hero-enter-soft [--enter-delay:420ms] pt-1">{children}</div>}

          <p className="hero-enter-soft [--enter-delay:480ms] text-sm text-muted-foreground">
            Free and open source <span aria-hidden className="mx-1 text-foreground/25">·</span> Works with any agent
          </p>
        </div>

        {scene && <div className="relative px-2 pt-14 sm:px-6 md:px-12 md:pt-20">{scene}</div>}
      </div>
    </section>
  )
}
