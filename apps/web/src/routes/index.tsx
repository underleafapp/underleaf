import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRight, Sparkles, Image, Layout, FileDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"

export const Route = createFileRoute("/")({
  component: Home,
})

const features = [
  {
    icon: Layout,
    title: "Block Editor",
    desc: "Drag and drop sections like cover page, code, and screenshots.",
  },
  {
    icon: Image,
    title: "Visual Arrangement",
    desc: "Thumbnail previews of each block — reorder with drag-and-drop.",
  },
  {
    icon: FileDown,
    title: "Instant PDF",
    desc: "Compiled with xelatex — clean, modern typography every time.",
  },
]

function Home() {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen px-4">
      <div className="max-w-2xl mx-auto text-center space-y-8">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border bg-muted/50 text-sm text-muted-foreground">
          <Sparkles />
          LaTeX Assignment Generator
        </div>

        <h1 className="text-5xl font-heading font-bold tracking-tight">
          Turn your work into
          <span className="text-primary block">beautiful PDFs</span>
        </h1>

        <p className="text-lg text-muted-foreground max-w-md mx-auto">
          Upload screenshots, code, and notes. Arrange them visually. Get a
          polished LaTeX PDF in seconds.
        </p>

        <Link to="/new">
          <Button size="lg">
            Create Assignment
            <ArrowRight data-icon="inline-end" />
          </Button>
        </Link>

        <div className="grid grid-cols-3 gap-4 pt-8 text-left">
          {features.map((f) => (
            <Card key={f.title} size="sm">
              <CardHeader>
                <f.icon className="size-5 text-primary" />
                <CardTitle>{f.title}</CardTitle>
                <CardDescription>{f.desc}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}
