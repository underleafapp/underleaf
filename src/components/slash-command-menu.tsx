import { useState, useEffect, useRef, useCallback, type KeyboardEvent } from "react"
import {
  TextHOneIcon,
  TextHTwoIcon,
  TextHThreeIcon,
  ArticleIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  SigmaIcon,
  CodeIcon,
  QuestionIcon,
  WarningIcon,
  QuotesIcon,
  BookOpenIcon,
  TableIcon,
  ChartBarHorizontalIcon,
  FlowArrowIcon,
  ImageIcon,
  ScribbleLoopIcon,
  ListIcon,
  BookmarkIcon,
  MinusIcon,
  ArrowLineDownIcon,
  UserIcon,
  BriefcaseIcon,
  GraduationCapIcon,
  GitBranchIcon,
  BookOpenTextIcon,
} from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

export interface SlashCommandItem {
  id: string
  title: string
  description: string
  shortcut?: string
  keywords: string[]
  icon: typeof ArticleIcon
  type: BlockType
  initialData?: Record<string, unknown>
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  // Text & Structure
  {
    id: "heading-1",
    title: "Heading 1",
    description: "Large section heading",
    shortcut: "#",
    keywords: ["h1", "heading", "title", "section", "header"],
    icon: TextHOneIcon,
    type: "heading",
    initialData: { text: "", level: 1 },
  },
  {
    id: "heading-2",
    title: "Heading 2",
    description: "Medium subsection heading",
    shortcut: "##",
    keywords: ["h2", "heading", "subsection", "header"],
    icon: TextHTwoIcon,
    type: "heading",
    initialData: { text: "", level: 2 },
  },
  {
    id: "heading-3",
    title: "Heading 3",
    description: "Small sub-subsection heading",
    shortcut: "###",
    keywords: ["h3", "heading", "subheading", "header"],
    icon: TextHThreeIcon,
    type: "heading",
    initialData: { text: "", level: 3 },
  },
  {
    id: "paragraph",
    title: "Text",
    description: "Standard body text paragraph",
    shortcut: "text",
    keywords: ["p", "paragraph", "text", "body", "prose"],
    icon: ArticleIcon,
    type: "paragraph",
    initialData: { content: "" },
  },
  {
    id: "bullet-list",
    title: "Bullet List",
    description: "Unordered bulleted list",
    shortcut: "-",
    keywords: ["bullet", "list", "unordered", "items"],
    icon: ListBulletsIcon,
    type: "list",
    initialData: { ordered: false, items: [""] },
  },
  {
    id: "numbered-list",
    title: "Numbered List",
    description: "Ordered numbered list",
    shortcut: "1.",
    keywords: ["numbered", "list", "ordered", "numbers", "items"],
    icon: ListNumbersIcon,
    type: "list",
    initialData: { ordered: true, items: [""] },
  },
  {
    id: "blockquote",
    title: "Quote",
    description: "Block quote or citation",
    shortcut: ">",
    keywords: ["quote", "blockquote", "citation"],
    icon: QuotesIcon,
    type: "blockquote",
    initialData: { quote: "" },
  },
  {
    id: "callout",
    title: "Callout",
    description: "Highlight box with an accent icon",
    shortcut: "box",
    keywords: ["callout", "notice", "alert", "warning", "info", "tip"],
    icon: WarningIcon,
    type: "callout",
    initialData: { content: "", variant: "info" },
  },

