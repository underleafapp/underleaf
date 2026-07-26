import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRightIcon, ClockIcon } from "@phosphor-icons/react"
import { blogPosts } from "@/lib/blog-content"

export const Route = createFileRoute("/blog/")({
  component: BlogIndex,
})

function BlogIndex() {
  return (
    <>
      <nav className="sticky top-0 z-10 flex items-center justify-between w-full max-w-6xl px-6 py-3 md:py-4 mx-auto bg-background/80 backdrop-blur-md">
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
        <div className="mb-8">
          <h1 className="text-2xl font-medium tracking-tight">
            Blog
          </h1>
          <p className="mt-2 text-muted-foreground text-sm">
            Thoughts on document creation, design, and the future of writing tools.
          </p>
        </div>

        <div className="space-y-3">
          {blogPosts.map((post) => (
            <Link
              key={post.slug}
              to="/blog/$slug"
              params={{ slug: post.slug }}
              className="group block rounded-xl bg-neutral-100/70 dark:bg-neutral-800/50 p-4 transition-colors hover:bg-neutral-200/60 dark:hover:bg-neutral-700/60"
            >
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1.5">
                <ClockIcon className="size-3 -mt-0.5" />
                <time dateTime={post.date}>{post.date}</time>
              </div>
              <h2 className="text-base md:text-lg font-medium tracking-tight group-hover:text-primary transition-colors">
                {post.title}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground leading-relaxed line-clamp-2">
                {post.excerpt}
              </p>
              <div className="mt-3 flex items-center gap-1 text-sm text-primary font-medium">
                Read more
                <ArrowRightIcon className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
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
    </>
  )
}
