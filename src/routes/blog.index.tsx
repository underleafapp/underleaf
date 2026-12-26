import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRightIcon, ClockIcon } from "@underleaf/document-export/product-icons"
import { blogPosts } from "@/lib/blog-content"

export const Route = createFileRoute("/blog/")({
  component: BlogIndex,
})

function BlogIndex() {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pt-8 pb-4">
      <div className="mb-6">
        <h1 className="text-lg font-medium tracking-tight">Blog</h1>
        <p className="mt-1 text-sm text-muted-foreground">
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
    </div>
  )
}
