import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { GoogleLogo } from "@phosphor-icons/react"
import { useEffect, type MouseEvent } from "react"
import { beginDesktopAuth } from "@/lib/desktop-auth"
import { isDesktop } from "@/lib/desktop-env"
import { useAuth } from "@/lib/auth"
import { toast } from "sonner"

interface SignInDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  description?: string
}

export function SignInDialog({ open, onOpenChange, title = "Sign in", description = "Sign in to unlock all features." }: SignInDialogProps) {
  const { user } = useAuth()

  useEffect(() => {
    if (user && open) onOpenChange(false)
  }, [user, open, onOpenChange])

  const startSignIn = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isDesktop()) return
    event.preventDefault()
    try {
      await beginDesktopAuth()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open sign-in")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
          {description && (
            <DialogDescription className="text-xs">{description}</DialogDescription>
          )}
        </DialogHeader>
        <div className="flex flex-col gap-3 py-4">
          <a href="/api/auth/google" className="w-full" onClick={startSignIn}>
            <Button variant="outline" className="w-full h-10 text-sm rounded-full gap-2">
              <GoogleLogo className="size-4 shrink-0" />
              Sign in with Google
            </Button>
          </a>
        </div>
      </DialogContent>
    </Dialog>
  )
}
