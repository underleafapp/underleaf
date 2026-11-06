import { TerminalWindowIcon } from "@phosphor-icons/react"
import { useTheme } from "@/lib/theme-provider"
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
          Make them look finished.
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
