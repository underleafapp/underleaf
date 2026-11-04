import { useMemo, useState } from 'react'
import type { PlateEditor } from 'platejs/react'
import {
  CheckCircleIcon,
  CloudSlashIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useCompileStore } from '@/lib/compile-store'
import { useDocumentStore } from '@/editor/document/store'
import { cn } from '@/lib/utils'
import { useOnlineStatus } from '@/hooks/use-online-status'
import type { OnlinePort } from '@/lib/browser-ports'

export function DocumentHealthV2({
  editor,
  onRetrySave,
  onlinePort,
}: {
  editor: PlateEditor
  onRetrySave: () => void
  onlinePort?: OnlinePort
}) {
  const [open, setOpen] = useState(false)
  const online = useOnlineStatus(onlinePort)
  const saveStatus = useDocumentStore((state) => state.saveStatus)
  const isDirty = useDocumentStore((state) => state.globalRevision !== state.savedRevision)
  const compileError = useCompileStore((state) => state.error)
  const diagnostics = useCompileStore((state) => state.compileDiagnostics)
  const isCompiling = useCompileStore((state) => state.isCompiling)
  const liveMode = useDocumentStore((state) => state.liveMode)
  const live = useDocumentStore((state) => state.live)
  const issues = useMemo(() => {
    const next: Array<{ title: string; detail: string; tone: 'error' | 'warning' | 'progress' }> = []
    if (!online) next.push({ title: 'Working offline', detail: 'Changes remain local until the connection returns.', tone: 'warning' })
    if (live.sessionId && live.disk === 'disconnected') next.push({ title: 'Not saving to disk', detail: 'The file bridge is disconnected. Edits continue here and are written when it reconnects.', tone: 'warning' })
    if (liveMode === 'live') {
      if (live.message === 'disconnected') next.push({ title: 'Reconnecting', detail: 'Your edits are kept here and merge when the connection returns.', tone: 'warning' })
      else if (saveStatus === 'error') next.push({ title: 'Live save problem', detail: live.message ?? 'The document could not be saved.', tone: 'error' })
    } else if (saveStatus === 'conflict') next.push({ title: 'Save conflict', detail: 'The server has a newer version. Review the recovery options.', tone: 'error' })
    else if (saveStatus === 'error') next.push({ title: 'Changes are not saved', detail: 'Retry the save before closing this document.', tone: 'error' })
    else if (isDirty) next.push({ title: 'Changes waiting to save', detail: 'Underleaf will save after you pause typing.', tone: 'progress' })
    if (isCompiling) next.push({ title: 'Compiling preview', detail: 'The PDF preview is being refreshed.', tone: 'progress' })
    if (compileError) next.push({ title: 'PDF compilation failed', detail: compileError, tone: 'error' })
    for (const diagnostic of diagnostics.filter((item) => item.severity === 'error').slice(0, 3)) {
      next.push({ title: 'PDF diagnostic', detail: diagnostic.message, tone: 'error' })
    }
    return next
  }, [compileError, diagnostics, isCompiling, isDirty, live, liveMode, online, saveStatus])

  const errorCount = issues.filter((issue) => issue.tone === 'error').length
  const statusLabel = errorCount > 0
    ? `${errorCount} issue${errorCount === 1 ? '' : 's'}`
    : isCompiling
      ? 'Working'
      : !online
        ? 'Offline'
        : liveMode === 'live' ? 'Live' : 'Ready'
  const StatusIcon = errorCount > 0 ? WarningCircleIcon : !online ? CloudSlashIcon : isCompiling ? SpinnerGapIcon : CheckCircleIcon

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" className="rounded-lg text-muted-foreground" aria-label={`Document health: ${statusLabel}`}>
            <StatusIcon className={cn('size-4', isCompiling && 'animate-spin motion-reduce:animate-none', errorCount > 0 && 'text-destructive')} />
            <span className="sr-only">{statusLabel}</span>
          </Button>
        }
      />
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1rem))] p-0">
        <div className="flex items-start gap-3 px-4 py-3">
          <StatusIcon className={cn('mt-0.5 size-5 shrink-0', errorCount > 0 && 'text-destructive')} />
          <div className="min-w-0">
            <p className="text-sm font-semibold">Document health</p>
            <p className="text-xs leading-5 text-muted-foreground">
              {errorCount > 0 ? 'Resolve these issues before exporting.' : 'No blocking document issues detected.'}
            </p>
          </div>
        </div>
        <Separator />
        <div className="space-y-2 px-4 py-3">
          {issues.length === 0 ? (
            <p className="text-xs text-muted-foreground">{editor.children.length} node{editor.children.length === 1 ? ' is' : 's are'} ready.</p>
          ) : issues.map((issue, index) => (
            <div key={`${issue.title}-${index}`} className="space-y-0.5">
              <p className={cn('text-xs font-medium', issue.tone === 'error' && 'text-destructive')}>{issue.title}</p>
              <p className="text-xs leading-4 text-muted-foreground">{issue.detail}</p>
              {issue.title === 'Changes are not saved' && (
                <Button variant="ghost" size="xs" onClick={onRetrySave}>Retry save</Button>
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
