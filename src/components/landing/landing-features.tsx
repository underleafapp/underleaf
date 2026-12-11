import { useEffect, useRef, useState, type ReactNode } from "react"
import { SectionHeading } from "@/components/landing/section-heading"
import { StyleDemo } from "@/components/landing/style-demo/style-demo"
import { HistoryArt, LiveArt, MarkdownArt } from "@/components/landing/feature-art"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

const STEPS: Array<{ title: string; description: string; art: () => ReactNode }> = [
  {
    title: "Write alongside your agent",
    description: "Watch its edits land on the page as it makes them, and keep typing while it works.",
    art: LiveArt,
  },
  {
    title: "Edit in Markdown, next to your agent",
    description: "Type Markdown and it becomes the finished page as you go, or paste it in. Your agent writes the same Markdown, so you can both work on the same text.",
    art: MarkdownArt,
  },
  {
    title: "Version history",
    description: "Every change, yours or your agent’s, is saved. Go back to any version in one click.",
    art: HistoryArt,
  },
  {
    title: "Change the whole look at once",
    description: "Pick a typeface, a color and a layout, and every page follows.",
    art: StyleDemo,
  },
]

/** Which step sits in the middle band of the window. */
function useActiveStep(count: number) {
  const refs = useRef<Array<HTMLElement | null>>([])
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.step))
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    )
    for (const element of refs.current.slice(0, count)) if (element) io.observe(element)
    return () => io.disconnect()
  }, [count])
  return { refs, active }
}

/**
 * One picture that stays put while the steps scroll past it, changing to
 * match the step in the middle of the window. On small screens each step
 * carries its own picture.
 */
export function LandingFeatures() {
  const { refs, active } = useActiveStep(STEPS.length)
  return (
    <section id="together" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading title="And it’s still yours to edit." />

      <div className="mt-10 md:mt-16 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16">
        <ol className="space-y-14 lg:space-y-0">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              ref={(element) => { refs.current[index] = element }}
              data-step={index}
              className={cn("flex flex-col justify-center gap-3 transition-opacity duration-500 lg:min-h-[62vh]", active === index ? "opacity-100" : "lg:opacity-35")}
            >
              <span className="font-mono text-xs text-[#d96a2b]">{String(index + 1).padStart(2, "0")}</span>
              <h3 className="font-display text-2xl md:text-3xl font-medium text-foreground text-balance">{step.title}</h3>
              <p className="max-w-md text-base leading-relaxed text-muted-foreground">{step.description}</p>
              <Reveal className="mt-4 lg:hidden"><step.art /></Reveal>
            </li>
          ))}
        </ol>

        <div className="relative hidden lg:block">
          <div className="sticky top-[calc(50vh-210px)] h-[420px]">
            <div data-shown className="relative h-full overflow-hidden rounded-[22px] bg-[oklch(0.945_0_0)] ring-1 ring-[rgb(15_15_25/0.07)] dark:bg-[oklch(0.155_0_0)]">
              {STEPS.map((step, index) => (
                <div
                  key={step.title}
                  aria-hidden={active !== index}
                  className={cn(
                    "absolute inset-0 flex items-center justify-center p-10 transition-all duration-500 ease-out",
                    active === index ? "opacity-100 translate-y-0" : cn("pointer-events-none opacity-0", index < active ? "-translate-y-6" : "translate-y-6"),
                  )}
                >
                  <div className="w-full max-w-[440px]"><step.art /></div>
                </div>
              ))}
              <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-1.5" aria-hidden>
                {STEPS.map((step, index) => (
                  <span key={step.title} className={cn("h-1 rounded-full transition-all duration-500", active === index ? "w-6 bg-foreground/70" : "w-1.5 bg-foreground/20")} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
