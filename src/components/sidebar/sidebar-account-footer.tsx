import { useNavigate, Link } from "@tanstack/react-router"
import {
  CheckIcon,
  SunIcon,
  MoonIcon,
  MonitorIcon,
  SignInIcon,
  QuestionIcon,
  ShieldIcon,
  GearSixIcon,
  SquaresFourIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react"
import { useState } from "react"
import { toast } from "sonner"
import { createCheckoutSession } from "@/lib/payments"
import { Analytics } from "@/lib/analytics"
import { Button } from "@/components/ui/button"
import { SignInDialog } from "@/components/sign-in-dialog"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { useBreakpoint } from "@/lib/use-media-query"
import { logger } from "@/lib/client-logger"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"

export interface SidebarAccountFooterProps {
  onImport: () => void
  onOpenTemplates: () => void
  onClose?: () => void
  isActive: (to: string) => boolean
}

export function SidebarAccountFooter({ onImport, onOpenTemplates, onClose, isActive }: SidebarAccountFooterProps) {
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const isMobile = useBreakpoint("mobile")
  const [signInOpen, setSignInOpen] = useState(false)
  const [upgrading, setUpgrading] = useState(false)

  const handleUpgrade = async () => {
    setUpgrading(true)
    try {
      Analytics.upgradeClicked()
      const url = await createCheckoutSession("monthly")
      window.location.href = url
    } catch (error) {
      logger.warn(`[sidebar] upgrade checkout failed: ${error instanceof Error ? error.message : String(error)}`)
      toast.error(error instanceof Error ? error.message : "Failed to start checkout")
      setUpgrading(false)
    }
  }

  return (
    <>
      <div className="shrink-0 border-t border-border/40 p-3">
        {user && user.plan !== "premium" && (
          <Button variant="secondary" onClick={() => void handleUpgrade()} disabled={upgrading} className="w-full h-8.5 mb-2 text-xs font-medium rounded-lg">
            {upgrading ? "Opening checkout…" : "Start Free Trial"}
          </Button>
        )}
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <button type="button" onClick={onImport} title="Import document" aria-label="Import document" className="size-8 flex items-center justify-center rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
              <UploadSimpleIcon className="size-4" />
            </button>
            <button type="button" onClick={onOpenTemplates} title="Templates" aria-label="Templates" className="size-8 flex items-center justify-center rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
              <SquaresFourIcon className="size-4" />
            </button>
            <Link to="/help" title="Help Center" aria-label="Help Center" className={cn("size-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors", isActive("/help") && "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground")}>
              <QuestionIcon className="size-4" />
            </Link>
            <Link to="/privacy" title="Privacy" aria-label="Privacy" className={cn("size-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors", isActive("/privacy") && "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground")}>
              <ShieldIcon className="size-4" />
            </Link>
          </div>
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger title="Profile" aria-label="Profile" className="size-8 flex items-center justify-center rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 cursor-pointer transition-colors outline-none">
                <Avatar className="size-6 shrink-0">
                  {user.avatar_url ? <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} /> : <AvatarFallback className="text-xs">{(user.name ?? user.email).charAt(0).toUpperCase()}</AvatarFallback>}
                </Avatar>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side={isMobile ? "top" : "right"} className="w-48">
                <DropdownMenuItem onClick={() => navigate({ to: "/settings" })} className="gap-2 text-xs"><GearSixIcon className="size-3.5 text-muted-foreground" />Settings</DropdownMenuItem>
                <DropdownMenuSeparator />
                <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">Theme</div>
                {([
                  { value: "light" as const, label: "Light", icon: SunIcon },
                  { value: "dark" as const, label: "Dark", icon: MoonIcon },
                  { value: "system" as const, label: "System", icon: MonitorIcon },
                ]).map(({ value, label, icon: Icon }) => (
                  <DropdownMenuItem key={value} onClick={() => setTheme(value)} className="gap-2 text-xs">
                    <Icon className={cn("size-3.5", theme === value && "text-primary")} />
                    <span className={cn(theme === value && "font-medium")}>{label}</span>
                    {theme === value && <CheckIcon className="ml-auto size-3.5 text-primary" />}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={async () => { await signOut(); window.location.reload() }} className="gap-2 text-xs text-destructive focus:text-destructive"><SignInIcon className="size-3.5 rotate-180" />Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button variant="outline" size="sm" className="gap-1.5 text-xs w-full h-8.5 rounded-lg" onClick={() => { onClose?.(); setSignInOpen(true) }}>
              <SignInIcon data-icon="inline-start" className="size-3.5" />Sign in
            </Button>
          )}
        </div>
      </div>
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to sync your drafts and unlock more features." />
    </>
  )
}
