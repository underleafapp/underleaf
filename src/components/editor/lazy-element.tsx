import { lazy, Suspense, useLayoutEffect, useRef, type FunctionComponent, type RefObject } from 'react'
import type { TElement } from 'platejs'
import { PlateElement, type PlateEditor, type PlateElementProps } from 'platejs/react'

import { holdCaretUntilPainted } from '@/components/editor/hold-caret'

/**
 * Swapping the placeholder for the loaded component replaces the text nodes under it, and a caret that was in them
 * (a footnote just inserted) was left in another paragraph, where the next keys went. It is put back.
 */
function KeepCaret({ editor, element, waited }: { editor: PlateEditor; element: TElement; waited: RefObject<boolean> }) {
  useLayoutEffect(() => {
    if (!waited.current) return
    waited.current = false
    const path = editor.api.findPath(element)
    if (path && editor.selection?.focus.path.slice(0, path.length).join() === path.join()) holdCaretUntilPainted(editor)
  }, [editor, element, waited])
  return null
}

function Waiting({ waited }: { waited: RefObject<boolean> }) {
  useLayoutEffect(() => { waited.current = true }, [waited])
  return null
}

/** Keep Slate's element and text descendants mounted while optional UI loads. */
export function lazyEditorElement<T extends TElement>(
  load: () => Promise<{ default: FunctionComponent<PlateElementProps<T>> }>,
  { keepCaret = true }: { keepCaret?: boolean } = {},
): FunctionComponent<PlateElementProps<T>> {
  const Component = lazy(load)
  return function LazyEditorElement(props) {
    const waited = useRef(false)
    return (
      <Suspense fallback={
        <PlateElement
          {...props}
          as={props.editor.api.isInline(props.element) ? 'span' : 'div'}
          attributes={{ ...props.attributes, 'aria-busy': true }}
        >
          {props.children}
          <Waiting waited={waited} />
        </PlateElement>
      }>
        <Component {...props} />
        {keepCaret && <KeepCaret editor={props.editor} element={props.element} waited={waited} />}
      </Suspense>
    )
  }
}
