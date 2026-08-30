import { LogosCarousel } from "@/components/logos-carousel"
import { SPONSORS } from "@/features/sponsor/data"

export function LogoStrip() {
  return (
    <div className="w-full max-w-4xl mx-auto">
      <p className="text-center text-xs sm:text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
        Made for the work between idea and submission
      </p>
      <LogosCarousel className="w-full h-14 sm:h-16 md:h-20 text-foreground" columnCount={4}>
        {SPONSORS.map((sponsor, index) => (
          <sponsor.logo key={index} className="h-auto w-full scale-100 sm:scale-110 md:scale-125" />
        ))}
      </LogosCarousel>
    </div>
  )
}
