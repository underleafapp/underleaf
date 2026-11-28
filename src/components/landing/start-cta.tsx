import { ArrowDownIcon } from "@phosphor-icons/react"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { trackEvent } from "@/lib/analytics"

interface StartCtaProps {
  fullWidth?: boolean
}

/** The landing page's call to action: install Underleaf on this computer. */
export function StartCta({ fullWidth }: StartCtaProps) {
  return (
    <div className="flex flex-col items-center gap-4">
      <a
        href="#install"
        className={cn(
          buttonVariants(),
          "h-11 px-7 text-sm bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]",
          fullWidth ? "w-full sm:w-auto" : "shrink-0",
        )}
        onClick={() => trackEvent("landing_cta_clicked", { action: "install" })}
      >
        Install Underleaf
        <ArrowDownIcon />
      </a>
    </div>
  )
}
