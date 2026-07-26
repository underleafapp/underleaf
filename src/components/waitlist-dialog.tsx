import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ArrowRightIcon } from "@phosphor-icons/react"

interface WaitlistDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  feature: string
}

export function WaitlistDialog({ open, onOpenChange, feature }: WaitlistDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Underleaf is in private beta</DialogTitle>
          <DialogDescription>
            {feature} is not available for anonymous users during the private beta period.
            Join the waitlist or sign in with an invite code to get access.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 pt-2">
          <Button
            variant="default"
            size="lg"
            className="justify-center gap-2"
            onClick={() => {
              window.location.href = "/waitlist"
            }}
          >
            Join the waitlist
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="justify-center gap-2"
            onClick={() => {
              window.location.href = "/api/auth/google"
            }}
          >
            Sign in with invite code
          </Button>
        </div>
        <p className="text-xs text-center text-muted-foreground/60 mt-2">
          Already have access?{" "}
          <a href="/api/auth/google" className="underline underline-offset-2 hover:text-foreground transition-colors">
            Sign in
          </a>
        </p>
      </DialogContent>
    </Dialog>
  )
}
