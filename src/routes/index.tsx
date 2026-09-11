import { createFileRoute, redirect } from "@tanstack/react-router"
import { Suspense, useState } from "react"
import { isDesktop } from "@/lib/desktop-env"
import { getInitialAuthCheck } from "@/lib/auth"

import { FeatureLoading, lazyFeature } from "@/components/feature-boundary"
import { LandingNav } from "@/components/landing/landing-nav"
import { LandingHero } from "@/components/landing/landing-hero"
import { StartCta } from "@/components/landing/start-cta"

const SignInDialog = lazyFeature(() => import("@/components/sign-in-dialog").then((module) => ({ default: module.SignInDialog })))
const LandingSections = lazyFeature(() => import("@/components/landing/landing-sections").then((module) => ({ default: module.LandingSections })))

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    if (isDesktop()) {
      throw redirect({ to: "/home" })
    }

    // The OAuth callback sets the __session cookie directly and redirects here
    // with optional auth_error params. Auth params are stripped in initAuth.
    const user = await getInitialAuthCheck()

    if (user) {
      throw redirect({ to: "/home" })
    }
  },
  component: Home,
})

function Home() {
  const [signInOpen, setSignInOpen] = useState(false)

  return (
    <div className="relative flex flex-col items-center min-h-screen bg-[oklch(0.97_0_0)] dark:bg-[oklch(0.12_0_0)] text-foreground">

      <LandingNav onSignIn={() => setSignInOpen(true)} />

      {signInOpen ? (
        <Suspense fallback={<FeatureLoading className="sr-only" label="Loading sign-in dialog…" />}>
          <SignInDialog
            open={signInOpen}
            onOpenChange={setSignInOpen}
            title="Sign in to Underleaf"
            description="Sign in to save your documents to the cloud."
          />
        </Suspense>
      ) : null}

      <main className="relative z-10 flex flex-col items-center w-full max-w-6xl px-4 sm:px-6 mx-auto space-y-40 md:space-y-64 pb-24">
        <LandingHero>
          <StartCta onSignIn={() => setSignInOpen(true)} showSignIn={false} />
        </LandingHero>

        <Suspense fallback={<FeatureLoading className="min-h-[1800px] w-full" label="Loading landing sections…" />}>
          <LandingSections onSignIn={() => setSignInOpen(true)} />
        </Suspense>
      </main>
    </div>
  )
}
