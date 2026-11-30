import { Link, createFileRoute } from "@tanstack/react-router"
import { trackEvent } from "@/lib/analytics"
import { Suspense, type CSSProperties } from "react"
import { isLocalMode } from "@/lib/product-mode"
import { LocalHome } from "@/features/local/local-home"

import { FeatureLoading, lazyFeature } from "@/components/feature-boundary"
import { LandingNav } from "@/components/landing/landing-nav"
import { LandingHero } from "@/components/landing/landing-hero"
import { HeroScene } from "@/components/landing/hero-scene"
import { useLightLanding } from "@/components/landing/use-light-landing"
import { StartCta } from "@/components/landing/start-cta"
import { InstallDialog } from "@/components/landing/install-prompt"
import { GithubLink } from "@/components/landing/github-link"

const LandingSections = lazyFeature(() => import("@/components/landing/landing-sections").then((module) => ({ default: module.LandingSections })))

export const Route = createFileRoute("/")({
  component: Home,
})

function Home() {
  return isLocalMode() ? <LocalHome /> : <Landing />
}

/**
 * A sunrise behind the top of the landing page: concentric rings of amber,
 * orange, coral, lilac and sky spreading from just above the header and
 * settling into warm white, with a smaller, fainter one rising at the foot.
 */
const PAGE = "oklch(0.99 0.004 80)"
const SUNRISE =
  "oklch(0.9 0.1 85) 0%, oklch(0.8 0.145 52) 22%, oklch(0.8 0.12 24) 44%, oklch(0.83 0.095 335) 62%, oklch(0.88 0.065 245) 78%, oklch(0.99 0.004 80 / 0) 100%"
const SUNRISE_SOFT =
  "oklch(0.93 0.07 85) 0%, oklch(0.88 0.1 52) 22%, oklch(0.88 0.08 24) 44%, oklch(0.9 0.065 335) 62%, oklch(0.93 0.045 245) 78%, oklch(0.99 0.004 80 / 0) 100%"
const LANDING_WASH: CSSProperties = {
  backgroundColor: PAGE,
  backgroundImage: [
    `radial-gradient(ellipse 85rem 50rem at 50% -6rem, ${SUNRISE})`,
    `radial-gradient(ellipse 70rem 30rem at 50% calc(100% + 6rem), ${SUNRISE_SOFT})`,
  ].join(", "),
  backgroundRepeat: "no-repeat",
}

function Landing() {
  useLightLanding()

  return (
    <div
      className="relative flex flex-col items-center min-h-screen text-foreground"
      style={LANDING_WASH}
    >
      <LandingNav />
      <InstallDialog />

      <main className="relative z-10 flex flex-col items-center w-full max-w-6xl px-4 sm:px-6 mx-auto space-y-28 md:space-y-44 pb-24">
        <LandingHero scene={<HeroScene />}>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <StartCta />
            <GithubLink className="h-11 px-5 ring-1 ring-[rgb(15_15_25/0.12)] dark:ring-white/15" />
          </div>
          <Link
            to="/write"
            className="mt-4 inline-block text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            onClick={() => trackEvent("landing_cta_clicked", { action: "try_in_browser" })}
          >
            Or try it in your browser →
          </Link>
        </LandingHero>

        <Suspense fallback={<FeatureLoading className="min-h-[1800px] w-full" label="Loading landing sections…" />}>
          <LandingSections />
        </Suspense>
      </main>
    </div>
  )
}
