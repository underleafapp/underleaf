import { memo, useState } from "react"
import { CopyIcon, CheckIcon, CaretDownIcon, CaretRightIcon, FileTextIcon, ImageIcon, FileIcon, CursorIcon } from "@phosphor-icons/react"
import { ErrorBoundary } from "@/components/error-boundary"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import type { Element, ElementContent, Root } from "hast"
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message"
import {
  Bubble,
  BubbleContent,
} from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip"
import {
  Attachment,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
} from "@/components/ui/attachment"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"

interface ChatMessageProps {
  role: "user" | "assistant"
  content: string
  reasoning?: string
  timestamp?: Date
  isStreaming?: boolean
  attachments?: ParsedAttachment[]
}

export interface ParsedAttachment {
  filename: string
  text: string
  preview?: string
}

export interface ParsedUserMessage {
  promptText: string
  attachments: ParsedAttachment[]
}

export function parseUserMessage(content: string): ParsedUserMessage {
  const attachmentRegex = /--- From: (.*?) ---\n?/g
  const matches = [...content.matchAll(attachmentRegex)]

  if (matches.length === 0) {
    return { promptText: content, attachments: [] }
  }

  const firstIndex = matches[0].index ?? 0
  const promptText = content.slice(0, firstIndex).trim()

  const imageUrlRegex = /^--- Image: (.*?) ---\n?/m

  const attachments: ParsedAttachment[] = []
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i]
    const filename = match[1].trim()
    const startIndex = (match.index ?? 0) + match[0].length
    const endIndex = i + 1 < matches.length ? (matches[i + 1].index ?? content.length) : content.length
    let text = content.slice(startIndex, endIndex).trim()

    const imageUrlMatch = text.match(imageUrlRegex)
    const preview = imageUrlMatch ? imageUrlMatch[1].trim() : undefined
    if (imageUrlMatch) {
      text = text.slice(imageUrlMatch[0].length).trim()
    }

    attachments.push({ filename, text, preview })
  }

  return { promptText, attachments }
}

function UserAttachmentCard({ filename, text, preview }: ParsedAttachment) {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const [, copy] = useCopyToClipboard()

  const charCount = text.length
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0

  const ext = filename.split(".").pop()?.toLowerCase() || ""
  const isImage = ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)
  const isPdf = ext === "pdf"

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation()
    const ok = await copy(text)
    if (!ok) {
      toast.error("Failed to copy to clipboard")
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="mt-1.5 w-full text-left">
      <Attachment
        size="sm"
        state="done"
        className="w-full bg-primary-foreground/10 border-primary-foreground/20 text-primary-foreground hover:bg-primary-foreground/15 transition-colors"
      >
        <AttachmentMedia
          variant={preview ? "image" : "icon"}
          className="bg-primary-foreground/15 text-primary-foreground"
        >
          {preview ? (
            <img src={preview} alt={filename} className="w-full h-full object-cover" />
          ) : isImage ? (
            <ImageIcon className="size-4 text-primary-foreground/80" />
          ) : isPdf ? (
            <FileTextIcon className="size-4 text-primary-foreground/80" />
          ) : (
            <FileIcon className="size-4 text-primary-foreground/80" />
          )}
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle className="text-primary-foreground font-medium text-xs">
            {filename}
          </AttachmentTitle>
          <AttachmentDescription className="text-primary-foreground/70 text-[11px]">
            {wordCount > 0 ? `${wordCount.toLocaleString()} words` : `${charCount.toLocaleString()} chars`}
          </AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <Button
            variant="ghost"
            size="xs"
            className="h-6 px-2 text-[11px] gap-1 text-primary-foreground/80 hover:bg-primary-foreground/15 hover:text-primary-foreground cursor-pointer"
            onClick={() => setExpanded(!expanded)}
          >
            <span>{expanded ? "Hide text" : "View text"}</span>
            {expanded ? <CaretDownIcon className="size-3" /> : <CaretRightIcon className="size-3" />}
          </Button>
        </AttachmentActions>
      </Attachment>

      {expanded && (
        <div className="mt-1.5 p-2.5 rounded-lg bg-primary-foreground/10 border border-primary-foreground/20 text-primary-foreground/90 font-mono text-xs max-h-48 overflow-y-auto whitespace-pre-wrap select-text animate-in fade-in duration-150 relative">
          <div className="sticky top-0 right-0 float-right z-10 -mr-1 -mt-1">
            <Button
              variant="ghost"
              size="icon-xs"
              className="h-6 w-6 bg-primary-foreground/20 hover:bg-primary-foreground/30 text-primary-foreground backdrop-blur-sm"
              onClick={handleCopy}
              title="Copy extracted text"
            >
              {copied ? <CheckIcon className="size-3 text-emerald-500 dark:text-emerald-600" /> : <CopyIcon className="size-3" />}
            </Button>
          </div>
          {text}
        </div>
      )}
    </div>
  )
}

