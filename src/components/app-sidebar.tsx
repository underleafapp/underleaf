import { useNavigate, useLocation, Link } from "@tanstack/react-router"
import {
  MagnifyingGlassIcon,
  SunIcon,
  MoonIcon,
  MonitorIcon,
  SignInIcon,
  CaretDownIcon,
  QuestionIcon,
  FileTextIcon,
  HouseSimpleIcon,
  ShieldIcon,
  GearSixIcon,
  PlusIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  CopySimpleIcon,
  TrashIcon,
  SidebarSimpleIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { createCheckoutSession } from "@/lib/payments"
import { Analytics } from "@/lib/analytics"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SignInDialog } from "@/components/sign-in-dialog"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { useBreakpoint } from "@/lib/use-media-query"
import { genDraftId, cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import { deleteDrafts, renameDraft, duplicateDraft, type DraftMeta } from "@/lib/draft-storage"
import { useQueryClient } from "@tanstack/react-query"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { guides } from "@/lib/help-content"
import { logger } from "@/lib/client-logger"
import { isDesktop, isMacOS } from "@/lib/desktop-env"
import type { ReactNode } from "react"
import { useMemo, useState } from "react"

export interface AppSidebarProps {
  children?: ReactNode
  onClose?: () => void
  activeDraftId?: string | null
  onToggleCollapse?: () => void
  className?: string
}

const NAV_ITEMS = [
  { to: "/home" as const, label: "Home", icon: HouseSimpleIcon },
  { to: "/help" as const, label: "Help Center", icon: QuestionIcon },
  { to: "/settings" as const, label: "Settings", icon: GearSixIcon },
  { to: "/privacy" as const, label: "Privacy", icon: ShieldIcon },
]

export function AppSidebar({ children, onClose, activeDraftId, onToggleCollapse, className }: AppSidebarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const isMobile = useBreakpoint("mobile")
  const [searchQuery, setSearchQuery] = useState("")
  const [signInOpen, setSignInOpen] = useState(false)
  const [upgrading, setUpgrading] = useState(false)
  const { data: draftMetas = [] } = useDraftMetas()

  // Rename modal state
  const [renameTarget, setRenameTarget] = useState<DraftMeta | null>(null)
  const [renameTitle, setRenameTitle] = useState("")
  const [renaming, setRenaming] = useState(false)

  // Current active draft from prop or URL
  const currentDraftId = useMemo(() => {
    if (activeDraftId) return activeDraftId
    const searchParams = new URLSearchParams(location.search as unknown as string)
    return searchParams.get("draft")
  }, [activeDraftId, location.search])

  const isActive = (to: string) => {
    if (to === "/help") return location.pathname.startsWith("/help")
    return location.pathname === to
  }

  const q = searchQuery.toLowerCase().trim()
  const hasQuery = q.length > 0

  const draftSearchIndex = useMemo(() => createFuzzyIndex(draftMetas, ["title"]), [draftMetas])
  const guideSearchIndex = useMemo(() => createFuzzyIndex(guides, ["title", "description"]), [])

  const matchingDrafts = hasQuery
    ? filterWithFallback(draftMetas, draftSearchIndex, searchQuery, (d) => [d.title])
    : []

  const matchingGuides = hasQuery
    ? filterWithFallback(guides, guideSearchIndex, searchQuery, (g) => [g.title, g.description])
    : []

  const showGlobalResults = hasQuery && (matchingDrafts.length > 0 || matchingGuides.length > 0)

  const handleCreateNewDraft = () => {
    const newId = genDraftId()
    setSearchQuery("")
    onClose?.()
    navigate({ to: "/new", search: { draft: newId } })
  }

  const handleOpenDraft = (id: string) => {
    setSearchQuery("")
    onClose?.()
    navigate({ to: "/new", search: { draft: id } })
  }

  const handleRenameSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!renameTarget || !renameTitle.trim()) return
    setRenaming(true)
    try {
      await renameDraft(renameTarget.id, renameTitle.trim())
      queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) =>
        prev?.map((d) => (d.id === renameTarget.id ? { ...d, title: renameTitle.trim() } : d)) ?? prev
      )
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document renamed")
      setRenameTarget(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to rename document")
    } finally {
      setRenaming(false)
    }
  }

  const handleDuplicate = async (d: DraftMeta) => {
    try {
      const newId = await duplicateDraft(d.id)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document duplicated")
      navigate({ to: "/new", search: { draft: newId } })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to duplicate document")
    }
  }

  const handleDelete = async (d: DraftMeta) => {
    try {
      await deleteDrafts([d.id])
      queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) =>
        prev?.filter((item) => item.id !== d.id) ?? prev
      )
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document deleted")
      if (currentDraftId === d.id) {
        navigate({ to: "/home" })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete document")
    }
  }

  const handleUpgrade = async () => {
    setUpgrading(true)
    try {
      Analytics.upgradeClicked()
      const url = await createCheckoutSession("monthly")
      window.location.href = url
    } catch (err) {
      logger.warn(`[app-sidebar] upgrade checkout failed: ${err instanceof Error ? err.message : String(err)}`)
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setUpgrading(false)
    }
  }

  return (
    <div className={cn("flex flex-col h-full overflow-hidden select-none", className)}>
      {/* Brand Header */}
      <div data-drag-region={isMacOS() ? true : undefined} className="flex items-center justify-between pl-4 pr-3 h-13 shrink-0 mac:pl-[76px]">
        <Link
          to={isDesktop() ? "/new" : "/home"}
          onClick={() => { setSearchQuery(""); onClose?.() }}
          className="flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors group cursor-pointer"
        >
          <img src="/underleaf-icon.png" alt="Underleaf" className="size-5.5 transition-transform group-hover:scale-105" />
          <span className="text-sm font-semibold tracking-tight text-foreground">Underleaf</span>
        </Link>

        {onToggleCollapse && (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onToggleCollapse}
            title="Collapse sidebar (⌘\)"
            aria-label="Collapse sidebar"
            className="size-7 rounded-lg text-muted-foreground hover:text-foreground hidden md:flex cursor-pointer"
          >
            <SidebarSimpleIcon className="size-4" />
          </Button>
        )}
      </div>

      {/* Quick Action: New Document + Search */}
      <div className="px-3 pt-1 pb-2 shrink-0 space-y-2">
        <Button
          onClick={handleCreateNewDraft}
          className="w-full h-8.5 rounded-xl text-xs font-medium gap-1.5 shadow-xs bg-primary text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
          size="sm"
        >
          <PlusIcon className="size-3.5" weight="bold" />
          <span>New document</span>
        </Button>

        <div className="relative">
          <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search..."
            aria-label="Search documents and guides"
            className={cn(
              "h-8 pl-8 text-xs rounded-lg border-none bg-input/40 dark:bg-neutral-800/70 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search",
              !hasQuery && "mac:text-center mac:placeholder:text-center"
            )}
          />
        </div>
      </div>

      <div className="border-t border-border/40 mx-3" />

      {/* Main Navigation Links */}
      <div className="px-3 pb-1 shrink-0 space-y-0.5 pt-2">
        {NAV_ITEMS.filter((item) => !isDesktop() || item.to !== "/home").map(({ to, label, icon: Icon }) => (
          <button type="button"
            key={to}
            onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to }) }}
            className={cn(
              "flex w-full items-center gap-2.5 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer text-left text-xs font-medium text-foreground/80 mac-sb-row",
              isActive(to) ? "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground font-semibold mac-sb-row-active" : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
            )}
          >
            <Icon className="size-3.5 shrink-0 mac-sb-icon text-muted-foreground" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Scrollable Center Section: Search Results or Recent Documents & Children */}
      <div className="flex-1 overflow-y-auto space-y-0.5 px-3 pt-2">
        {showGlobalResults ? (
          <div className="py-1 space-y-3">
            {matchingDrafts.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5 px-1">Documents</p>
                <div className="space-y-0.5">
                  {matchingDrafts.map((d) => (
                    <button type="button"
                      key={d.id}
                      onClick={() => handleOpenDraft(d.id)}
                      className={cn(
                        "flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors group cursor-pointer mac-sb-row",
                        currentDraftId === d.id
                          ? "bg-neutral-200/70 dark:bg-neutral-800/80 font-medium text-foreground mac-sb-row-active"
                          : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-foreground/80"
                      )}
                    >
                      <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                      <span className="truncate flex-1">{d.title || "Untitled"}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {matchingGuides.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5 px-1">Guides</p>
                <div className="space-y-0.5">
                  {matchingGuides.map((g) => (
                    <button type="button"
                      key={g.slug}
                      onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to: "/help/$topic", params: { topic: g.slug } }) }}
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer mac-sb-row text-foreground/80"
                    >
                      <QuestionIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                      <span className="truncate flex-1">{g.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Craft Docs-like Documents Tree / List */}
            {draftMetas.length > 0 && (
              <div className="mb-3">
                <div className="flex items-center justify-between px-1 py-1 mb-1">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Recent Documents
                  </span>
                  <button
                    type="button"
                    onClick={handleCreateNewDraft}
                    title="Create new document"
                    aria-label="Create new document"
                    className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  >
                    <PlusIcon className="size-3" weight="bold" />
                  </button>
                </div>

                <div className="space-y-0.5">
                  {draftMetas.slice(0, 15).map((d) => {
                    const isSelected = currentDraftId === d.id
                    return (
                      <div
                        key={d.id}
                        className={cn(
                          "group relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer mac-sb-row",
                          isSelected
                            ? "bg-neutral-200/80 dark:bg-neutral-800/80 font-semibold text-foreground mac-sb-row-active"
                            : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-foreground/80"
                        )}
                        onClick={() => handleOpenDraft(d.id)}
                      >
                        <FileTextIcon
                          className={cn(
                            "size-3.5 shrink-0 mac-sb-icon",
                            isSelected ? "text-primary" : "text-muted-foreground"
                          )}
                        />
                        <span className="truncate flex-1">{d.title || "Untitled"}</span>

                        <div className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0 flex items-center" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              aria-label={`Options for ${d.title || "Untitled"}`}
                              className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 text-muted-foreground hover:text-foreground transition-colors outline-none cursor-pointer"
                            >
                              <DotsThreeIcon className="size-3.5" weight="bold" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-36">
                              <DropdownMenuItem
                                onClick={() => {
                                  setRenameTarget(d)
                                  setRenameTitle(d.title || "")
                                }}
                                className="gap-2 text-xs"
                              >
                                <PencilSimpleIcon className="size-3.5 text-muted-foreground" />
                                Rename
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleDuplicate(d)}
                                className="gap-2 text-xs"
                              >
                                <CopySimpleIcon className="size-3.5 text-muted-foreground" />
                                Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => handleDelete(d)}
                                className="gap-2 text-xs text-destructive focus:text-destructive"
                              >
                                <TrashIcon className="size-3.5" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {children}
          </>
        )}
      </div>

      {/* Footer: User & Settings */}
      <div className="shrink-0 border-t border-border/40 p-3">
        {user && user.plan !== "premium" && (
          <Button
            variant="secondary"
            onClick={handleUpgrade}
            disabled={upgrading}
            className="w-full h-8.5 mb-2 text-xs font-medium rounded-lg"
          >
            {upgrading ? "Opening checkout…" : "Start Free Trial"}
          </Button>
        )}
        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 cursor-pointer transition-colors group text-left mac-sb-row outline-none">
              <Avatar className="size-7 shrink-0">
                {user.avatar_url ? (
                  <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                ) : (
                  <AvatarFallback className="text-xs">
                    {(user.name ?? user.email).charAt(0).toUpperCase()}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium truncate leading-tight">{user.name ?? "User"}</p>
                <p className="text-[11px] text-muted-foreground/70 truncate leading-tight">{user.email}</p>
              </div>
              <CaretDownIcon className="size-3.5 text-muted-foreground/40 shrink-0" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side={isMobile ? "top" : "right"} className="w-48">
              <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">Theme</div>
              {([
                { value: "light" as const, label: "Light", icon: SunIcon },
                { value: "dark" as const, label: "Dark", icon: MoonIcon },
                { value: "system" as const, label: "System", icon: MonitorIcon },
              ]).map(({ value, label, icon: Icon }) => (
                <DropdownMenuItem key={value} onClick={() => setTheme(value)} className="gap-2 text-xs">
                  <Icon className={cn("size-3.5", theme === value && "text-primary")} />
                  <span className={cn(theme === value && "font-medium")}>{label}</span>
                  {theme === value && <span className="ml-auto text-primary">✓</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await signOut()
                  window.location.reload()
                }}
                className="gap-2 text-xs text-destructive focus:text-destructive"
              >
                <SignInIcon className="size-3.5 rotate-180" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs w-full h-8.5 rounded-lg"
            onClick={() => { setSearchQuery(""); onClose?.(); setSignInOpen(true) }}
          >
            <SignInIcon data-icon="inline-start" className="size-3.5" />
            Sign in
          </Button>
        )}
      </div>

      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to sync your drafts and unlock more features." />

      {/* Rename Dialog */}
      <Dialog open={renameTarget !== null} onOpenChange={(open) => { if (!open) setRenameTarget(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename document</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="space-y-4 pt-2">
            <Input
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              placeholder="Document title"
              autoFocus
              className="h-9 text-sm"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRenameTarget(null)} disabled={renaming}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={renaming || !renameTitle.trim()}>
                {renaming ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
