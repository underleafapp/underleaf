import { useEffect, useMemo, useRef } from "react"
import { NodeApi, type TElement } from "platejs"
import { useEditorRef, useEditorSelector } from "platejs/react"
import { toast } from "sonner"
import { ArrowDownIcon, ArrowUpIcon, CaretRightIcon, SparkleIcon, XIcon } from "@underleaf/document-export/product-icons"
import { isDocumentEditingLocked, useDocumentStore } from "@/editor/document/store"
import { cn } from "@/lib/utils"
import { currentMatches, useFindStore } from "./find-store"
import { matchRange } from "./find-matches"
import { clearFindHighlights, currentFindRange, FIND_HIGHLIGHTS, markCurrentFind, paintFindHighlights } from "./find-highlights"
import { MeaningResults } from "./meaning-results"
import { useMeaningSearch } from "./use-meaning-search"

const iconButton = "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
const field = "h-7 min-w-0 flex-1 rounded-md bg-fill-hover px-2 text-ui outline-none placeholder:text-ink-faint focus-visible:ring-1 focus-visible:ring-line-strong"

function blockElement(editor: ReturnType<typeof useEditorRef>, path: number[]): HTMLElement | null {
  try {
    const node = NodeApi.get(editor, path)
    return node ? editor.api.toDOMNode(node) ?? null : null
  } catch {
    return null
  }
}

/** Find in document (Cmd+F): next and previous, the match count, case, and replace. Escape closes it. */
export function FindBar() {
  const editor = useEditorRef()
  const open = useFindStore((state) => state.open)
  if (!open) return null
  return <FindBarBody key={editor.id} />
}

