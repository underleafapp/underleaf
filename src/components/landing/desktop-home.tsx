import { LibraryArt } from "@/components/landing/agent-docs-art"
import { DESKTOP } from "@/components/landing/landing-copy"
import { LandingCard, SectionTitle } from "@/components/landing/landing-card"
import { Reveal } from "@/components/landing/motion"
import { StartCta } from "@/components/landing/start-cta"
import { OnboardingPicture } from "@/components/landing/story/story-sections"

/** The desktop app, offered after the agent story: where every document lives. */
export function DesktopHome() {
  return (
    <section id="app" className="w-full scroll-mt-28">
      <SectionTitle title={DESKTOP.title}>{DESKTOP.body}</SectionTitle>
      <div className="mt-12 grid gap-4 md:mt-16 md:grid-cols-2 md:gap-5">
        <LandingCard label={DESKTOP.library.label} tone="teal" title={DESKTOP.library.title} art={<LibraryArt />}>
          {DESKTOP.library.body}
        </LandingCard>
        <LandingCard label={DESKTOP.agent.label} tone="violet" title={DESKTOP.agent.title} art={<OnboardingPicture />}>
          {DESKTOP.agent.body}
        </LandingCard>
      </div>
      <Reveal className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-2">
        <StartCta />
        <p className="text-sm text-muted-foreground">Mac, Windows and Linux <span aria-hidden className="mx-1 text-foreground/25">·</span> Updates itself</p>
      </Reveal>
    </section>
  )
}
