import { createFileRoute, Link, Outlet } from "@tanstack/react-router"

export const Route = createFileRoute("/blog")({
  component: BlogLayout,
})

function BlogLayout() {
  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-background">
      <header className="flex items-center gap-2 px-4 md:px-6 py-3 shrink-0 border-b border-border/50">
        <Link to="/" className="flex items-center gap-2">
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium">Underleaf</span>
        </Link>
        <span className="text-sm text-muted-foreground">/</span>
        <Link to="/blog" className="text-sm font-medium">Blog</Link>
      </header>
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
