import type { ReactNode } from "react"
import { LogoStrip } from "./logo-strip"
import { LandingScreenshot } from "./landing-screenshot"
import { HowItWorks } from "./how-it-works"
import { BlockLibrary } from "./block-library"
import { LandingFeatures } from "./landing-features"
import { AiAgent } from "./ai-agent"
import { LandingTestimonials } from "./landing-testimonials"
import { LandingFaq } from "./landing-faq"
import { LandingFooter } from "./landing-footer"
import { PricingSection } from "@/components/pricing-section"
import { CTASection } from "@/components/ui/cta-section"
import { StartCta } from "./start-cta"

interface LandingSectionsProps {
  onSignIn: () => void
}

export function LandingSections({ onSignIn }: LandingSectionsProps): ReactNode {
  return (
    <>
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
        <StartCta onSignIn={onSignIn} fullWidth />
      </CTASection>
      <LandingFooter />
    </>
  )
}
