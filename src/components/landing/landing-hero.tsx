import { TerminalWindowIcon } from "@phosphor-icons/react"
import { useTheme } from "@/lib/theme-provider"
import { Doodle, Scrawl, ScribbleUnderline } from "@/components/landing/doodles"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { useEffect, type ReactNode } from "react"

interface LandingHeroProps {
  children?: ReactNode
}

export function LandingHero({ children }: LandingHeroProps) {
  const { resolvedTheme } = useTheme()
  const logo = resolvedTheme === "dark" ? "/logo-embossed-dark.webp" : "/logo-embossed-light.webp"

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
        <Doodle kind="squiggle" className="absolute left-[8%] top-24 h-8 w-32 -rotate-6" />
        <Doodle kind="star" className="absolute right-[14%] top-16 h-9 w-9 text-foreground/50" />
        <Doodle kind="spiral" className="absolute right-[6%] top-[46%] h-14 w-14" />
        <Doodle kind="dots" className="absolute left-[16%] top-[52%] h-6 w-12" />
        <Doodle kind="zigzag" className="absolute left-[4%] bottom-16 h-5 w-24 rotate-3" />
        <Doodle kind="heart" className="absolute right-[22%] bottom-20 h-7 w-7 rotate-12" />
        <div className="absolute left-[18%] top-[28%] flex flex-col items-center gap-1">
          <DoodleAvatar name="Ana" className="size-16 -rotate-6 rounded-full bg-background" ring={false} />
          <Scrawl className="text-2xl text-foreground/60">thesis due fri!</Scrawl>
        </div>
        <div className="absolute right-[17%] top-[33%] flex flex-col items-center gap-1">
          <DoodleAvatar name="Ravi" className="size-16 rotate-6 rounded-full bg-background" ring={false} />
          <Scrawl className="text-2xl text-foreground/60">{"no more \\begin{…}"}</Scrawl>
        </div>
      </div>

      <div className="flex flex-col items-center text-center px-4 sm:px-6 pt-8 md:pt-14 pb-16 md:pb-24 gap-5 md:gap-7">
        <img
          src={logo}
          alt="Underleaf"
          className="w-40 h-40 sm:w-48 sm:h-48 md:w-56 md:h-56 object-contain [mask-image:radial-gradient(ellipse_85%_85%_at_50%_50%,black_60%,transparent_92%)]"
          draggable={false}
        />

        <div className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-background/70 px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
          <TerminalWindowIcon className="size-3.5 text-primary" weight="fill" />
          A document workspace for you and your agents
        </div>

        <h1 className="font-display text-4xl sm:text-6xl md:text-7xl font-normal text-foreground text-balance">
          Write better documents.
          <br />
          Make them look <ScribbleUnderline>finished.</ScribbleUnderline>
        </h1>

        <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed text-pretty">
          Write on a visual canvas, or let Claude Code and Codex build the paper from your terminal.
          Watch it typeset live, edit together, and roll back any version.
        </p>

        {children && <div className="pt-2">{children}</div>}
      </div>
    </section>
  )
}
