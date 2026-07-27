import { useState } from "react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import {
  GlobeHemisphereWest,
  Lightning,
  FileText,
  CheckCircle,
  Lock,
  ClockClockwise,
  Eye,
  Code,
  ArrowsLeftRight,
} from "@phosphor-icons/react"

interface FeatureItem {
  id: number
  title: string
  description: string
}

interface AccordionFeatureSectionProps {
  features?: FeatureItem[]
}

function CompilerDiagram() {
  return (
    <div className="flex items-center justify-center gap-5 text-foreground">
      <div className="relative">
        <GlobeHemisphereWest className="size-16 text-muted-foreground" />
        <Lightning className="size-6 absolute -top-1 -right-1 text-primary" weight="fill" />
      </div>
      <div className="flex flex-col items-center gap-1 text-muted-foreground/40">
        <div className="w-8 h-px bg-muted-foreground/20" />
        <ArrowRightIcon className="size-4" />
      </div>
      <div className="relative">
        <FileText className="size-16 text-muted-foreground" />
        <CheckCircle className="size-7 absolute -bottom-1 -right-1 text-primary" weight="fill" />
      </div>
    </div>
  )
}

function ArrowRightIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M5 12h14M14 7l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function StorageDiagram() {
  return (
    <div className="flex items-center justify-center gap-5 text-foreground">
      <div className="relative">
        <Lock className="size-16 text-primary" weight="duotone" />
        <ClockClockwise className="size-6 absolute -bottom-1 -right-1 text-muted-foreground" />
      </div>
      <div className="flex flex-col items-center gap-1 text-muted-foreground/40">
        <div className="w-8 h-px bg-muted-foreground/20" />
        <ArrowRightIcon className="size-4" />
      </div>
      <FileText className="size-16 text-muted-foreground" />
    </div>
  )
}

function SourceDiagram() {
  return (
    <div className="flex items-center justify-center gap-5 text-foreground">
      <Eye className="size-16 text-muted-foreground" />
      <div className="flex flex-col items-center gap-1">
        <ArrowsLeftRight className="size-6 text-primary" />
      </div>
      <Code className="size-16 text-muted-foreground" />
    </div>
  )
}

const diagrams: Record<number, () => React.ReactNode> = {
  1: CompilerDiagram,
  2: StorageDiagram,
  3: SourceDiagram,
}

const defaultFeatures: FeatureItem[] = [
  {
    id: 1,
    title: "Instant In-Browser Compiler",
    description:
      "Renders documents directly inside your browser for instant previews without server queues. No waiting in line for remote compilation. Your PDF is ready in seconds.",
  },
  {
    id: 2,
    title: "Private & Auto-Saved",
    description:
      "Documents, images, and edit history stay private on your device with continuous auto-save. Version snapshots are created automatically so you never lose progress.",
  },
  {
    id: 3,
    title: "Source View Mode",
    description:
      "Toggle source view at any point to inspect or copy the underlying markup. Full transparency into your document structure with syntax-highlighted code.",
  },
]

function AccordionFeatureSection({ features = defaultFeatures }: AccordionFeatureSectionProps) {
  const [activeTabId, setActiveTabId] = useState(features[0].id)

  function handleValueChange(value: string[]) {
    const id = value.length > 0 ? Number(value[0].replace("item-", "")) : features[0].id
    setActiveTabId(id)
  }

  const Diagram = activeTabId ? diagrams[activeTabId] : null

  return (
    <div className="flex items-center bg-background py-24">
      <div className="w-full max-w-5xl mx-auto px-4">
        <div className="relative mb-10">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">
              Built For Performance &amp; Privacy
            </span>
          </div>
        </div>

        <div className="flex w-full items-start justify-between gap-12">
          <div className="w-full md:w-1/2">
            <Accordion defaultValue={["item-1"]} onValueChange={handleValueChange}>
              {features.map((tab) => (
                <AccordionItem key={tab.id} value={`item-${tab.id}`}>
                  <AccordionTrigger>
                    <span
                      className={`text-xl font-medium ${tab.id === activeTabId ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {tab.title}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    <p className="mt-3 text-muted-foreground">
                      {tab.description}
                    </p>
                    <div className="mt-6 md:hidden">
                      {diagrams[tab.id]?.()}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
          <div className="relative hidden w-1/2 overflow-hidden rounded-xl bg-neutral-950 md:flex items-center justify-center aspect-[4/3]">
            {Diagram && <Diagram />}
          </div>
        </div>
      </div>
    </div>
  )
}

export default AccordionFeatureSection
