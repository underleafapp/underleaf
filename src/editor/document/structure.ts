import { useMemo, type DependencyList } from "react"
import { useEditorSelector } from "platejs/react"
import type { PlateEditor } from "platejs/react"

/**
 * Slate replaces `editor.children` on every keystroke, so anything computed
 * from the whole document (reference numbers, footnote numbers, the outline)
 * would be computed again on every key. Most keystrokes only change the text
 * of a plain paragraph, which none of those read. `structureToken` returns
 * the same object for two documents that differ only in plain paragraphs
 * (a `p` holding nothing but text), so such a computation can be kept by
 * token instead of by `children`.
 *
 * Only for computations that never read a plain paragraph's text.
 */

let last: { children: readonly unknown[]; token: object } | undefined

function isPlainParagraph(node: unknown): boolean {
  if (typeof node !== "object" || node === null) return false
  const record = node as { type?: unknown; children?: unknown }
  if (record.type !== "p" || !Array.isArray(record.children)) return false
  for (const child of record.children) {
    if (typeof child !== "object" || child === null || "type" in child) return false
  }
  return true
}

/** Whether `next` differs from `previous` only in plain paragraphs that are plain on both sides, at the same places. */
export function onlyPlainParagraphsChanged(previous: readonly unknown[], next: readonly unknown[]): boolean {
  if (previous.length !== next.length) return false
  for (let at = 0; at < next.length; at += 1) {
    if (previous[at] !== next[at] && !(isPlainParagraph(previous[at]) && isPlainParagraph(next[at]))) return false
  }
  return true
}

export function structureToken(children: readonly unknown[]): object {
  if (last && last.children === children) return last.token
  const token = last && onlyPlainParagraphsChanged(last.children, children) ? last.token : {}
  last = { children, token }
  return token
}

/**
 * `useEditorSelector` for a value computed from the document's structure: the
 * selector runs again only when something other than a plain paragraph's text
 * changed (or `deps` did).
 */
export function useStructureSelector<T>(select: (children: PlateEditor["children"], editor: PlateEditor) => T, deps: DependencyList, options?: { equalityFn?: (a: T, b: T) => boolean }): T {
  // A new cache whenever `deps` change, like the selector itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cache = useMemo<{ token?: object; value?: T }>(() => ({}), deps)
  return useEditorSelector(
    (editor) => {
      const token = structureToken(editor.children)
      if (cache.token !== token) {
        cache.value = select(editor.children, editor)
        cache.token = token
      }
      return cache.value as T
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cache],
    options,
  )
}
