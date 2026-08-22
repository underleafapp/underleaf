// Single source of truth for the block-type list. BlockType is derived from
// it, so the union and the array cannot drift apart.
export const ALL_BLOCK_TYPES = [
  "heading",
  "paragraph",
  "section",
  "code",
  "image",
  "problem",
  "table",
  "toc",
  "appendix",
  "hr",
  "pagebreak",
  "math",
  "barchart",
  "mermaid",
  "drawing",
  "callout",
  "blockquote",
  "definition",
  "contact",
  "experience",
  "education",
  "project",
  "shape",
  "list",
  "footnote",
  "ref",
  "bibliography",
] as const

export type BlockType = (typeof ALL_BLOCK_TYPES)[number]

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

export type Alignment = "left" | "center" | "right"

export interface WithCaption {
  caption: string
}

export interface WithAlignment {
  alignment?: Alignment
}

/**
 * Opt-in per-block font override for text-bearing blocks. Stores a catalog
 * id (or a legacy family-name string); render-time resolution in
 * `resolveFontFamily` maps it to the Typst family. Unresolvable values
 * inherit the document font — never a wrong font.
 */
export interface WithTextFont {
  fontFamily?: string
}

/**
 * Block types whose data can carry a per-block `fontFamily` override —
 * the single runtime source of truth. Consumed by the renderer (which
 * applies the scoped `#set text` wrapper), the validation schemas and the
 * editor's font pickers; tests pin all three against this list so a new
 * text block can never be added in one place and silently ignored by the
 * others. Deliberately excludes media blocks (image, chart, mermaid,
 * drawing, math), structural blocks (hr, pagebreak, shape), and blocks
 * whose text is auto-generated document structure (toc, bibliography,
 * ref, table).
 */
export const TEXT_FONT_BLOCK_TYPES: readonly BlockType[] = [
  "heading",
  "paragraph",
  "section",
  "problem",
  "appendix",
  "callout",
  "blockquote",
  "definition",
  "contact",
  "experience",
  "education",
  "project",
  "list",
  "footnote",
]

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export type CoverVariant = "centered" | "minimal" | "academic"
export type SectionVariant = "plain" | "decorative"
export type CodeVariant = "default" | "minimal" | "bordered" | "terminal"
export type TableVariant = "default" | "minimal"
export type ProblemVariant = "standard" | "compact" | "boxed"
export type HrVariant = "line" | "dashed" | "dotted" | "thick" | "spacer"

export type StyleDefaults = {
  section?: SectionVariant
  code?: CodeVariant
  table?: TableVariant
  problem?: ProblemVariant
  hr?: HrVariant
  callout?: CalloutVariant
  blockquote?: BlockquoteVariant
  definition?: DefinitionVariant
}

export interface CoverBlockData extends WithTextFont {
  title: string
  author: string
  subject: string
  date: string
  college: string
  registrationNumber: string
  lines: { label: string; value: string }[]
  variant?: CoverVariant
}

/**
 * Document-level cover page configuration — not a block. Lives on
 * `PdfOptions.coverPage`; absent or `enabled: false` means no cover page
 * is emitted.
 */
export interface CoverPageConfig extends CoverBlockData {
  enabled: boolean
}

export interface HeadingBlockData extends WithTextFont {
  text: string
  level: HeadingLevel
  variant?: SectionVariant
  accentColor?: string
  label?: string
}

export interface ParagraphBlockData extends WithAlignment, WithTextFont {
  content: string
}

export interface SectionBlockData extends WithAlignment, WithTextFont {
  heading: string
  content: string
  level?: HeadingLevel
  variant?: SectionVariant
  columns?: 1 | 2 | 3
  label?: string
  backgroundColor?: string
  accentColor?: string
}

export interface CodeBlockData {
  language: string
  code: string
  variant?: CodeVariant
  backgroundColor?: string
}

export interface ImageBlockData extends WithCaption, WithAlignment {
  file: File | null
  preview: string
  imageUrl?: string
  contentType?: string
  filename?: string
  width: string
  borderRadius?: number
  description?: string
  ocrText?: string
  label?: string
  borderColor?: string
  borderWidth?: number
  naturalWidth?: number
  naturalHeight?: number
  crop?: CropRect
}

