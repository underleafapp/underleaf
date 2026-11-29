import { landingPaperCard } from "@/components/landing/landing-card"
import {
  ArrowRightIcon,
  FileCodeIcon,
  FileDocIcon,
  FileHtmlIcon,
  FilePdfIcon,
  GlobeIcon,
  PresentationIcon,
  ShieldIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react"
import type { CSSProperties, ElementType } from "react"
import { Reveal } from "@/components/landing/motion"

const INPUTS = [
  { icon: FileDocIcon, label: "DOCX" },
  { icon: FilePdfIcon, label: "PDF" },
  { icon: FileCodeIcon, label: "Markdown & HTML" },
  { icon: UploadSimpleIcon, label: "Images" },
]

const OUTPUTS = [
  { icon: FilePdfIcon, label: "PDF" },
  { icon: FileHtmlIcon, label: "Markdown & HTML" },
  { icon: GlobeIcon, label: "Web page" },
  { icon: PresentationIcon, label: "Slides" },
]

function FileGroup({ title, items }: { title: string; items: ReadonlyArray<{ icon: ElementType; label: string }> }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{title}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {items.map((item, index) => (
          <div key={item.label} style={{ "--line-delay": `${200 + index * 80}ms` } as CSSProperties} className="landing-line flex items-center gap-2 rounded-xl bg-[#f4f4f5] px-3 py-3 text-xs font-medium text-foreground">
            <item.icon className="size-4 text-foreground/60" weight="regular" />
            {item.label}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Import and export, shown under the templates. */
export function ImportExport() {
  return (
    <div className="mt-6 md:mt-8" aria-label="Import and export in Underleaf">
      <Reveal className={`grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-6 md:gap-8 ${landingPaperCard} p-6 md:p-10`}>
        <FileGroup title="Bring in" items={INPUTS} />
        <div className="flex justify-center text-foreground/60">
          <ArrowRightIcon className="landing-nudge size-7 rotate-90 md:rotate-0" weight="bold" />
        </div>
        <FileGroup title="Take out" items={OUTPUTS} />
      </Reveal>
      <Reveal delay={120} className="mt-5 flex items-start gap-3 px-2 text-sm text-muted-foreground">
        <ShieldIcon className="mt-0.5 size-5 shrink-0 text-foreground/60" weight="regular" />
        <p><span className="font-medium text-foreground">Private where it matters.</span> Imports and exports, PDF included, are made on your own computer, so your writing never has to leave it.</p>
      </Reveal>
    </div>
  )
}
