import { useState, useRef, useEffect } from "react"
import { ArrowUpIcon, CheckIcon, CursorIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

export interface QuestionData {
  question: string
  options?: string[]
  allowCustom?: boolean
  answered?: string
  continuationToken?: string
}

interface QuestionCardProps extends QuestionData {
  onAnswer: (value: string) => void
  disabled?: boolean
}

export function QuestionCard({
  question,
  options,
  allowCustom = true,
  answered,
  onAnswer,
  disabled = false,
}: QuestionCardProps) {
  const [custom, setCustom] = useState("")
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const isAnswered = typeof answered === "string" && answered.length > 0
  const canTypeOwn = allowCustom !== false

  useEffect(() => {
    if (!isAnswered && canTypeOwn && !disabled && inputRef.current && (!options || options.length === 0)) {
      inputRef.current.focus()
    }
  }, [isAnswered, canTypeOwn, disabled, options])

  const handleCustomSubmit = () => {
    const value = custom.trim()
    if (!value || disabled || isAnswered) return
    onAnswer(value)
  }

  return (
    <div className="rounded-lg border bg-card text-card-foreground shadow-xs w-full">
      <div className="flex items-center gap-1.5 px-3 py-2">
        <CursorIcon className="size-3 text-muted-foreground" />
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Question</span>
      </div>
      <div className="px-3 pb-2.5 space-y-2">
        <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">{question}</p>

        {isAnswered ? (
          <div className="flex items-start gap-1.5 rounded-md bg-green-500/10 border border-green-500/20 px-2.5 py-2 text-xs text-green-700 dark:text-green-400">
            <CheckIcon weight="regular" className="size-3.5 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap leading-relaxed">{answered}</span>
          </div>
        ) : (
          <>
            {options && options.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {options.map((option, index) => (
                  <Button
                    key={`${option}-${index}`}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    onClick={() => onAnswer(option)}
                    className="rounded-full text-xs py-1"
                  >
                    {option}
                  </Button>
                ))}
              </div>
            )}

            {canTypeOwn && (
              <div className="flex items-end gap-1.5">
                <Textarea
                  ref={inputRef}
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      handleCustomSubmit()
                    }
                  }}
                  disabled={disabled}
                  placeholder={options && options.length > 0 ? "Or type your own…" : "Type your answer…"}
                  className="min-h-9 max-h-28 rounded-lg py-1.5 text-sm"
                  rows={1}
                  aria-label="Your answer"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  disabled={disabled || !custom.trim()}
                  onClick={handleCustomSubmit}
                  aria-label="Send answer"
                  className="shrink-0"
                >
                  <ArrowUpIcon weight="bold" className="size-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
