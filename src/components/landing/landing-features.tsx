import { CloudArrowUpIcon, ClockCounterClockwiseIcon, FilesIcon, PaletteIcon } from "@phosphor-icons/react"
import { landingFeatureCardVariants } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"

const FEATURES = [
  {
    icon: CloudArrowUpIcon,
    title: "Cloud-saved drafts",
    description: "Your work autosaves as you write, so you can pick up where you left off across sessions.",
  },
  {
    icon: ClockCounterClockwiseIcon,
    title: "History you can trust",
    description: "Background snapshots and familiar undo/redo make experimentation safe, even in long documents.",
  },
  {
    icon: FilesIcon,
    title: "A home for every draft",
    description: "Manage your documents, search your workspace, and keep multiple projects moving.",
  },
  {
    icon: PaletteIcon,
    title: "Templates that stay flexible",
    description: "Begin with a strong visual system, then tune the paper size, margins, fonts, and details yourself.",
  },
]

export function LandingFeatures() {
  return (
    <section className="w-full max-w-4xl mx-auto">
      <SectionHeading
        title="A workspace that keeps up with you"
        description="The small details that make a writing tool feel dependable when the document gets serious."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {FEATURES.map((feature) => (
          <div key={feature.title} className={landingFeatureCardVariants()}>
            <feature.icon className="size-5 text-primary" weight="regular" />
            <h3 className="text-base font-semibold text-foreground">{feature.title}</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">{feature.description}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
