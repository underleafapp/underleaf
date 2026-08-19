import { useEffect, useMemo, useState } from "react"
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  CloudCheckIcon,
  CloudSlashIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { useAuth } from "@/lib/auth"
import { useCompileStore } from "@/lib/compile-store"
import { buildDocumentHealth, type DocumentHealthIssue } from "@/lib/document-health"
import { useDraftStore } from "@/lib/draft-store"
import { useUploadStore } from "@/lib/upload-store"
import { cn } from "@/lib/utils"

interface DocumentHealthProps {
  onRetrySave: () => void
}

function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine)

  useEffect(() => {
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)
    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  return online
}

function navigateToBlock(blockId: string) {
  useDraftStore.getState().setSelectedId(blockId)
  window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId } }))
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const element = Array.from(document.querySelectorAll<HTMLElement>("[data-block-id]"))
      .find((candidate) => candidate.dataset.blockId === blockId)
    if (!element) return
    element.tabIndex = -1
    element.focus({ preventScroll: true })
    element.scrollIntoView({ block: "center", behavior: "smooth" })
  }))
}

function HealthIssueRow({ issue, onRetrySave, onNavigate }: {
  issue: DocumentHealthIssue
  onRetrySave: () => void
  onNavigate: (blockId: string) => void
}) {
  const Icon = issue.severity === "error"
    ? WarningCircleIcon
    : issue.severity === "warning"
      ? WarningIcon
      : SpinnerGapIcon
  const canNavigate = Boolean(issue.blockId)

  return (
    <div className="flex items-start gap-2.5 px-3 py-2.5">
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          issue.severity === "error" && "text-destructive",
          issue.severity !== "error" && "text-muted-foreground",
          issue.severity === "progress" && "animate-spin",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium leading-5">{issue.title}</p>
        <p className="line-clamp-2 text-xs leading-4 text-muted-foreground" title={issue.detail}>{issue.detail}</p>
        {(canNavigate || issue.action === "retry-save") && (
          <div className="mt-1.5 flex items-center gap-1">
            {canNavigate && (
              <Button variant="ghost" size="xs" onClick={() => onNavigate(issue.blockId!)}>
                Open block
              </Button>
            )}
            {issue.action === "retry-save" && (
              <Button variant="ghost" size="xs" onClick={onRetrySave}>
                <ArrowClockwiseIcon data-icon="inline-start" />
                Retry save
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function UsageRow({ label, used, limit }: { label: string; used: number; limit: number }) {
  const unlimited = !Number.isFinite(limit)
  const percent = unlimited ? 0 : Math.min(100, Math.round((used / Math.max(1, limit)) * 100))
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{label}</span>
        <span>{used} / {unlimited ? "∞" : limit}</span>
      </div>
      {!unlimited && (
        <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${label} usage`} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}>
          <div className="h-full rounded-full bg-foreground/60 transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  )
}

export function DocumentHealth({ onRetrySave }: DocumentHealthProps) {
  const { user } = useAuth()
  const title = useDraftStore((state) => state.title)
  const blocks = useDraftStore((state) => state.blocks)
  const pdfOptions = useDraftStore((state) => state.pdfOptions)
  const saveStatus = useDraftStore((state) => state.saveStatus)
  const globalRevision = useDraftStore((state) => state.globalRevision)
  const savedRevision = useDraftStore((state) => state.savedRevision)
  const contentRevision = useDraftStore((state) => state.contentRevision)
  const uploads = useUploadStore((state) => state.uploads)
  const compileError = useCompileStore((state) => state.error)
  const culprits = useCompileStore((state) => state.culprits)
  const diagnostics = useCompileStore((state) => state.compileDiagnostics)
  const activeCompileRevision = useCompileStore((state) => state.activeCompileRevision)
  const lastCompileRevision = useCompileStore((state) => state.lastCompileRevision)
  const online = useOnlineStatus()
  const [open, setOpen] = useState(false)

  const health = useMemo(() => buildDocumentHealth({
    title,
    blocks,
    pdfOptions,
    saveStatus,
    uploads,
    compileError,
    culprits,
    diagnostics,
    plan: user?.plan,
    online,
    dirty: globalRevision !== savedRevision,
    contentRevision,
    lastCompileRevision,
    compileInProgress: activeCompileRevision !== null,
  }), [activeCompileRevision, blocks, compileError, contentRevision, culprits, diagnostics, globalRevision, lastCompileRevision, online, pdfOptions, saveStatus, savedRevision, title, uploads, user?.plan])

  const issueCount = health.errorCount + health.warningCount
  const StatusIcon = !online || saveStatus === "error"
    ? CloudSlashIcon
    : health.errorCount > 0
      ? WarningCircleIcon
    : saveStatus === "saving" || health.progressCount > 0
      ? SpinnerGapIcon
      : CloudCheckIcon
  let statusLabel = "Ready"
  if (!online) statusLabel = "Offline"
  else if (saveStatus === "error") statusLabel = "Save failed"
  else if (health.errorCount > 0) statusLabel = `${issueCount} issue${issueCount === 1 ? "" : "s"}`
  else if (saveStatus === "saving") statusLabel = "Saving"
  else if (health.progressCount > 0) statusLabel = "Working"
  else if (issueCount > 0) statusLabel = `${issueCount} issue${issueCount === 1 ? "" : "s"}`

  const handleNavigate = (blockId: string) => {
    navigateToBlock(blockId)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="secondary" size="default" className="gap-1.5" aria-label={`Document health: ${statusLabel}`}>
            <StatusIcon className={cn("size-4", (saveStatus === "saving" || health.progressCount > 0) && "animate-spin", (health.errorCount > 0 || saveStatus === "error") && "text-destructive")} />
            <span className="hidden text-xs lg:inline">{statusLabel}</span>
            {issueCount > 0 && <Badge variant={health.errorCount > 0 ? "destructive" : "secondary"} className="px-1.5">{issueCount}</Badge>}
          </Button>
        }
      />
      <PopoverContent aria-label="Document health" align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-1rem))] overflow-hidden p-0">
        <div className="flex items-start gap-3 px-4 py-3.5">
          <div className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted", health.errorCount > 0 && "text-destructive")}>
            {health.errorCount > 0 ? <WarningCircleIcon className="size-4" /> : <CheckCircleIcon className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Document health</p>
            <p className="text-xs leading-5 text-muted-foreground">
              {health.errorCount > 0
                ? `${health.errorCount} blocking issue${health.errorCount === 1 ? "" : "s"} to resolve.`
                : health.warningCount > 0
                  ? "Ready to compile, with a few things worth reviewing."
                  : health.progressCount > 0
                    ? "Finishing background work before export."
                    : "Everything looks ready to compile and export."}
            </p>
          </div>
        </div>

        {health.issues.length > 0 && (
          <>
            <Separator />
            <div className="max-h-72 overflow-y-auto divide-y divide-border">
              {health.issues.map((issue) => (
                <HealthIssueRow key={issue.id} issue={issue} onRetrySave={onRetrySave} onNavigate={handleNavigate} />
              ))}
            </div>
          </>
        )}

        <Separator />
        <div className="flex flex-col gap-2.5 bg-muted/30 px-4 py-3">
          <UsageRow label="Blocks" {...health.blockUsage} />
          <UsageRow label="Images" {...health.imageUsage} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
