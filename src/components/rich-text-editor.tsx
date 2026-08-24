import { useState, useEffect, useRef, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { useEditor, EditorContent, type Editor } from "@tiptap/react"
import type { EditorView } from "@tiptap/pm/view"
import StarterKit from "@tiptap/starter-kit"
import { DOMParser as ProseMirrorDOMParser, DOMSerializer, type Node as ProseMirrorNode, type Schema } from "prosemirror-model"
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
import { SelectionToolbar } from "@/components/selection-toolbar"
import { SlashCommandMenu, type SlashCommandItem, type SlashCommandMenuHandle } from "./slash-command-menu"
import {
  TextBIcon, TextItalicIcon, TextUnderlineIcon as UnderlineIcon, CodeIcon,
  LinkIcon, NotePencilIcon,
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

function getSliceMarkdown(doc: ProseMirrorNode, from: number, to: number, schema: Schema): string {
  if (from >= to) return ""
  try {
    const slice = doc.slice(from, to)
    const tempDiv = document.createElement("div")
    const fragment = DOMSerializer.fromSchema(schema).serializeFragment(slice.content)
    tempDiv.appendChild(fragment)
    return htmlToMarkdown(tempDiv.innerHTML).trim()
  } catch {
    return doc.textBetween(from, to, " ")
  }
}

import { useActiveBlockActions } from "@/components/active-block-actions"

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
  /** Hide top menubar for clean inline canvas editing */
  hideMenuBar?: boolean
  /** Single line mode for headings and list items (Enter submits instead of adding newline) */
  singleLine?: boolean
  /** Custom class name applied directly to the ProseMirror element */
  editorClass?: string
  /** Accessible label for screen readers and tests */
  ariaLabel?: string
  /** Custom onKeyDown callback */
  onKeyDown?: (event: React.KeyboardEvent | KeyboardEvent) => boolean | void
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
      <button type="button" onClick={addLink} className={buttonClass(editor.isActive("link"))} title="Link"><LinkIcon className="size-3.5" /></button>
    </div>
  )
}

