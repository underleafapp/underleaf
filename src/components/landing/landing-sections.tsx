import type { ReactNode } from "react"
import { LogoStrip } from "./logo-strip"
import { LandingScreenshot } from "./landing-screenshot"
import { HowItWorks } from "./how-it-works"
import { ProductPillars } from "./product-pillars"
import { BlockLibrary } from "./block-library"
import { LandingFeatures } from "./landing-features"
import { AiAgent } from "./ai-agent"
import { ImportExport } from "./import-export"
import { TemplatesShowcase } from "./templates-showcase"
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
      <ProductPillars />
      <HowItWorks />
      <TemplatesShowcase />
      <LandingFeatures />
      <AiAgent />
      <BlockLibrary />
      <ImportExport />
      <PricingSection />
      <LandingTestimonials />
      <LandingFaq />
      <CTASection
        title="Give your next document a real workspace"
        description="Start from a blank page, a template, or the file you already have."
      >
        <StartCta onSignIn={onSignIn} fullWidth />
      </CTASection>
      <LandingFooter />
    </>
  )
}
