import { useState, useRef, useCallback } from "react"
import { Send, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

const MAX_CHARS = 4000

interface ChatInputProps {
  onSend: (text: string) => void
  disabled?: boolean
  placeholder?: string
}

export function ChatInput({
  onSend,
  disabled,
  placeholder = "Type a message...",
}: ChatInputProps) {
  const [input, setInput] = useState("")
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSubmit = useCallback(() => {
    if (input.trim() && !disabled) {
      onSend(input.trim().slice(0, MAX_CHARS))
      setInput("")
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto"
      }
    }
  }, [input, disabled, onSend])

  const charsRemaining = MAX_CHARS - input.length
  const isNearLimit = charsRemaining < 100

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        handleSubmit()
      }}
      className="flex p-3 border-t shrink-0 relative items-end pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom)+20px)]"
    >
      <div className="relative w-full">
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => {
            if (e.target.value.length <= MAX_CHARS) setInput(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              handleSubmit()
            }
          }}
          placeholder={placeholder}
          disabled={disabled}
          rows={3}
          className={cn(
            "min-h-[80px] max-h-[160px] resize-none pr-10 pb-8",
            isNearLimit && "border-amber-500/50"
          )}
        />
        {isNearLimit && (
          <span className="absolute right-10 bottom-2 text-[10px] text-amber-500 pointer-events-none">
            {charsRemaining}
          </span>
        )}
        <Button
          type="submit"
          size="sm"
          disabled={!input.trim() || disabled}
          className="absolute right-1.5 bottom-1.5 h-7 w-7 p-0 shrink-0"
        >
          {disabled ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <Send className="size-3" />
          )}
        </Button>
      </div>
    </form>
  )
}
