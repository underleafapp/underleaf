import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useAuth } from "@/lib/auth"
import { LogOut } from "lucide-react"

export function AccountSettings({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()

  if (!user) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <div className="flex items-center gap-3 px-1.5 py-2">
          <Avatar size="default">
            {user.avatar_url ? (
              <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
            ) : (
              <AvatarFallback>{user.email.charAt(0).toUpperCase()}</AvatarFallback>
            )}
          </Avatar>
          <div className="flex flex-col gap-0">
            <span className="font-medium text-sm">{user.name ?? "User"}</span>
            <span className="text-xs text-muted-foreground">{user.email}</span>
            <span className="text-[11px] text-muted-foreground capitalize">
              Plan: {user.plan}
            </span>
          </div>
        </div>
        <DropdownMenuSeparator />
        <SignOutButton />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SignOutButton() {
  const { signOut } = useAuth()
  return (
    <DropdownMenuItem onClick={async () => {
      await signOut()
      window.location.reload()
    }}>
      <LogOut className="size-4" />
      Sign out
    </DropdownMenuItem>
  )
}
