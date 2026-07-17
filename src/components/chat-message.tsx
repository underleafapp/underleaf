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
import { cn } from "@/lib/utils"

interface ChatMessageProps {
  role: "user" | "assistant"
  content: string
  timestamp?: Date
  isStreaming?: boolean
}

function MarkdownContent({ content }: { content: string }) {
  if (!content) return null
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]}>
      {content}
    </ReactMarkdown>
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
                <MarkdownContent content={content} />
              </ErrorBoundary>
            ) : (
              <span className="whitespace-pre-wrap">{content}</span>
            )}
            {isStreaming && (
              <span className="inline-block w-[2px] h-[1em] bg-foreground/70 ml-0.5 animate-pulse align-text-bottom" />
            )}
          </BubbleContent>
        </Bubble>
        {timestamp && (
          <MessageFooter>
            {timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  )
}
