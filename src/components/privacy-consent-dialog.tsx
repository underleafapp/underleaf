import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ShieldIcon } from "@phosphor-icons/react"
import { useAuth } from "@/lib/auth"

export function PrivacyConsentDialog() {
  const { isNewUser, clearIsNewUser } = useAuth()

  return (
    <Dialog open={isNewUser} onOpenChange={(open) => { if (!open) clearIsNewUser() }}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader className="flex flex-col gap-1 items-start">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-1">
            <ShieldIcon className="size-5" />
          </div>
          <DialogTitle className="text-base font-semibold">Privacy</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-normal">
            Your documents are securely stored in the cloud. You can manage your privacy settings anytime from the Settings menu.
          </DialogDescription>
        </DialogHeader>

        <div className="flex justify-end">
          <Button variant="default" size="sm" onClick={clearIsNewUser}>
            Continue
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
