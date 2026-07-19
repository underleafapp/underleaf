import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { DialogClose } from "@/components/ui/dialog"
import { useAuth } from "@/lib/auth"
import { LogOut } from "lucide-react"

export function AccountSettings({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()

  if (!user) return null

  return (
    <Dialog>
      <DialogTrigger>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Account</DialogTitle>
          <DialogDescription>Manage your account settings</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-4 py-4">
          <Avatar size="lg">
            {user.avatar_url ? (
              <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
            ) : (
              <AvatarFallback>{user.email.charAt(0).toUpperCase()}</AvatarFallback>
            )}
          </Avatar>
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-sm">{user.name ?? "User"}</span>
            <span className="text-xs text-muted-foreground">{user.email}</span>
            <span className="text-xs text-muted-foreground capitalize">
              Plan: {user.plan}
            </span>
          </div>
        </div>
        <div className="-mx-4 -mb-4 mt-2 border-t p-3">
          <DialogClose render={<SignOutButton />} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function SignOutButton() {
  const { signOut } = useAuth()
  return (
    <Button variant="ghost" className="w-full justify-start gap-3 text-sm" onClick={async () => {
      await signOut()
      window.location.reload()
    }}>
      <LogOut className="size-4" />
      Sign out
    </Button>
  )
}
