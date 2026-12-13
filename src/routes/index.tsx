import { createFileRoute } from "@tanstack/react-router"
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
import { LandingFooter } from "@/components/landing/landing-footer"

const LandingSections = lazyFeature(() => import("@/components/landing/landing-sections").then((module) => ({ default: module.LandingSections })))

export const Route = createFileRoute("/")({
  component: Home,
})

function Home() {
  return isLocalMode() ? <LocalHome /> : <Landing />
}

/**
 * The desk the page sits on: warm grey with a faint ruled grid, like the
 * cutting mat under a sheet of paper.
 */
const DESK: CSSProperties = {
  backgroundColor: "oklch(0.965 0.003 80)",
  backgroundImage: [
    "linear-gradient(to right, oklch(0.5 0.01 80 / 0.045) 1px, transparent 1px)",
    "linear-gradient(to bottom, oklch(0.5 0.01 80 / 0.045) 1px, transparent 1px)",
  ].join(", "),
  backgroundSize: "48px 48px",
}

function Landing() {
  useLightLanding()

  return (
    <div className="relative flex min-h-screen flex-col items-center text-foreground" style={DESK}>
      <LandingNav />
      <InstallDialog />

      <LandingHero scene={<HeroScene />}>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <StartCta />
          <GithubLink className="h-11 bg-white px-5 ring-1 ring-[rgb(15_15_25/0.1)]" />
        </div>
      </LandingHero>

      <main className="relative z-10 mx-auto flex w-full max-w-[82rem] flex-col items-center px-4 pb-10 sm:px-6 md:px-10">
        <Suspense fallback={<FeatureLoading className="min-h-[1800px] w-full" label="Loading landing sections…" />}>
          <LandingSections />
        </Suspense>
      </main>
      <LandingFooter />
    </div>
  )
}
