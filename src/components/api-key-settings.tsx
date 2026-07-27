import { useState, useEffect } from "react"
import { KeyIcon, EyeIcon, EyeSlashIcon, TrashIcon, CheckCircleIcon, InfoIcon } from "@phosphor-icons/react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useApiKeys } from "@/lib/api-key-storage"
import { cn } from "@/lib/utils"

interface ApiKeySettingsProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  variant?: "dialog" | "inline"
}

function KeyField({
  label,
  placeholder,
  storedKey,
  onSave,
  onClear,
}: {
  label: string
  placeholder: string
  storedKey: string | null
  onSave: (key: string) => void
  onClear: () => void
}) {
  const [input, setInput] = useState("")
  const [show, setShow] = useState(false)
  const inputId = `api-key-${label.toLowerCase().replace(/\s+/g, "-")}`

  useEffect(() => {
    setInput(storedKey || "")
  }, [storedKey])

  const hasStored = !!storedKey
  const hasInput = input.length > 0
  const isModified = input !== (storedKey || "")

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor={inputId}>{label}</Label>
        {hasStored && (
          <span className="flex items-center gap-1 text-xs text-emerald-500">
            <CheckCircleIcon className="size-3" />
            Configured
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Input
            type={show ? "text" : "password"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={placeholder}
            className="pr-8 border-none"
            id={inputId}
          />
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
            tabIndex={-1}
            aria-label={show ? "Hide key" : "Show key"}
          >
            {show ? <EyeSlashIcon className="size-4" /> : <EyeIcon className="size-4" />}
          </button>
        </div>
        {hasInput && isModified && (
          <Button variant="outline" size="sm" onClick={() => onSave(input)}>
            Save
          </Button>
        )}
        {hasStored && (
          <Button variant="ghost" size="icon-sm" onClick={onClear} title="Remove key">
            <TrashIcon className="size-4" />
          </Button>
        )}
      </div>
      {!hasStored && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <InfoIcon className="size-3" />
          Not configured · Will use server key
        </p>
      )}
    </div>
  )
}

export function ApiKeySettings({ open, onOpenChange, variant = "dialog" }: ApiKeySettingsProps) {
  const { geminiApiKey, openAiApiKey, isLoaded, setKey, clearKey } = useApiKeys()

  const content = !isLoaded ? (
    <div className="flex items-center justify-center py-6 text-sm text-muted-foreground">
      Loading...
    </div>
  ) : (
    <div className="space-y-5">
      <KeyField
        label="OpenAI API Key"
        placeholder="Enter your OpenAI API key (sk-...)"
        storedKey={openAiApiKey}
        onSave={(key) => setKey("openai", key)}
        onClear={() => clearKey("openai")}
      />
      <KeyField
        label="Gemini API Key"
        placeholder="Enter your Gemini API key"
        storedKey={geminiApiKey}
        onSave={(key) => setKey("gemini", key)}
        onClear={() => clearKey("gemini")}
      />
    </div>
  )

  if (variant === "inline") return content

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyIcon className="size-4" />
            API Keys
          </DialogTitle>
          <DialogDescription>
            Use your own API keys to avoid global rate limits. Keys are
            encrypted and stored locally. Falls back to the built-in
            server key if not configured.
          </DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  )
}