function UserMessageContent({ content, attachments: explicitAttachments }: { content: string; attachments?: ParsedAttachment[] }) {
  if (explicitAttachments && explicitAttachments.length > 0) {
    const promptText = parseUserMessage(content).promptText
    return (
      <div className="flex flex-col gap-1 w-full min-w-[220px]">
        {promptText && (
          <span className="whitespace-pre-wrap">{promptText}</span>
        )}
        <div className="flex flex-col gap-1.5 w-full">
          {explicitAttachments.map((att, idx) => (
            <UserAttachmentCard key={idx} filename={att.filename} text={att.text} preview={att.preview} />
          ))}
        </div>
      </div>
    )
  }

  const parsed = parseUserMessage(content)

  if (parsed.attachments.length === 0) {
    return <span className="whitespace-pre-wrap">{content}</span>
  }

  return (
    <div className="flex flex-col gap-1 w-full min-w-[220px]">
      {parsed.promptText && (
        <span className="whitespace-pre-wrap">{parsed.promptText}</span>
      )}
      <div className="flex flex-col gap-1.5 w-full">
        {parsed.attachments.map((att, idx) => (
          <UserAttachmentCard key={idx} filename={att.filename} text={att.text} preview={att.preview} />
        ))}
      </div>
    </div>
  )
}

/**
 * Remove internal agent scaffolding that's useful for the LLM but ugly for users:
 * - The TASK CHECKLIST block (from the header line through the last [ ]/[x] item)
 * - Standalone [ ] / [x] / [/] task lines that appear outside a named checklist block
 */
export function stripAgentScaffolding(text: string): string {
  if (!text) return ""

  // Remove the full TASK CHECKLIST / TASK PLAN block: starts at header, ends after the last item
  let result = text.replace(
    /TASK (?:CHECKLIST|PLAN)[^\n]*\n(?:(?:User Request:[^\n]*|Required actions[^\n]*|\s*(?:[-*+]\s+)?\[[\sxX/]\][^\n]*)(?:\n|$))*/gi,
    ""
  )

  // Remove leftover header lines if standalone
  result = result.replace(/^\s*(?:User Request|Required actions):[^\n]*\n?/gm, "")

  // Clean up excessive blank lines left behind
  result = result.replace(/\n{3,}/g, "\n\n")
  return result.trim()
}

// Color all-caps identifiers (3+ chars or with underscores) in prose.
// Skips common two-letter English words like DO, IF, OR, IT, WE, OK.
const chatTokenPattern = /\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z]+_[A-Z0-9_]*)\b/g

function rehypeHighlightChatTokens() {
  return (tree: Root) => {
    const visit = (parent: Root | Element) => {
      // Do not highlight inside code blocks or hyperlinks
      if ("tagName" in parent && (parent.tagName === "pre" || parent.tagName === "code" || parent.tagName === "a")) {
        return
      }

      const nextChildren: Array<ElementContent | Root["children"][number]> = []

      for (const child of parent.children) {
        if (child.type === "text") {
          chatTokenPattern.lastIndex = 0
          let lastIndex = 0
          let match: RegExpExecArray | null

          while ((match = chatTokenPattern.exec(child.value)) !== null) {
            if (match.index > lastIndex) {
              nextChildren.push({ type: "text", value: child.value.slice(lastIndex, match.index) })
            }
            nextChildren.push({
              type: "element",
              tagName: "span",
              properties: { className: ["chat-token"] },
              children: [{ type: "text", value: match[0] }],
            })
            lastIndex = match.index + match[0].length
          }

          if (lastIndex > 0) {
            if (lastIndex < child.value.length) {
              nextChildren.push({ type: "text", value: child.value.slice(lastIndex) })
            }
          } else {
            nextChildren.push(child)
          }
        } else {
          if (child.type === "element") visit(child)
          nextChildren.push(child)
        }
      }

      parent.children = nextChildren as typeof parent.children
    }

    visit(tree)
  }
}

