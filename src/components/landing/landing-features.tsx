import { FileDocIcon, LightningIcon, RulerIcon, UploadSimpleIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"

const FEATURES = [
  {
    icon: FileDocIcon,
    title: "DOCX Export",
    description: "Download as a fully formatted Word document with headings, tables, headers, footers, and page numbers.",
  },
  {
    icon: UploadSimpleIcon,
    title: "Import .docx, PDF & Code",
    description: "Convert Word documents and PDFs into editable blocks, with auto-detected code languages.",
  },
  {
    icon: LightningIcon,
    title: "PDF Compression",
    description: "Shrink your PDF file size with a quality slider, great for submitting to portals with size limits.",
  },
  {
    icon: RulerIcon,
    title: "Paper Size & Margins",
    description: "A4, US Letter, Legal, and more, from compact to wide margins.",
  },
]

export function LandingFeatures() {
  return (
    <section className="w-full max-w-4xl mx-auto">
      <SectionHeading
        title="Bring work in, send it out"
        description="Bring in existing work, export it your way, and let the editor handle the rest."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {FEATURES.map((feature) => (
          <div key={feature.title} className="rounded-2xl bg-muted/40 p-6 space-y-3 transition-colors hover:bg-muted/60">
            <feature.icon className="size-5 text-primary" weight="regular" />
            <h3 className="text-base font-semibold text-foreground">{feature.title}</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">{feature.description}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
