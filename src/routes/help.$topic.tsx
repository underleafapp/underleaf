import { createFileRoute, Link, useParams, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { Book, FileText, Keyboard, HelpCircle, Sparkles, ArrowLeft, ChevronRight, MessageSquare, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { HelpChat } from "@/components/help-chat"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/help/$topic")({
  component: HelpTopicPage,
})

const guides = [
  { slug: "getting-started", title: "Getting Started", icon: Book },
  { slug: "block-types", title: "Block Types Guide", icon: FileText },
  { slug: "keyboard-shortcuts", title: "Keyboard Shortcuts", icon: Keyboard },
  { slug: "about", title: "About talex", icon: HelpCircle },
]

const guideContent: Record<string, { title: string; sections: { heading: string; content: string }[] }> = {
  "getting-started": {
    title: "Getting Started",
    sections: [
      {
        heading: "What is talex?",
        content:
          "talex is an AI-powered document editor designed for students and professionals. It turns assignments and reports into beautiful PDFs using a block-based editor and the Typst typesetting engine — all in your browser, no installation required.",
      },
      {
        heading: "Creating Your First Document",
        content:
          "Start by clicking 'New Draft' from the File menu or pressing ⌘N. Give your document a title, then add blocks (cover page, sections, code blocks, images, etc.) from the Insert menu or by clicking the '+' buttons in the blocks panel on the left.",
      },
      {
        heading: "Adding Blocks",
        content:
          "Blocks are the building blocks of your document. Use the Insert menu or the 'Show Blocks Toolbar' toggle (View menu) to see quick-add buttons. You can add: Cover Pages, Sections, Code Blocks, Images, Math equations, Tables, Bar Charts, Problems, Table of Contents, Appendices, Dividers, Page Breaks, and Groups.",
      },
      {
        heading: "Arranging Blocks",
        content:
          "Drag and drop blocks in the left sidebar to reorder them. Blocks within Groups can also be reordered. Use the Select mode to select multiple blocks and group them together.",
      },
      {
        heading: "Compiling to PDF",
        content:
          "Once your document is ready, click the Compile button (▶) or press ⌘⏎. The PDF preview will appear on the right. To download, click the Download button or press ⌘⇧⏎. Compilation happens entirely in your browser using WebAssembly.",
      },
      {
        heading: "AI Assistant",
        content:
          "The AI assistant (Sparkle icon in the top-right quick actions) can help you write content, generate code blocks, create tables, and more. It has full access to your document blocks and can edit them directly. Click the assistant icon or press a configured shortcut to open it.",
      },
      {
        heading: "Saving and Versions",
        content:
          "Your work auto-saves to your browser's IndexedDB with a 1-second debounce. Version snapshots are created every 30 seconds (up to 50 per draft). Use ⌘S to save manually, and ⌘H to open the version history to restore earlier versions.",
      },
    ],
  },
  "block-types": {
    title: "Block Types Guide",
    sections: [
      {
        heading: "Cover Page",
        content:
          "A cover page block with fields for title, author, subject, date, college, registration number, and custom lines. Multiple cover style variants are available. The cover is typically the first block in your document.",
      },
      {
        heading: "Section",
        content:
          "A content section with a heading and rich text body. Supports headings, paragraphs, bold, italic, lists, links, and more via the TipTap rich text editor. Multiple section variants are available (standard, number, etc.).",
      },
      {
        heading: "Code Block",
        content:
          "Display source code with syntax highlighting. Supports many programming languages (Python, JavaScript, Rust, etc.). Includes a caption field and multiple display variants (standard, framed, etc.).",
      },
      {
        heading: "Image",
        content:
          "Embed images in your document. Supports drag-and-drop upload from your filesystem. Configure width percentage and add a descriptive caption. Images are embedded directly in the compiled PDF.",
      },
      {
        heading: "Math",
        content:
          "Write mathematical equations using LaTeX/Typst math notation. Supports both inline and block display modes. Includes a caption field for numbered equations.",
      },
      {
        heading: "Table",
        content:
          "Create structured tables with headers and data rows. Supports show/hide headers and multiple visual variants (standard, striped, bordered, minimal). Each cell is editable.",
      },
      {
        heading: "Bar Chart",
        content:
          "Visualize data with bar charts. Configure labels, multiple datasets, custom colors, bar border radius, and value display. Charts render using Chart.js and are embedded as images in the PDF.",
      },
      {
        heading: "Problem",
        content:
          "A problem-solution block with a numbered question and solution field. Useful for homework assignments and problem sets. The problem number auto-increments.",
      },
      {
        heading: "Table of Contents",
        content:
          "Automatically generates a table of contents based on section headings in your document. Customize the title text. The TOC is rendered during PDF compilation.",
      },
      {
        heading: "Appendix",
        content:
          "Add supplementary material with a title and rich text content. Appendices appear after the main content in the compiled PDF.",
      },
      {
        heading: "Divider",
        content:
          "A horizontal rule (thematic break) to visually separate sections of your document.",
      },
      {
        heading: "Page Break",
        content:
          "Forces a page break at the specified position in the document. Useful for controlling layout.",
      },
      {
        heading: "Group",
        content:
          "A container for organizing multiple blocks. Groups can be expanded/collapsed in the editor. Drag blocks into a group to organize related content. Groups can be nested.",
      },
    ],
  },
  "keyboard-shortcuts": {
    title: "Keyboard Shortcuts",
    sections: [
      {
        heading: "Document Actions",
        content: [
          "⌘N — New Draft",
          "⌘S — Save",
          "⌘⏎ — Export PDF (Compile)",
          "⌘⇧⏎ — Download PDF",
          "⌘H — Version History",
        ].join("\n"),
      },
      {
        heading: "Editing",
        content: [
          "⌘Z — Undo",
          "⌘⇧Z (or ⌘Y) — Redo",
        ].join("\n"),
      },
      {
        heading: "View",
        content: [
          "⌘B — Toggle Blocks Panel (left sidebar)",
          "⌘J — Toggle Preview Panel (right sidebar)",
          "⌘? — Help Center",
        ].join("\n"),
      },
      {
        heading: "Rich Text Editor (inside Section blocks)",
        content: [
          "⌘B — Bold",
          "⌘I — Italic",
          "⌘U — Underline",
          "⌘K — Insert Link",
          "⌘⇧7 — Ordered List",
          "⌘⇧8 — Bullet List",
        ].join("\n"),
      },
    ],
  },
  about: {
    title: "About talex",
    sections: [
      {
        heading: "What is talex?",
        content:
          "talex (stylized in lowercase) is an AI-powered document editor that transforms assignments into beautiful PDFs. It runs entirely in the browser — no server-side PDF generation needed.",
      },
      {
        heading: "Technology",
        content:
          "Built with React 19, TypeScript, Vite, and TanStack Router. PDF compilation uses Typst via WebAssembly (@myriaddreamin/typst-ts-web-compiler), running entirely in your browser. The AI assistant uses Groq (OpenAI-compatible API) with optional Google Gemini fallback.",
      },
      {
        heading: "Open Source",
        content:
          "talex is open source software. You can find the source code and contribute on GitHub. The project uses a permissive license.",
      },
      {
        heading: "Data Privacy",
        content:
          "All document data is stored locally in your browser's IndexedDB. No document content is ever sent to any server except when you explicitly use the AI assistant feature (which sends block content to the configured AI provider). PDF compilation happens entirely in your browser.",
      },
    ],
  },
}

