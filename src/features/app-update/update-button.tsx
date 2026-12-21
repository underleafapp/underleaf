import { useState } from "react"
import { ArrowCircleUpIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/plate/tooltip"
import { appIconImage, useAppIcon } from "@/lib/app-icon"
import type { AppUpdateStatus } from "@/lib/desktop-app"
import { cn } from "@/lib/utils"

import { UpdateProgressRing } from "./update-progress"
import { useAppUpdate } from "./app-update-status"
import { downloadFraction, restartToUpdate, updateLine } from "./use-app-update"

/**
 * The window's update control, in the toolbar corner beside history and download. Nothing while all is current.
 * While a new version downloads, a small ring fills with how far it has come written beside it (its tooltip gives
 * the sizes); once it is ready, Restart to Update opens a card with what is new and Restart Now or Later.
 */
export function UpdateButton({ className }: { className?: string }) {
  const status = useAppUpdate()
  if (status?.state === "downloading" || status?.state === "verifying") {
    const fraction = status.state === "verifying" ? null : downloadFraction(status)
    const short = status.state === "verifying" ? "Preparing…" : fraction === null ? "Downloading…" : `${Math.floor(fraction * 100)}%`
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span role="status" aria-label={updateLine(status)} data-no-drag className={cn("flex h-8 cursor-default items-center gap-1.5 px-1.5 text-xs text-muted-foreground tabular-nums", className)}>
            <UpdateProgressRing fraction={fraction} size={14} />
            <span aria-hidden>{short}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{updateLine(status)}</TooltipContent>
      </Tooltip>
    )
  }
  if (status?.state !== "ready") return null
  return <ReadyButton status={status} className={className} />
}

function ReadyButton({ status, className }: { status: AppUpdateStatus; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-no-drag
        className={cn("flex h-7 cursor-default items-center gap-1.5 rounded-md px-2 text-ui text-brand outline-none transition-colors hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-ring/40 active:bg-fill-pressed aria-expanded:bg-fill-pressed", className)}
      >
        <ArrowCircleUpIcon className="size-4" />
        Restart to Update
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 p-0" aria-label="Update ready">
        <UpdateReadyCard status={status} onLater={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

/** A new version, ready to use: its name, what it changes, and Restart Now or Later. */
export function UpdateReadyCard({ status, onLater, showIcon = true }: { status: AppUpdateStatus; onLater?: () => void; showIcon?: boolean }) {
  const notes = status.notes ?? []
  const [icon] = useAppIcon()
  return (
    <div className="flex flex-col">
      <div className="flex items-start gap-3 px-4 pt-4">
        {showIcon ? <img src={appIconImage(icon)} alt="" draggable={false} className="size-10 shrink-0" /> : null}
        <div className="min-w-0">
          <p className="text-ui font-semibold">Underleaf {status.version} is ready</p>
          <p className="text-2xs text-muted-foreground">You have {status.current}. Restarting takes a moment, and your documents are saved.</p>
        </div>
      </div>
      {notes.length > 0 ? (
        <div className="mx-4 mt-3 rounded-md bg-fill-hover px-3 py-2">
          <p className="mb-1 text-2xs font-medium text-muted-foreground">What’s new</p>
          <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs leading-snug" aria-label="What’s new">
            {notes.map((note) => <li key={note} dir="auto" className="[overflow-wrap:anywhere] [unicode-bidi:isolate]">{note}</li>)}
          </ul>
        </div>
      ) : null}
      <div className="flex justify-end gap-2 px-4 pb-4 pt-4">
        {onLater ? <Button size="sm" variant="outline" onClick={onLater}>Later</Button> : null}
        <Button size="sm" variant="brand" onClick={restartToUpdate}>Restart Now</Button>
      </div>
    </div>
  )
}
