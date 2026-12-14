import { ArrowCircleUpIcon } from "@phosphor-icons/react"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/plate/tooltip"
import { cn } from "@/lib/utils"

import { restartToUpdate, useAppUpdate } from "./use-app-update"

/**
 * A quiet toolbar button that appears once a new version has been downloaded: one click restarts
 * into it (the editor has saved by then). Nothing shows while checking or downloading.
 */
export function UpdateButton({ className }: { className?: string }) {
  const status = useAppUpdate()
  if (status?.state !== "ready") return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-no-drag
          onClick={restartToUpdate}
          className={cn("flex h-7 cursor-default items-center gap-1.5 rounded-md px-2 text-ui text-brand transition-colors hover:bg-fill-hover active:bg-fill-pressed", className)}
        >
          <ArrowCircleUpIcon className="size-4" weight="fill" />
          Update
        </button>
      </TooltipTrigger>
      <TooltipContent>Restart to use Underleaf {status.version}</TooltipContent>
    </Tooltip>
  )
}
