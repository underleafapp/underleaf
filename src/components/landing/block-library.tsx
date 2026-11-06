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
} from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { BlockSpecimens } from "@/components/landing/block-specimens"
import { Reveal } from "@/components/landing/motion"
import type { CSSProperties } from "react"

const BLOCK_TYPES_SHOWCASE = [
  { id: "cover", icon: IdentificationCardIcon, title: "Cover Pages", description: "Centered, minimal or academic cover layouts with authors, dates and institution details." },
  { id: "front-matter", icon: UserListIcon, title: "Front Matter", description: "Title, authors with affiliations, ORCID iDs, abstract and keywords." },
  { id: "section", icon: FileTextIcon, title: "Rich Text & Sections", description: "Structured headings, alignment, and Markdown shortcuts as you type." },
  { id: "math", icon: CalculatorIcon, title: "Math & Equations", description: "Inline and numbered display equations, typeset with publication-grade precision." },
  { id: "theorem", icon: SealCheckIcon, title: "Theorems & Proofs", description: "Theorem, lemma, definition, remark, example and proof blocks with amsthm numbering." },
  { id: "references", icon: LinkSimpleIcon, title: "Cross-references", description: "Refer to figures, tables, equations, theorems and sections with live numbers." },
  { id: "citations", icon: BooksIcon, title: "Citations & Bibliography", description: "Cite from a searchable list, import BibTeX, and pick from ten citation styles." },
  { id: "chart", icon: ChartBarHorizontalIcon, title: "Charts", description: "Charts built from a visual data table, with colors and value labels." },
  { id: "table", icon: TableIcon, title: "Data Tables", description: "Structured tables with headers, cell alignment and captions." },
  { id: "image", icon: ImageIcon, title: "Figures & Images", description: "Upload, crop, size and caption images as numbered figures." },
  { id: "drawing", icon: PencilSimpleIcon, title: "Drawings", description: "Freehand drawings that render as figures in the PDF." },
  { id: "mermaid", icon: NetworkIcon, title: "Mermaid Diagrams", description: "Turn diagram code into clean, publication-ready visuals." },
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
        title="Every block you need"
        description="High-level blocks for everything a paper needs, with numbering and references handled for you. They are the same blocks your agent writes."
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
