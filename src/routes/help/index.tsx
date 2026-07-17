import { createFileRoute, Link } from "@tanstack/react-router"
import { Book, FileText, Keyboard, HelpCircle, Sparkles, ArrowRight } from "lucide-react"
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
    slug: "about",
    title: "About talex",
    description: "Version, credits, and open source information",
    icon: HelpCircle,
  },
]

function HelpPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Sparkles className="size-5 text-primary" />
            <h1 className="text-lg font-semibold">Help Center</h1>
          </div>
          <Button variant="outline" size="sm" onClick={() => window.open("/new", "_self")}>
            Back to Editor
          </Button>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-6 py-12">
        <div className="mb-10">
          <h2 className="text-2xl font-bold mb-2">Welcome to talex</h2>
          <p className="text-muted-foreground">
            Transform assignments into beautiful PDFs. Choose a guide below to get started.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {guides.map((guide) => {
            const Icon = guide.icon
            return (
              <Link key={guide.slug} to="/help/$topic" params={{ topic: guide.slug }}>
                <Card className="h-full hover:bg-muted/50 transition-colors cursor-pointer">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Icon className="size-4 text-primary" />
                      {guide.title}
                    </CardTitle>
                    <CardDescription>{guide.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <span className="text-xs text-primary inline-flex items-center gap-1">
                      Read guide <ArrowRight className="size-3" />
                    </span>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
        <div className="mt-16 border-t pt-8">
          <h3 className="text-sm font-medium text-muted-foreground mb-4">Need more help?</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Ask our AI assistant anything about using talex. It can answer questions about features, block types, and best practices.
          </p>
          <Button variant="outline" size="sm" onClick={() => window.open("/help/getting-started", "_self")}>
            <Sparkles className="size-4" />
            Ask AI Assistant
          </Button>
        </div>
      </main>
    </div>
  )
}
