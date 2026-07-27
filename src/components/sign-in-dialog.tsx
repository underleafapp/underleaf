import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { GoogleLogo, GithubLogo } from "@phosphor-icons/react"

interface SignInDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
}

export function SignInDialog({ open, onOpenChange, title = "Sign in" }: SignInDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-4">
          <a href="/api/auth/google" className="w-full">
            <Button variant="outline" className="w-full h-10 text-sm rounded-xl gap-2">
              <GoogleLogo className="size-4 shrink-0" />
              Sign in with Google
            </Button>
          </a>
          <a href="/api/auth/github" className="w-full">
            <Button variant="outline" className="w-full h-10 text-sm rounded-xl gap-2">
              <GithubLogo className="size-4 shrink-0" />
              Sign in with GitHub
            </Button>
          </a>
        </div>
      </DialogContent>
    </Dialog>
  )
}
