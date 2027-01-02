import { scrollBehavior } from "@/lib/motion"
import { Input } from '@/components/ui/input';
import { IconButton } from '@/components/ui/icon-button';
import { Button } from '@/components/ui/button';
import { useEffect, useRef } from "react"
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
  const replaceInput = useRef<HTMLInputElement>(null)
  // Re-read the matches when the text changes under the bar.
  const children = useEditorSelector((e) => e.children, [])
  const matches = byMeaning ? [] : currentMatches(editor)
  const total = matches.length
  const index = total === 0 ? 0 : Math.min(current, total - 1)
  const locked = useDocumentStore(isDocumentEditingLocked)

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
    if (!FIND_HIGHLIGHTS) return
    if (byMeaning) clearFindHighlights()
    else paintFindHighlights(editor, matches)
  }, [editor, matches, children, byMeaning])
  useEffect(() => {
    if (FIND_HIGHLIGHTS && !byMeaning) markCurrentFind(index)
  }, [matches, index, children, byMeaning])

  useEffect(() => {
    if (!FIND_HIGHLIGHTS) editor.api.redecorate()
    if (byMeaning) return
    const frame = requestAnimationFrame(() => {
      const match = currentMatches(editor)[index]
      // A match in a caption or an equation has no text range: its block is shown instead.
      const current = match?.field ? blockElement(editor, match.path) : FIND_HIGHLIGHTS ? currentFindRange()?.startContainer.parentElement : document.querySelector(".ul-find-current")
      current?.scrollIntoView({ block: "center", behavior: scrollBehavior() })
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, query, caseSensitive, index, total, byMeaning])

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

  const replaceAt = (position: number) => {
    if (!select(position)) return false
    if (replacement) editor.tf.insertText(replacement)
    else editor.tf.deleteFragment()
    return true
  }

  // A replace button that has nothing left to do is disabled, and the focus it held was lost: Escape and typing
  // went nowhere. The find field takes it.
  const replaceCurrent = () => {
    if (locked) return
    if (total <= 1) input.current?.focus()
    if (!replaceAt(index) && matches[index]?.field) {
      toast.info("This match is in a caption or equation and cannot be replaced here. Change it there.", { id: "underleaf-find-left" })
    }
  }

  const replaceAll = () => {
    if (locked || total === 0) return
    input.current?.focus()
    const left = matches.filter((match) => match.field).length
    if (left > 0) toast.info(`${left} ${left === 1 ? "match is" : "matches are"} in captions or equations and ${left === 1 ? "was" : "were"} not replaced. Change ${left === 1 ? "it" : "them"} there.`, { id: "underleaf-find-left" })
    // Last match first, so earlier offsets in a block stay valid.
    editor.tf.withoutNormalizing(() => {
      for (let position = total - 1; position >= 0; position -= 1) replaceAt(position)
    })
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    const mod = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      store.getState().close()
      editor.tf.focus()
    } else if (mod && !event.altKey && !event.shiftKey && key === "f") {
      event.preventDefault()
      input.current?.focus()
      input.current?.select()
    } else if (mod && event.altKey && !event.shiftKey && (key === "f" || event.code === "KeyF")) {
      event.preventDefault()
      if (!byMeaning) {
        if (!replacing) store.getState().toggleReplacing()
        requestAnimationFrame(() => replaceInput.current?.focus())
      }
    } else if (mod && !event.altKey && key === "g") {
      event.preventDefault()
      if (!byMeaning) go(event.shiftKey ? -1 : 1)
    } else if (event.key === "Enter") {
      if (event.target === input.current) {
        event.preventDefault()
        if (byMeaning) void meaning.search(query)
        else go(event.shiftKey ? -1 : 1)
      } else if (event.target === replaceInput.current) {
        event.preventDefault()
        replaceCurrent()
      }
    }
  }

  const status = byMeaning || !query ? "" : total === 0 ? "No results" : `${index + 1} of ${total}`

  return (
    <div
      role="search"
      aria-label="Find in document"
      data-underleaf-ui
      data-keyboard-shortcuts="false"
      onKeyDown={onKeyDown}
      className="surface-floating pointer-events-auto absolute right-4 top-14 z-30 flex w-[420px] max-w-[calc(100%-2rem)] flex-col gap-1.5 p-1.5 print:hidden"
    >
      <div className="flex items-center gap-1">
        {!byMeaning && (
          <IconButton size="xs" type="button" aria-label={replacing ? "Hide replace" : "Show replace"} aria-expanded={replacing} onClick={() => store.getState().toggleReplacing()}>
            <CaretRightIcon className={cn("size-3.5 transition-transform", replacing && "rotate-90")} />
          </IconButton>
        )}
        {/* The count sits in the field, so the words typed get the bar's whole width until there is one. */}
        <div className="relative min-w-0 flex-1">
          <Input ref={input} className={cn("h-7 w-full px-2", status && "pr-[4.75rem]")} placeholder={byMeaning ? "Describe what to find" : "Find"} aria-label="Find" value={query} onChange={(event) => { store.getState().setQuery(event.target.value); if (byMeaning) meaning.reset() }} />
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-2xs tabular-nums text-muted-foreground" aria-live="polite">{status}</span>
        </div>
        <IconButton size="xs" type="button" aria-label="Find by meaning" aria-pressed={byMeaning} tooltip="Find by meaning" onClick={() => { store.getState().setMode(byMeaning ? "text" : "meaning"); meaning.reset(); if (!FIND_HIGHLIGHTS) editor.api.redecorate(); input.current?.focus() }}><SparkleIcon /></IconButton>
        {!byMeaning && (
          <>
            <IconButton size="xs" type="button" aria-label="Match case" className="text-xs" aria-pressed={caseSensitive} tooltip="Match case" onClick={() => { store.getState().toggleCase(); input.current?.focus() }}>Aa</IconButton>
            <IconButton size="xs" type="button" aria-label="Previous match" tooltip="Previous match (Shift+Enter)" disabled={total === 0} onClick={() => go(-1)}><ArrowUpIcon /></IconButton>
            <IconButton size="xs" type="button" aria-label="Next match" tooltip="Next match (Enter)" disabled={total === 0} onClick={() => go(1)}><ArrowDownIcon /></IconButton>
          </>
        )}
        <IconButton size="xs" type="button" aria-label="Close find" tooltip="Close (Escape)" onClick={() => { store.getState().close(); editor.tf.focus() }}><XIcon /></IconButton>
      </div>
      {byMeaning && <MeaningResults state={meaning.state} />}
      {replacing && !byMeaning && (
        <div className="flex items-center gap-1 pl-7">
          <Input ref={replaceInput} className="h-7 flex-1 px-2" placeholder="Replace with" aria-label="Replace with" value={replacement} onChange={(event) => store.getState().setReplacement(event.target.value)} />
          <Button size="xs" variant="ghost" type="button" disabled={locked || total === 0} onClick={replaceCurrent}>Replace</Button>
          <Button size="xs" variant="ghost" type="button" disabled={locked || total === 0} onClick={replaceAll}>All</Button>
        </div>
      )}
    </div>
  )
}
