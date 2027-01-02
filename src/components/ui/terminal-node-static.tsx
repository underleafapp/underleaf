import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'
import { cn } from '@/lib/utils'
import { TerminalPreview } from './terminal-preview'
import { staticFigureStyle } from './static-figure-style'

export function TerminalElementStatic({ children, className, element, ...props }: SlateElementProps) {
  const caption = typeof element.caption === 'string' ? element.caption : ''
  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <figure className="ul-chart m-0" style={staticFigureStyle(element)}>
        <TerminalPreview element={element} />
        {caption && <figcaption className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</figcaption>}
      </figure>
      {children}
    </SlateElement>
  )
}
