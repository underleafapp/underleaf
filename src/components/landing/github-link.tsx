import { GithubLogoIcon } from "@underleaf/document-export/product-icons"
import { cn } from "@/lib/utils"

export const GITHUB_URL = "https://github.com/underleafapp/underleaf"

/** A pill link to the source on GitHub. */
export function GithubLink({ className }: { className?: string }) {
  return (
    <a
      href={GITHUB_URL}
      target="_blank"
      rel="noreferrer"
      className={cn("inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium text-foreground/80 transition-colors hover:bg-foreground/5 hover:text-foreground", className)}
    >
      <GithubLogoIcon className="size-4" />
      GitHub
    </a>
  )
}
