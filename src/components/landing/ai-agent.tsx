import { useEffect, useState } from "react"
import { motion } from "motion/react"
import { CheckCircleIcon, PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { landingFeatureCardVariants } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { MultiStepLoader } from "@/components/ui/multi-step-loader"
import { motionTokens, useReducedMotion } from "@/lib/motion"

const AGENT_POINTS = [
  {
    icon: PlugsConnectedIcon,
    title: "Works with your agent",
    description: "Connect Claude Code or Codex with one command. They write in the same blocks you edit, over the Underleaf CLI or MCP.",
  },
  {
    icon: CheckCircleIcon,
    title: "Checked before it renders",
    description: "Broken references, unknown citations and math that won\u2019t typeset come back on the exact block, so agents fix them without squinting at PDFs.",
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
        title="Built for the agent you already use"
        description="Underleaf gives coding agents a fixed set of academic blocks instead of raw LaTeX, so papers come out right the first time."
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
                { text: "Reading the paper as Markdown..." },
                { text: "Writing the methods section..." },
                { text: "Citing three papers..." },
                { text: "Checking references and math..." },
                { text: "PDF ready" },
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
