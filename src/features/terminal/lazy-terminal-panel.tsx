import { lazy, Suspense, type ComponentProps } from 'react'
import { isDesktop } from '@/lib/desktop-env'

const TerminalPanel = lazy(() => import('./terminal-panel').then(module => ({ default: module.TerminalPanel })))
type TerminalPanelProps = ComponentProps<typeof import('./terminal-panel')['TerminalPanel']>

export function LazyTerminalPanel(props: TerminalPanelProps) {
  if (!props.visible || !isDesktop()) return null
  return (
    <Suspense fallback={<div className="h-72 flex items-center justify-center text-muted-foreground text-sm">Loading terminal…</div>}>
      <TerminalPanel {...props} />
    </Suspense>
  )
}
