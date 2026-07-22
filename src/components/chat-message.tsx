import { useState } from "react"
import { Copy, Check, Sparkles, ChevronDown, ChevronRight } from "lucide-react"
import { ErrorBoundary } from "@/components/error-boundary"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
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
import { cn } from "@/lib/utils"

interface ChatMessageProps {
  role: "user" | "assistant"
  content: string
  reasoning?: string
  timestamp?: Date
  isStreaming?: boolean
}

function MarkdownContent({ content, isStreaming }: { content: string; isStreaming?: boolean }) {
  if (!content && !isStreaming) return null

  return (
    <div className="inline">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>
        {content}
      </ReactMarkdown>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    await navigator.clipboard.writeText(text)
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
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
        </Button>
      } />
      <TooltipContent side="top">{copied ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  )
}

function ThoughtProcess({ reasoning, isStreaming }: { reasoning: string; isStreaming?: boolean }) {
  const [collapsed, setCollapsed] = useState(true)
  if (!reasoning) return null

  return (
    <div className="mb-2.5 text-xs w-full">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full bg-muted/40 hover:bg-muted/70 border border-border/40 text-muted-foreground hover:text-foreground transition-all select-none cursor-pointer focus:outline-none group/thought text-xs font-normal"
      >
        <Sparkles className={cn("size-3.5 text-primary/70 group-hover/thought:text-primary transition-colors", isStreaming && "animate-pulse")} />
        <span>{isStreaming ? "Thinking..." : "Thought process"}</span>
        {collapsed ? (
          <ChevronRight className="size-3 text-muted-foreground/60 transition-transform" />
        ) : (
          <ChevronDown className="size-3 text-muted-foreground/60 transition-transform" />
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

export function ChatMessage({ role, content, reasoning, timestamp, isStreaming }: ChatMessageProps) {
  const align = role === "user" ? "end" : "start"
  const variant = role === "user" ? "default" : "ghost"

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
              <span className="whitespace-pre-wrap">
                {content}
              </span>
            )}
          </BubbleContent>
        </Bubble>
        <MessageFooter>
          {content && !isStreaming && (
            <div className="md:opacity-0 md:group-hover/message:opacity-100 transition-opacity">
              <CopyButton text={content} />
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
}
