import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { GoogleLogo } from "@phosphor-icons/react"

interface SignInDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  description?: string
}

export function SignInDialog({ open, onOpenChange, title = "Sign in", description = "Sign in to unlock all features." }: SignInDialogProps) {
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
          <a href="/api/auth/google" className="w-full">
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
