import { useState, useRef, useEffect } from "react"
import { useMediaQuery } from "@/lib/use-media-query"
import { ArrowUpIcon, SpinnerGapIcon, MicrophoneIcon, PaperclipIcon, SquareIcon, XIcon, FileTextIcon, ImageIcon, FileIcon, CaretDownIcon, ListChecksIcon, PlayIcon } from "@phosphor-icons/react"
import type { ReasoningEffort } from "@/types/models"
import { MODEL_REGISTRY } from "@/types/models"
import type { AgentMode } from "@/types/agent"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
} from "@/components/ui/attachment"
import { useSpeechRecognition } from "@/lib/use-speech-recognition"
import { cn } from "@/lib/utils"
import { isImageFile } from "@/lib/validation"
import { assertImageDecodable } from "@/lib/image-compression"

const MAX_CHARS = 100000

const SPEECH_ERROR_HINTS: Record<string, string> = {
  "not-allowed": "Microphone access denied — allow it in your browser and tap to retry",
  "audio-capture": "No microphone detected — check your audio input and tap to retry",
  network: "Speech service error — tap to retry",
  "no-speech": "No speech detected — tap to try again",
  "language-not-supported": "This language isn't supported — tap to retry in English",
  "service-not-allowed": "Speech service unavailable — tap to retry",
  "start-failed": "Couldn't start dictation — tap to retry",
  unsupported: "Dictation isn't supported in this browser",
}

function joinWithSpace(a: string, b: string): string {
  const parts = [a, b].filter((part) => part.trim().length > 0)
  if (parts.length === 0) return ""
  return parts.map((part) => part.trim()).join(" ")
}

interface Attachment {
  id: string
  file: File
  status: "pending" | "processing" | "done" | "error"
  text: string
  error?: string
  note?: string
  uploadProgress?: number
  uploadedUrl?: string
  uploadError?: string
}

const FILE_ACCEPT = ".pdf,.docx,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,image/bmp,image/tiff"

const MAX_ATTACHMENTS = 10
const MAX_FILE_SIZE = 20 * 1024 * 1024

export interface InputAttachment {
  id: string
  filename: string
  preview: string
  text: string
  contentType: string
}

interface ChatInputProps {
  onSend: (text: string, attachments?: InputAttachment[]) => void
  onAbort?: () => void
  disabled?: boolean
  blockSend?: boolean
  placeholder?: string
  modelName?: string
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  mode?: AgentMode
  onModeChange?: (mode: AgentMode) => void
  modeDisabled?: boolean
  userPlan?: string
  onAuthRequired?: () => void
  onUploadImage?: (file: File, attachmentId: string, onProgress?: (pct: number) => void) => Promise<string>
}

