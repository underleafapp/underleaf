import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRightIcon, ClockIcon } from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { blogPosts } from "@/lib/blog-content"

export const Route = createFileRoute("/blog")({
  component: BlogIndex,
})

function BlogIndex() {
  return (
    <div className="flex flex-col min-h-dvh bg-background">
      <nav className="sticky top-0 z-10 flex items-center justify-between w-full max-w-5xl px-6 py-3 md:py-4 mx-auto bg-background/80 backdrop-blur-md">
        <Link to="/" className="flex items-center gap-2">
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium tracking-tight">Underleaf</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Home
          </Link>
        </div>
      </nav>

      <main className="flex-1 w-full max-w-3xl px-6 py-12 md:py-20 mx-auto">
        <div className="mb-10">
          <Badge variant="outline" className="text-xs font-mono mb-3">
            Blog
          </Badge>
          <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">
            Underleaf Blog
          </h1>
          <p className="mt-2 text-muted-foreground text-sm">
            Thoughts on document creation, design, and the future of writing tools.
          </p>
        </div>

        <div className="space-y-6">
          {blogPosts.map((post) => (
            <Link
              key={post.slug}
              to="/blog/$slug"
              params={{ slug: post.slug }}
              className="group block"
            >
              <article className="rounded-xl border bg-card p-5 md:p-6 transition-colors hover:bg-accent/50">
                <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                  <ClockIcon className="size-3" />
                  <time dateTime={post.date}>{post.date}</time>
                </div>
                <h2 className="text-lg md:text-xl font-semibold tracking-tight group-hover:text-primary transition-colors">
                  {post.title}
                </h2>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                  {post.excerpt}
                </p>
                <div className="mt-4 flex items-center gap-1 text-sm text-primary font-medium">
                  Read more
                  <ArrowRightIcon className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </article>
            </Link>
          ))}
        </div>
      </main>

      <footer className="w-full max-w-3xl px-6 py-8 mx-auto border-t border-border/40">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>&copy; {new Date().getFullYear()} Underleaf</span>
          <div className="flex items-center gap-4">
            <Link to="/" className="hover:text-foreground transition-colors">
              Home
            </Link>
            <Link to="/privacy" className="hover:text-foreground transition-colors">
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
