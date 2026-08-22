import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { useEditor, EditorContent, type Editor } from "@tiptap/react"
import type { EditorView } from "@tiptap/pm/view"
import StarterKit from "@tiptap/starter-kit"
import { DOMParser as ProseMirrorDOMParser } from "prosemirror-model"
import LinkExtension from "@tiptap/extension-link"
import Placeholder from "@tiptap/extension-placeholder"
import Underline from "@tiptap/extension-underline"
import Superscript from "@tiptap/extension-superscript"
import Subscript from "@tiptap/extension-subscript"
import Highlight from "@tiptap/extension-highlight"
import { TextStyle } from "@tiptap/extension-text-style"
import Color from "@tiptap/extension-color"
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight"
import { common, createLowlight } from "lowlight"
import { marked } from "marked"
import { logger } from "@/lib/client-logger"
import TurndownService from "turndown"
import { DynamicVariable } from "@/components/dynamic-variable-extension"
import { SlashCommandMenu, SLASH_COMMAND_LIST_ID, type SlashMenuPosition } from "@/components/slash-command-menu"
import { SelectionToolbar } from "@/components/selection-toolbar"
import { useSlashCommandActions } from "@/components/slash-command-context"
import { filterSlashCommands } from "@/lib/slash-commands"
import type { BlockType } from "@/types/block"
import {
  TextBIcon, TextItalicIcon, TextUnderlineIcon as UnderlineIcon, CodeIcon, ListIcon, ListNumbersIcon,
  TextHOneIcon, TextHTwoIcon, TextHThreeIcon, LinkIcon, NotePencilIcon,
} from "@phosphor-icons/react"
import { cn } from "@/lib/utils"

const lowlight = createLowlight(common)

const turndownService = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
  bulletListMarker: "-",
})

turndownService.addRule("strikethrough", {
  filter: (node) => ["s", "del", "strike"].includes(node.nodeName.toLowerCase()),
  replacement: (content) => `~~${content}~~`,
})

turndownService.addRule("underline", {
  filter: "u",
  replacement: (content) => `<u>${content}</u>`,
})

turndownService.addRule("superscript", {
  filter: "sup",
  replacement: (content) => `<sup>${content}</sup>`,
})

turndownService.addRule("subscript", {
  filter: "sub",
  replacement: (content) => `<sub>${content}</sub>`,
})

turndownService.addRule("highlight", {
  filter: "mark",
  replacement: (content) => `<mark>${content}</mark>`,
})

turndownService.addRule("colorStyle", {
  filter: (node) => {
    if (node.nodeName.toLowerCase() !== "span") return false
    const style = (node as HTMLElement).getAttribute("style") || ""
    return /(?:^|;)\s*color\s*:/i.test(style)
  },
  replacement: (content, node) => {
    const style = (node as HTMLElement).getAttribute("style")
    return `<span style="${style}">${content}</span>`
  },
})

export function markdownToHtml(md: string): string {
  if (!md) return ""
  try {
    let html = marked.parse(md, { async: false }) as string
    html = html.replace(/\{\{(\w+(?::[^}]+)?)\}\}/g, '<span data-dynamic-variable>$&</span>')
    return html
  } catch {
    return md
  }
}

export function htmlToMarkdown(html: string): string {
  if (!html) return ""
  let md = turndownService.turndown(html)
  // TipTap puts a leading \n inside <pre><code>, clean it up
  md = md.replace(/^(```\w*\n)\n+/gm, "$1")
  md = md.replace(/\n+(\n```)/g, "$1")
  return md
}

interface RichTextEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  minHeight?: string
  /** Optional CSS style for the ProseMirror surface. */
  style?: CSSProperties
  /** Enter pressed with the caret at the very end of the document (outside code/lists). Return true if handled. */
  onSubmitAtEnd?: () => boolean
  /** Backspace pressed on an empty document. Return true if handled. */
  onDeleteEmpty?: () => boolean
}

