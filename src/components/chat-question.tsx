import { useState } from "react"
import { Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  Card,
  CardContent,
  CardFooter,
} from "@/components/ui/card"

interface ChatQuestionProps {
  question: string
  onAnswer: (text: string) => void
}

export function ChatQuestion({ question, onAnswer }: ChatQuestionProps) {
  const [input, setInput] = useState("")

  const handleSubmit = () => {
    if (input.trim()) {
      onAnswer(input)
      setInput("")
    }
  }

  return (
    <Card size="sm">
      <CardContent className="text-sm">{question}</CardContent>
      <CardFooter>
        <div className="relative w-full">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                handleSubmit()
              }
            }}
            placeholder="Type your answer..."
            autoFocus
            className="min-h-[80px] w-full resize-none pb-12"
          />
          <div className="absolute bottom-2 right-2">
            <Button 
              size="sm" 
              onClick={handleSubmit}
              disabled={!input.trim()}
            >
              <Send className="size-3" />
            </Button>
          </div>
        </div>
      </CardFooter>
    </Card>
  )
}
