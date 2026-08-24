import * as React from "react"
import {
  TextHOneIcon,
  TextHTwoIcon,
  TextHThreeIcon,
  ArticleIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  SigmaIcon,
  CodeIcon,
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
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

export interface SlashCommandItem {
  id: string
  title: string
  description: string
  category: "Basic blocks" | "Media & Code" | "Academic & Structure" | "Resume & Bio"
  shortcut?: string
  keywords: string[]
  icon: typeof ArticleIcon
  type: BlockType
  initialData?: Record<string, unknown>
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  // Basic blocks
  {
    id: "heading-1",
    title: "Heading 1",
    description: "Large section heading",
    category: "Basic blocks",
    shortcut: "#",
    keywords: ["h1", "heading", "title", "section", "header", "turn h1", "turn heading", "turn into heading 1"],
    icon: TextHOneIcon,
    type: "heading",
    initialData: { text: "", level: 1 },
  },
  {
    id: "heading-2",
    title: "Heading 2",
    description: "Medium subsection heading",
    category: "Basic blocks",
    shortcut: "##",
    keywords: ["h2", "heading", "subsection", "header", "turn h2", "turn heading 2", "turn into heading 2"],
    icon: TextHTwoIcon,
    type: "heading",
    initialData: { text: "", level: 2 },
  },
  {
    id: "heading-3",
    title: "Heading 3",
    description: "Small sub-subsection heading",
    category: "Basic blocks",
    shortcut: "###",
    keywords: ["h3", "heading", "subheading", "header", "turn h3", "turn heading 3", "turn into heading 3"],
    icon: TextHThreeIcon,
    type: "heading",
    initialData: { text: "", level: 3 },
  },
  {
    id: "paragraph",
    title: "Text",
    description: "Standard body text paragraph",
    category: "Basic blocks",
    shortcut: "text",
    keywords: ["p", "paragraph", "text", "body", "prose", "turn text", "turn paragraph", "turn into text"],
    icon: ArticleIcon,
    type: "paragraph",
    initialData: { content: "" },
  },
  {
    id: "bullet-list",
    title: "Bullet List",
    description: "Unordered bulleted list",
    category: "Basic blocks",
    shortcut: "-",
    keywords: ["bullet", "list", "unordered", "items", "turn bullet", "turn list", "turn into bullet list"],
    icon: ListBulletsIcon,
    type: "list",
    initialData: { ordered: false, items: [""] },
  },
  {
    id: "numbered-list",
    title: "Numbered List",
    description: "Ordered numbered list",
    category: "Basic blocks",
    shortcut: "1.",
    keywords: ["numbered", "list", "ordered", "numbers", "items", "turn numbered", "turn number list", "turn into numbered list"],
    icon: ListNumbersIcon,
    type: "list",
    initialData: { ordered: true, items: [""] },
  },
  {
    id: "blockquote",
    title: "Quote",
    description: "Block quote or citation",
    category: "Basic blocks",
    shortcut: ">",
    keywords: ["quote", "blockquote", "citation", "turn quote", "turn blockquote", "turn into quote"],
    icon: QuotesIcon,
    type: "blockquote",
    initialData: { quote: "" },
  },
  {
    id: "callout",
    title: "Callout",
    description: "Highlight box with an accent icon",
    category: "Basic blocks",
    shortcut: "box",
    keywords: ["callout", "notice", "alert", "warning", "info", "tip", "turn callout", "turn into callout"],
    icon: WarningIcon,
    type: "callout",
    initialData: { content: "", variant: "info" },
  },
  {
    id: "hr",
    title: "Divider",
    description: "Visual horizontal line separator",
    category: "Basic blocks",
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
    category: "Basic blocks",
    shortcut: "page",
    keywords: ["pagebreak", "new page", "break"],
    icon: ArrowLineDownIcon,
    type: "pagebreak",
    initialData: {},
  },

  // Media & Code
  {
    id: "code",
    title: "Code Block",
    description: "Syntax-highlighted code snippet",
    category: "Media & Code",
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
    category: "Media & Code",
    shortcut: "grid",
    keywords: ["table", "grid", "rows", "columns", "data"],
    icon: TableIcon,
    type: "table",
    initialData: { caption: "", headers: ["", "", ""], rows: [["", "", ""], ["", "", ""]] },
  },
  {
    id: "math",
    title: "Math Equation",
    description: "LaTeX equation with instant Typst rendering",
    category: "Media & Code",
    shortcut: "$$",
    keywords: ["math", "equation", "formula", "latex", "katex", "typst"],
    icon: SigmaIcon,
    type: "math",
    initialData: { equation: "", isBlock: true },
  },
  {
    id: "mermaid",
    title: "Mermaid Diagram",
    description: "Flowcharts, sequence and architecture diagrams",
    category: "Media & Code",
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
    category: "Media & Code",
    shortcut: "img",
    keywords: ["image", "picture", "photo", "figure", "upload"],
    icon: ImageIcon,
    type: "image",
    initialData: { file: null, preview: "", caption: "", width: "100%" },
  },
  {
    id: "barchart",
    title: "Bar Chart",
    description: "Visual bar chart with dataset customization",
    category: "Media & Code",
    shortcut: "chart",
    keywords: ["barchart", "chart", "graph", "plot", "bars"],
    icon: ChartBarHorizontalIcon,
    type: "barchart",
    initialData: { title: "", labels: ["A", "B", "C"], datasets: [{ label: "Series 1", data: [10, 25, 15] }] },
  },
  {
    id: "drawing",
    title: "Drawing Canvas",
    description: "Freehand vector sketching board",
    category: "Media & Code",
    shortcut: "draw",
    keywords: ["drawing", "sketch", "canvas", "pen", "whiteboard"],
    icon: ScribbleLoopIcon,
    type: "drawing",
    initialData: { strokes: [] },
  },

  // Academic & Structure
  {
    id: "definition",
    title: "Definition / Theorem",
    description: "Formal term or mathematical theorem",
    category: "Academic & Structure",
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
    category: "Academic & Structure",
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
    category: "Academic & Structure",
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
    category: "Academic & Structure",
    shortcut: "bib",
    keywords: ["bibliography", "references", "citations", "bibtex"],
    icon: BookOpenTextIcon,
    type: "bibliography",
    initialData: { title: "References", entries: [] },
  },

  // Resume & Bio
  {
    id: "experience",
    title: "Work Experience",
    description: "Resume role, company and responsibilities",
    category: "Resume & Bio",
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
    category: "Resume & Bio",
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
    category: "Resume & Bio",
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
    category: "Resume & Bio",
    shortcut: "contact",
    keywords: ["contact", "info", "email", "links", "resume"],
    icon: UserIcon,
    type: "contact",
    initialData: { name: "", title: "", email: "", phone: "", location: "", links: [] },
  },
]

const CATEGORIES: SlashCommandItem["category"][] = [
  "Basic blocks",
  "Media & Code",
  "Academic & Structure",
  "Resume & Bio",
]

export interface SlashCommandMenuHandle {
  handleKeyDown: (e: React.KeyboardEvent | KeyboardEvent) => boolean
}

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

export const SlashCommandMenu = React.forwardRef<SlashCommandMenuHandle, SlashCommandMenuProps>(
  function SlashCommandMenu({ query, onSelect, onClose, className }, ref) {
    const items = filterSlashCommands(query)
    const [selectedIndex, setSelectedIndex] = React.useState(0)

    React.useEffect(() => {
      setSelectedIndex(0)
    }, [query])

    const handleKeyDown = React.useCallback(
      (e: React.KeyboardEvent | KeyboardEvent) => {
        if (e.key === "ArrowDown") {
          e.preventDefault()
          setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0))
          return true
        }
        if (e.key === "ArrowUp") {
          e.preventDefault()
          setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0))
          return true
        }
        if (e.key === "Enter") {
          e.preventDefault()
          if (items[selectedIndex]) {
            onSelect(items[selectedIndex])
            return true
          }
        }
        if (e.key === "Escape") {
          e.preventDefault()
          onClose()
          return true
        }
        return false
      },
      [items, selectedIndex, onSelect, onClose],
    )

    const listRef = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
      if (!listRef.current) return
      const selectedEl = listRef.current.querySelector<HTMLElement>('[data-selected="true"]')
      if (selectedEl) {
        selectedEl.scrollIntoView({ block: "nearest" })
      }
    }, [selectedIndex])

    React.useImperativeHandle(ref, () => ({
      handleKeyDown,
    }))

    if (items.length === 0) {
      return (
        <Command className={cn("z-50 w-72 rounded-xl border border-border/80 bg-popover/95 shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95", className)}>
          <CommandEmpty className="py-3 text-center text-xs text-muted-foreground">
            No matching blocks found.
          </CommandEmpty>
        </Command>
      )
    }

    return (
      <Command
        className={cn(
          "z-50 w-72 overflow-hidden rounded-xl border border-border/80 bg-popover/95 shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95 focus:outline-none",
          className,
        )}
        onKeyDown={handleKeyDown}
      >
        <CommandList ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
          {CATEGORIES.map((category) => {
            const categoryItems = items.filter((item) => item.category === category)
            if (categoryItems.length === 0) return null
            return (
              <CommandGroup key={category} heading={category} className="px-1 py-1">
                {categoryItems.map((item) => {
                  const globalIdx = items.indexOf(item)
                  const isSelected = globalIdx === selectedIndex
                  const Icon = item.icon
                  return (
                    <CommandItem
                      key={item.id}
                      value={`${item.title} ${item.keywords.join(" ")}`}
                      onMouseEnter={() => setSelectedIndex(globalIdx)}
                      onSelect={() => onSelect(item)}
                      data-selected={isSelected}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer outline-none",
                        isSelected && "bg-accent text-accent-foreground font-medium",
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
                            <CommandShortcut className="ml-1 font-mono text-[9px]">
                              {item.shortcut}
                            </CommandShortcut>
                          )}
                        </div>
                        <p className="truncate text-[10px] text-muted-foreground">{item.description}</p>
                      </div>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            )
          })}
        </CommandList>
      </Command>
    )
  },
)
