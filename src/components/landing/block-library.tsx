import {
  FileTextIcon,
  CodeSimpleIcon,
  CalculatorIcon,
  ChartBarHorizontalIcon,
  TableIcon,
  ImageIcon,
  WarningCircleIcon,
  QuotesIcon,
  BookBookmarkIcon,
  ListNumbersIcon,
  NotePencilIcon,
  MinusIcon,
  NetworkIcon,
} from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"

const BLOCK_TYPES_SHOWCASE = [
  { id: "section", icon: FileTextIcon, title: "Rich Text & Sections", description: "Markdown editor with callout banners, block quotes, and structured headings." },
  { id: "code", icon: CodeSimpleIcon, title: "Syntax Highlighting", description: "Multi-language code snippets with line numbers and syntax highlighting." },
  { id: "math", icon: CalculatorIcon, title: "Math & Equations", description: "Inline and block equations rendered with publication-grade precision." },
  { id: "chart", icon: ChartBarHorizontalIcon, title: "Charts & Visuals", description: "Native bar charts built into your canvas, with customizable colors and labels." },
  { id: "table", icon: TableIcon, title: "Data Tables", description: "Structured data tables with custom headers, cell alignment, and captions." },
  { id: "toc", icon: ListNumbersIcon, title: "Table of Contents", description: "Auto-generated outline based on your document headings." },
  { id: "image", icon: ImageIcon, title: "Image Attachments", description: "Drag-and-drop image uploads with custom sizing, AI captions, and figure styling." },
  { id: "callout", icon: WarningCircleIcon, title: "Callouts", description: "Info, warning, tip, note, success, and error banners that highlight what matters." },
  { id: "blockquote", icon: QuotesIcon, title: "Blockquotes", description: "Pull quotes with citations and custom accent colors." },
  { id: "definition", icon: BookBookmarkIcon, title: "Definition Lists", description: "Term/definition pairs for glossaries, in inline or card format." },
  { id: "lists", icon: ListNumbersIcon, title: "Lists", description: "Full bullet and numbered lists with custom start numbers." },
  { id: "footnotes", icon: NotePencilIcon, title: "Footnotes", description: "Add numbered footnotes anywhere in your document." },
  { id: "mermaid", icon: NetworkIcon, title: "Mermaid Diagrams", description: "Turn diagram code into clean, publication-ready visuals." },
  { id: "dividers", icon: MinusIcon, title: "Dividers & Page Breaks", description: "Control document flow with spacers, dividers, and explicit page breaks." },
]

export function BlockLibrary() {
  return (
    <section className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="Every block you need"
        description="Compose documents, reports, and papers from active, composable editor blocks."
      />

      <div className="mt-10 md:mt-14 flex flex-wrap justify-center gap-2.5">
        {BLOCK_TYPES_SHOWCASE.map((block) => (
          <div
            key={block.id}
            title={block.description}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-muted/40 text-sm text-foreground/80 hover:bg-accent hover:text-foreground transition-colors cursor-default"
          >
            <block.icon className="size-4 text-primary shrink-0" weight="regular" />
            {block.title}
          </div>
        ))}
      </div>
    </section>
  )
}
