import { createFileRoute, Link } from "@tanstack/react-router"
import { Book, FileText, Keyboard, HelpCircle, Lightbulb, ArrowRight, ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export const Route = createFileRoute("/help/")({
  component: HelpPage,
})

const guides = [
  {
    slug: "getting-started",
    title: "Getting Started",
    description: "Learn how to create your first document with talex",
    icon: Book,
  },
  {
    slug: "block-types",
    title: "Block Types Guide",
    description: "Comprehensive reference for all 14 block types",
    icon: FileText,
  },
  {
    slug: "keyboard-shortcuts",
    title: "Keyboard Shortcuts",
    description: "All available keyboard shortcuts to speed up your workflow",
    icon: Keyboard,
  },
  {
    slug: "tips",
    title: "Tips & Tricks",
    description: "Power-user tips, hidden features, and best practices",
    icon: Lightbulb,
  },
  {
    slug: "about",
    title: "About talex",
    description: "Technology, data privacy, and version information",
    icon: HelpCircle,
  },
]

function HelpPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b shrink-0">
        <div className="px-2 py-3 flex items-center justify-between">
          <div className="flex items-center gap-1 text-sm text-muted-foreground min-w-0">
            <Button variant="ghost" size="icon-xs" onClick={() => window.open("/new", "_self")}>
              <ArrowLeft className="size-4" />
            </Button>
            <span className="text-foreground font-medium shrink-0">Help Center</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => window.open("/new", "_self")}>
            Home
          </Button>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-6 py-12">
        <div className="mb-8">
          <h2 className="text-xl font-bold mb-1">Welcome to talex</h2>
          <p className="text-sm text-muted-foreground">
            Transform assignments into beautiful PDFs. Choose a guide below.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          {guides.map((guide) => {
            const Icon = guide.icon
            return (
              <Link key={guide.slug} to="/help/$topic" params={{ topic: guide.slug }} className="block">
                <Card size="sm" className="hover:bg-muted/50 transition-colors cursor-pointer">
                  <CardHeader className="flex-row items-center gap-3 space-y-0">
                    <Icon className="size-4 text-primary shrink-0" />
                    <div>
                      <CardTitle>{guide.title}</CardTitle>
                      <CardDescription>{guide.description}</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <span className="text-xs text-primary/70">
                      Read guide <ArrowRight className="size-3 inline" />
                    </span>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
        <div className="mt-10 border-t pt-8">
          <h3 className="text-sm font-medium text-muted-foreground mb-4">Quick tips</h3>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">N</kbd>
              <span>New draft</span>
            </div>
            <div className="flex items-center gap-2">
              <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">?</kbd>
              <span>Help center</span>
            </div>
            <div className="flex items-center gap-2">
              <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">⏎</kbd>
              <span>Compile PDF</span>
            </div>
            <div className="flex items-center gap-2">
              <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">⇧⏎</kbd>
              <span>Download PDF</span>
            </div>
            <div className="flex items-center gap-2">
              <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">H</kbd>
              <span>Version history</span>
            </div>
            <div className="flex items-center gap-2">
              <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">Z</kbd>
              <span>Undo / Redo</span>
            </div>
          </div>
        </div>
        <div className="mt-10 flex items-center justify-center gap-4 text-xs text-muted-foreground border-t pt-6">
          <span>© {new Date().getFullYear()} talex</span>
          <span className="text-muted-foreground/30">·</span>
          <button onClick={() => window.open("/privacy", "_self")} className="hover:text-foreground transition-colors">
            Privacy Policy
          </button>
        </div>
      </main>
    </div>
  )
}
