import { useEffect, useState } from "react"
import { motion } from "motion/react"
import { CursorIcon, EyeIcon, QuotesIcon } from "@phosphor-icons/react"
import { landingFeatureCardVariants } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { MultiStepLoader } from "@/components/ui/multi-step-loader"
import { motionTokens, useReducedMotion } from "@/lib/motion"

const AGENT_POINTS = [
  {
    icon: CursorIcon,
    title: "Describe in English",
    description: "\u201cMake this a two-column layout\u201d or \u201cAdd a definition\u201d. The AI understands.",
  },
  {
    icon: EyeIcon,
    title: "Review Before Applying",
    description: "Review changes and accept or reject each edit.",
  },
  {
    icon: QuotesIcon,
    title: "Inline AI Writing",
    description: "Highlight text to rewrite, summarize, or fix grammar without opening chat.",
  },
]

export function AiAgent() {
  const [agentInView, setAgentInView] = useState(false)
  const [agentLoading, setAgentLoading] = useState(false)
  const reducedMotion = useReducedMotion()
  const agentRef = (node: HTMLDivElement | null) => {
    if (!node) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setAgentInView(true)
          observer.disconnect()
        }
      },
      { threshold: 0 }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }

  useEffect(() => {
    if (agentInView && !agentLoading) {
      const timer = setTimeout(() => setAgentLoading(true), 300)
      return () => clearTimeout(timer)
    }
  }, [agentInView, agentLoading])

  return (
    <section id="ai" className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="An AI co-pilot for the whole document"
        description="Describe what should change in plain English. Underleaf can work across your canvas, not just suggest a sentence."
      />

      <div ref={agentRef} className="flex flex-col items-center text-center max-w-2xl mx-auto mt-10 mb-12">
        <div className="relative h-36 md:h-64 w-full pt-8 overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-[oklch(0.97_0_0)] dark:from-[oklch(0.12_0_0)] to-transparent z-10 pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-b from-transparent to-[oklch(0.97_0_0)] dark:to-[oklch(0.12_0_0)] z-10 pointer-events-none" />
          <motion.div
            initial={{ opacity: reducedMotion ? 1 : 0 }}
            animate={{ opacity: reducedMotion || agentInView ? 1 : 0 }}
            transition={{
              duration: reducedMotion ? motionTokens.duration.instant : motionTokens.duration.slow,
              ease: motionTokens.easing.out,
            }}
          >
            <MultiStepLoader
              loadingStates={[
                { text: "Reading your document..." },
                { text: "Planning the changes..." },
                { text: "Updating the canvas..." },
                { text: "Checking the structure..." },
                { text: "Ready for your review" },
              ]}
              loading={agentLoading}
              duration={1800}
            />
          </motion.div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
        {AGENT_POINTS.map((point) => (
          <div
            key={point.title}
            className={landingFeatureCardVariants({ size: "spacious" })}
          >
            <point.icon className="size-6 md:size-7 text-primary" weight="regular" />
            <h3 className="font-display text-base md:text-lg font-medium text-foreground">{point.title}</h3>
            <p className="text-sm md:text-base text-muted-foreground leading-relaxed">{point.description}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
