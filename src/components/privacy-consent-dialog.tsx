import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ShieldIcon, CheckIcon } from "@phosphor-icons/react"
import { useAuth } from "@/lib/auth"
import { usePrivacySettings } from "@/lib/use-privacy-settings"

function Toggle({ checked, onCheckedChange, id }: { checked: boolean; onCheckedChange: (v: boolean) => void; id: string }) {
  return (
    <button type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors data-[state=checked]:bg-primary data-[state=unchecked]:bg-input"
      data-state={checked ? "checked" : "unchecked"}
    >
      <span
        className="pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
        data-state={checked ? "checked" : "unchecked"}
      />
    </button>
  )
}

export function PrivacyConsentDialog() {
  const { isNewUser, clearIsNewUser } = useAuth()
  const { draftSync, setDraftSync } = usePrivacySettings()

  return (
    <Dialog open={isNewUser} onOpenChange={(open) => { if (!open) clearIsNewUser() }}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader className="flex flex-col gap-1 items-start">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-1">
            <ShieldIcon className="size-5" />
          </div>
          <DialogTitle className="text-base font-semibold">Privacy Settings</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-normal">
            Your documents are stored locally in your browser by default. Choose whether to enable cloud features.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-2">
          <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/30 p-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">Cloud Sync</span>
              <span className="text-xs text-muted-foreground">
                Back up your drafts to Underleaf&apos;s servers for cross-device access
              </span>
            </div>
            <Toggle id="cloud-sync" checked={draftSync} onCheckedChange={setDraftSync} />
          </div>

          <div className="flex flex-col gap-2 text-xs text-muted-foreground rounded-lg border border-border/60 bg-muted/30 p-3">
            <p className="font-medium text-foreground/80 text-[11px] uppercase tracking-wider">What this means</p>
            <ul className="flex flex-col gap-1.5">
              <li className="flex items-start gap-2">
                <CheckIcon className="size-3.5 shrink-0 mt-0.5 text-primary" />
                <span>Image text recognition is always on to help the AI agent understand your images</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckIcon className="size-3.5 shrink-0 mt-0.5 text-primary" />
                <span>Usage analytics help us improve the product</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckIcon className="size-3.5 shrink-0 mt-0.5 text-primary" />
                <span>You can change these anytime from the Privacy menu or Settings</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="flex justify-end">
          <Button variant="default" size="sm" onClick={clearIsNewUser}>
            Continue
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
