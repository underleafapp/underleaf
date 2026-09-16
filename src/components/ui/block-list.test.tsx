import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { BlockList } from './block-list'
import { BlockListStatic } from './block-list-static'

const element = {
  id: 'list-item',
  type: 'p',
  listStyleType: 'disc',
  children: [{ text: 'Item' }],
}

const orderedElement = {
  ...element,
  listStyleType: 'decimal',
}

function renderList(
  renderer: typeof BlockList | typeof BlockListStatic,
  listElement: typeof element,
) {
  const Wrapper = renderer({
    element: listElement,
    children: 'Item',
  } as never)!

  return renderToStaticMarkup(
    React.createElement(Wrapper, {
      element: listElement,
      children: 'Item',
    } as never),
  )
}

describe('BlockList', () => {
  it('keeps unordered list items flat and wraps ordered list items', () => {
    expect(BlockList({ element, children: 'Item' } as never)).toBeUndefined()
    expect(BlockListStatic({ element, children: 'Item' } as never)).toBeUndefined()
    expect(renderList(BlockList, orderedElement)).toContain('<ol')
    expect(renderList(BlockListStatic, orderedElement)).toContain('<ol')
  })
})
