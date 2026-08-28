import { useState, useRef, useEffect } from "react"
import { ArrowUpIcon, CheckIcon, CursorIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  Questionnaire,
  QuestionnaireItem,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire"
import { cn } from "@/lib/utils"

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
  className?: string
}

export function QuestionCard({
  question,
  options,
  allowCustom = true,
  answered,
  onAnswer,
  disabled = false,
  className,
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
    <div className={cn("rounded-2xl border bg-card text-card-foreground shadow-xs w-full overflow-hidden", className)}>
      <div className="flex items-center gap-1.5 px-3.5 pt-3 pb-1 border-b border-border/40 bg-muted/20">
        <CursorIcon className="size-3.5 text-primary" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Question</span>
      </div>

      <div className="p-3.5 space-y-3">
        {isAnswered ? (
          <div className="space-y-2">
            <p className="text-sm font-medium leading-relaxed whitespace-pre-wrap text-foreground/90">{question}</p>
            <div className="flex items-start gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckIcon weight="bold" className="size-3.5 mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap leading-relaxed">{answered}</span>
            </div>
          </div>
        ) : (
          <Questionnaire
            defaultAnswers={{ question: "" }}
            disabled={disabled}
            onSubmit={(e) => {
              e.preventDefault()
              handleCustomSubmit()
            }}
          >
            <QuestionnaireItem name="question">
              <QuestionnaireTitle className="text-sm font-medium leading-relaxed whitespace-pre-wrap text-foreground/95">
                {question}
              </QuestionnaireTitle>

              {options && options.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {options.map((option, index) => (
                    <Button
                      key={`${option}-${index}`}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => onAnswer(option)}
                      className="rounded-full text-xs h-7 px-3 border-border/80 hover:border-primary/50 hover:bg-primary/5 cursor-pointer transition-all"
                    >
                      {option}
                    </Button>
                  ))}
                </div>
              )}

              {canTypeOwn && (
                <div className="flex items-end gap-2 pt-1">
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
                    className="min-h-9 max-h-28 rounded-xl py-2 px-3 text-sm resize-none"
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
                    className="shrink-0 size-9 rounded-xl cursor-pointer"
                  >
                    <ArrowUpIcon weight="bold" className="size-4" />
                  </Button>
                </div>
              )}
            </QuestionnaireItem>
          </Questionnaire>
        )}
      </div>
    </div>
  )
}
