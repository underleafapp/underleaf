import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { SignInIcon, CheckIcon, LockKeyIcon } from "@phosphor-icons/react"
import { Analytics } from "@/lib/analytics"

export interface SignInDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  description?: string
  featureName?: string
  source?: string
}

export function SignInDialog({
  open,
  onOpenChange,
  title,
  description,
  featureName = "OpenAI models",
  source = "sign_in_dialog",
}: SignInDialogProps) {
  const handleSignIn = () => {
    Analytics.signInClicked(source)
    window.location.href = "/api/auth/google"
  }

  const dialogTitle = title ?? `Sign in required to use ${featureName}`
  const dialogDescription =
    description ??
    `Sign in with your Google account to unlock ${featureName}, dedicated server capacity, unlimited saved drafts, and full feature access.`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex flex-col gap-1 items-start">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-1">
            <LockKeyIcon className="size-5" />
          </div>
          <DialogTitle className="text-base font-semibold">{dialogTitle}</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-normal">
            {dialogDescription}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 py-2 text-xs">
          <div className="text-muted-foreground font-medium text-[11px] uppercase tracking-wider">
            What you get when you sign in:
          </div>
          <ul className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/30 p-3">
            <li className="flex items-center gap-2 text-foreground/90">
              <CheckIcon className="size-4 shrink-0 text-primary" />
              <span>
                <strong>OpenAI Models:</strong> Access GPT-5.4 Mini & GPT-5.4 Nano for advanced document edits
              </span>
            </li>
            <li className="flex items-center gap-2 text-foreground/90">
              <CheckIcon className="size-4 shrink-0 text-primary" />
              <span>
                <strong>Higher Capacity:</strong> Dedicated server limits for faster AI responses
              </span>
            </li>
            <li className="flex items-center gap-2 text-foreground/90">
              <CheckIcon className="size-4 shrink-0 text-primary" />
              <span>
                <strong>Unlimited Documents:</strong> Save & download as many drafts as you need
              </span>
            </li>
            <li className="flex items-center gap-2 text-foreground/90">
              <CheckIcon className="size-4 shrink-0 text-primary" />
              <span>
                <strong>Chat History:</strong> Save and resume your AI document sessions
              </span>
            </li>
          </ul>
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 sm:justify-end">
          <DialogClose render={
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          } />
          <Button
            variant="default"
            size="sm"
            className="gap-2"
            onClick={handleSignIn}
          >
            <SignInIcon className="size-4" />
            Sign in with Google
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
