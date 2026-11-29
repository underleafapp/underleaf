import type { ReactNode } from "react"
import { BlockLibrary } from "./block-library"
import { LandingFeatures } from "./landing-features"
import { AiAgent } from "./ai-agent"
import { TemplatesShowcase } from "./templates-showcase"
import { LandingTestimonials } from "./landing-testimonials"
import { LandingFaq } from "./landing-faq"
import { LandingPrivacy } from "./landing-privacy"
import { LandingFooter } from "./landing-footer"
import { CTASection } from "@/components/ui/cta-section"
import { StartCta } from "./start-cta"
import { DoodleScatter } from "./doodle-scatter"

export function LandingSections(): ReactNode {
  return (
    <>
      <AiAgent />
      <DoodleScatter variant="b" />
      <BlockLibrary />
      <DoodleScatter variant="d" />
      <LandingFeatures />
      <LandingPrivacy />
      <TemplatesShowcase />
      <LandingTestimonials />
      <DoodleScatter variant="c" />
      <LandingFaq />
      <CTASection
        title="Write your next paper in Underleaf"
        description="Free, private, and on your computer."
      >
        <StartCta fullWidth />
      </CTASection>
      <LandingFooter />
    </>
  )
}
