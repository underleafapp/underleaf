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

export function ChatMessage({ role, content, timestamp, isStreaming }: ChatMessageProps) {
  const align = role === "user" ? "end" : "start"
  const variant = role === "user" ? "default" : "muted"

  return (
    <Message align={align}>
      <MessageContent>
        <Bubble variant={variant} align={align}>
          <BubbleContent className={cn(role === "assistant" && "prose prose-sm dark:prose-invert max-w-none")}>
            {role === "assistant" ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  code({ className, children, ...props }) {
                    const match = /language-(\w+)/.exec(className || "")
                    const isInline = !match
                    if (isInline) {
                      return <code className="rounded bg-muted px-1 py-0.5 text-xs font-mono" {...props}>{children}</code>
                    }
                    return (
                      <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
                        <code className={className} {...props}>{children}</code>
                      </pre>
                    )
                  },
                  pre({ children }) {
                    return <>{children}</>
                  },
                }}
              >
                {content}
              </ReactMarkdown>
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
