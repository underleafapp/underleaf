import {
  FileTextIcon,
  CodeSimpleIcon,
  CalculatorIcon,
  ChartBarHorizontalIcon,
  TableIcon,
  ImageIcon,
  WarningCircleIcon,
  QuotesIcon,
  ListNumbersIcon,
  NotePencilIcon,
  MinusIcon,
  NetworkIcon,
  IdentificationCardIcon,
  UserListIcon,
  SealCheckIcon,
  LinkSimpleIcon,
  BooksIcon,
  PencilSimpleIcon,
  ListBulletsIcon,
  ReadCvLogoIcon,
  ReceiptIcon,
} from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { BlockSpecimens } from "@/components/landing/block-specimens"
import { Reveal } from "@/components/landing/motion"
import type { CSSProperties } from "react"

const BLOCK_TYPES_SHOWCASE = [
  { id: "resume", icon: ReadCvLogoIcon, title: "Resumes", description: "A one-page resume with your details, roles, education and skills." },
  { id: "invoice", icon: ReceiptIcon, title: "Invoices", description: "Line items, taxes and totals, worked out for you." },
  { id: "cover", icon: IdentificationCardIcon, title: "Cover Pages", description: "Centered, minimal or academic cover layouts with authors, dates and institution details." },
  { id: "front-matter", icon: UserListIcon, title: "Front Matter", description: "Title, authors, affiliations, abstract and keywords." },
  { id: "section", icon: FileTextIcon, title: "Rich Text & Sections", description: "Headings, formatting and shortcuts as you type." },
  { id: "math", icon: CalculatorIcon, title: "Math & Equations", description: "Inline and numbered equations that look like they came out of a journal." },
  { id: "theorem", icon: SealCheckIcon, title: "Theorems & Proofs", description: "Theorems, lemmas, definitions and proofs, numbered for you." },
  { id: "references", icon: LinkSimpleIcon, title: "Cross-references", description: "Point to any figure, table or equation and the number stays right as things move." },
  { id: "citations", icon: BooksIcon, title: "Citations & Bibliography", description: "Cite from your library and switch between ten citation styles in a click." },
  { id: "chart", icon: ChartBarHorizontalIcon, title: "Charts", description: "Charts built from a visual data table, with colors and value labels." },
  { id: "table", icon: TableIcon, title: "Data Tables", description: "Structured tables with headers, cell alignment and captions." },
  { id: "image", icon: ImageIcon, title: "Figures & Images", description: "Upload, crop, size and caption images as numbered figures." },
  { id: "drawing", icon: PencilSimpleIcon, title: "Drawings", description: "Freehand drawings that render as figures in the PDF." },
  { id: "mermaid", icon: NetworkIcon, title: "Diagrams", description: "Describe a flowchart and get a clean diagram." },
  { id: "code", icon: CodeSimpleIcon, title: "Code", description: "Syntax highlighting for many languages, with optional line numbers." },
  { id: "callout", icon: WarningCircleIcon, title: "Callouts", description: "Info, warning, tip, note, success and error banners." },
  { id: "blockquote", icon: QuotesIcon, title: "Blockquotes", description: "Quotes with an author citation." },
  { id: "lists", icon: ListBulletsIcon, title: "Lists", description: "Bullet, numbered, task and nested lists with custom start numbers." },
  { id: "footnotes", icon: NotePencilIcon, title: "Footnotes", description: "Numbered footnotes with rich definitions." },
  { id: "toc", icon: ListNumbersIcon, title: "Table of Contents", description: "An outline generated from your headings." },
  { id: "dividers", icon: MinusIcon, title: "Dividers & Page Breaks", description: "Control document flow with spacers, dividers and explicit page breaks." },
]

export function BlockLibrary() {
  return (
    <section id="blocks" className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="From papers to invoices"
        description="Resumes, invoices, cover pages, equations, citations and charts, ready to use. Numbering and layout are handled for you."
      />

      <div className="mt-10 md:mt-14">
        <BlockSpecimens />
      </div>

      <Reveal className="mt-12 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
        {BLOCK_TYPES_SHOWCASE.map((block, index) => (
          <div
            key={block.id}
            title={block.description}
            className="landing-line flex items-center gap-2.5 text-sm text-foreground/75"
            style={{ "--line-delay": `${index * 35}ms` } as CSSProperties}
          >
            <block.icon className="size-4 shrink-0 text-foreground/50" weight="regular" />
            {block.title}
          </div>
        ))}
      </Reveal>
    </section>
  )
}
