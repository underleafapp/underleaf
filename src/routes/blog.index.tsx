import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRightIcon, ClockIcon } from "@underleaf/document-export/product-icons"
import { blogPosts } from "@/lib/blog-content"
import { PublicIndex } from "@/components/public-index"

export const Route = createFileRoute("/blog/")({
  component: BlogIndex,
})

function BlogIndex() {
  return (
    <div className="px-6">
      <PublicIndex title="Blog" description="Notes on writing, document design, and building Underleaf.">
      <div className="divide-y divide-line border-y border-line">
        {blogPosts.map((post) => (
          <Link
            key={post.slug}
            to="/blog/$slug"
            params={{ slug: post.slug }}
            className="ui-focus group block py-5 transition-colors hover:bg-fill-hover"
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
      </PublicIndex>
    </div>
  )
}