function HelpTopicPage() {
  const { topic } = useParams({ from: "/help/$topic" })
  const navigate = useNavigate()
  const [chatOpen, setChatOpen] = useState(false)

  const content = guideContent[topic]
  const currentGuide = guides.find((g) => g.slug === topic)

  if (!content) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Guide not found</h2>
          <p className="text-muted-foreground mb-4">The guide you're looking for doesn't exist.</p>
          <Button variant="outline" onClick={() => window.open("/help", "_self")}>
            Back to Help Center
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b shrink-0">
        <div className="max-w-6xl mx-auto px-4 md:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="icon-sm" onClick={() => window.open("/help", "_self")}>
              <ArrowLeft className="size-4" />
            </Button>
            <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
              <button onClick={() => window.open("/help", "_self")} className="hover:text-foreground shrink-0">
                Help Center
              </button>
              <ChevronRight className="size-3 shrink-0" />
              <span className="text-foreground font-medium truncate">{content.title}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setChatOpen((o) => !o)}>
              <MessageSquare className="size-4" />
              {chatOpen ? "Close Chat" : "Ask AI"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.open("/new", "_self")}>
              Back to Editor
            </Button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <nav className="hidden md:flex w-56 shrink-0 border-r p-4 flex-col gap-1 overflow-y-auto">
          {guides.map((guide) => {
            const Icon = guide.icon
            return (
              <button
                key={guide.slug}
                onClick={() => navigate({ to: "/help/$topic", params: { topic: guide.slug } })}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-md text-sm text-left transition-colors",
                  guide.slug === topic
                    ? "bg-accent text-accent-foreground font-medium"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="truncate">{guide.title}</span>
              </button>
            )
          })}
        </nav>

        <main className="flex-1 overflow-y-auto min-w-0">
          <div className="max-w-3xl mx-auto px-4 md:px-8 py-8 pb-24">
            <h1 className="text-2xl font-bold mb-8">{content.title}</h1>
            <div className="space-y-8">
              {content.sections.map((section, i) => (
                <section key={i}>
                  <h2 className="text-lg font-semibold mb-3">{section.heading}</h2>
                  {section.content.includes("\n") ? (
                    <ul className="space-y-1.5">
                      {section.content.split("\n").map((line, j) => (
                        <li key={j} className="text-sm text-muted-foreground leading-relaxed">
                          {line.startsWith("⌘") || line.startsWith("⌘⇧") ? (
                            <span className="flex items-center gap-2">
                              <kbd className="inline-flex items-center gap-1 rounded-md border bg-muted px-2 py-0.5 text-xs font-mono">
                                {line.split(" —")[0]}
                              </kbd>
                              {line.includes("—") && <span>—{line.split("—")[1]}</span>}
                            </span>
                          ) : (
                            line
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground leading-relaxed">{section.content}</p>
                  )}
                </section>
              ))}
            </div>
          </div>
        </main>

        {chatOpen && (
          <aside className="w-80 shrink-0 border-l flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b shrink-0">
              <span className="text-sm font-medium flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                AI Help
              </span>
              <Button variant="ghost" size="icon-xs" onClick={() => setChatOpen(false)}>
                <X className="size-4" />
              </Button>
            </div>
            <div className="flex-1 min-h-0">
              <HelpChat topic={topic} />
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
