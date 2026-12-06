import type { ReactNode } from "react"
import { LandingStory } from "./story/story-sections"
import { LandingFaq } from "./landing-faq"
import { LandingFooter } from "./landing-footer"

export function LandingSections(): ReactNode {
  return (
    <>
      <LandingStory />
      <LandingFaq />
      <LandingFooter />
    </>
  )
}
