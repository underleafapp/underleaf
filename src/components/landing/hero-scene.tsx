import { HeroDemo } from "@/components/landing/hero-demo/hero-demo"
import { Reveal } from "@/components/landing/motion"
import { TemplatePage } from "@/components/landing/template-page"

/** The hero's product demo, with two printed pages tucked behind it like sheets on a desk. */
export function HeroScene() {
  return (
    <div className="relative z-10 mx-auto w-full max-w-[1000px]">
      <Reveal delay={260} tilt={-7} className="pointer-events-none absolute top-10 -left-[200px] hidden w-[280px] lg:block xl:-left-[230px]">
        <div className="-rotate-[7deg]"><TemplatePage variant="conference" /></div>
      </Reveal>
      <Reveal delay={340} tilt={6} className="pointer-events-none absolute top-24 -right-[200px] hidden w-[280px] lg:block xl:-right-[230px]">
        <div className="rotate-[6deg]"><TemplatePage variant="thesis" /></div>
      </Reveal>
      <Reveal delay={100} className="relative" role="region" aria-label="Underleaf editor demo: watch your agent add a section, or click to try the tabs, the page and the agent yourself">
        <HeroDemo />
      </Reveal>
    </div>
  )
}