function MenuBar({ editor }: { editor: Editor | null }) {
  if (!editor) return null

  const addLink = () => {
    const url = window.prompt("Enter URL:")
    if (url) {
      editor.chain().focus().setLink({ href: url }).run()
    }
  }

  const buttonClass = (active: boolean) =>
    cn(
      "size-7 flex items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
      active && "bg-muted text-foreground"
    )

  return (
    <div className="flex flex-wrap items-center gap-0.5 px-1 py-1.5 border-b bg-muted/20 rounded-t-md">
      <button type="button" onClick={() => editor.chain().focus().toggleBold().run()} className={buttonClass(editor.isActive("bold"))} title="Bold"><TextBIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()} className={buttonClass(editor.isActive("italic"))} title="Italic"><TextItalicIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleUnderline().run()} className={buttonClass(editor.isActive("underline"))} title="Underline"><UnderlineIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleCode().run()} className={buttonClass(editor.isActive("code"))} title="Inline Code"><CodeIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleSuperscript().run()} className={buttonClass(editor.isActive("superscript"))} title="Superscript"><span className="text-[10px] font-bold leading-none">x²</span></button>
      <button type="button" onClick={() => editor.chain().focus().toggleSubscript().run()} className={buttonClass(editor.isActive("subscript"))} title="Subscript"><span className="text-[10px] font-bold leading-none">x₂</span></button>
      <button type="button" onClick={() => editor.chain().focus().toggleHighlight().run()} className={buttonClass(editor.isActive("highlight"))} title="Highlight"><NotePencilIcon className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} className={buttonClass(editor.isActive("heading", { level: 1 }))} title="Heading 1"><TextHOneIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} className={buttonClass(editor.isActive("heading", { level: 2 }))} title="Heading 2"><TextHTwoIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} className={buttonClass(editor.isActive("heading", { level: 3 }))} title="Heading 3"><TextHThreeIcon className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()} className={buttonClass(editor.isActive("bulletList"))} title="Bullet List"><ListIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()} className={buttonClass(editor.isActive("orderedList"))} title="Ordered List"><ListNumbersIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleBlockquote().run()} className={buttonClass(editor.isActive("blockquote"))} title="Blockquote"><Quote1 className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleCodeBlock().run()} className={buttonClass(editor.isActive("codeBlock"))} title="Code Block"><CodeIcon className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={addLink} className={buttonClass(editor.isActive("link"))} title="Link"><LinkIcon className="size-3.5" /></button>
    </div>
  )
}

function Quote1(props: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={props.className}>
      <path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z" />
      <path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z" />
    </svg>
  )
}

