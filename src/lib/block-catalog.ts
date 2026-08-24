import {
  ArrowLineDownIcon,
  ArticleIcon,
  BookOpenIcon,
  BookOpenTextIcon,
  BookmarkIcon,
  BriefcaseIcon,
  ChartBarHorizontalIcon,
  CodeIcon,
  FileTextIcon,
  FlowArrowIcon,
  GitBranchIcon,
  GraduationCapIcon,
  ImageIcon,
  LinkIcon,
  ListBulletsIcon,
  ListIcon,
  MinusIcon,
  NotePencilIcon,
  NumberCircleOneIcon,
  QuotesIcon,
  RowsIcon,
  ScribbleLoopIcon,
  SigmaIcon,
  TableIcon,
  TextHOneIcon,
  UserIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import type { BlockType } from "@/types/block"

export type BlockIcon = typeof FileTextIcon

export type BlockCatalogItem = {
  type: BlockType
  label: string
  keywords: string[]
  icon: BlockIcon
}

export const BLOCK_ICONS: Record<BlockType, BlockIcon> = {
  heading: TextHOneIcon,
  paragraph: ArticleIcon,
  section: FileTextIcon,
  code: CodeIcon,
  image: ImageIcon,
  problem: NotePencilIcon,
  table: TableIcon,
  toc: ListIcon,
  appendix: BookmarkIcon,
  hr: MinusIcon,
  pagebreak: ArrowLineDownIcon,
  math: SigmaIcon,
  barchart: ChartBarHorizontalIcon,
  mermaid: FlowArrowIcon,
  drawing: ScribbleLoopIcon,
  callout: WarningIcon,
  blockquote: QuotesIcon,
  definition: BookOpenIcon,
  contact: UserIcon,
  experience: BriefcaseIcon,
  education: GraduationCapIcon,
  project: GitBranchIcon,
  shape: RowsIcon,
  list: ListBulletsIcon,
  footnote: NumberCircleOneIcon,
  ref: LinkIcon,
  bibliography: BookOpenTextIcon,
}

const BLOCK_LABELS: Record<BlockType, string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  section: "Section",
  code: "Code Block",
  image: "Image",
  problem: "Problem",
  table: "Table",
  toc: "Table of Contents",
  appendix: "Appendix",
  hr: "Divider",
  pagebreak: "Page Break",
  math: "Math",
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

const BLOCK_KEYWORDS: Record<BlockType, string[]> = {
  heading: ["title", "h1", "h2", "h3", "header", "section"],
  paragraph: ["text", "prose", "body", "content"],
  section: ["heading", "text", "chapter"],
  code: ["programming", "snippet", "source"],
  image: ["picture", "photo", "figure"],
  problem: ["question", "exercise", "solution", "exam"],
  table: ["data", "grid"],
  toc: ["contents", "outline", "index"],
  appendix: ["supplement", "attachment"],
  hr: ["horizontal rule", "separator", "line"],
  pagebreak: ["page break", "new page"],
  math: ["equation", "formula", "latex"],
  barchart: ["chart", "graph", "data"],
  mermaid: ["diagram", "flowchart", "visualization"],
  drawing: ["sketch", "freehand"],
  callout: ["notice", "warning", "admonition"],
  blockquote: ["quote", "citation"],
  definition: ["term", "glossary"],
  contact: ["person", "email", "phone"],
  experience: ["job", "work", "resume"],
  education: ["school", "degree", "resume"],
  project: ["portfolio", "work", "resume"],
  shape: ["box", "rectangle", "layout"],
  list: ["bullets", "numbered", "items"],
  footnote: ["note", "citation", "reference"],
  ref: ["link", "cross reference", "anchor"],
  bibliography: ["references", "sources", "citations"],
}

export const BLOCK_CATALOG: BlockCatalogItem[] = (Object.keys(BLOCK_LABELS) as BlockType[]).map((type) => ({
  type,
  label: BLOCK_LABELS[type],
  keywords: [type, ...BLOCK_KEYWORDS[type]],
  icon: BLOCK_ICONS[type],
}))

export const BLOCK_GROUPS: Array<{ group: string; items: BlockCatalogItem[] }> = [
  {
    group: "Text & Structure",
    items: ["heading", "paragraph", "toc", "appendix", "pagebreak", "hr"].map(
      (type) => BLOCK_CATALOG.find((item) => item.type === type)!,
    ),
  },
  {
    group: "Content",
    items: ["code", "image", "table", "math", "barchart", "mermaid", "drawing", "callout", "blockquote", "definition"].map(
      (type) => BLOCK_CATALOG.find((item) => item.type === type)!,
    ),
  },
  {
    group: "Resume",
    items: ["contact", "experience", "education", "project"].map(
      (type) => BLOCK_CATALOG.find((item) => item.type === type)!,
    ),
  },
  {
    group: "Layout & references",
    items: ["shape", "list", "footnote", "ref", "bibliography"].map(
      (type) => BLOCK_CATALOG.find((item) => item.type === type)!,
    ),
  },
]