function FindBarBody() {
  const editor = useEditorRef()
  const { query, replacement, caseSensitive, replacing, current, focusTick, mode } = useFindStore()
  const byMeaning = mode === "meaning"
  const meaning = useMeaningSearch(editor)
  const store = useFindStore
  const input = useRef<HTMLInputElement>(null)
  // Re-read the matches when the text changes under the bar.
  const children = useEditorSelector((e) => e.children, [])
  const matches = currentMatches(editor)
  const total = matches.length
  const index = total === 0 ? 0 : Math.min(current, total - 1)
  const locked = isDocumentEditingLocked(useDocumentStore.getState())

  useEffect(() => { input.current?.focus(); input.current?.select() }, [focusTick])
  // Opening with text selected searches for it.
  useEffect(() => {
    const selected = editor.selection && editor.api.string(editor.selection)
    if (selected && !selected.includes("\n") && selected.length < 200) store.getState().setQuery(selected)
    return () => { store.getState().close(); clearFindHighlights(); editor.api.redecorate() }
  }, [editor, store])

  // The matches are drawn by the browser where it can (find-highlights.ts), and again when the text
  // changes under them; elsewhere as decorations, which re-render the blocks.
  useEffect(() => {
    if (FIND_HIGHLIGHTS) paintFindHighlights(editor, matches)
  }, [editor, matches, children])
  useEffect(() => {
    if (FIND_HIGHLIGHTS) markCurrentFind(index)
  }, [matches, index, children])

  useEffect(() => {
    if (!FIND_HIGHLIGHTS) editor.api.redecorate()
    const frame = requestAnimationFrame(() => {
      const match = currentMatches(editor)[index]
      // A match in a caption or an equation has no text range: its block is shown instead.
      const current = match?.field ? blockElement(editor, match.path) : FIND_HIGHLIGHTS ? currentFindRange()?.startContainer.parentElement : document.querySelector(".ul-find-current")
      current?.scrollIntoView({ block: "center", behavior: "smooth" })
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, query, caseSensitive, index, total])

  const go = (direction: 1 | -1) => {
    if (total === 0) return
    store.getState().setCurrent((index + direction + total) % total)
  }

  const select = (position: number) => {
    const match = matches[position]
    if (!match) return false
    const block = NodeApi.get<TElement>(editor, match.path)
    const range = block && matchRange(block, match)
    if (!range) return false
    editor.tf.select(range)
    return true
  }

  const replaceCurrent = () => {
    if (locked || !select(index)) return
    if (replacement) editor.tf.insertText(replacement)
    else editor.tf.deleteFragment()
  }

  const replaceAll = () => {
    if (locked || total === 0) return
    const left = matches.filter((match) => match.field).length
    if (left > 0) toast.info(`${left} ${left === 1 ? "match is" : "matches are"} in captions or equations and ${left === 1 ? "was" : "were"} not replaced. Change ${left === 1 ? "it" : "them"} there.`, { id: "underleaf-find-left" })
    // Last match first, so earlier offsets in a block stay valid.
    editor.tf.withoutNormalizing(() => {
      for (let position = total - 1; position >= 0; position -= 1) {
        if (!select(position)) continue
        if (replacement) editor.tf.insertText(replacement)
        else editor.tf.deleteFragment()
      }
    })
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      store.getState().close()
      editor.tf.focus()
    } else if (event.key === "Enter") {
      event.preventDefault()
      if (event.target === input.current) { if (byMeaning) void meaning.search(query); else go(event.shiftKey ? -1 : 1) }
      else replaceCurrent()
    }
  }

  const status = useMemo(() => (byMeaning || !query ? "" : total === 0 ? "No results" : `${index + 1} of ${total}`), [query, total, index, byMeaning])

  return (
    <div
      role="search"
      aria-label="Find in document"
      data-underleaf-ui
      data-keyboard-shortcuts="false"
      onKeyDown={onKeyDown}
      className="surface-floating pointer-events-auto absolute right-4 top-14 z-30 flex w-[340px] max-w-[calc(100%-2rem)] flex-col gap-1.5 p-1.5 print:hidden"
    >
      <div className="flex items-center gap-1">
        <button type="button" aria-label={replacing ? "Hide replace" : "Show replace"} aria-expanded={replacing} className={iconButton} onClick={() => store.getState().toggleReplacing()}>
          <CaretRightIcon className={cn("size-3.5 transition-transform", replacing && "rotate-90")} />
        </button>
        <input ref={input} className={field} placeholder={byMeaning ? "Describe what to find" : "Find"} aria-label="Find" value={query} onChange={(event) => { store.getState().setQuery(event.target.value); if (byMeaning) meaning.reset() }} />
        <span className="w-[4.5rem] shrink-0 text-center text-2xs tabular-nums text-muted-foreground" aria-live="polite">{status}</span>
        <button type="button" aria-label="Find by meaning" aria-pressed={byMeaning} title="Find by meaning" className={cn(iconButton, byMeaning && "bg-fill-selected text-foreground")} onClick={() => { store.getState().setMode(byMeaning ? "text" : "meaning"); meaning.reset(); editor.api.redecorate() }}><SparkleIcon className="size-3.5" /></button>
        <button type="button" aria-label="Match case" aria-pressed={caseSensitive} title="Match case" className={cn(iconButton, "text-2xs font-medium", caseSensitive && "bg-fill-selected text-foreground")} onClick={() => store.getState().toggleCase()}>Aa</button>
        <button type="button" aria-label="Previous match" title="Previous match (Shift+Enter)" className={iconButton} disabled={total === 0} onClick={() => go(-1)}><ArrowUpIcon className="size-3.5" /></button>
        <button type="button" aria-label="Next match" title="Next match (Enter)" className={iconButton} disabled={total === 0} onClick={() => go(1)}><ArrowDownIcon className="size-3.5" /></button>
        <button type="button" aria-label="Close find" title="Close (Escape)" className={iconButton} onClick={() => { store.getState().close(); editor.tf.focus() }}><XIcon className="size-3.5" /></button>
      </div>
      {byMeaning && <MeaningResults state={meaning.state} />}
      {replacing && !byMeaning && (
        <div className="flex items-center gap-1 pl-7">
          <input className={field} placeholder="Replace with" aria-label="Replace with" value={replacement} onChange={(event) => store.getState().setReplacement(event.target.value)} />
          <button type="button" className="h-6 shrink-0 rounded-md px-2.5 text-xs hover:bg-fill-hover disabled:opacity-40" disabled={locked || total === 0} onClick={replaceCurrent}>Replace</button>
          <button type="button" className="h-6 shrink-0 rounded-md px-2.5 text-xs hover:bg-fill-hover disabled:opacity-40" disabled={locked || total === 0} onClick={replaceAll}>All</button>
        </div>
      )}
    </div>
  )
}
