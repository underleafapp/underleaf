import { lazy, Suspense, type FunctionComponent } from 'react'
import type { TElement } from 'platejs'
import { PlateElement, type PlateElementProps } from 'platejs/react'

/** Keep Slate's element and text descendants mounted while optional UI loads. */
export function lazyEditorElement<T extends TElement>(
  load: () => Promise<{ default: FunctionComponent<PlateElementProps<T>> }>,
): FunctionComponent<PlateElementProps<T>> {
  const Component = lazy(load)
  return function LazyEditorElement(props) {
    return (
      <Suspense fallback={
        <PlateElement
          {...props}
          as={props.editor.api.isInline(props.element) ? 'span' : 'div'}
          attributes={{ ...props.attributes, 'aria-busy': true }}
        >
          {props.children}
        </PlateElement>
      }>
        <Component {...props} />
      </Suspense>
    )
  }
}
