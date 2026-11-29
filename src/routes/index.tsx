import { Link, createFileRoute } from "@tanstack/react-router"
import { trackEvent } from "@/lib/analytics"
import { Suspense } from "react"
import { isLocalMode } from "@/lib/product-mode"
import { LocalHome } from "@/features/local/local-home"

import { FeatureLoading, lazyFeature } from "@/components/feature-boundary"
import { LandingNav } from "@/components/landing/landing-nav"
import { LandingHero } from "@/components/landing/landing-hero"
import { HeroScene } from "@/components/landing/hero-scene"
import { DoodleDefs } from "@/components/landing/doodles"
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

function Landing() {
  useLightLanding()

  return (
    <div className="relative flex flex-col items-center min-h-screen bg-[oklch(0.97_0_0)] dark:bg-[oklch(0.12_0_0)] text-foreground">

      <DoodleDefs />
      <LandingNav />
      <InstallDialog />

      <main className="relative z-10 flex flex-col items-center w-full max-w-6xl px-4 sm:px-6 mx-auto space-y-28 md:space-y-44 pb-24">
        <LandingHero>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <StartCta />
            <GithubLink className="h-11 px-5 ring-1 ring-[rgb(15_15_25/0.12)]" />
          </div>
          <Link
            to="/write"
            className="mt-4 inline-block text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            onClick={() => trackEvent("landing_cta_clicked", { action: "try_in_browser" })}
          >
            Or try it in your browser →
          </Link>
        </LandingHero>

        <HeroScene />

        <Suspense fallback={<FeatureLoading className="min-h-[1800px] w-full" label="Loading landing sections…" />}>
          <LandingSections />
        </Suspense>
      </main>
    </div>
  )
}
