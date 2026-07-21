import { useState, useRef, useCallback, useEffect } from "react"
import { ArrowUp, Loader2, Mic, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useSpeechRecognition } from "@/lib/use-speech-recognition"
import { cn } from "@/lib/utils"

const MAX_CHARS = 100000

interface ChatInputProps {
  onSend: (text: string) => void
  onAbort?: () => void
  disabled?: boolean
  placeholder?: string
}

export function ChatInput({
  onSend,
  onAbort,
  disabled,
  placeholder = "Type a message...",
}: ChatInputProps) {
  const [input, setInput] = useState("")
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const {
    isSupported,
    isRecording,
    transcript,
    interimTranscript,
    error: speechError,
    toggle: toggleRecording,
    resetTranscript,
  } = useSpeechRecognition()

  const handleSubmit = useCallback(() => {
    if (input.trim() && !disabled) {
      if (isRecording) {
        toggleRecording()
      }
      onSend(input.trim().slice(0, MAX_CHARS))
      setInput("")
      resetTranscript()
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto"
      }
    }
  }, [input, disabled, onSend, isRecording, toggleRecording, resetTranscript])

  useEffect(() => {
    if (isRecording) {
      const fullTranscript = transcript + (interimTranscript ? (transcript ? " " : "") + interimTranscript : "")
      if (fullTranscript) {
        setInput((prev) => {
          if (prev.endsWith(fullTranscript)) return prev
          const combined = prev + (prev && !prev.endsWith(" ") ? " " : "") + fullTranscript
          return combined.length <= MAX_CHARS ? combined : combined.slice(0, MAX_CHARS)
        })
      }
    }
  }, [isRecording, transcript, interimTranscript])

  const charsRemaining = MAX_CHARS - input.length
  const isNearLimit = charsRemaining < 100

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        handleSubmit()
      }}
      className="p-3 border-t shrink-0 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom)+30px)]"
    >
      <div className="relative w-full">
        {isRecording && (
          <span className="absolute left-3 top-3 size-1.5 rounded-full bg-red-500 animate-pulse z-10" />
        )}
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
          placeholder={
            isRecording ? "Listening..." : placeholder
          }
          disabled={disabled}
          rows={3}
          className={cn(
            "min-h-[80px] max-h-[300px] resize-none pr-[72px] pb-10",
            isNearLimit && "border-amber-500/50",
            isRecording && "border-red-500/50"
          )}
        />
        {isNearLimit && (
          <span className="absolute right-[72px] bottom-1 text-[10px] text-amber-500 pointer-events-none leading-none">
            {charsRemaining}
          </span>
        )}
        <div className="absolute right-1.5 bottom-1.5 flex items-center gap-0.5">
          {isSupported && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={toggleRecording}
                    disabled={disabled && !isRecording}
                    className={cn(
                      "flex items-center justify-center size-7 rounded-md transition-colors",
                      isRecording
                        ? "text-red-500 hover:text-red-600"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted",
                      speechError === "not-allowed" && "text-destructive"
                    )}
                  >
                    {isRecording ? (
                      <Square className="size-3.5 fill-current" />
                    ) : (
                      <Mic className="size-3.5" />
                    )}
                  </button>
                }
              />
              <TooltipContent side="top">
                {speechError === "not-allowed"
                  ? "Microphone access denied"
                  : isRecording
                    ? "Stop recording"
                    : "Voice dictation"}
              </TooltipContent>
            </Tooltip>
          )}
          {onAbort ? (
            <button
              type="button"
              onClick={onAbort}
              className="flex items-center justify-center h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-foreground transition-colors"
              title="Stop"
            >
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <Button
              type="submit"
              size="sm"
              disabled={!input.trim() || disabled}
              className="h-7 w-7 p-0 shrink-0"
            >
              {disabled ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <ArrowUp className="size-3.5" />
              )}
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
