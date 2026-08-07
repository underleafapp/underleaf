import type { ReactNode } from "react"

interface LandingHeroProps {
  children?: ReactNode
}

export function LandingHero({ children }: LandingHeroProps) {
  return (
    <section className="relative w-full overflow-hidden">
      <div className="absolute inset-0 -z-10 pointer-events-none">
        <div className="absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_60%_60%_at_50%_0%,var(--brand)/8%,transparent_70%)]" />
      </div>

      <div className="flex flex-col items-center text-center px-4 sm:px-6 pt-8 md:pt-14 pb-16 md:pb-24 gap-5 md:gap-7">
        <img
          src="/logo-embossed-light.png"
          alt="Underleaf"
          className="w-40 h-40 sm:w-48 sm:h-48 md:w-56 md:h-56 object-contain dark:hidden [mask-image:radial-gradient(ellipse_85%_85%_at_50%_50%,black_60%,transparent_92%)]"
          draggable={false}
        />
        <img
          src="/logo-embossed-dark.png"
          alt="Underleaf"
          className="w-40 h-40 sm:w-48 sm:h-48 md:w-56 md:h-56 object-contain hidden dark:block [mask-image:radial-gradient(ellipse_85%_85%_at_50%_50%,black_60%,transparent_92%)]"
          draggable={false}
        />

        <h1 className="font-display text-4xl sm:text-6xl md:text-7xl font-normal text-foreground text-balance">
          Turn your work into
          <br />
          beautiful PDFs
        </h1>

        <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed">
          Drag in screenshots, code, and notes. Arrange blocks on a visual canvas.
          <br className="hidden sm:block" />
          Export a polished PDF instantly.
        </p>

        {children && <div className="pt-2">{children}</div>}
      </div>
    </section>
  )
}
