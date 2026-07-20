import React from "react"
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

const CURSOR_MARKER = "___STREAMING_CURSOR___"

function renderWithCursor(node: React.ReactNode): React.ReactNode {
  if (typeof node === "string") {
    if (node.includes(CURSOR_MARKER)) {
      const parts = node.split(CURSOR_MARKER)
      return (
        <>
          {parts[0]}
          <span className="inline-block w-[2px] h-[1em] bg-foreground/70 ml-0.5 animate-pulse align-text-bottom" />
          {parts[1]}
        </>
      )
    }
    return node
  }

  if (Array.isArray(node)) {
    return node.map((child, index) => (
      <React.Fragment key={index}>{renderWithCursor(child)}</React.Fragment>
    ))
  }

  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    if (!node.props.children) return node
    return React.cloneElement(node, {
      children: renderWithCursor(node.props.children),
    })
  }

  return node
}

function MarkdownContent({ content, isStreaming }: { content: string; isStreaming?: boolean }) {
  if (!content && !isStreaming) return null

  const displayContent = isStreaming ? `${content}${CURSOR_MARKER}` : content

  const markdownElement = (
    <ReactMarkdown remarkPlugins={[remarkGfm]}>
      {displayContent}
    </ReactMarkdown>
  )

  if (isStreaming) {
    return <>{renderWithCursor(markdownElement)}</>
  }

  return markdownElement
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
        {timestamp && (
          <MessageFooter>
            {timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  )
}
