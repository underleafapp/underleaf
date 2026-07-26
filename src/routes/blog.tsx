import { createFileRoute, Outlet } from "@tanstack/react-router"

export const Route = createFileRoute("/blog")({
  component: BlogLayout,
})

function BlogLayout() {
  return (
    <div className="flex flex-col min-h-dvh bg-background">
      <Outlet />
    </div>
  )
}
