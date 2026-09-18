import { memo, useState } from "react"
import { CopyIcon, CheckIcon, CaretDownIcon, CaretRightIcon, FileTextIcon, ImageIcon, FileIcon, CursorIcon, PlusIcon } from "@phosphor-icons/react"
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

export type ChatMessageKind = "normal" | "activity" | "warning" | "error" | "cancelled" | "question" | "complete"

export interface ChatMessageProps {
  role: "user" | "assistant"
  content: string
  reasoning?: string
  timestamp?: Date
  isStreaming?: boolean
  attachments?: ParsedAttachment[]
  onInsertAttachment?: (attachment: ParsedAttachment) => void
  kind?: ChatMessageKind
  question?: string
  questionId?: string
  options?: string[]
  onAnswer?: (answer: string, questionId?: string) => void
}

export interface ParsedAttachment {
  filename: string
  text?: string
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

  const imageUrlRegex = /--- Image: (.*?) ---\n?/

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
      text = text.replace(imageUrlRegex, "").trim()
    }

    attachments.push({ filename, text, preview })
  }

  return { promptText, attachments }
}

function UserAttachmentCard({ filename, preview, onInsert }: ParsedAttachment & { onInsert?: () => void }) {
  const ext = filename.split(".").pop()?.toLowerCase() || ""
  const isImage = ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)
  const isPdf = ext === "pdf"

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
            {isImage ? "Image attached" : "Attachment"}
          </AttachmentDescription>
        </AttachmentContent>
        {isImage && preview && onInsert && (
          <AttachmentActions className="pr-1.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={(e) => {
                e.stopPropagation()
                onInsert()
              }}
              title="Insert into document"
              className="h-6 gap-1 px-1.5 text-[11px] font-medium text-primary-foreground/90 hover:bg-primary-foreground/20 hover:text-primary-foreground cursor-pointer"
            >
              <PlusIcon className="size-3" />
              <span>Insert</span>
            </Button>
          </AttachmentActions>
        )}
      </Attachment>
    </div>
  )
}

function UserMessageContent({ content, attachments: explicitAttachments, onInsertAttachment }: { content: string; attachments?: ParsedAttachment[]; onInsertAttachment?: (attachment: ParsedAttachment) => void }) {
  if (explicitAttachments && explicitAttachments.length > 0) {
    const promptText = parseUserMessage(content).promptText
    return (
      <div className="flex flex-col gap-1 w-full min-w-[220px]">
        {promptText && (
          <span className="whitespace-pre-wrap">{promptText}</span>
        )}
        <div className="flex flex-col gap-1.5 w-full">
          {explicitAttachments.map((att, idx) => (
            <UserAttachmentCard key={idx} filename={att.filename} text={att.text} preview={att.preview} onInsert={onInsertAttachment ? () => onInsertAttachment(att) : undefined} />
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
          <UserAttachmentCard key={idx} filename={att.filename} text={att.text} preview={att.preview} onInsert={onInsertAttachment ? () => onInsertAttachment(att) : undefined} />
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
  // Assistant output is user-visible content. Earlier versions stripped
  // checklist-looking prose and could silently erase a legitimate answer.
  // Keep this export for callers that still import it during the rollout.
  return text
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

export const ChatMessage = memo(function ChatMessage({ role, content, reasoning, timestamp, isStreaming, attachments, onInsertAttachment, kind = "normal", question, questionId, options, onAnswer }: ChatMessageProps) {
  const align = role === "user" ? "end" : "start"
  const variant = role === "user" ? "default" : "ghost"
  const cleanedContent = content
  const visibleContent = question || content

  if (kind === "activity") {
    return (
      <Message align="start">
        <MessageContent className="w-full max-w-none">
          <div data-testid="agent-activity-marker" className="flex items-center gap-2 px-1 py-0.5 text-xs text-muted-foreground">
            <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted/70 text-primary/70">
              <CheckIcon className="size-2.5" />
            </span>
            <span>{content}</span>
          </div>
        </MessageContent>
      </Message>
    )
  }

  return (
    <Message align={align}>
      <MessageContent className={cn(role === "assistant" && "w-full max-w-none")}>
        {role === "assistant" && reasoning && (
          <ThoughtProcess reasoning={reasoning} isStreaming={isStreaming && !content} />
        )}
        <Bubble variant={variant} align={align} className={cn(
          kind === "warning" && "border-amber-500/40 bg-amber-500/5",
          kind === "error" && "border-destructive/40 bg-destructive/5 text-destructive",
          kind === "cancelled" && "border-muted-foreground/30 bg-muted/40 text-muted-foreground",
          kind === "question" && "border-primary/30 bg-primary/5",
        )}>
          <BubbleContent className={cn(role === "assistant" && "typeset typeset-chat max-w-none text-foreground/90 text-sm leading-relaxed p-0")}>
            {role === "assistant" ? (
              <ErrorBoundary>
                <MarkdownContent content={visibleContent} isStreaming={isStreaming} />
              </ErrorBoundary>
            ) : (
              <UserMessageContent content={content} attachments={attachments} onInsertAttachment={onInsertAttachment} />
            )}
          </BubbleContent>
        </Bubble>
        {kind === "question" && options && options.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-1" role="group" aria-label="Question options">
            {options.map((option) => <Button key={option} type="button" variant="outline" size="sm" onClick={() => onAnswer?.(option, questionId)}>{option}</Button>)}
          </div>
        )}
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
