import { Chipi } from "@/features/chipi/chipi"
import { HeroDemo } from "@/components/landing/hero-demo/hero-demo"
import { TemplatePage } from "@/components/landing/template-page"

/** The hero's product demo, with two printed pages tucked behind it like sheets on a desk. */
export function HeroScene() {
  return (
    <div className="relative z-10 mx-auto w-full max-w-[1000px]">
      <div className="pointer-events-none absolute top-10 -left-[200px] hidden w-[280px] lg:block xl:-left-[230px]">
        <div className="-rotate-[7deg]"><TemplatePage variant="conference" /></div>
      </div>
      <div className="pointer-events-none absolute top-24 -right-[200px] hidden w-[280px] lg:block xl:-right-[230px]">
        <div className="rotate-[6deg]"><TemplatePage variant="thesis" /></div>
      </div>
      <div className="relative" role="region" aria-label="Underleaf editor demo: watch your agent add a section, or click to try the tabs, the page and the agent yourself">
        <div aria-hidden className="pointer-events-none absolute -top-7 left-[12%] hidden h-14 w-20 overflow-hidden md:block">
          <Chipi className="ml-2 mt-1 -rotate-6" size={60} tone="brand" mood="curious" />
        </div>
        <HeroDemo />
      </div>
    </div>
  )
}