export function ChatInput({
  onSend,
  onAbort,
  disabled,
  blockSend = false,
  placeholder = "Type a message...",
  modelName,
  reasoningEffort = "medium",
  onReasoningEffortChange,
  mode = "build",
  onModeChange,
  modeDisabled = false,
  userPlan,
  onAuthRequired,
  onUploadImage,
}: ChatInputProps) {
  const [input, setInput] = useState("")
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const attachmentsCountRef = useRef(0)
  const {
    isSupported,
    isRecording,
    transcript,
    interimTranscript,
    error: speechError,
    toggle: toggleRecording,
    resetTranscript,
  } = useSpeechRecognition()

  // Dictation composition state: the textarea value is derived from a base
  // snapshot (typed before recording started) plus the live transcript.
  // `dictPausedRef` is set when the user manually edits mid-dictation — the
  // live preview then freezes and the user's edits win until recording ends.
  const inputLiveRef = useRef(input)
  inputLiveRef.current = input
  const dictBaseRef = useRef("")
  const dictPausedRef = useRef(false)
  const dictActiveRef = useRef(false)

  const isMobile = useMediaQuery("(max-width: 767px)")
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const dragCounter = useRef(0)

  useEffect(() => {
    if (!isMobile || !window.visualViewport) return
    const handler = () => {
      const diff = window.innerHeight - window.visualViewport!.height
      setKeyboardHeight(Math.max(0, diff))
    }
    window.visualViewport.addEventListener("resize", handler)
    return () => window.visualViewport?.removeEventListener("resize", handler)
  }, [isMobile])

  const removeAttachment = (id: string) => {
    attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1)
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }

  const processAttachment = async (attachment: Attachment) => {
    setAttachments((prev) =>
      prev.map((a) => (a.id === attachment.id ? { ...a, status: "processing" } : a)),
    )
    try {
      let text: string
      let note: string | undefined

      if (isImageFile(attachment.file)) {
        const { serverOcrImage } = await import("@/lib/ocr")
        const serverText = await serverOcrImage(attachment.file)
        if (serverText !== null) {
          text = serverText
        } else {
          const { extractFileText } = await import("@/lib/ocr")
          text = await extractFileText(attachment.file)
          note = "Used local OCR (server unavailable)"
        }
      } else {
        const { extractFileText } = await import("@/lib/ocr")
        text = await extractFileText(attachment.file, { useServerOcr: true })
      }

      setAttachments((prev) =>
        prev.map((a) =>
          a.id === attachment.id ? { ...a, status: "done", text, note } : a,
        ),
      )
    } catch (err) {
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === attachment.id
            ? { ...a, status: "error", error: (err as Error).message }
            : a,
        ),
      )
    }
  }

  const processAttachmentRef = useRef(processAttachment)
  useEffect(() => { processAttachmentRef.current = processAttachment }, [processAttachment])

  const onUploadImageRef = useRef(onUploadImage)
  useEffect(() => { onUploadImageRef.current = onUploadImage }, [onUploadImage])

  const addFiles = 
    async (files: File[]) => {
      if (files.length === 0) return
      if (disabled) return

      if (userPlan === "anonymous") {
        onAuthRequired?.()
        return
      }

      const oversized = files.filter((f) => f.size > MAX_FILE_SIZE)
      if (oversized.length > 0) {
        const names = oversized.map((f) => f.name).join(", ")
        setInput((prev) => prev + `\n\n[File(s) too large (max 20MB): ${names}]`)
        return
      }

      const totalAfter = attachmentsCountRef.current + files.length
      if (totalAfter > MAX_ATTACHMENTS) {
        setInput(
          (prev) =>
            prev + `\n\n[Too many files: max ${MAX_ATTACHMENTS}, have ${attachmentsCountRef.current}]`,
        )
        return
      }

      // Native HEIC support only: files the browser can't decode (e.g. HEIC
      // in non-Safari browsers) are rejected here with a clear message.
      const decodableFiles: File[] = []
      for (const file of files) {
        try {
          await assertImageDecodable(file)
          decodableFiles.push(file)
        } catch (err) {
          const msg = err instanceof Error && err.message
            ? err.message
            : "This file couldn't be opened in your browser."
          setInput((prev) => prev + `\n\n[${msg}]`)
        }
      }
      if (decodableFiles.length === 0) return

      const newAttachments: Attachment[] = decodableFiles.map((file) => ({
        id: crypto.randomUUID(),
        file,
        status: "pending" as const,
        text: "",
      }))

      attachmentsCountRef.current += decodableFiles.length
      setAttachments((prev) => [...prev, ...newAttachments])

      for (const att of newAttachments) {
        processAttachmentRef.current(att)
      }
    }

  const handleFileChange = 
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!e.target.files) return
      const files = Array.from(e.target.files)
      e.target.value = ""
      await addFiles(files)
    }

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounter.current++
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounter.current--
    if (dragCounter.current === 0) {
      setIsDragging(false)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const handleDrop = 
    async (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragging(false)
      dragCounter.current = 0

      if (disabled) return

      const files = Array.from(e.dataTransfer.files || [])
      if (files.length === 0) return

      const accepted = files.filter((f) => {
        const name = f.name.toLowerCase()
        return (
          isImageFile(f) ||
          name.endsWith(".pdf") ||
          name.endsWith(".docx")
        )
      })

      if (accepted.length === 0) {
        setInput((prev) => prev + "\n\n[Unsupported file type. Accepted: images, PDF, DOCX]")
        return
      }

      await addFiles(accepted)
    }

  const handlePaste = 
    async (e: React.ClipboardEvent) => {
      const clipboardData = e.clipboardData
      if (!clipboardData) return

      if (disabled) return

      const dtFiles = clipboardData.files
      const pastedFiles: File[] = []
      if (dtFiles) {
        for (let i = 0; i < dtFiles.length; i++) {
          const f = dtFiles[i]
          const name = f.name.toLowerCase()
          if (isImageFile(f) || name.endsWith(".pdf") || name.endsWith(".docx")) {
            pastedFiles.push(f)
          }
        }
      }

      if (pastedFiles.length > 0) {
        e.preventDefault()
        await addFiles(pastedFiles)
        return
      }

      const items = clipboardData.items
      if (!items) return

      const typePriority = [
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/gif",
        "image/bmp",
        "image/tiff",
        "image/heic",
        "image/heif",
      ]
      let bestType: string | null = null
      let bestFile: File | null = null
      let bestIndex = typePriority.length

      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        const idx = typePriority.indexOf(item.type)
        if (idx >= 0 && idx < bestIndex) {
          bestIndex = idx
          bestType = item.type
          bestFile = item.getAsFile()
        }
      }

      if (!bestFile) return

      e.preventDefault()

      const ext = bestType!.split("/")[1] || "png"
      await addFiles([new File([bestFile], bestFile.name || `pasted-image.${ext}`, { type: bestFile.type })])
    }

  const [isUploading, setIsUploading] = useState(false)

  const handleSubmit = async () => {
    if (disabled || blockSend || isUploading) return

    const hasProcessing = attachments.some((a) => a.status === "pending" || a.status === "processing")
    if (hasProcessing) return

    const doneAttachments = attachments.filter((a) => a.status === "done" && a.text)

    let message = input.trim().slice(0, MAX_CHARS)

    const inputAttachments: InputAttachment[] = []

    if (doneAttachments.length > 0) {
      const imageAttachments = doneAttachments.filter((a) => isImageFile(a.file))

      if (imageAttachments.length > 0 && !onUploadImageRef.current) {
        setAttachments((prev) => prev.map((attachment) =>
          isImageFile(attachment.file)
            ? { ...attachment, uploadError: "Image upload is unavailable. Retry after reconnecting." }
            : attachment,
        ))
        return
      }

      if (imageAttachments.length > 0) {
        const pendingUploads = imageAttachments.filter((attachment) => !attachment.uploadedUrl)
        let results: { id: string; url: string | null; error?: string }[] = []
        setIsUploading(true)
        const uploadingIds = new Set(pendingUploads.map((a) => a.id))
        setAttachments((prev) =>
          prev.map((a) =>
            uploadingIds.has(a.id)
              ? { ...a, status: "processing" as const, uploadProgress: 0, uploadError: undefined }
              : a,
          ),
        )
        try {
          const uploads = pendingUploads.map(async (a) => {
            try {
              const url = await onUploadImageRef.current!(a.file, a.id, (pct) => {
                setAttachments((prev) =>
                  prev.map((x) => (x.id === a.id ? { ...x, uploadProgress: pct } : x)),
                )
              })
              if (!url || url.startsWith("blob:")) throw new Error("The upload did not return a durable image URL")
              return { id: a.id, url }
            } catch (error) {
              return {
                id: a.id,
                url: null,
                error: error instanceof Error ? error.message : "Upload failed",
              }
            }
          })
          results = await Promise.all(uploads)
        } finally {
          setIsUploading(false)
        }
        const resultMap = new Map(results.map((result) => [result.id, result]))
        const failedUploads = results.filter((result) => !result.url)
        setAttachments((prev) => prev.map((attachment) => {
          const result = resultMap.get(attachment.id)
          if (!result) return attachment
          return {
            ...attachment,
            status: "done" as const,
            uploadProgress: undefined,
            uploadedUrl: result.url ?? undefined,
            uploadError: result.url ? undefined : `${result.error || "Upload failed"}. Retry sending to upload again.`,
          }
        }))
        if (failedUploads.length > 0) return

        const urlMap = new Map<string, string>()
        for (const attachment of imageAttachments) {
          const url = resultMap.get(attachment.id)?.url ?? attachment.uploadedUrl
          if (url) urlMap.set(attachment.id, url)
        }

        const attachmentTexts = doneAttachments
          .map((a) => {
            if (isImageFile(a.file)) {
              const preview = urlMap.get(a.id)
              if (!preview) return ""
              inputAttachments.push({ id: a.id, filename: a.file.name, preview, text: a.text, contentType: a.file.type })
              return `--- From: ${a.file.name} ---\n${a.text}\n--- Image: ${preview} ---`
            }
            inputAttachments.push({ id: a.id, filename: a.file.name, preview: "", text: a.text, contentType: a.file.type })
            return `--- From: ${a.file.name} ---\n${a.text}`
          })
          .filter(Boolean)
          .join("\n\n")
        if (message) {
          message = `${message}\n\n${attachmentTexts}`
        } else {
          message = attachmentTexts
        }
      } else {
        const attachmentTexts = doneAttachments
          .map((a) => {
            inputAttachments.push({ id: a.id, filename: a.file.name, preview: "", text: a.text, contentType: a.file.type })
            return `--- From: ${a.file.name} ---\n${a.text}`
          })
          .join("\n\n")
        if (message) {
          message = `${message}\n\n${attachmentTexts}`
        } else {
          message = attachmentTexts
        }
      }
    }

    if (!message) return

    if (message.length > MAX_CHARS) {
      message = message.slice(0, MAX_CHARS)
    }

    if (isRecording) {
      toggleRecording()
    }

    onSend(message, inputAttachments.length > 0 ? inputAttachments : undefined)
    setInput("")
    attachmentsCountRef.current = 0
    setAttachments([])
    resetTranscript()
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto"
    }
  }

  const buildDictationPreview = () => {
    const dict =
      transcript +
      (interimTranscript ? (transcript ? " " : "") + interimTranscript : "")
    return joinWithSpace(dictBaseRef.current, dict)
  }

  const handleDictationToggle = () => {
    if (isRecording) {
      dictActiveRef.current = false
      toggleRecording()
      return
    }
    dictBaseRef.current = inputLiveRef.current
    dictPausedRef.current = false
    dictActiveRef.current = true
    resetTranscript()
    toggleRecording()
  }

  useEffect(() => {
    if (!isRecording || !dictActiveRef.current || dictPausedRef.current) return
    const preview = buildDictationPreview()
    if (preview === inputLiveRef.current) return
    setInput(preview.length > MAX_CHARS ? preview.slice(0, MAX_CHARS) : preview)
  }, [isRecording, transcript, interimTranscript])

  useEffect(() => {
    if (!isRecording) {
      dictBaseRef.current = ""
      dictPausedRef.current = false
      dictActiveRef.current = false
    }
  }, [isRecording])

  const charsRemaining = MAX_CHARS - input.length
  const isNearLimit = charsRemaining < 100

  function statusToAttachmentState(status: Attachment["status"]): "idle" | "uploading" | "processing" | "error" | "done" {
    switch (status) {
      case "pending": return "idle"
      case "processing": return "processing"
      case "done": return "done"
      case "error": return "error"
    }
  }

  function fileTypeIcon(fileName: string) {
    const lower = fileName.toLowerCase()
    if (lower.match(/\.(png|jpe?g|webp|gif|bmp|tiff?|heic|heif)$/)) return <ImageIcon className="size-4" />
    if (lower.endsWith(".pdf")) return <FileTextIcon className="size-4" />
    return <FileIcon className="size-4" />
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  function fileTypeLabel(name: string): string {
    const ext = name.split(".").pop()?.toUpperCase() ?? ""
    if (["PNG", "JPG", "JPEG", "WEBP", "GIF", "BMP", "TIFF", "TIF", "HEIC", "HEIF"].includes(ext)) return "Image"
    if (ext === "PDF") return "PDF"
    if (ext === "DOCX") return "DOCX"
    return ext
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        handleSubmit()
      }}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={cn(
        "p-3 shrink-0 transition-all rounded-2xl border border-border/80 bg-background shadow-xs mx-3 mb-3 dark:bg-background/90",
        isDragging && "ring-2 ring-primary/50 bg-primary/5",
      )}
      style={keyboardHeight > 0 ? { paddingBottom: `${keyboardHeight + 12}px` } : undefined}
    >
      {attachments.length > 0 && (
        <AttachmentGroup className="mb-2">
          {attachments.map((att) => (
            <Attachment key={att.id} state={statusToAttachmentState(att.status)} size="sm">
              <AttachmentMedia>
                {fileTypeIcon(att.file.name)}
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{att.file.name}</AttachmentTitle>
                <AttachmentDescription>
                  {att.uploadError
                    ? att.uploadError
                    : att.status === "error"
                    ? att.error
                    : att.uploadProgress != null
                      ? `Uploading ${att.uploadProgress}%`
                      : att.note
                        ? `${fileTypeLabel(att.file.name)} · ${formatFileSize(att.file.size)} · ${att.note}`
                        : `${fileTypeLabel(att.file.name)} · ${formatFileSize(att.file.size)}`}
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  aria-label={`Remove ${att.file.name}`}
                  disabled={isUploading}
                  onClick={() => removeAttachment(att.id)}
                >
                  <XIcon weight="regular" className="size-3" />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>
          ))}
        </AttachmentGroup>
      )}
      <div className="flex flex-col w-full">
        <div className="relative">
          {isRecording && (
            <span className="absolute left-3 top-3 size-1.5 rounded-full bg-red-500 animate-pulse z-10" />
          )}
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              const value = e.target.value
              if (value.length > MAX_CHARS) return
              setInput(value)
              if (
                isRecording &&
                !dictPausedRef.current &&
                value !== inputLiveRef.current &&
                value !== buildDictationPreview()
              ) {
                dictPausedRef.current = true
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                handleSubmit()
              }
            }}
            placeholder={isRecording ? "Listening..." : placeholder}
            disabled={disabled}
            rows={2}
            aria-required="true"
            className={cn(
              "min-h-[56px] max-h-[300px] resize-none border-none shadow-none bg-transparent dark:bg-transparent focus-visible:ring-0",
              isNearLimit && "ring-1 ring-amber-500/50",
              isRecording && "ring-1 ring-red-500/50",
            )}
          />
          {isNearLimit && (
            <span className="absolute right-3 bottom-1 text-[10px] text-amber-500 pointer-events-none leading-none">
              {charsRemaining}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between px-1 pt-1 z-10">
          <div className="flex items-center gap-0.5">
            {modelName && userPlan !== "anonymous" && (() => {
              // Premium users run Luna with an adjustable reasoning effort.
              // Everyone else gets a fixed model label with no picker.
              if (userPlan === "premium") {
                const premiumModel = MODEL_REGISTRY["gpt-5.6-luna"]
                const effortOptions = premiumModel.reasoningEffortOptions ?? []
                const effortLabel = reasoningEffort.charAt(0).toUpperCase() + reasoningEffort.slice(1)
                return (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={disabled || blockSend}
                      className="h-7 border-none bg-transparent px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shadow-none gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50 flex items-center rounded-full"
                    >
                      <span>{modelName} · {effortLabel}</span>
                      <CaretDownIcon className="size-3 text-muted-foreground shrink-0" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" sideOffset={4} align="start" className="w-44 max-w-xs">
                      <DropdownMenuRadioGroup value={reasoningEffort} onValueChange={(v) => {
                        if (!v) return
                        onReasoningEffortChange?.(v as ReasoningEffort)
                      }}>
                        {effortOptions.map((e) => (
                          <DropdownMenuRadioItem key={e} value={e}>
                            <div className="flex flex-col gap-0.5 py-0.5">
                              <span className="font-medium text-xs">{e.charAt(0).toUpperCase() + e.slice(1)}</span>
                              {e === "none" && (
                                <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">No reasoning — faster responses</span>
                              )}
                            </div>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )
              }

              return (
                <span className="h-7 flex items-center px-2 text-xs font-normal text-muted-foreground">
                  {modelName}
                </span>
              )
            })()}
            {(userPlan === "free" || userPlan === "premium") && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="Agent mode"
                  disabled={modeDisabled}
                  className={cn(
                    "h-7 border-none bg-transparent px-2.5 text-xs font-normal transition-colors shadow-none gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50 flex items-center rounded-full",
                    mode === "plan"
                      ? "text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted",
                  )}
                >
                  {mode === "plan" ? <ListChecksIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                  <span>{mode === "plan" ? "Plan" : "Build"}</span>
                  <CaretDownIcon className="size-3 text-muted-foreground shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" sideOffset={4} align="start" className="w-56 max-w-xs">
                  <DropdownMenuRadioGroup value={mode} onValueChange={(value) => {
                    if (value === "plan" || value === "build") onModeChange?.(value)
                  }}>
                    <DropdownMenuRadioItem value="build" disabled={modeDisabled}>
                      <div className="flex items-start gap-2 py-0.5">
                        <PlayIcon className="size-3.5 mt-0.5 text-muted-foreground" />
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-xs">Build</span>
                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">
                            Apply edits and compile the document
                          </span>
                        </div>
                      </div>
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="plan" disabled={modeDisabled}>
                      <div className="flex items-start gap-2 py-0.5">
                        <ListChecksIcon className="size-3.5 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-xs">Plan</span>
                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">
                            Think through the changes without editing
                          </span>
                        </div>
                      </div>
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled}
                    className="flex items-center justify-center size-7 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    <PaperclipIcon className="size-3.5" />
                  </button>
                }
              />
              <TooltipContent side="top">Attach image, PDF, or DOCX</TooltipContent>
            </Tooltip>
            <input
              ref={fileInputRef}
              type="file"
              accept={FILE_ACCEPT}
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
            {isSupported && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={handleDictationToggle}
                      disabled={disabled && !isRecording}
                      aria-label={
                        speechError
                          ? SPEECH_ERROR_HINTS[speechError] ?? "Voice dictation"
                          : isRecording
                            ? "Stop recording"
                            : "Voice dictation"
                      }
                      className={cn(
                        "flex items-center justify-center size-7 rounded-full transition-colors",
                        isRecording
                          ? "text-red-500 hover:text-red-600"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted",
                        speechError && "text-destructive",
                      )}
                    >
                      {isRecording ? (
                        <SquareIcon className="size-3.5 fill-current" />
                      ) : (
                        <MicrophoneIcon className="size-3.5" />
                      )}
                    </button>
                  }
                />
                <TooltipContent side="top">
                  {speechError
                    ? SPEECH_ERROR_HINTS[speechError] ?? `Dictation error: ${speechError}`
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
                className="flex items-center justify-center h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-foreground transition-colors rounded-full"
                title="Stop"
              >
                <SquareIcon className="size-3.5 fill-current" />
              </button>
            ) : (
              <Button
                type="submit"
                size="sm"
                disabled={
                  isUploading ||
                  blockSend ||
                  attachments.some((a) => a.status === "pending" || a.status === "processing") ||
                  (!input.trim() && !attachments.some((a) => a.status === "done" && a.text)) ||
                  disabled
                }
                className="h-7 w-7 p-0 shrink-0"
                aria-label="Send message"
              >
                {disabled || isUploading ? (
                  <SpinnerGapIcon className="size-3 animate-spin" />
                ) : (
                  <ArrowUpIcon className="size-3.5" />
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  )
}
