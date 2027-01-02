import type { ReactNode } from "react"
import { BlockLibrary } from "./block-library"
import { LandingFeatures, LandingSharing, LandingWriting } from "./landing-features"
import { LandingTestimonials } from "./landing-testimonials"
import { LandingFaq } from "./landing-faq"
import { CommunityCta } from "./community-cta"

/** Everything below the hero, in order. */
export function LandingSections(): ReactNode {
  return (
    <div className="flex w-full flex-col gap-24 pt-24 md:gap-36 md:pt-36">
      <LandingFeatures />
      <LandingWriting />
      <LandingSharing />
      <BlockLibrary />
      <LandingTestimonials />
      <LandingFaq />
      <CommunityCta />
    </div>
  )
}