export function RichTextEditor({ value, onChange, placeholder, minHeight = "200px", style, onSubmitAtEnd, onDeleteEmpty }: RichTextEditorProps) {
  const slashActions = useSlashCommandActions()
  const slashActionsRef = useRef(slashActions)
  slashActionsRef.current = slashActions
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const submitAtEndRef = useRef(onSubmitAtEnd)
  submitAtEndRef.current = onSubmitAtEnd
  const deleteEmptyRef = useRef(onDeleteEmpty)
  deleteEmptyRef.current = onDeleteEmpty
  const lastEmittedValueRef = useRef<string | null>(null)
  const slashViewRef = useRef<EditorView | null>(null)
  const slashCommitInProgressRef = useRef(false)
  const [slashMenu, setSlashMenu] = useState<{
    from: number
    to: number
    query: string
    position: SlashMenuPosition
  } | null>(null)
  const slashMenuRef = useRef(slashMenu)
  slashMenuRef.current = slashMenu
  const [activeSlashType, setActiveSlashType] = useState<BlockType | null>(null)
  const activeSlashTypeRef = useRef(activeSlashType)
  activeSlashTypeRef.current = activeSlashType
  const keyDownRef = useRef<(view: EditorView, event: KeyboardEvent) => boolean>(() => false)
  const textInputRef = useRef<(view: EditorView, from: number, to: number, text: string) => boolean>(() => false)

  const activateSlashType = (type: BlockType | null) => {
    activeSlashTypeRef.current = type
    setActiveSlashType(type)
  }

  const closeSlashMenu = () => {
    if (slashMenuRef.current && !slashCommitInProgressRef.current) {
      slashActionsRef.current?.cancelTransaction?.()
    }
    slashViewRef.current = null
    slashMenuRef.current = null
    setSlashMenu(null)
    activateSlashType(null)
  }

  const availableSlashCommands = useMemo(() => {
    if (!slashActions || !slashMenu) return []
    return filterSlashCommands(slashMenu.query).filter((item) => slashActions.canInsertBlock(item.type))
  }, [slashActions, slashMenu])

  useEffect(() => {
    if (!slashMenu) return
    if (activeSlashType && availableSlashCommands.some((item) => item.type === activeSlashType)) return
    activateSlashType(availableSlashCommands[0]?.type ?? null)
  }, [activeSlashType, availableSlashCommands, slashMenu])

  const syncSlashMenu = (view: EditorView) => {
    if (slashCommitInProgressRef.current) return
    const current = slashMenuRef.current
    if (!current) return
    const { selection, doc } = view.state
    const to = selection.from
    if (!selection.empty || to < current.from + 1 || current.from > doc.content.size) {
      closeSlashMenu()
      return
    }
    try {
      if (!doc.resolve(current.from).sameParent(selection.$from)) {
        closeSlashMenu()
        return
      }
      const typed = doc.textBetween(current.from, to, "\n", "\n")
      if (!typed.startsWith("/") || !/^\/[^\s/]{0,64}$/u.test(typed)) {
        closeSlashMenu()
        return
      }
      const query = typed.slice(1)
      if (query !== current.query || to !== current.to) {
        const next = { ...current, query, to }
        slashMenuRef.current = next
        setSlashMenu(next)
      }
    } catch {
      closeSlashMenu()
    }
  }

  const openSlashMenu = (view: EditorView, from: number, to: number): boolean => {
    const actions = slashActionsRef.current
    if (!actions || view.composing) return false
    const { selection } = view.state
    const parent = selection.$from.parent
    if (!selection.empty || !parent.isTextblock || parent.type.name === "codeBlock" || parent.textContent.trim()) return false

    let position: SlashMenuPosition
    try {
      const coordinates = view.coordsAtPos(from)
      position = { left: coordinates.left, top: coordinates.top, bottom: coordinates.bottom }
    } catch {
      const rect = view.dom.getBoundingClientRect()
      position = { left: rect.left + 12, top: rect.top + 12, bottom: rect.top + 32 }
    }

    actions.beginTransaction?.()
    view.dispatch(view.state.tr.insertText("/", from, to))
    slashViewRef.current = view
    const next = { from, to: from + 1, query: "", position }
    slashMenuRef.current = next
    setSlashMenu(next)
    activateSlashType(filterSlashCommands("").find((item) => actions.canInsertBlock(item.type))?.type ?? null)
    return true
  }

  const selectSlashCommand = (type: BlockType) => {
    const actions = slashActionsRef.current
    const current = slashMenuRef.current
    const view = slashViewRef.current
    if (!actions || !current || !view || !actions.canInsertBlock(type)) return
    const typedQuery = `/${current.query}`
    slashCommitInProgressRef.current = true
    try {
      view.focus()
      view.dispatch(view.state.tr.delete(current.from, current.to))
      if (!actions.insertBlock(type)) {
        view.dispatch(view.state.tr.insertText(typedQuery, current.from, current.from))
        return
      }
      closeSlashMenu()
    } finally {
      slashCommitInProgressRef.current = false
    }
  }

  keyDownRef.current = (view, event) => {
    const current = slashMenuRef.current
    if (current) {
      const actions = slashActionsRef.current
      const enabled = actions
        ? filterSlashCommands(current.query).filter((item) => actions.canInsertBlock(item.type))
        : []
      const activeIndex = enabled.findIndex((item) => item.type === activeSlashTypeRef.current)
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
        event.preventDefault()
        if (enabled.length === 0) return true
        let nextIndex = activeIndex >= 0 ? activeIndex : 0
        if (event.key === "ArrowDown") nextIndex = (nextIndex + 1) % enabled.length
        if (event.key === "ArrowUp") nextIndex = (nextIndex - 1 + enabled.length) % enabled.length
        if (event.key === "Home") nextIndex = 0
        if (event.key === "End") nextIndex = enabled.length - 1
        activateSlashType(enabled[nextIndex].type)
        return true
      }
      if (event.key === "Enter") {
        event.preventDefault()
        const type = enabled.find((item) => item.type === activeSlashTypeRef.current)?.type
        if (type) selectSlashCommand(type)
        return true
      }
      if (event.key === "Escape") {
        event.preventDefault()
        closeSlashMenu()
        return true
      }
      return false
    }

    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !event.metaKey && !event.ctrlKey && submitAtEndRef.current) {
      const { state } = view
      const { selection } = state
      const parentType = selection.$from.parent.type.name
      if (
        selection.empty
        && selection.to === state.doc.content.size - 1
        && parentType !== "codeBlock"
        && parentType !== "listItem"
        && submitAtEndRef.current()
      ) {
        event.preventDefault()
        return true
      }
    }
    if (event.key === "Backspace" && !event.isComposing && deleteEmptyRef.current) {
      const { state } = view
      if (state.doc.childCount <= 1 && state.doc.textContent.length === 0) {
        if (deleteEmptyRef.current()) {
          event.preventDefault()
          return true
        }
      }
    }

    if (event.key !== "/" || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false
    return openSlashMenu(view, view.state.selection.from, view.state.selection.to)
  }

  textInputRef.current = (view, from, to, text) => {
    if (text !== "/" || slashMenuRef.current) return false
    return openSlashMenu(view, from, to)
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      Superscript,
      Subscript,
      Highlight.configure({ multicolor: false }),
      TextStyle,
      Color,
      LinkExtension.configure({
        openOnClick: false,
        HTMLAttributes: { class: "text-primary underline underline-offset-2" },
      }),
      Placeholder.configure({
        placeholder: placeholder || "Write content here...",
      }),
      CodeBlockLowlight.configure({ lowlight }),
      DynamicVariable,
    ],
    content: markdownToHtml(value),
    onUpdate: ({ editor }) => {
      const html = editor.getHTML()
      const md = htmlToMarkdown(html)
      lastEmittedValueRef.current = md
      onChangeRef.current(md)
      syncSlashMenu(editor.view)
    },
    onSelectionUpdate: ({ editor }) => syncSlashMenu(editor.view),
    onBlur: () => closeSlashMenu(),
    editorProps: {
      attributes: {
        class: "prose prose-sm dark:prose-invert max-w-none focus:outline-none px-3 py-2 cursor-text caret-foreground",
      },
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain")
        const html = event.clipboardData?.getData("text/html")
        if (html) return false
        if (!text) return false

        const isMarkdown = /^\s*(?:[#\-+*>]|\d+\.)|[*_`~|]|\$\$/.test(text)
        if (isMarkdown) {
          try {
            const parsedHtml = markdownToHtml(text)
            const parser = new window.DOMParser()
            const doc = parser.parseFromString(parsedHtml, "text/html")
            const schema = view.state.schema
            const slice = ProseMirrorDOMParser.fromSchema(schema).parseSlice(doc.body)
            view.dispatch(view.state.tr.replaceSelection(slice))
            return true
          } catch (e) {
            logger.error("Failed to parse markdown paste", { error: e instanceof Error ? e.message : String(e) })
            return false
          }
        }
        return false
      },
      handleKeyDown: (view, event) => keyDownRef.current(view, event),
      handleTextInput: (view, from, to, text) => textInputRef.current(view, from, to, text),
    },
  })

  useEffect(() => {
    if (!editor) return
    if (value === lastEmittedValueRef.current) return
    const currentHtml = editor.getHTML()
    const currentMd = htmlToMarkdown(currentHtml)
    if (value !== currentMd) {
      editor.commands.setContent(markdownToHtml(value))
      lastEmittedValueRef.current = value
    }
  }, [value, editor])

  useEffect(() => {
    const dom = editor?.view.dom
    if (!dom) return
    if (slashMenu) {
      dom.setAttribute("aria-controls", SLASH_COMMAND_LIST_ID)
      dom.setAttribute("aria-expanded", "true")
      if (activeSlashType) dom.setAttribute("aria-activedescendant", `slash-command-${activeSlashType}`)
      else dom.removeAttribute("aria-activedescendant")
    } else {
      dom.removeAttribute("aria-controls")
      dom.removeAttribute("aria-expanded")
      dom.removeAttribute("aria-activedescendant")
    }
    return () => {
      dom.removeAttribute("aria-controls")
      dom.removeAttribute("aria-expanded")
      dom.removeAttribute("aria-activedescendant")
    }
  }, [activeSlashType, editor, slashMenu])

  useEffect(() => () => {
    if (slashMenuRef.current && !slashCommitInProgressRef.current) {
      slashActionsRef.current?.cancelTransaction?.()
    }
  }, [])

  useEffect(() => {
    if (!slashMenu) return
    const close = () => closeSlashMenu()
    window.addEventListener("resize", close)
    window.addEventListener("scroll", close, true)
    return () => {
      window.removeEventListener("resize", close)
      window.removeEventListener("scroll", close, true)
    }
  }, [slashMenu])

  return (
    <div
      role="button"
      tabIndex={0}
      className="border border-input rounded-md overflow-hidden dark:bg-muted/20 cursor-text flex flex-col"
      style={{ minHeight }}
      onClick={(e) => {
        if (editor && !editor.isFocused) {
          const target = e.target as HTMLElement
          if (!target.closest("button") && !target.closest(".ProseMirror")) {
            editor.commands.focus("end")
          }
        }
      }}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && e.currentTarget === e.target) {
          e.preventDefault()
          editor?.commands.focus("end")
        }
      }}
    >
      <MenuBar editor={editor} />
      <EditorContent editor={editor} data-editor-primary className="flex-1 [&_.ProseMirror]:outline-none [&_.ProseMirror]:h-full [&_.ProseMirror]:cursor-text [&_.ProseMirror]:caret-foreground" style={style} />
      <SelectionToolbar editor={editor} />
      {slashMenu && slashActions && (
        <SlashCommandMenu
          query={slashMenu.query}
          position={slashMenu.position}
          activeType={activeSlashType}
          canInsert={slashActions.canInsertBlock}
          onActiveTypeChange={activateSlashType}
          onSelect={selectSlashCommand}
        />
      )}
    </div>
  )
}
