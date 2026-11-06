import { landingPaperCard } from "@/components/landing/landing-card"
import {
  ArrowRightIcon,
  FileCodeIcon,
  FileDocIcon,
  FileHtmlIcon,
  FilePdfIcon,
  ShieldIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react"
import type { ElementType } from "react"
import { SectionHeading } from "@/components/landing/section-heading"

const INPUTS = [
  { icon: FileDocIcon, label: "DOCX" },
  { icon: FilePdfIcon, label: "PDF" },
  { icon: FileCodeIcon, label: "Markdown & code" },
  { icon: UploadSimpleIcon, label: "Images" },
]

const OUTPUTS = [
  { icon: FilePdfIcon, label: "PDF" },
  { icon: FileDocIcon, label: "DOCX" },
  { icon: FileCodeIcon, label: "Markdown" },
  { icon: FileHtmlIcon, label: "HTML" },
]

function FileGroup({ title, items }: { title: string; items: ReadonlyArray<{ icon: ElementType; label: string }> }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{title}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {items.map((item) => (
          <div key={item.label} className="flex items-center gap-2 rounded-xl bg-[#f6f2e9] px-3 py-3 text-xs font-medium text-foreground">
            <item.icon className="size-4 text-primary" weight="regular" />
            {item.label}
          </div>
        ))}
      </div>
    </div>
  )
}

export function ImportExport() {
  return (
    <section className="w-full max-w-5xl mx-auto" aria-labelledby="import-export-heading">
      <SectionHeading
        title="Bring your work with you"
        description="Start from what you already have, then send the finished version wherever it needs to go."
      />
      <div className={`mt-10 md:mt-14 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-6 md:gap-8 ${landingPaperCard} p-6 md:p-10`}>
        <FileGroup title="Bring in" items={INPUTS} />
        <div className="flex justify-center text-primary">
          <ArrowRightIcon className="size-7 rotate-90 md:rotate-0" weight="bold" />
        </div>
        <FileGroup title="Take out" items={OUTPUTS} />
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-2xl bg-primary/5 px-5 py-4 text-sm text-muted-foreground">
        <ShieldIcon className="mt-0.5 size-5 shrink-0 text-primary" weight="regular" />
        <p><span className="font-medium text-foreground">Private where it matters.</span> PDF compilation runs in your browser, and the CLI renders offline on your machine, so your document does not need to visit a rendering server.</p>
      </div>
      <div id="import-export-heading" className="sr-only">Import and export in Underleaf</div>
    </section>
  )
}
