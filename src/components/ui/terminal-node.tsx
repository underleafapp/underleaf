import { useBufferedSource } from './use-buffered-source';
import * as React from 'react'
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react'
import { ResizableProvider } from '@platejs/resizable'
import { Code2 } from '@/components/ui/icons'
import { cn } from '@/lib/utils'
import { useAgentEditing } from '@/features/local-agent/use-agent-editing'
import { FigureCaption } from './figure-caption'
import { BLOCK_EDIT_GROUP, BlockEditorPopover } from './block-editor-popover'
import { TerminalPreview } from './terminal-preview'
import { FigureFrame } from './figure-frame';

function TerminalElementBase({ attributes, children, className, editor, element, ...props }: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef()
  const readOnly = useReadOnly()
  const agentEditing = useAgentEditing(JSON.stringify(element))
  const source = typeof element.source === 'string' ? element.source : ''
  const caption = typeof element.caption === 'string' ? element.caption : ''
  const sized = element.width !== undefined && element.width !== null && element.width !== ''
  const [open, setOpen] = React.useState(false)
  const figureRef = React.useRef<HTMLElement>(null)
  const { value: local, update: setLocal, flush } = useBufferedSource(element, source, 250)

  const setFields = (fields: Record<string, unknown>) => {
    if (readOnly) return
    const path = editorRef.api.findPath(element)
    if (path) editorRef.tf.setNodes(fields, { at: path })
  }

  // What is drawn follows what is typed, before it is saved.
  const shown = React.useMemo(() => ({ ...element, source: local }), [element, local])

  return (
    <PlateElement
      className={cn('my-4 select-none', className)}
      editor={editor}
      element={element}
      attributes={{ ...attributes, 'data-plate-open-context-menu': true }}
      {...props}
    >
      <FigureFrame ref={figureRef} align={element.align} agentEditing={agentEditing} readOnly={readOnly} className={BLOCK_EDIT_GROUP}>
        <div className="w-full">
          {!readOnly && (
            <BlockEditorPopover open={open} onOpenChange={setOpen} label="Edit terminal text" icon={<Code2 />} anchor={figureRef} className="w-[min(36rem,calc(100vw-1.5rem))]">
              <textarea
                // The escape character has no glyph: it is shown, and may be typed, written out.
                value={local.replaceAll('\x1b', '\\x1b')}
                onChange={(e) => setLocal(e.target.value.replaceAll('\\x1b[', '\x1b['))}
                onBlur={flush}
                placeholder={'$ python main.py\nHello, world!'}
                rows={12}
                aria-label="Terminal text"
                autoFocus
                onFocus={(e) => { const end = e.currentTarget.value.length; e.currentTarget.setSelectionRange(end, end) }}
                className="block w-full resize-y rounded-md border border-line bg-muted/35 p-2.5 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-line-strong"
                spellCheck={false}
                wrap="off"
              />
              <p className="mt-1.5 text-muted-foreground">
                Paste the output as it came out, colors included. Lines that start with <span className="font-mono">$ </span> are commands. Title and theme are in the Format tab.
              </p>
            </BlockEditorPopover>
          )}
          <div
            role="button"
            tabIndex={readOnly ? -1 : 0}
            aria-label="Edit terminal text"
            className="outline-none"
            onClick={() => !readOnly && setOpen(true)}
            onKeyDown={(e) => { if (!readOnly && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen(true) } }}
          >
            <TerminalPreview element={shown} sized={sized} />
          </div>
          <FigureCaption name="Terminal caption" value={caption} onValueChange={(text) => setFields({ caption: text })} readOnly={readOnly} />
        </div>
      </FigureFrame>
      {children}
    </PlateElement>
  )
}

export const TerminalElement = withHOC(ResizableProvider, TerminalElementBase)
