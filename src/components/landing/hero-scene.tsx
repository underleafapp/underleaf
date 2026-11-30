import { HeroDemo } from "@/components/landing/hero-demo/hero-demo"
import { Reveal } from "@/components/landing/motion"

/** The hero's product demo. */
export function HeroScene() {
  return (
    <div className="relative z-10 mx-auto w-full max-w-[1000px]">
      <Reveal delay={100} role="region" aria-label="Underleaf editor demo: watch your agent add a section, or click to try the tabs, the page and the agent yourself">
        <HeroDemo />
      </Reveal>
    </div>
  )
}
