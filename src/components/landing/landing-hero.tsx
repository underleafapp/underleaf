import type { ReactNode } from "react"
import { Reveal } from "@/components/landing/motion"

interface LandingHeroProps {
  /** The calls to action under the headline. */
  children?: ReactNode
  /** The product demo, set on the same panel just below the text. */
  scene?: ReactNode
}

/** The hero: headline, calls to action and the product demo on one panel. */
export function LandingHero({ children, scene }: LandingHeroProps) {
  return (
    <section className="relative w-full overflow-hidden max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] rounded-[28px] max-sm:rounded-none border border-[rgb(15_15_25/0.07)] dark:border-white/8 bg-[oklch(0.945_0_0)] dark:bg-[oklch(0.155_0_0)]">
      <div className="flex flex-col items-center text-center px-4 sm:px-6 pt-12 md:pt-16 gap-4 md:gap-5">
        <Reveal delay={40}>
          <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-16 md:size-20 drop-shadow-[0_1px_1px_rgb(0_0_0/0.08)] drop-shadow-[0_8px_16px_rgb(0_0_0/0.10)]" />
        </Reveal>

        <Reveal as="h1" delay={220} className="font-display text-4xl sm:text-6xl md:text-7xl font-normal text-foreground text-balance">
          Let your agent write it.
          <br />
          Get a finished page.
        </Reveal>

        <Reveal as="p" delay={340} className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed text-balance">
          Your agent writes faster in Underleaf, and uses less of your plan, than it does in LaTeX or Word.
          <br />
          Free, private, no account.
        </Reveal>

        {children && <Reveal delay={460} className="pt-1">{children}</Reveal>}
      </div>

      {scene && <div className="px-2 sm:px-6 md:px-10 pt-10 md:pt-14">{scene}</div>}
    </section>
  )
}
