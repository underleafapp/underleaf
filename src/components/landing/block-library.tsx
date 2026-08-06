import {
  BookOpenIcon,
  FileTextIcon,
  CodeSimpleIcon,
  CalculatorIcon,
  ChartBarHorizontalIcon,
  TableIcon,
  ImageIcon,
  BriefcaseIcon,
  GraduationCapIcon,
  GitForkIcon,
  UserIcon,
  StackSimpleIcon,
  WarningCircleIcon,
  QuotesIcon,
  BookBookmarkIcon,
  ListNumbersIcon,
  NotePencilIcon,
  ArrowSquareOutIcon,
  BooksIcon,
  LightbulbIcon,
  MinusIcon,
  ShapesIcon,
} from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"

const BLOCK_TYPES_SHOWCASE = [
  { id: "cover", icon: BookOpenIcon, title: "Cover Pages", description: "Academic title pages with college name, subject, registration number, and design variants." },
  { id: "section", icon: FileTextIcon, title: "Rich Text & Sections", description: "Markdown editor with callout banners, block quotes, and structured headings." },
  { id: "code", icon: CodeSimpleIcon, title: "Syntax Highlighting", description: "Multi-language code snippets with line numbers and syntax highlighting." },
  { id: "math", icon: CalculatorIcon, title: "Math & Equations", description: "Inline and block equations rendered with publication-grade precision." },
  { id: "chart", icon: ChartBarHorizontalIcon, title: "Charts & Visuals", description: "Native bar charts built into your canvas, with customizable colors and labels." },
  { id: "table", icon: TableIcon, title: "Data Tables", description: "Structured data tables with custom headers, cell alignment, and captions." },
  { id: "contact", icon: UserIcon, title: "Contact Header", description: "Professional header block with name, title, and linked profiles for your resume." },
  { id: "experience", icon: BriefcaseIcon, title: "Work Experience", description: "Timeline entries with bullet points, descriptions, and technology tags." },
  { id: "education", icon: GraduationCapIcon, title: "Education", description: "Degree entries with institution, GPA, honors, and relevant coursework." },
  { id: "project", icon: GitForkIcon, title: "Projects", description: "Portfolio project cards with descriptions, tech stacks, and links." },
  { id: "structure", icon: StackSimpleIcon, title: "TOC & Appendix", description: "Auto-generated Table of Contents and formatted Appendix sections." },
  { id: "image", icon: ImageIcon, title: "Image Attachments", description: "Drag-and-drop image uploads with custom sizing, AI captions, and figure styling." },
  { id: "callout", icon: WarningCircleIcon, title: "Callouts", description: "Info, warning, tip, danger, and note banners that highlight what matters." },
  { id: "blockquote", icon: QuotesIcon, title: "Blockquotes", description: "Pull quotes with citations and custom accent colors." },
  { id: "definition", icon: BookBookmarkIcon, title: "Definition Lists", description: "Term/definition pairs for glossaries, in inline or card format." },
  { id: "lists", icon: ListNumbersIcon, title: "Lists", description: "Full bullet and numbered lists with custom start numbers." },
  { id: "footnotes", icon: NotePencilIcon, title: "Footnotes", description: "Add numbered footnotes anywhere in your document." },
  { id: "cross-refs", icon: ArrowSquareOutIcon, title: "Cross-References", description: "Link to figures, tables, or sections with automatic numbering." },
  { id: "bibliography", icon: BooksIcon, title: "Bibliography", description: "Full citations with author, title, DOI, and URL, auto-formatted." },
  { id: "problem", icon: LightbulbIcon, title: "Problem/Solution", description: "Numbered problems with separate solutions, perfect for assignments." },
  { id: "dividers", icon: MinusIcon, title: "Dividers & Page Breaks", description: "Control document flow with spacers, dividers, and explicit page breaks." },
  { id: "shapes", icon: ShapesIcon, title: "Shapes", description: "Rectangles, circles, and lines to decorate or annotate." },
]

export function BlockLibrary() {
  return (
    <section className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="Every block you need"
        description="Compose documents, resumes, and reports using 24 specialized, composable block types."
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
