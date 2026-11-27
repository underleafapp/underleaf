import { createFileRoute, Link, useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, BookOpenIcon, ListBulletsIcon } from "@phosphor-icons/react"
import { useState, useEffect, useRef, useMemo } from "react"
import { motion, AnimatePresence } from "motion/react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { LineNav, type LineNavItem } from "@/components/line-nav"
import { getBlogPost, extractHeadings } from "@/lib/blog-content"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/blog/$slug")({
  component: BlogPostPage,
  notFoundComponent: NotFound,
})

function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-dvh gap-4 bg-background">
      <p className="text-muted-foreground">Post not found</p>
      <Link to="/blog">
        <Button variant="outline" size="sm">Back to blog</Button>
      </Link>
    </div>
  )
}

function BlogPostPage() {
  const { slug } = useParams({ from: "/blog/$slug" })
  const post = getBlogPost(slug)

  // `extractHeadings` returns a new array. Keep it stable for a given post so
  // the route-change effect does not reset the active section after every
  // scroll-driven state update.
  const toc = useMemo(() => post ? extractHeadings(post.blocks) : [], [post])
  const tocRef = useRef(toc)
  useEffect(() => { tocRef.current = toc }, [toc])

  const [activeId, setActiveId] = useState(toc[0]?.href ?? "")
  const [mobileTocOpen, setMobileTocOpen] = useState(false)

  const lineNavItems: LineNavItem[] = toc.map((t) => ({ title: t.title, href: `#${t.href}` }))

  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const handleScroll = () => {
    const currentToc = tocRef.current
    if (currentToc.length === 0) return

    const scrollPosition = 130
    let current = currentToc[0].href

    for (const entry of currentToc) {
      const el = document.getElementById(entry.href)
      if (el && el.getBoundingClientRect().top <= scrollPosition) {
        current = entry.href
      }
    }
    setActiveId(current)
  }

  useEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return
    el.addEventListener("scroll", handleScroll, { passive: true })
    return () => el.removeEventListener("scroll", handleScroll)
  }, [handleScroll])

  useEffect(() => {
    setMobileTocOpen(false)
    setActiveId(toc[0]?.href ?? "")
  }, [slug, toc])

  if (!post) return <NotFound />

  return (
    <div className="flex flex-col h-dvh bg-background">
      <nav className="shrink-0 z-10 flex items-center justify-between w-full max-w-6xl px-6 py-3 md:py-4 mx-auto bg-background/80 backdrop-blur-md">
        <Link
          to="/blog"
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeftIcon className="size-4" />
          Blog
        </Link>
        <Link to="/" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
          Home
        </Link>
      </nav>

      <div className="flex-1 flex justify-center min-h-0">
        <div className="flex w-full max-w-6xl px-4 md:px-6 gap-8 md:gap-12 lg:gap-16">
          <aside className="hidden md:block shrink-0 w-48 pt-12">
            <div className="space-y-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                On this page
              </p>
              <LineNav
                items={lineNavItems}
                activeHref={activeId ? `#${activeId}` : undefined}
                scrollActiveIntoView={false}
                onItemClick={(item) => {
                  const id = item.href.replace("#", "")
                  const el = document.getElementById(id)
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  setActiveId(id)
                }}
              />
            </div>
          </aside>

          <div ref={scrollContainerRef} className="flex-1 min-w-0 overflow-y-auto scroll-fade">
            <article className="pt-10 pb-20">
              <header className="mb-8">
                <Badge variant="outline" className="text-xs font-mono mb-4">
                  <BookOpenIcon className="size-3 mr-1" />
                  {post.date}
                </Badge>
                <h1 className="text-2xl md:text-3xl lg:text-4xl font-semibold tracking-tight leading-tight">
                  {post.title}
                </h1>
              </header>

              <div className="prose prose-neutral dark:prose-invert max-w-none
                prose-headings:scroll-mt-24 prose-headings:font-medium
                prose-code:text-sm
                prose-pre:bg-muted prose-pre:border
                prose-a:text-primary prose-a:no-underline hover:prose-a:underline
                prose-strong:text-foreground prose-strong:font-medium
                prose-h2:text-xl prose-h2:mt-10
                prose-h3:text-lg prose-h3:mt-6
                prose-p:text-foreground/80
                prose-li:text-foreground/80
                prose-blockquote:text-muted-foreground prose-blockquote:border-l-primary/40
              ">
                {post.blocks.map((block, i) => {
                  if (block.type === "md") {
                    return (
                      <ReactMarkdown
                        key={i}
                        remarkPlugins={[remarkGfm]}
                        components={{
                          h2: ({ children, ...props }) => (
                            <h2 id={idFromChildren(children)} {...props}>{children}</h2>
                          ),
                          h3: ({ children, ...props }) => (
                            <h3 id={idFromChildren(children)} {...props}>{children}</h3>
                          ),
                          a: ({ href, children, ...props }) => {
                            if (href?.startsWith("/")) {
                              return <Link to={href}>{children}</Link>
                            }
                            return (
                              <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
                                {children}
                              </a>
                            )
                          },
                          img: ({ src, alt, ...props }) => (
                            <img src={src} alt={alt} className="rounded-xl border" loading="lazy" {...props} />
                          ),
                        }}
                      >
                        {block.content}
                      </ReactMarkdown>
                    )
                  }

                  const Component = block.component
                  return (
                    <div key={i} className="not-prose">
                      <Component />
                    </div>
                  )
                })}
              </div>
            </article>

            <footer className="w-full max-w-3xl px-6 py-8 mt-16 border-t border-border/40">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>&copy; {new Date().getFullYear()} Underleaf</span>
                <div className="flex items-center gap-4">
                  <Link to="/" className="hover:text-foreground transition-colors">Home</Link>
                </div>
              </div>
            </footer>
          </div>
        </div>
      </div>

      <div className="md:hidden fixed bottom-4 right-4 z-20">
        <Button
          variant="outline"
          size="sm"
          className="rounded-full shadow-lg bg-background/80 backdrop-blur-md h-10 px-4 gap-2"
          onClick={() => setMobileTocOpen((o) => !o)}
        >
          <ListBulletsIcon className="size-3.5" />
          Sections
        </Button>
      </div>

      <AnimatePresence>
        {mobileTocOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-30 md:hidden"
          >
            <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setMobileTocOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="absolute bottom-20 right-4 left-4 rounded-xl border bg-card p-4 shadow-xl"
            >
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                On this page
              </p>
              <nav className="space-y-1">
                {toc.map((entry) => {
                  const isActive = activeId === entry.href
                  return (
                    <button type="button"
                      key={entry.href}
                      className={cn(
                        "block w-full text-left text-sm px-3 py-1.5 rounded-lg transition-colors",
                        isActive
                          ? "bg-accent text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                      )}
                      onClick={() => {
                        const el = document.getElementById(entry.href)
                        if (el) {
                          el.scrollIntoView({ behavior: "smooth", block: "start" })
                        }
                        setActiveId(entry.href)
                        setMobileTocOpen(false)
                      }}
                    >
                      <span className={cn(entry.level === 3 && "pl-3 text-xs")}>
                        {entry.title}
                      </span>
                    </button>
                  )
                })}
              </nav>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function idFromChildren(children: React.ReactNode): string {
  const text = extractText(children)
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string") return node
  if (typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(extractText).join("")
  if (node && typeof node === "object" && "props" in node) {
    return extractText((node as React.ReactElement & { props: { children?: React.ReactNode } }).props.children)
  }
  return ""
}