  // Academic & Math
  {
    id: "math",
    title: "Math Equation",
    description: "LaTeX equation with instant Typst rendering",
    shortcut: "$$",
    keywords: ["math", "equation", "formula", "latex", "katex", "typst"],
    icon: SigmaIcon,
    type: "math",
    initialData: { equation: "", isBlock: true },
  },
  {
    id: "problem",
    title: "Problem & Solution",
    description: "Academic problem with expandable solution",
    shortcut: "prob",
    keywords: ["problem", "solution", "exercise", "question", "answer"],
    icon: QuestionIcon,
    type: "problem",
    initialData: { number: 1, question: "", solution: "" },
  },
  {
    id: "definition",
    title: "Definition / Theorem",
    description: "Formal term or mathematical theorem",
    shortcut: "def",
    keywords: ["definition", "theorem", "lemma", "proposition", "term", "glossary"],
    icon: BookOpenIcon,
    type: "definition",
    initialData: { term: "", definition: "" },
  },
  {
    id: "toc",
    title: "Table of Contents",
    description: "Auto-generated document outline",
    shortcut: "toc",
    keywords: ["toc", "table of contents", "outline", "index"],
    icon: ListIcon,
    type: "toc",
    initialData: { title: "Table of Contents" },
  },
  {
    id: "appendix",
    title: "Appendix",
    description: "Supplementary document section",
    shortcut: "app",
    keywords: ["appendix", "supplement", "addendum"],
    icon: BookmarkIcon,
    type: "appendix",
    initialData: { title: "", content: "" },
  },
  {
    id: "bibliography",
    title: "Bibliography",
    description: "Academic references and BibTeX citations",
    shortcut: "bib",
    keywords: ["bibliography", "references", "citations", "bibtex"],
    icon: BookOpenTextIcon,
    type: "bibliography",
    initialData: { title: "References", entries: [] },
  },

  // Code & Media
  {
    id: "code",
    title: "Code Block",
    description: "Syntax-highlighted code snippet",
    shortcut: "```",
    keywords: ["code", "programming", "python", "javascript", "snippet"],
    icon: CodeIcon,
    type: "code",
    initialData: { language: "python", code: "" },
  },
  {
    id: "table",
    title: "Table",
    description: "Interactive data grid",
    shortcut: "grid",
    keywords: ["table", "grid", "rows", "columns", "data"],
    icon: TableIcon,
    type: "table",
    initialData: { caption: "", headers: ["", "", ""], rows: [["", "", ""], ["", "", ""]] },
  },
  {
    id: "barchart",
    title: "Bar Chart",
    description: "Visual bar chart with dataset customization",
    shortcut: "chart",
    keywords: ["barchart", "chart", "graph", "plot", "bars"],
    icon: ChartBarHorizontalIcon,
    type: "barchart",
    initialData: { title: "", labels: ["A", "B", "C"], datasets: [{ label: "Series 1", data: [10, 25, 15] }] },
  },
  {
    id: "mermaid",
    title: "Mermaid Diagram",
    description: "Flowcharts, sequence and architecture diagrams",
    shortcut: "flow",
    keywords: ["mermaid", "diagram", "flowchart", "graphviz", "architecture"],
    icon: FlowArrowIcon,
    type: "mermaid",
    initialData: { source: "flowchart LR\n  A[Start] --> B[Process] --> C[End]" },
  },
  {
    id: "image",
    title: "Image",
    description: "Upload photo, figure or diagram",
    shortcut: "img",
    keywords: ["image", "picture", "photo", "figure", "upload"],
    icon: ImageIcon,
    type: "image",
    initialData: { file: null, preview: "", caption: "", width: "100%" },
  },
  {
    id: "drawing",
    title: "Drawing Canvas",
    description: "Freehand vector sketching board",
    shortcut: "draw",
    keywords: ["drawing", "sketch", "canvas", "pen", "whiteboard"],
    icon: ScribbleLoopIcon,
    type: "drawing",
    initialData: { strokes: [] },
  },