export function RichTextEditor({ value, onChange, placeholder, minHeight = "72px", style, onSubmitAtEnd, onDeleteEmpty, hideMenuBar, singleLine, editorClass, ariaLabel, onKeyDown }: RichTextEditorProps) {
  const activeActions = useActiveBlockActions()
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const submitAtEndRef = useRef(onSubmitAtEnd)
  submitAtEndRef.current = onSubmitAtEnd
  const deleteEmptyRef = useRef(onDeleteEmpty)
  deleteEmptyRef.current = onDeleteEmpty
  const propsOnKeyDownRef = useRef(onKeyDown)
  propsOnKeyDownRef.current = onKeyDown
  const lastEmittedValueRef = useRef<string | null>(null)
  const keyDownRef = useRef<(view: EditorView, event: KeyboardEvent) => boolean>(() => false)
  const [slashQuery, setSlashQuery] = useState<string | null>(null)
  const slashQueryRef = useRef<string | null>(null)
  slashQueryRef.current = slashQuery
  const slashMenuRef = useRef<SlashCommandMenuHandle>(null)
  const [slashCoords, setSlashCoords] = useState<{ left: number; top: number } | null>(null)

  keyDownRef.current = (view, event) => {
    if (propsOnKeyDownRef.current) {
      const handled = propsOnKeyDownRef.current(event)
      if (handled === true) return true
    }

    if (slashQueryRef.current !== null) {
      if (event.key === "Escape") {
        event.preventDefault()
        setSlashQuery(null)
        return true
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Tab") {
        if (slashMenuRef.current?.handleKeyDown(event)) {
          event.preventDefault()
          return true
        }
      }
    }

    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !event.metaKey && !event.ctrlKey) {
      const { state } = view
      const { selection, doc, schema } = state
      const from = selection.from
      const to = selection.to
      const docSize = doc.content.size

      if (singleLine) {
        event.preventDefault()
        if (submitAtEndRef.current && submitAtEndRef.current()) {
          return true
        }
        if (activeActions?.createNextBlock) {
          activeActions.createNextBlock("paragraph")
          return true
        }
        return true
      }

      if (activeActions?.splitCurrentBlock) {
        if (to >= docSize - 1) {
          // At the very end of the block
          if (submitAtEndRef.current && submitAtEndRef.current()) {
            event.preventDefault()
            return true
          }
          activeActions.createNextBlock("paragraph")
          event.preventDefault()
          return true
        } else if (from <= 1) {
          // At the very start of the block
          const fullMd = getSliceMarkdown(doc, 0, docSize, schema)
          activeActions.splitCurrentBlock("", fullMd, "paragraph")
          event.preventDefault()
          return true
        } else {
          // In the middle: split text at cursor
          const beforeMd = getSliceMarkdown(doc, 0, from, schema)
          const afterMd = getSliceMarkdown(doc, to, docSize, schema)
          activeActions.splitCurrentBlock(beforeMd, afterMd, "paragraph")
          event.preventDefault()
          return true
        }
      }

      if (submitAtEndRef.current && submitAtEndRef.current()) {
        event.preventDefault()
        return true
      }
      if (activeActions?.createNextBlock) {
        activeActions.createNextBlock("paragraph")
        event.preventDefault()
        return true
      }
    }

    if (event.key === "Backspace" && !event.isComposing) {
      const { state } = view
      const { selection, doc, schema } = state
      if (selection.from <= 1 && selection.to <= 1) {
        const textContent = doc?.textContent ?? ""
        if (textContent.length === 0) {
          if (deleteEmptyRef.current && deleteEmptyRef.current()) {
            event.preventDefault()
            return true
          }
          if (activeActions) {
            activeActions.removeCurrentBlock()
            event.preventDefault()
            return true
          }
        } else if (activeActions?.mergeWithPreviousBlock) {
          const fullMd = getSliceMarkdown(doc, 0, doc.content.size, schema)
          activeActions.mergeWithPreviousBlock(fullMd)
          event.preventDefault()
          return true
        }
      }
    }

    if (event.key === "ArrowUp" && !event.shiftKey && activeActions?.navigateVertical) {
      const { state } = view
      if (state.selection.from <= 1) {
        activeActions.navigateVertical(-1)
      }
    }
    if (event.key === "ArrowDown" && !event.shiftKey && activeActions?.navigateVertical) {
      const { state } = view
      if (state.selection.to >= state.doc.content.size - 1) {
        activeActions.navigateVertical(1)
      }
    }

    return false
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: false,
        bulletList: false,
        orderedList: false,
        blockquote: false,
        horizontalRule: false,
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
        placeholder: placeholder || "Write text or type '/' for commands...",
      }),
      CodeBlockLowlight.configure({ lowlight }),
      DynamicVariable,
    ],
    content: markdownToHtml(value),
    onUpdate: ({ editor }) => {
      const text = typeof editor?.getText === "function" ? editor.getText() : ""

      // Markdown input rules at start of block
      if (activeActions?.transformCurrentBlock) {
        if (text === "# ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("heading", { text: "", level: 1 })
          return
        }
        if (text === "## ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("heading", { text: "", level: 2 })
          return
        }
        if (text === "### ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("heading", { text: "", level: 3 })
          return
        }
        if (text === "#### ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("heading", { text: "", level: 4 })
          return
        }
        if (text === "##### ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("heading", { text: "", level: 5 })
          return
        }
        if (text === "###### ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("heading", { text: "", level: 6 })
          return
        }
        if (text === "- " || text === "* " || text === "+ ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("list", { items: [""], ordered: false })
          return
        }
        if (text === "1. " || text === "1) ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("list", { items: [""], ordered: true })
          return
        }
        if (text === "$$ " || text === "$$") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("math", { equation: "", isBlock: true })
          return
        }
        if (text.startsWith("```") && (text.endsWith(" ") || text.endsWith("\n") || text === "```")) {
          const lang = text.slice(3).trim() || "python"
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("code", { language: lang, code: "" })
          return
        }
        if (text === "> ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("blockquote", { quote: "" })
          return
        }
        if (text === "[] " || text === "[ ] " || text === "[x] ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("callout", { content: "", variant: "note" })
          return
        }
        if (text === "---" || text === "--- ") {
          editor.commands.setContent("")
          activeActions.transformCurrentBlock("hr", {})
          return
        }
      }

      // Check slash trigger on active line
      try {
        const { selection, doc } = editor.state
        const from = selection.from
        const textBefore = doc.textBetween(Math.max(0, from - 50), from, "\n")
        const lastLine = textBefore.split("\n").pop() ?? ""
        const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(lastLine)
        if (slashMatch) {
          setSlashQuery(slashMatch[1])
        } else {
          setSlashQuery(null)
        }
      } catch {
        setSlashQuery(null)
      }

      const html = editor.getHTML()
      const md = htmlToMarkdown(html)
      lastEmittedValueRef.current = md
      onChangeRef.current(md)
    },
    editorProps: {
      attributes: {
        class: cn(
          "prose dark:prose-invert max-w-none text-base leading-[1.65] text-foreground/90 focus:outline-none px-0.5 py-0.5 cursor-text caret-foreground",
          editorClass,
        ),
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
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
    },
  })

  useEffect(() => {
    if (slashQuery === null || !editor || editor.isDestroyed) {
      setSlashCoords(null)
      return
    }
    try {
      const pos = editor.state.selection.from
      const coords = editor.view.coordsAtPos(pos)
      const left = Math.min(Math.max(8, coords.left), window.innerWidth - 300)
      let top = coords.bottom + 4
      if (top + 320 > window.innerHeight && coords.top > 320) {
        top = coords.top - 324
      }
      setSlashCoords({ left, top })
    } catch {
      setSlashCoords(null)
    }
  }, [slashQuery, editor])

  useEffect(() => {
    if (editor?.view?.dom) {
      ;(editor.view.dom as any).editor = editor
      ;(editor.view.dom as any).editorView = editor.view
    }
  }, [editor])

  useEffect(() => {
    if (slashQuery === null) return
    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest("[data-slash-menu]") && !target.closest(".ProseMirror")) {
        setSlashQuery(null)
      }
    }
    window.addEventListener("pointerdown", onPointerDown)
    return () => window.removeEventListener("pointerdown", onPointerDown)
  }, [slashQuery])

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

  const handleSlashSelect = (item: SlashCommandItem) => {
    setSlashQuery(null)
    if (!editor) return

    const { state } = editor
    const { selection, doc } = state
    const from = selection.from
    const textBefore = doc.textBetween(Math.max(0, from - 50), from, "\n")
    const lastLine = textBefore.split("\n").pop() ?? ""
    const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(lastLine)

    if (slashMatch) {
      const slashStart = from - slashMatch[0].trimStart().length
      editor.chain().deleteRange({ from: slashStart, to: from }).run()
    }

    const currentMd = htmlToMarkdown(editor.getHTML()).trim()

    if (activeActions?.transformCurrentBlock) {
      if (!currentMd) {
        editor.commands.setContent("")
        activeActions.transformCurrentBlock(item.type, item.initialData)
      } else {
        activeActions.transformCurrentBlock(item.type, {
          ...item.initialData,
          content: currentMd,
          text: currentMd,
        })
      }
    } else if (activeActions?.createNextBlock) {
      activeActions.createNextBlock(item.type, item.initialData)
    }
  }

  const isInline = hideMenuBar === true

  return (
    <div
      role="button"
      tabIndex={0}
      className={cn(
        "relative cursor-text flex flex-col transition-colors w-full min-w-0",
        !isInline && "border border-input rounded-md overflow-hidden dark:bg-muted/20",
        isInline && "bg-transparent border-none rounded-none shadow-none focus-within:ring-0",
      )}
      style={{ minHeight }}
      onClick={(e) => {
        if (editor && !editor.isFocused) {
          const target = e.target as HTMLElement
          if (!target.closest("button") && !target.closest(".ProseMirror") && !target.closest("[data-slash-menu]")) {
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
      {!isInline && <MenuBar editor={editor} />}
      <EditorContent
        editor={editor}
        data-editor-primary
        className="flex-1 w-full min-w-0 [&_.ProseMirror]:outline-none [&_.ProseMirror]:h-full [&_.ProseMirror]:w-full [&_.ProseMirror]:cursor-text [&_.ProseMirror]:caret-foreground"
        style={style}
      />
      <SelectionToolbar editor={editor} />
      {slashQuery !== null && typeof document !== "undefined" && createPortal(
        <div
          data-slash-menu
          className={cn(
            "fixed z-[80]",
            !slashCoords && "hidden",
          )}
          style={slashCoords ? { left: slashCoords.left, top: slashCoords.top } : undefined}
          onMouseDown={(e) => e.preventDefault()}
        >
          <SlashCommandMenu
            ref={slashMenuRef}
            query={slashQuery}
            onSelect={handleSlashSelect}
            onClose={() => setSlashQuery(null)}
          />
        </div>,
        document.body,
      )}
    </div>
  )
}
