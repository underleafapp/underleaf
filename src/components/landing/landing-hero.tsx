import { Doodle, Scrawl, ScribbleUnderline } from "@/components/landing/doodles"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { useEffect, type CSSProperties, type ReactNode } from "react"
import { Reveal } from "@/components/landing/motion"

interface LandingHeroProps {
  children?: ReactNode
}

export function LandingHero({ children }: LandingHeroProps) {
  // The landing page is light-only (see use-light-landing.ts).
  const logo = "/logo-embossed-light.webp"

  // Preload the variant actually shown. This lives on the landing route (not
  // in index.html) so the logo isn't fetched on every page of the SPA.
  useEffect(() => {
    const link = document.createElement("link")
    link.rel = "preload"
    link.as = "image"
    link.type = "image/webp"
    link.href = logo
    document.head.appendChild(link)
    return () => {
      document.head.removeChild(link)
    }
  }, [logo])

  return (
    <section className="relative w-full overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10 hidden md:block text-foreground/45" aria-hidden>
        <Doodle kind="squiggle" float={1} delay={500} className="absolute left-[8%] top-24 h-8 w-32 -rotate-6" />
        <Doodle kind="star" float={3} delay={700} className="absolute right-[14%] top-16 h-9 w-9 text-foreground/50" />
        <Doodle kind="spiral" float={2} delay={900} className="absolute right-[6%] top-[46%] h-14 w-14" />
        <Doodle kind="dots" float={4} className="absolute left-[16%] top-[52%] h-6 w-12" />
        <Doodle kind="zigzag" float={5} delay={1100} className="absolute left-[4%] bottom-16 h-5 w-24 rotate-3" />
        <Doodle kind="heart" float={0} delay={1300} className="absolute right-[22%] bottom-20 h-7 w-7 rotate-12" />
        <Reveal delay={600} className="absolute left-[15%] top-[16%]">
          <div className="landing-float flex flex-col items-center gap-1" style={{ "--float-delay": "-2s", "--float-duration": "8s" } as CSSProperties}>
            <DoodleAvatar name="Ana" className="size-16 -rotate-6 rounded-full bg-background" ring={false} />
            <Scrawl className="text-2xl text-foreground/60">thesis due fri!</Scrawl>
          </div>
        </Reveal>
        <Reveal delay={800} className="absolute right-[13%] top-[20%]">
          <div className="landing-float flex flex-col items-center gap-1" style={{ "--float-delay": "-5s", "--float-duration": "9s" } as CSSProperties}>
            <DoodleAvatar name="Ravi" className="size-16 rotate-6 rounded-full bg-background" ring={false} />
            <Scrawl className="text-2xl text-foreground/60">{"no more \\begin{…}"}</Scrawl>
          </div>
        </Reveal>
      </div>

      <div className="flex flex-col items-center text-center px-4 sm:px-6 pt-6 md:pt-10 pb-16 md:pb-24 gap-5 md:gap-6">
        <Reveal>
          <img
            src={logo}
            alt="Underleaf"
            className="w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 object-contain [mask-image:radial-gradient(ellipse_85%_85%_at_50%_50%,black_60%,transparent_92%)]"
            draggable={false}
          />
        </Reveal>

        <Reveal delay={120} className="flex items-center gap-2 text-foreground/70">
          <Doodle kind="star" delay={300} className="size-5 -rotate-12" />
          <Scrawl className="text-2xl sm:text-[1.7rem]">a document workspace for you and your agents</Scrawl>
          <Doodle kind="star" delay={500} className="size-4 rotate-12 max-sm:hidden" />
        </Reveal>

        <Reveal as="h1" delay={220} className="font-display text-4xl sm:text-6xl md:text-7xl font-normal text-foreground text-balance">
          Write better documents.
          <br />
          Make them look <ScribbleUnderline delay={900}>finished.</ScribbleUnderline>
        </Reveal>

        <Reveal as="p" delay={340} className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed text-pretty">
          Your agent writes in real blocks instead of raw LaTeX. Every write is checked and typeset live,
          so the PDF comes out right the first time. Edit together, and roll back anything.
        </Reveal>

        {children && <Reveal delay={460} className="pt-2">{children}</Reveal>}
      </div>
    </section>
  )
}
