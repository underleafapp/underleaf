import { AppWindow } from "@/components/landing/story/app-window"
import { Reveal } from "@/components/landing/motion"

/** The hero's picture: the app, with a page being written. */
export function HeroScene() {
  return (
    <div className="relative z-10 mx-auto w-full max-w-[1100px]">
      <Reveal delay={200} role="img" aria-label="The Underleaf app: a page with a diagram and an equation being written, its outline beside it">
        <AppWindow />
      </Reveal>
    </div>
  )
}
