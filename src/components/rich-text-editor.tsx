import { useEditor, EditorContent, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import ImageExtension from "@tiptap/extension-image"
import LinkExtension from "@tiptap/extension-link"
import Placeholder from "@tiptap/extension-placeholder"
import Underline from "@tiptap/extension-underline"
import TextAlign from "@tiptap/extension-text-align"
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight"
import { common, createLowlight } from "lowlight"
import { marked } from "marked"
import TurndownService from "turndown"
import {
  Bold, Italic, Underline as UnderlineIcon, Code, List, ListOrdered,
  Heading1, Heading2, Heading3, Image, Link, Undo, Redo,
  AlignLeft, AlignCenter, AlignRight,
} from "lucide-react"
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

turndownService.addRule("image", {
  filter: "img",
  replacement: (_content, node) => {
    const el = node as HTMLImageElement
    const alt = el.alt || ""
    const src = el.getAttribute("src") || ""
    const title = el.getAttribute("title") || ""
    if (title) return `![${alt}](${src} "${title}")`
    return `![${alt}](${src})`
  },
})

function markdownToHtml(md: string): string {
  if (!md) return ""
  try {
    return marked.parse(md, { async: false }) as string
  } catch {
    return md
  }
}

function htmlToMarkdown(html: string): string {
  if (!html) return ""
  return turndownService.turndown(html)
}

interface RichTextEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  minHeight?: string
}

function MenuBar({ editor }: { editor: Editor | null }) {
  if (!editor) return null

  const addImage = () => {
    const url = window.prompt("Enter image URL:")
    if (url) {
      editor.chain().focus().setImage({ src: url }).run()
    }
  }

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
      <button type="button" onClick={() => editor.chain().focus().toggleBold().run()} className={buttonClass(editor.isActive("bold"))} title="Bold"><Bold className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()} className={buttonClass(editor.isActive("italic"))} title="Italic"><Italic className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleUnderline().run()} className={buttonClass(editor.isActive("underline"))} title="Underline"><UnderlineIcon className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleCode().run()} className={buttonClass(editor.isActive("code"))} title="Inline Code"><Code className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} className={buttonClass(editor.isActive("heading", { level: 1 }))} title="Heading 1"><Heading1 className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} className={buttonClass(editor.isActive("heading", { level: 2 }))} title="Heading 2"><Heading2 className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} className={buttonClass(editor.isActive("heading", { level: 3 }))} title="Heading 3"><Heading3 className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()} className={buttonClass(editor.isActive("bulletList"))} title="Bullet List"><List className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()} className={buttonClass(editor.isActive("orderedList"))} title="Ordered List"><ListOrdered className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleBlockquote().run()} className={buttonClass(editor.isActive("blockquote"))} title="Blockquote"><Quote1 className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().toggleCodeBlock().run()} className={buttonClass(editor.isActive("codeBlock"))} title="Code Block"><Code className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={addLink} className={buttonClass(editor.isActive("link"))} title="Link"><Link className="size-3.5" /></button>
      <button type="button" onClick={addImage} className={buttonClass(editor.isActive("image"))} title="Image"><Image className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={() => editor.chain().focus().setTextAlign("left").run()} className={buttonClass(editor.isActive({ textAlign: "left" }))} title="Align Left"><AlignLeft className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().setTextAlign("center").run()} className={buttonClass(editor.isActive({ textAlign: "center" }))} title="Align Center"><AlignCenter className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().setTextAlign("right").run()} className={buttonClass(editor.isActive({ textAlign: "right" }))} title="Align Right"><AlignRight className="size-3.5" /></button>
      <span className="w-px h-5 bg-border mx-0.5" />
      <button type="button" onClick={() => editor.chain().focus().undo().run()} className={buttonClass(false)} title="Undo"><Undo className="size-3.5" /></button>
      <button type="button" onClick={() => editor.chain().focus().redo().run()} className={buttonClass(false)} title="Redo"><Redo className="size-3.5" /></button>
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

export function RichTextEditor({ value, onChange, placeholder, minHeight = "200px" }: RichTextEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      ImageExtension.configure({
        inline: true,
        allowBase64: true,
      }),
      LinkExtension.configure({
        openOnClick: false,
        HTMLAttributes: { class: "text-primary underline underline-offset-2" },
      }),
      Placeholder.configure({
        placeholder: placeholder || "Write content here...",
      }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
      CodeBlockLowlight.configure({ lowlight }),
    ],
    content: markdownToHtml(value),
    onUpdate: ({ editor }) => {
      const html = editor.getHTML()
      const md = htmlToMarkdown(html)
      onChange(md)
    },
    editorProps: {
      attributes: {
        class: "prose prose-sm dark:prose-invert max-w-none focus:outline-none min-h-[200px] px-3 py-2",
      },
    },
  })

  return (
    <div className="border border-input rounded-md overflow-hidden" style={{ minHeight }}>
      <MenuBar editor={editor} />
      <EditorContent editor={editor} className="[&_.ProseMirror]:outline-none [&_.ProseMirror]:min-h-[200px]" />
    </div>
  )
}
