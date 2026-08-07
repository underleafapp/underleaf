import { useNavigate, useLocation } from "@tanstack/react-router"
import { MagnifyingGlassIcon, SunIcon, MoonIcon, MonitorIcon, SignInIcon, CaretDownIcon, QuestionIcon, FileTextIcon, HouseSimpleIcon, ShieldIcon, GearSixIcon } from "@phosphor-icons/react"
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
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { guides } from "@/lib/help-content"
import { logger } from "@/lib/client-logger"
import { isDesktop, isMacOS } from "@/lib/desktop-env"
import type { ReactNode } from "react"
import { useMemo, useState } from "react"

interface AppSidebarProps {
  children?: ReactNode
  onClose?: () => void
}

const NAV_ITEMS = [
  { to: "/home" as const, label: "Home", icon: HouseSimpleIcon },
  { to: "/help" as const, label: "Help Center", icon: QuestionIcon },
  { to: "/settings" as const, label: "Settings", icon: GearSixIcon },
  { to: "/privacy" as const, label: "Privacy", icon: ShieldIcon },
]

export function AppSidebar({ children, onClose }: AppSidebarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const isMobile = useBreakpoint("mobile")
  const [searchQuery, setSearchQuery] = useState("")
  const [signInOpen, setSignInOpen] = useState(false)
  const [upgrading, setUpgrading] = useState(false)
  const { data: draftMetas = [] } = useDraftMetas()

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
    <>
      <div data-drag-region={isMacOS() ? true : undefined} className="flex items-center gap-2.5 pl-5 pr-4 h-14 shrink-0 mac:pl-[76px]">
        <img src="/underleaf-icon.png" alt="Underleaf" className="h-6" />
        <span className="text-base font-medium tracking-tight">Underleaf</span>
      </div>

      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="relative">
          <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search..."
            aria-label="Search documents and guides"
            className={cn(
              "h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search",
              !hasQuery && "mac:text-center mac:placeholder:text-center"
            )}
          />
        </div>
      </div>

      <div className="border-t border-border/40 mx-3" />

      <div className="px-3 pb-1 shrink-0 space-y-0.5 pt-2">
        {NAV_ITEMS.filter((item) => !isDesktop() || item.to !== "/home").map(({ to, label, icon: Icon }) => (
          <button type="button"
            key={to}
            onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to }) }}
            className={cn(
              "flex w-full items-center gap-2.5 px-3 py-2 rounded-xl transition-colors cursor-pointer text-left text-sm text-foreground/80 mac-sb-row",
              isActive(to) ? "bg-neutral-200/60 dark:bg-neutral-800/70 mac-sb-row-active" : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
            )}
          >
            <Icon className="size-4 shrink-0 mac-sb-icon" />
            <span>{label}</span>
          </button>
        ))}

      </div>

      <div className="flex-1 overflow-y-auto space-y-0.5 px-2 pt-1">
        {showGlobalResults ? (
          <div className="px-3 py-2 space-y-3">
            {matchingDrafts.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 px-1">Documents</p>
                {matchingDrafts.map((d) => (
                  <button type="button"
                    key={d.id}
                    onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to: "/new", search: { draft: d.id } }) }}
                    className="flex w-full items-center gap-2 px-3 py-2 rounded-lg text-left text-sm hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors mac-sb-row"
                  >
                    <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                    <span className="truncate">{d.title}</span>
                  </button>
                ))}
              </div>
            )}
            {matchingGuides.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 px-1">Guides</p>
                {matchingGuides.map((g) => (
                  <button type="button"
                    key={g.slug}
                    onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to: "/help/$topic", params: { topic: g.slug } }) }}
                    className="flex w-full items-center gap-2 px-3 py-2 rounded-lg text-left text-sm hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors mac-sb-row"
                  >
                    <QuestionIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                    <span className="truncate">{g.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          children
        )}
      </div>

      <div className="shrink-0 border-t border-border/40 p-3">
        {user && user.plan !== "premium" && (
          <Button
            variant="secondary"
            onClick={handleUpgrade}
            disabled={upgrading}
            className="w-full h-10 mb-2"
          >
            {upgrading ? "Opening checkout…" : "Start Free Trial"}
          </Button>
        )}
        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="w-full flex items-center gap-3 px-1 py-1.5 rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 cursor-pointer transition-colors group text-left mac-sb-row">
              <Avatar className="size-8 shrink-0">
                {user.avatar_url ? (
                  <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                ) : (
                  <AvatarFallback className="text-xs">
                    {(user.name ?? user.email).charAt(0).toUpperCase()}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{user.name ?? "User"}</p>
                <p className="text-xs text-muted-foreground/70 truncate">{user.email}</p>
              </div>
              <CaretDownIcon className="size-4 text-muted-foreground/40 shrink-0" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side={isMobile ? "top" : "right"} className="w-48">
              <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">Theme</div>
              {([
                { value: "light" as const, label: "Light", icon: SunIcon },
                { value: "dark" as const, label: "Dark", icon: MoonIcon },
                { value: "system" as const, label: "System", icon: MonitorIcon },
              ]).map(({ value, label, icon: Icon }) => (
                <DropdownMenuItem key={value} onClick={() => setTheme(value)} className="gap-2">
                  <Icon className={cn("size-4", theme === value && "text-primary")} />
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
                className="gap-2 text-destructive focus:text-destructive"
              >
                <SignInIcon className="size-4 rotate-180" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs w-full h-10"
            onClick={() => { setSearchQuery(""); onClose?.(); setSignInOpen(true) }}
          >
            <SignInIcon data-icon="inline-start" className="size-4" />
            Sign in
          </Button>
        )}
      </div>
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to sync your drafts and unlock more features." />
    </>
  )
}