export interface ProblemBlockData extends WithTextFont {
  number: number
  question: string
  solution: string
  variant?: ProblemVariant
}

export interface TableBlockData extends WithCaption {
  headers: string[]
  rows: string[][]
  showHeader?: boolean
  variant?: TableVariant
}

export interface TocBlockData {
  title: string
}

export interface AppendixBlockData extends WithTextFont {
  title: string
  content: string
}

export interface HrBlockData {
  variant?: HrVariant
}

export type PageBreakBlockData = Record<string, never>

export interface MathBlockData extends WithCaption {
  equation: string
  isBlock: boolean
  label?: string
}

export interface BarChartBlockData extends WithCaption, WithAlignment {
  title: string
  labels: string[]
  datasets: { label: string; data: number[] }[]
  colors?: string[]
  barBorderRadius?: number
  showValues?: boolean
}

export type MermaidTheme = "default" | "neutral" | "forest" | "dark"

export interface MermaidBlockData extends WithCaption, WithAlignment {
  source: string
  theme?: MermaidTheme
  width?: string
  label?: string
}

// The persisted shape of a drawing stroke. Structural rather than imported
// from drawesome so the model layer doesn't depend on a 0.x UI library's
// types. It is a superset-compatible description of what drawesome produces.
export interface DrawingStroke {
  id: number
  pen: string
  color: string
  size: number
  opacity: number
  points: number[][]
  erase?: boolean
  shape?: unknown
}

export interface DrawingBlockData extends WithCaption, WithAlignment {
  /** Committed strokes in board units; the source of truth for rendering. */
  strokes: DrawingStroke[]
  width?: string
  label?: string
}

export type CalloutVariant = "info" | "warning" | "tip" | "danger" | "note"

export interface CalloutBlockData extends WithTextFont {
  content: string
  variant?: CalloutVariant
}

export type BlockquoteVariant = "bordered" | "minimal"

export type DefinitionVariant = "inline" | "card"

export interface DefinitionBlockData extends WithTextFont {
  term: string
  definition: string
  variant?: DefinitionVariant
  cardBackground?: string
}

export interface BlockquoteBlockData extends WithTextFont {
  quote: string
  citation?: string
  variant?: BlockquoteVariant
  accentColor?: string
}

export type ContactLayout = "horizontal" | "stacked"

export interface ContactBlockData extends WithTextFont {
  name: string
  title: string
  email: string
  phone: string
  location: string
  links: { label: string; url: string }[]
  layout?: ContactLayout
}

export interface ExperienceBlockData extends WithTextFont {
  company: string
  location: string
  role: string
  startDate: string
  endDate: string
  isCurrent: boolean
  description: string
  bullets: string[]
  technologies: string[]
}

export interface EducationBlockData extends WithTextFont {
  school: string
  degree: string
  field: string
  startDate: string
  endDate: string
  gpa: string
  honors: string
  relevantCoursework: string
}

export interface ProjectBlockData extends WithTextFont {
  name: string
  role: string
  url: string
  description: string
  technologies: string[]
  bullets: string[]
  startDate: string
  endDate: string
}

export type ShapeType = "rect" | "circle" | "line"

export interface ShapeBlockData {
  shapeType: ShapeType
  width: string
  height: string
  fill: string
  stroke: string
  strokeWidth: number
}

export interface ListBlockData extends WithTextFont {
  ordered: boolean
  items: string[]
  start?: number
}

export interface FootnoteBlockData extends WithTextFont {
  content: string
  label?: string
}

export interface RefBlockData {
  target: string
  supplement?: string
}

export interface BibliographyEntry {
  key: string
  title: string
  author: string
  year: string
  publisher?: string
  journal?: string
  volume?: string
  issue?: string
  pages?: string
  url?: string
  doi?: string
}

export interface BibliographyBlockData {
  title: string
  entries: BibliographyEntry[]
}

export type BlockData =
  | HeadingBlockData
  | ParagraphBlockData
  | SectionBlockData
  | CodeBlockData
  | ImageBlockData
  | ProblemBlockData
  | TableBlockData
  | TocBlockData
  | AppendixBlockData
  | HrBlockData
  | PageBreakBlockData
  | MathBlockData
  | BarChartBlockData
  | MermaidBlockData
  | DrawingBlockData
  | CalloutBlockData
  | BlockquoteBlockData
  | DefinitionBlockData
  | ContactBlockData
  | ExperienceBlockData
  | EducationBlockData
  | ProjectBlockData
  | ShapeBlockData
  | ListBlockData
  | FootnoteBlockData
  | RefBlockData
  | BibliographyBlockData