function MarkdownContent({ content, isStreaming }: { content: string; isStreaming?: boolean }) {
  if (!content && !isStreaming) return null

  const cleaned = stripAgentScaffolding(content)

  return (
    <div className="inline">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlightChatTokens]}
        components={{
          a: ({ node, ...props }) => (
            <a {...props} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2 hover:opacity-80" />
          ),
        }}
      >
        {cleaned}
      </ReactMarkdown>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const [, copy] = useCopyToClipboard()

  async function handleCopy() {
    const ok = await copy(text)
    if (!ok) {
      toast.error("Failed to copy to clipboard")
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Tooltip>
      <TooltipTrigger render={
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={handleCopy}
          aria-label="Copy message"
        >
          {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
        </Button>
      } />
      <TooltipContent side="top">{copied ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  )
}

export function ThoughtProcess({ reasoning, isStreaming }: { reasoning: string; isStreaming?: boolean }) {
  const [collapsed, setCollapsed] = useState(true)
  if (!reasoning) return null

  return (
    <div className="mb-2.5 text-xs w-full">
      <button type="button"
        onClick={() => setCollapsed(!collapsed)}
        className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full bg-secondary/70 hover:bg-secondary text-muted-foreground hover:text-foreground transition-all select-none cursor-pointer focus:outline-none group/thought text-xs font-normal"
      >
        <CursorIcon className={cn("size-3.5 text-primary/70 group-hover/thought:text-primary transition-colors", isStreaming && "animate-pulse")} />
        <span>{isStreaming ? "Thinking..." : "Thought process"}</span>
        {collapsed ? (
          <CaretRightIcon className="size-3 text-muted-foreground/60 transition-transform" />
        ) : (
          <CaretDownIcon className="size-3 text-muted-foreground/60 transition-transform" />
        )}
      </button>
      {!collapsed && (
        <div className="mt-2 pl-3.5 pr-3 py-2 text-xs border-l-2 border-primary/30 bg-muted/15 rounded-r-lg text-muted-foreground/90 leading-relaxed font-sans max-h-[280px] overflow-y-auto whitespace-pre-wrap select-text selection:bg-primary/20 animate-in fade-in duration-200">
          {reasoning}
        </div>
      )}
    </div>
  )
}

export const ChatMessage = memo(function ChatMessage({ role, content, reasoning, timestamp, isStreaming, attachments }: ChatMessageProps) {
  const align = role === "user" ? "end" : "start"
  const variant = role === "user" ? "default" : "ghost"
  const cleanedContent = role === "assistant" ? stripAgentScaffolding(content) : content

  return (
    <Message align={align}>
      <MessageContent className={cn(role === "assistant" && "w-full max-w-none")}>
        {role === "assistant" && reasoning && (
          <ThoughtProcess reasoning={reasoning} isStreaming={isStreaming && !content} />
        )}
        <Bubble variant={variant} align={align}>
          <BubbleContent className={cn(role === "assistant" && "typeset typeset-chat max-w-none text-foreground/90 text-sm leading-relaxed p-0")}>
            {role === "assistant" ? (
              <ErrorBoundary>
                <MarkdownContent content={content} isStreaming={isStreaming} />
              </ErrorBoundary>
            ) : (
              <UserMessageContent content={content} attachments={attachments} />
            )}
          </BubbleContent>
        </Bubble>
        <MessageFooter>
          {cleanedContent && !isStreaming && (
            <div className="md:opacity-0 md:group-hover/message:opacity-100 transition-opacity">
              <CopyButton text={cleanedContent} />
            </div>
          )}
          {timestamp && (
            <span>
              {timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
        </MessageFooter>
      </MessageContent>
    </Message>
  )
})
