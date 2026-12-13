import type { ReactNode } from "react"
import { Reveal } from "@/components/landing/motion"

interface LandingHeroProps {
  /** The calls to action under the headline. */
  children?: ReactNode
  /** The product demo, set on the same sheet just below the text. */
  scene?: ReactNode
}

/** The sunrise behind the top of the sheet: amber, coral, lilac and sky fading into white. */
const SUNRISE =
  "radial-gradient(ellipse 70rem 26rem at 50% -8rem, oklch(0.88 0.1 85) 0%, oklch(0.82 0.13 52 / 0.8) 24%, oklch(0.84 0.1 20 / 0.6) 44%, oklch(0.87 0.08 330 / 0.42) 62%, oklch(0.91 0.055 245 / 0.3) 78%, transparent 100%)"

/**
 * The hero: one white sheet laid on the desk, with the headline, the calls to
 * action and the product demo in a soft tray at its foot.
 */
export function LandingHero({ children, scene }: LandingHeroProps) {
  return (
    <section className="relative w-full px-3 pt-3 sm:px-6 sm:pt-6">
      <div
        className="relative mx-auto w-full max-w-[82rem] overflow-hidden rounded-[28px] bg-white shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)]"
        style={{ backgroundImage: SUNRISE, backgroundRepeat: "no-repeat" }}
      >
        <div className="flex flex-col items-center gap-5 px-5 pt-28 text-center sm:px-8 md:pt-36">
          <Reveal as="h1" delay={120} className="max-w-4xl font-display text-[clamp(2.75rem,6.4vw,5.5rem)] font-normal leading-[1.02] tracking-[-0.02em] text-foreground text-balance">
            Let your agent write it.<br className="max-sm:hidden" /> Get a <span className="landing-ink">finished page.</span>
          </Reveal>

          <Reveal as="p" delay={240} className="max-w-xl text-base leading-relaxed text-muted-foreground text-balance sm:text-lg">
            Underleaf is a document editor for Mac, Windows and Linux. Your AI writes, and every page comes out ready to print.
          </Reveal>

          {children && <Reveal delay={360} className="pt-1">{children}</Reveal>}

          <Reveal as="p" delay={420} className="text-sm text-muted-foreground">
            Free and open source <span aria-hidden className="mx-1 text-foreground/25">·</span> No account
          </Reveal>
        </div>

        {scene && <div className="px-2 pt-12 sm:px-6 md:px-12 md:pt-16">{scene}</div>}
      </div>
    </section>
  )
}