export interface VariableDefinition {
  key: string
  value: string
}

export interface Block {
  id: string
  type: BlockType
  name?: string
  disabled?: boolean
  data: BlockData
}

export function getDefaultBlockName(type: BlockType): string {
  const names: Record<BlockType, string> = {
    heading: "Heading",
    paragraph: "Paragraph",
    section: "Section",
    code: "Code Block",
    image: "Image",
    problem: "Problem",
    table: "Table",
    toc: "Table of Contents",
    appendix: "Appendix",
    hr: "Horizontal Rule",
    pagebreak: "Page Break",
    math: "Math Equation",
    barchart: "Bar Chart",
    mermaid: "Mermaid Diagram",
    drawing: "Drawing",
    callout: "Callout",
    blockquote: "Block Quote",
    definition: "Definition",
    contact: "Contact",
    experience: "Experience",
    education: "Education",
    project: "Project",
    shape: "Shape",
    list: "List",
    footnote: "Footnote",
    ref: "Reference",
    bibliography: "Bibliography",
  }
  return names[type]
}

export function getDefaultData(type: BlockType): Block["data"] {
  switch (type) {
    case "heading":
      return { text: "", level: 1 }
    case "paragraph":
      return { content: "" }
    case "section":
      return { heading: "", content: "" }
    case "code":
      return { language: "python", code: "" }
    case "image":
      return { file: null, preview: "", caption: "", width: "100%" }
    case "problem":
      return { number: 1, question: "", solution: "" }
    case "table":
      return { caption: "", headers: ["", "", ""], rows: [["", "", ""], ["", "", ""], ["", "", ""]], showHeader: true }
    case "toc":
      return { title: "Table of Contents" }
    case "appendix":
      return { title: "", content: "" }
    case "hr":
      return {}
    case "pagebreak":
      return {}
    case "math":
      return { equation: "", isBlock: true, caption: "" }
    case "barchart":
      return { title: "", labels: ["", "", ""], datasets: [{ label: "", data: [0, 0, 0] }], caption: "", colors: ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7", "#F97316", "#EC4899", "#14B8A6"], barBorderRadius: 1, showValues: false }
    case "mermaid":
      return {
        source: "flowchart LR\n  A[Start] --> B{Decision}\n  B -->|Yes| C[Continue]\n  B -->|No| D[Stop]",
        caption: "",
        alignment: "center",
        width: "100%",
        theme: "default",
      }
    case "drawing":
      return { strokes: [], caption: "", alignment: "center", width: "100%" }
    case "callout":
      return { content: "", variant: "info" }
    case "blockquote":
      return { quote: "", citation: "", variant: "bordered" }
    case "definition":
      return { term: "", definition: "", variant: "inline" }
    case "contact":
      return { name: "", title: "", email: "", phone: "", location: "", links: [], layout: "horizontal" }
    case "experience":
      return { company: "", location: "", role: "", startDate: "", endDate: "", isCurrent: false, description: "", bullets: [""], technologies: [] }
    case "education":
      return { school: "", degree: "", field: "", startDate: "", endDate: "", gpa: "", honors: "", relevantCoursework: "" }
    case "project":
      return { name: "", role: "", url: "", description: "", technologies: [], bullets: [""], startDate: "", endDate: "" }
    case "shape":
      return { shapeType: "rect", width: "100%", height: "50pt", fill: "", stroke: "#000000", strokeWidth: 1 }
    case "list":
      return { ordered: false, items: [""], start: 1 }
    case "footnote":
      return { content: "", label: "" }
    case "ref":
      return { target: "", supplement: "" }
    case "bibliography":
      return { title: "References", entries: [] }
  }
}

export function getDefaultVariables(): VariableDefinition[] {
  return []
}

export interface Assignment {
  id: string
  title: string
  template: string
  blocks: Block[]
  status: "draft" | "queued" | "processing" | "done" | "error"
  pdfUrl?: string
}
