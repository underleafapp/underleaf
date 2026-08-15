import { useEffect, useRef, type CSSProperties } from "react"
import { useEditor, EditorContent, type Editor } from "@tiptap/react"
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

export function RichTextEditor({ value, onChange, placeholder, minHeight = "200px", style }: RichTextEditorProps) {
  const lastEmittedValueRef = useRef<string | null>(null)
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
      onChange(md)
    },
    editorProps: {
      attributes: {
        class: "prose prose-sm dark:prose-invert max-w-none focus:outline-none min-h-[200px] px-3 py-2 cursor-text caret-foreground",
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
      }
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
      <EditorContent editor={editor} className="flex-1 [&_.ProseMirror]:outline-none [&_.ProseMirror]:min-h-[200px] [&_.ProseMirror]:h-full [&_.ProseMirror]:cursor-text [&_.ProseMirror]:caret-foreground" style={style} />
    </div>
  )
}
