import { Doodle, Scrawl } from "@/components/landing/doodles"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { HeroDemo } from "@/components/landing/hero-demo/hero-demo"

const HIGHLIGHTS = [
  "Visual canvas",
  "Agent-native CLI & MCP",
  "Live typeset preview",
  "Live co-editing",
  "Version history",
]

/** The hero's product demo, with the page's hand-drawn margin notes around it. */
export function HeroScene() {
  return (
    <div className="relative w-full max-w-6xl -mt-28 md:-mt-44 z-10 max-sm:-mx-4 sm:px-6 pb-10 md:pb-16">
      <div className="relative mx-auto max-w-[1000px]">
        <div className="pointer-events-none hidden lg:block" aria-hidden>
          <div className="absolute -top-12 left-[34%] z-20 flex items-end gap-1 text-foreground/60">
            <Scrawl className="-rotate-3 text-2xl">your agent, writing live</Scrawl>
            <Doodle kind="arrow" className="h-12 w-20 translate-y-8 rotate-[8deg]" />
          </div>
          <Doodle kind="star" className="absolute -right-4 -top-8 z-20 h-10 w-10 text-foreground/60" />
          <Doodle kind="spiral" className="absolute -left-12 top-2 h-14 w-14 text-foreground/40" />
          <div className="absolute -left-36 top-40 z-20 flex flex-col items-center gap-1">
            <div className="flex -space-x-3">
              {["Iris", "Tomas", "Noor"].map((name) => (
                <DoodleAvatar key={name} name={name} className="size-14 rounded-full bg-background" ring={false} />
              ))}
            </div>
            <Scrawl className="rotate-[-6deg] text-2xl">the whole lab</Scrawl>
            <Doodle kind="loop" className="h-6 w-20 text-foreground/40" />
          </div>
          <Doodle kind="burst" className="absolute -right-20 top-[55%] h-10 w-10 text-foreground/40" />
        </div>

        <div aria-label="An agent writes a Results section into an open Underleaf paper while a teammate selects a sentence" role="img">
          <HeroDemo />
        </div>
      </div>

      <div className="relative mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4">
        {HIGHLIGHTS.map((label, index) => (
          <span key={label} className="flex items-center gap-x-3">
            {index > 0 && <Doodle kind="dots" className="size-3 text-foreground/35" />}
            <Scrawl className="text-xl text-foreground/65">{label}</Scrawl>
          </span>
        ))}
      </div>
    </div>
  )
}
