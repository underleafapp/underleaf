import type { ReactNode } from "react"
import { Reveal } from "@/components/landing/motion"

interface LandingHeroProps {
  /** The calls to action under the headline. */
  children?: ReactNode
  /** The product picture, set large below the text. */
  scene?: ReactNode
}

/** The opening: a very large line, one sentence, the install button, then the app. */
export function LandingHero({ children, scene }: LandingHeroProps) {
  return (
    <section className="relative w-full overflow-hidden max-sm:-mx-4 max-sm:w-[calc(100%+2rem)]">
      <div className="flex flex-col items-center text-center px-4 sm:px-6 pt-10 md:pt-16 gap-5 md:gap-7">
        <Reveal>
          <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-16 md:size-24 drop-shadow-[0_1px_1px_rgb(0_0_0/0.08)] drop-shadow-[0_10px_20px_rgb(0_0_0/0.12)]" />
        </Reveal>

        <Reveal as="h1" delay={220} className="font-display font-normal text-foreground text-balance text-[clamp(3.25rem,9vw,8rem)] leading-[0.98] tracking-[-0.025em]">
          Documents
          <br />
          worth keeping.
        </Reveal>

        <Reveal as="p" delay={420} className="max-w-3xl text-xl md:text-3xl leading-snug text-foreground/70 text-balance">
          Underleaf is a Mac app for papers, reports and notes that look beautiful from the first word.
        </Reveal>

        {children && <Reveal delay={600} className="pt-2">{children}</Reveal>}
      </div>

      {scene && <div className="px-2 sm:px-6 md:px-10 pt-14 md:pt-20">{scene}</div>}
    </section>
  )
}
