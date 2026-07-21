import { useState } from "react"
import { Copy, Check } from "lucide-react"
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
      {isStreaming && (
        <span className="inline-block w-[2px] h-[1em] bg-foreground/70 ml-0.5 animate-pulse align-text-bottom" />
      )}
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

export function ChatMessage({ role, content, timestamp, isStreaming }: ChatMessageProps) {
  const align = role === "user" ? "end" : "start"
  const variant = role === "user" ? "default" : "muted"

  return (
    <Message align={align}>
      <MessageContent>
        <Bubble variant={variant} align={align}>
          <BubbleContent className={cn(role === "assistant" && "typeset typeset-chat max-w-none")}>
            {role === "assistant" ? (
              <ErrorBoundary>
                <MarkdownContent content={content} isStreaming={isStreaming} />
              </ErrorBoundary>
            ) : (
              <span className="whitespace-pre-wrap">
                {content}
                {isStreaming && (
                  <span className="inline-block w-[2px] h-[1em] bg-foreground/70 ml-0.5 animate-pulse align-text-bottom" />
                )}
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
