import { type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ModeToggle } from "@/components/mode-toggle"
import { ClockCounterClockwiseIcon, SpinnerGapIcon, PlayIcon, DownloadSimpleIcon, ArrowCounterClockwiseIcon, ArrowClockwiseIcon, TerminalIcon, IconContext } from "@phosphor-icons/react"
import { modDisplay } from "@/lib/platform"
import { useDraftStore } from "@/lib/draft-store"
import { useUploadStore, hasUploadingImages } from "@/lib/upload-store"

interface MacosToolbarProps {
  compilePending: boolean
  onUndo: () => void
  onRedo: () => void
  onCompile: () => void
  onDownload: () => void
  onOpenVersionHistory: () => void
  terminalActive?: boolean
  onToggleTerminal?: () => void
  quickActions?: { id: string; icon: ReactNode; activeIcon?: ReactNode; label: string; onClick: () => void; disabled?: boolean; isActive?: boolean }[]
}

export function MacosToolbar({
  compilePending,
  onUndo,
  onRedo,
  onCompile,
  onDownload,
  onOpenVersionHistory,
  terminalActive,
  onToggleTerminal,
  quickActions = [],
}: MacosToolbarProps) {
  const canUndo = useDraftStore((s) => s.canUndo)
  const canRedo = useDraftStore((s) => s.canRedo)
  const uploads = useUploadStore((s) => s.uploads)
  const isUploadingImages = hasUploadingImages(uploads)
  const disableActions = compilePending || isUploadingImages
  return (
    <IconContext.Provider value={{ weight: "regular" }}>
    <div
      data-tauri-drag-region
      className="flex h-10 items-center gap-1 pl-[80px] pr-3 border-b border-border shrink-0 bg-background/80 backdrop-blur-xl [&_button[data-slot=button]]:hover:bg-neutral-200/60 dark:[&_button[data-slot=button]]:hover:bg-neutral-700/60"
    >
      <div className="flex items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" onClick={onUndo} disabled={!canUndo} aria-label="Undo" data-cuelume-press>
                <ArrowCounterClockwiseIcon className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">Undo</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" onClick={onRedo} disabled={!canRedo} aria-label="Redo" data-cuelume-press>
                <ArrowClockwiseIcon className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">Redo</TooltipContent>
        </Tooltip>
      </div>

      <div className="flex-1" />

      <div className="flex items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" onClick={onOpenVersionHistory} aria-label="Version History" data-cuelume-press>
                <ClockCounterClockwiseIcon className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">Version History</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" onClick={onCompile} disabled={disableActions} aria-label={isUploadingImages ? "Uploading images" : compilePending ? "Compiling" : "Compile PDF"} data-cuelume-press>
                {disableActions ? <SpinnerGapIcon className="size-4 animate-spin" /> : <PlayIcon className="size-4" />}
              </Button>
            }
          />
          <TooltipContent side="bottom">{isUploadingImages ? "Uploading images…" : compilePending ? "Compiling…" : `Compile PDF (${modDisplay("Cmd+Enter")})`}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" onClick={onDownload} disabled={disableActions} aria-label={isUploadingImages ? "Uploading images" : compilePending ? "Compiling" : "Download PDF"} data-cuelume-press>
                <DownloadSimpleIcon className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">{isUploadingImages ? "Uploading images…" : compilePending ? "Compiling…" : `Download PDF (${modDisplay("Cmd+Shift+Enter")})`}</TooltipContent>
        </Tooltip>
        <ModeToggle />
        {onToggleTerminal && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="ghost" size="icon-sm" onClick={onToggleTerminal} aria-label="Toggle Terminal" className={terminalActive ? "bg-accent" : undefined} data-cuelume-press>
                  <TerminalIcon className="size-4" />
                </Button>
              }
            />
            <TooltipContent side="bottom">{terminalActive ? "Hide Terminal" : "Terminal"}</TooltipContent>
          </Tooltip>
        )}
        {quickActions.map((action) => (
          <Tooltip key={action.id}>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={action.onClick}
                  disabled={action.disabled}
                  className={action.isActive ? "bg-accent" : undefined}
                  {...(action.id === "agent" ? { "data-cuelume-press": "sparkle" } : { "data-cuelume-press": "" })}
                >
                  {action.isActive && action.activeIcon ? action.activeIcon : action.icon}
                </Button>
              }
            />
            <TooltipContent side="bottom">{action.label}</TooltipContent>
          </Tooltip>
        ))}
      </div>
      </div>
    </IconContext.Provider>
  )
}
