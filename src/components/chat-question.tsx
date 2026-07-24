import { useState } from "react"
import { PaperPlaneRightIcon, ArrowBendDownLeftIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import {
  Card,
  CardContent,
  CardFooter,
} from "@/components/ui/card"

interface ChatQuestionProps {
  question: string
  options?: string[]
  allowCustom?: boolean
  onAnswer: (text: string) => void
}

export function ChatQuestion({ question, options, allowCustom = true, onAnswer }: ChatQuestionProps) {
  const [input, setInput] = useState("")
  const [showCustom, setShowCustom] = useState(false)
  const [selectedOption, setSelectedOption] = useState<string | null>(null)

  const hasOptions = options && options.length > 0

  const handleOptionSubmit = (option: string) => {
    setSelectedOption(option)
    onAnswer(option)
  }

  const handleCustomSubmit = () => {
    if (input.trim()) {
      onAnswer(input)
      setInput("")
    }
  }

  return (
    <Card size="sm">
      <CardContent className="text-sm">{question}</CardContent>
      <CardFooter className="flex-col items-stretch gap-2">
        {hasOptions ? (
          <>
            <div className="flex flex-col gap-1">
              {options.map((option) => (
                <Button
                  key={option}
                  variant={selectedOption === option ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleOptionSubmit(option)}
                  disabled={selectedOption !== null}
                  className={cn(
                    "justify-start text-left text-sm h-auto min-h-[36px] px-3 py-2 whitespace-normal break-words",
                    selectedOption && selectedOption !== option && "opacity-30"
                  )}
                >
                  {option}
                </Button>
              ))}
              {allowCustom && !showCustom && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCustom(true)}
                  className="justify-start text-left text-sm text-muted-foreground h-auto min-h-[36px] px-3 py-2 whitespace-normal"
                >
                  Other...
                </Button>
              )}
            </div>
            {allowCustom && showCustom && (
              <div className="relative w-full">
                <Textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault()
                      handleCustomSubmit()
                    }
                  }}
                  placeholder="Type your answer..."
                  autoFocus
                  className="min-h-[60px] w-full resize-none pb-8"
                />
                <div className="absolute bottom-1.5 right-1.5">
                  <Button
                    size="xs"
                    onClick={handleCustomSubmit}
                    disabled={!input.trim()}
                  >
                    <ArrowBendDownLeftIcon className="size-3" />
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="relative w-full">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  handleCustomSubmit()
                }
              }}
              placeholder="Type your answer..."
              autoFocus
              className="min-h-[80px] w-full resize-none pb-12"
            />
            <div className="absolute bottom-2 right-2">
              <Button
                size="sm"
                onClick={handleCustomSubmit}
                disabled={!input.trim()}
              >
                <PaperPlaneRightIcon className="size-3" />
              </Button>
            </div>
          </div>
        )}
      </CardFooter>
    </Card>
  )
}
