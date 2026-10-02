import { buildSlateNode, defaultRules, type MdList, type MdRules } from '@platejs/markdown'
import type { TElement } from 'platejs'

/** Metadata and mixed-list behavior missing from the upstream Markdown rules. */
export const editorMarkdownRules = {
  a: {
    deserialize: (node, deco, options) => ({
      ...defaultRules.a!.deserialize!(node, deco, options),
      ...(node.title != null ? { title: node.title } : {}),
    }),
    serialize: (node, options) => ({
      ...defaultRules.a!.serialize!(node, typeof node.title === 'string' ? { ...options, remarkStringifyOptions: { ...options.remarkStringifyOptions, resourceLink: true } } : options),
      ...(typeof node.title === 'string' ? { title: node.title } : {}),
    }),
  },
  code_block: {
    deserialize: (node, deco, options) => ({
      ...defaultRules.code_block!.deserialize!(node, deco, options),
      ...(node.meta != null ? { meta: node.meta } : {}),
    }),
    serialize: (node, options) => ({
      ...defaultRules.code_block!.serialize!(node, options),
      ...(typeof node.meta === 'string' ? { meta: node.meta } : {}),
    }),
  },
  table: {
    deserialize: (node, deco, options) => {
      const table = defaultRules.table!.deserialize!(node, deco, options)
      for (const row of table.children as TElement[]) {
        row.children.forEach((cell, index) => {
          const align = node.align?.[index]
          if (!align) return
          for (const child of (cell as TElement).children as TElement[]) child.align = align
        })
      }
      return table
    },
    serialize: (node, options) => ({
      ...defaultRules.table!.serialize!(node, options),
      align: (node.children[0] as TElement | undefined)?.children.map(cell => {
        const element = cell as TElement
        const align = element.align ?? (element.children[0] as TElement | undefined)?.align
        return align === 'left' || align === 'right' || align === 'center' ? align : null
      }),
    }),
  },
  list: {
    deserialize: (node: MdList, deco, options) => {
      const visitList = (list: MdList, indent: number): TElement[] => list.children.flatMap((item, index) => {
        const result: TElement[] = []
        item.children.forEach((child, childIndex) => {
          if (child.type === 'list') {
            result.push(...visitList(child, indent + 1))
            return
          }
          const converted = buildSlateNode(child, deco, options)
          for (const candidate of Array.isArray(converted) ? converted : [converted]) {
            if (!candidate) continue
            const block: TElement = "type" in candidate ? candidate as TElement : { type: "p", children: [candidate] }
            if (childIndex !== 0) {
              result.push({ ...block, indent: indent + 1 })
              continue
            }
            const checked = typeof item.checked === 'boolean' ? item.checked : undefined
            const start = (list.start ?? 1) + index
            result.push({
              ...block,
              type: block.type === 'img' ? 'img' : 'p',
              indent,
              listStyleType: checked !== undefined ? 'todo' : list.ordered ? 'decimal' : 'disc',
              ...(checked !== undefined ? { checked } : {}),
              ...(list.ordered ? { listStart: start, ...(index === 0 && start !== 1 ? { listRestartPolite: start } : {}) } : {}),
            })
          }
        })
        if (!item.children.length) result.push({ type: 'p', indent, listStyleType: list.ordered ? 'decimal' : 'disc', children: [{ text: '' }] })
        return result
      })
      return visitList(node, 1)
    },
  },
} satisfies MdRules
