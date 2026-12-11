import type { ReactNode } from "react"
import { ChapterAi, ChapterClosed, ChapterFast, ChapterMade, ChapterPrint, ChapterYours } from "./story/story-sections"
import { BlockLibrary } from "./block-library"
import { LandingFeatures } from "./landing-features"
import { TemplatesShowcase } from "./templates-showcase"
import { LandingTestimonials } from "./landing-testimonials"
import { LandingFaq } from "./landing-faq"
import { LandingFooter } from "./landing-footer"

/** One tour, in order: the story's chapters with the showcases set between them. */
export function LandingSections(): ReactNode {
  return (
    <>
      <ChapterPrint />
      <ChapterFast />
      <ChapterMade />
      <BlockLibrary />
      <ChapterAi />
      <ChapterClosed />
      <LandingFeatures />
      <TemplatesShowcase />
      <LandingTestimonials />
      <ChapterYours />
      <LandingFaq />
      <LandingFooter />
    </>
  )
}
