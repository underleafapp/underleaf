import { useState, useRef, useEffect } from "react"
import { CursorIcon, UserIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { captureSentryException } from "@/lib/sentry"
import { logger } from "@/lib/client-logger"
import { Analytics } from "@/lib/analytics"
import { ChatInput } from "@/components/chat-input"
import { ShimmeringText } from "@/components/shimmering-text"
import { toast } from "sonner"
import { getApiUrl } from "@/lib/api-url"

interface Message {
  id: string
  role: "user" | "assistant"
  content: string
}

interface HelpChatProps {
  topic: string
}

const MAX_HELP_MESSAGES = 100

export function HelpChat({ topic }: HelpChatProps) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content: `Hi! I can help answer questions about Underleaf, especially about ${topic.replace(/-/g, " ")}. What would you like to know?`,
    },
  ])
  const [isLoading, setIsLoading] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (viewportRef.current) {
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight
    }
  }, [messages])

  const handleSend = async (text: string) => {
    if (!text.trim() || isLoading) return

    Analytics.helpChatSent(text.length)
    const userMessage: Message = { id: crypto.randomUUID(), role: "user", content: text }
    const assistantMessage: Message = { id: crypto.randomUUID(), role: "assistant", content: "" }

    setMessages((prev) => [...prev, userMessage, assistantMessage].slice(-MAX_HELP_MESSAGES))
    setIsLoading(true)

    abortRef.current = new AbortController()

    try {
      const res = await fetch(getApiUrl("/api/help-agent"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...messages, userMessage].map((m) => ({ role: m.role, content: m.content })),
          topic,
        }),
        signal: abortRef.current.signal,
      })

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        const errMsg = errBody.error || `API error: ${res.status}`
        throw new Error(errMsg)
      }

      const reader = res.body?.getReader()
      if (!reader) throw new Error("No response body")

      const decoder = new TextDecoder()
      let fullText = ""

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        const lines = chunk.split("\n")
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6))
              if (data.content) {
                fullText += data.content
                setMessages((prev) => {
                  const next = [...prev]
                  const last = next[next.length - 1]
                  if (last && last.role === "assistant") {
                    next[next.length - 1] = { ...last, content: fullText }
                  }
                  return next
                })
              }
            } catch (err) {
              logger.warn("[help-chat] SSE parse failed", { error: err instanceof Error ? err.message : String(err) })
              captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "helpChatSSE" })
            }
          }
        }
      }
    } catch (err: any) {
      if (err.name === "AbortError") return
      const isRateLimit = err.message?.includes("RATE_LIMIT_EXCEEDED") ||
                          err.message?.toLowerCase().includes("rate limit") ||
                          err.message?.toLowerCase().includes("rate_limit") ||
                          err.message?.toLowerCase().includes("ratelimit") ||
                          err.message?.includes("429");
      if (isRateLimit) {
        toast.error("Too many requests. Please wait a moment.")
        setMessages((prev) => {
          const next = [...prev]
          const last = next[next.length - 1]
          if (last && last.role === "assistant") {
            next[next.length - 1] = {
              ...last,
              content: "I'm sorry, but my support assistant is currently experiencing high traffic and has been rate limited. Please wait a moment before sending another message."
            }
          }
          return next
        })
      } else {
        toast.error("Failed to get response from AI assistant")
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "helpChat" })
        setMessages((prev) => prev.slice(0, -1))
      }
    } finally {
      setIsLoading(false)
      abortRef.current = null
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div ref={viewportRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.map((msg) => (
          <div key={msg.id} className={cn("flex gap-2", msg.role === "user" ? "justify-end" : "justify-start")}>
            {msg.role === "assistant" && (
              <div className="size-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                <CursorIcon className="size-3 text-primary" />
              </div>
            )}
            <div
              className={cn(
                "max-w-[80%] rounded-lg px-3 py-2 text-sm leading-relaxed",
                msg.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              )}
            >
              {msg.content || (msg.role === "assistant" && isLoading ? (
                <ShimmeringText text="Thinking..." className="[--color:var(--muted-foreground)] [--shimmering-color:var(--primary)]" />
              ) : null)}
            </div>
            {msg.role === "user" && (
              <div className="size-6 rounded-full bg-primary flex items-center justify-center shrink-0 mt-0.5">
                <UserIcon className="size-3 text-primary-foreground" />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="border-t p-3 shrink-0">
        <ChatInput onSend={handleSend} disabled={isLoading} placeholder="Ask about Underleaf..." />
      </div>
    </div>
  )
}
