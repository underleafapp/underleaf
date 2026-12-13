import type { ReactNode } from "react"
import { SparkleIcon } from "@phosphor-icons/react"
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

const AGENTS = ["Claude", "Codex", "Antigravity", "OpenCode"]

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
          <Reveal className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full bg-white py-1 pr-3.5 pl-1 text-[13px] text-muted-foreground shadow-[0_0_0_1px_rgb(15_15_25/0.08),0_1px_2px_rgb(15_15_25/0.05)]">
            <span className="flex size-6 items-center justify-center rounded-full bg-[#7b68e0] text-white">
              <SparkleIcon className="size-3.5" weight="fill" />
            </span>
            <span>Works with {AGENTS.map((name, index) => (
              <span key={name}>
                <span className="font-medium text-foreground">{name}</span>
                {index < AGENTS.length - 2 ? ", " : index === AGENTS.length - 2 ? " and " : ""}
              </span>
            ))}</span>
          </Reveal>

          <Reveal as="h1" delay={120} className="max-w-4xl font-display text-[clamp(2.75rem,6.4vw,5.5rem)] font-normal leading-[1.02] tracking-[-0.02em] text-foreground text-balance">
            Let your agent write it.<br className="max-sm:hidden" /> Get a <span className="text-[#d96a2b]">finished page.</span>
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
