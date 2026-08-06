import { createFileRoute, redirect } from "@tanstack/react-router"
import { useState } from "react"
import { isDesktop } from "@/lib/desktop-env"
import { getInitialAuthCheck } from "@/lib/auth"

import { SignInDialog } from "@/components/sign-in-dialog"
import { CTASection } from "@/components/ui/cta-section"
import { PricingSection } from "@/components/pricing-section"

import { LandingNav } from "@/components/landing/landing-nav"
import { LandingHero } from "@/components/landing/landing-hero"
import { LandingScreenshot } from "@/components/landing/landing-screenshot"
import { LogoStrip } from "@/components/landing/logo-strip"
import { HowItWorks } from "@/components/landing/how-it-works"
import { BlockLibrary } from "@/components/landing/block-library"
import { LandingFeatures } from "@/components/landing/landing-features"
import { AiAgent } from "@/components/landing/ai-agent"
import { LandingTestimonials } from "@/components/landing/landing-testimonials"
import { LandingFaq } from "@/components/landing/landing-faq"
import { LandingFooter } from "@/components/landing/landing-footer"
import { StartCta } from "@/components/landing/start-cta"

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    if (isDesktop()) {
      throw redirect({ to: "/new", search: { draft: undefined } })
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

      <SignInDialog
        open={signInOpen}
        onOpenChange={setSignInOpen}
        title="Sign in to Underleaf"
        description="Sign in to save your documents to the cloud."
      />

      <main className="relative z-10 flex flex-col items-center w-full max-w-6xl px-4 sm:px-6 mx-auto space-y-40 md:space-y-64 pb-24">
        <LandingHero>
          <StartCta onSignIn={() => setSignInOpen(true)} showSignIn={false} />
        </LandingHero>

        <LandingScreenshot />

        <LogoStrip />

        <HowItWorks />

        <BlockLibrary />

        <LandingFeatures />

        <AiAgent />

        <PricingSection />

        <LandingTestimonials />

        <LandingFaq />

        <CTASection
          title="Start writing your next document"
          description="Compose with blocks and compile a polished PDF right in your browser."
        >
          <StartCta onSignIn={() => setSignInOpen(true)} fullWidth />
        </CTASection>
      </main>

      <LandingFooter />
    </div>
  )
}