  // Layout & Resume
  {
    id: "hr",
    title: "Divider",
    description: "Visual horizontal line separator",
    shortcut: "---",
    keywords: ["divider", "hr", "horizontal rule", "separator", "line"],
    icon: MinusIcon,
    type: "hr",
    initialData: {},
  },
  {
    id: "pagebreak",
    title: "Page Break",
    description: "Force a new page in the compiled PDF",
    shortcut: "page",
    keywords: ["pagebreak", "new page", "break"],
    icon: ArrowLineDownIcon,
    type: "pagebreak",
    initialData: {},
  },
  {
    id: "experience",
    title: "Work Experience",
    description: "Resume role, company and responsibilities",
    shortcut: "exp",
    keywords: ["experience", "job", "work", "resume", "career"],
    icon: BriefcaseIcon,
    type: "experience",
    initialData: { company: "", role: "", startDate: "", endDate: "", isCurrent: false, description: "", bullets: [""] },
  },
  {
    id: "education",
    title: "Education",
    description: "Resume degree, university and achievements",
    shortcut: "edu",
    keywords: ["education", "school", "degree", "university", "resume"],
    icon: GraduationCapIcon,
    type: "education",
    initialData: { school: "", degree: "", field: "", startDate: "", endDate: "" },
  },
  {
    id: "project",
    title: "Project",
    description: "Portfolio project with link and bullets",
    shortcut: "proj",
    keywords: ["project", "portfolio", "repo", "resume"],
    icon: GitBranchIcon,
    type: "project",
    initialData: { name: "", role: "", url: "", description: "", bullets: [""] },
  },
  {
    id: "contact",
    title: "Contact Info",
    description: "Header with name, email and links",
    shortcut: "contact",
    keywords: ["contact", "info", "email", "links", "resume"],
    icon: UserIcon,
    type: "contact",
    initialData: { name: "", title: "", email: "", phone: "", location: "", links: [] },
  },
]

export interface SlashCommandMenuProps {
  query: string
  onSelect: (item: SlashCommandItem) => void
  onClose: () => void
  className?: string
}

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const cleanQuery = query.toLowerCase().trim().replace(/^\//, "")
  if (!cleanQuery) return SLASH_COMMANDS
  return SLASH_COMMANDS.filter((cmd) => {
    if (cmd.title.toLowerCase().includes(cleanQuery)) return true
    if (cmd.shortcut && cmd.shortcut.toLowerCase().includes(cleanQuery)) return true
    if (cmd.type.toLowerCase().includes(cleanQuery)) return true
    return cmd.keywords.some((k) => k.toLowerCase().includes(cleanQuery))
  })
}

export function SlashCommandMenu({ query, onSelect, onClose, className }: SlashCommandMenuProps) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const items = filterSlashCommands(query)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0))
    } else if (e.key === "Enter") {
      e.preventDefault()
      if (items[selectedIndex]) {
        onSelect(items[selectedIndex])
      }
    } else if (e.key === "Escape") {
      e.preventDefault()
      onClose()
    }
  }, [items, selectedIndex, onSelect, onClose])

  useEffect(() => {
    const el = listRef.current?.children[selectedIndex] as HTMLElement | undefined
    if (el) {
      el.scrollIntoView({ block: "nearest" })
    }
  }, [selectedIndex])

  if (items.length === 0) {
    return (
      <div className={cn("z-50 w-72 rounded-xl border bg-popover/95 p-3 text-xs text-muted-foreground shadow-xl backdrop-blur animate-in fade-in zoom-in-95", className)}>
        No matching blocks found.
      </div>
    )
  }

  return (
    <div
      ref={listRef}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      className={cn(
        "z-50 max-h-80 w-72 overflow-y-auto rounded-xl border bg-popover/95 p-1.5 shadow-2xl backdrop-blur animate-in fade-in zoom-in-95 focus:outline-none",
        className,
      )}
    >
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
        Insert Block
      </div>
      {items.map((item, i) => {
        const Icon = item.icon
        const isSelected = i === selectedIndex
        return (
          <button
            key={item.id}
            type="button"
            onMouseEnter={() => setSelectedIndex(i)}
            onClick={() => onSelect(item)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer outline-none",
              isSelected ? "bg-accent text-accent-foreground font-medium" : "text-foreground hover:bg-accent/60",
            )}
          >
            <div className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-md border",
              isSelected ? "border-accent-foreground/20 bg-background" : "border-border/60 bg-muted/40",
            )}>
              <Icon className="size-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span className="truncate font-medium">{item.title}</span>
                {item.shortcut && (
                  <kbd className="ml-1 shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                    {item.shortcut}
                  </kbd>
                )}
              </div>
              <p className="truncate text-[10px] text-muted-foreground">{item.description}</p>
            </div>
          </button>
        )
      })}
    </div>
  )
}
