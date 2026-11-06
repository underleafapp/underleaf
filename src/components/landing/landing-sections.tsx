import type { ReactNode } from "react"
import { LogoStrip } from "./logo-strip"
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
import { DoodleScatter } from "./doodle-scatter"

interface LandingSectionsProps {
  onSignIn: () => void
}

export function LandingSections({ onSignIn }: LandingSectionsProps): ReactNode {
  return (
    <>
      <LogoStrip />
      <DoodleScatter variant="a" />
      <ProductPillars />
      <DoodleScatter variant="b" />
      <HowItWorks />
      <DoodleScatter variant="c" />
      <TemplatesShowcase />
      <LandingFeatures />
      <DoodleScatter variant="d" />
      <AiAgent />
      <DoodleScatter variant="e" />
      <BlockLibrary />
      <ImportExport />
      <PricingSection />
      <DoodleScatter variant="a" />
      <LandingTestimonials />
      <DoodleScatter variant="c" />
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
