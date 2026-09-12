import { createFileRoute, Outlet } from "@tanstack/react-router"
import { useState } from "react"
import { AppSidebar } from "@/features/navigation/app-sidebar"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { ListIcon } from "@phosphor-icons/react"

export const Route = createFileRoute("/blog")({
  component: BlogLayout,
})

function BlogLayout() {
  const [sheetOpen, setSheetOpen] = useState(false)

  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <div className="flex flex-1 min-h-0 relative">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <aside className="hidden md:flex flex-col shrink-0 w-80 mac:w-[260px] bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60">
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </aside>

          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </SheetContent>

          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3">
            <div className="flex items-center px-4 md:px-6 py-3 shrink-0 border-b border-border/50">
              <SheetTrigger className="md:hidden size-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 -ml-1 shrink-0">
                <ListIcon className="size-5" />
              </SheetTrigger>
              <span className="text-sm font-medium">Blog</span>
            </div>
            <div className="flex-1 overflow-y-auto">
              <Outlet />
            </div>
          </main>
        </Sheet>
      </div>
    </div>
  )
}
