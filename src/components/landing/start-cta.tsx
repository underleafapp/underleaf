import { ArrowRightIcon } from "@underleaf/document-export/product-icons"
import { cn } from "@/lib/utils"
import { trackEvent } from "@/lib/analytics"

interface StartCtaProps {
  fullWidth?: boolean
}

/** The landing page's call to action: install Underleaf on this computer. */
export function StartCta({ fullWidth }: StartCtaProps) {
  return (
    <a
      href="#install"
      className={cn(
        "group inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#1c1b1a] px-6 text-sm font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.2)] transition-colors hover:bg-black",
        fullWidth ? "w-full sm:w-auto" : "shrink-0",
      )}
      onClick={() => trackEvent("landing_cta_clicked", { action: "install" })}
    >
      Install Underleaf
      <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
    </a>
  )
}
