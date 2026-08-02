import { useState, useRef, useEffect } from "react"
import { useMediaQuery } from "@/lib/use-media-query"
import { ArrowUpIcon, SpinnerGapIcon, MicrophoneIcon, PaperclipIcon, SquareIcon, XIcon, FileTextIcon, ImageIcon, FileIcon, CaretDownIcon } from "@phosphor-icons/react"
import type { ModelPreference, ModelId, ReasoningEffort } from "@/types/models"
import { MODEL_REGISTRY, getAvailableModels } from "@/types/models"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuSeparator,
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
import { extractFileText, serverOcrImage } from "@/lib/ocr"
import { isImageFile } from "@/lib/validation"
import { ensureDecodableImage } from "@/lib/image-compression"

const MAX_CHARS = 100000

interface Attachment {
  id: string
  file: File
  status: "pending" | "processing" | "done" | "error"
  text: string
  error?: string
  note?: string
}

const FILE_ACCEPT = ".pdf,.docx,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,image/bmp,image/tiff"

const MAX_ATTACHMENTS = 10
const MAX_FILE_SIZE = 20 * 1024 * 1024

export interface InputAttachment {
  id: string
  filename: string
  preview: string
  text: string
}

interface ChatInputProps {
  onSend: (text: string, attachments?: InputAttachment[]) => void
  onAbort?: () => void
  disabled?: boolean
  blockSend?: boolean
  placeholder?: string
  modelName?: string
  modelPreference?: ModelPreference
  onModelChange?: (preference: ModelPreference) => void
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  userPlan?: string
  onAuthRequired?: () => void
  onUploadImage?: (file: File, attachmentId: string) => Promise<string>
}

export function ChatInput({
  onSend,
  onAbort,
  disabled,
  blockSend = false,
  placeholder = "Type a message...",
  modelName,
  modelPreference = "auto",
  onModelChange,
  reasoningEffort = "medium",
  onReasoningEffortChange,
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
        const serverText = await serverOcrImage(attachment.file)
        if (serverText !== null) {
          text = serverText
        } else {
          text = await extractFileText(attachment.file)
          note = "Used local OCR (server unavailable)"
        }
      } else {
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

      const convertedFiles: File[] = []
      for (const file of files) {
        try {
          convertedFiles.push(await ensureDecodableImage(file))
        } catch (err) {
          const msg = err instanceof Error && err.message
            ? err.message
            : "This file couldn't be opened in your browser."
          setInput((prev) => prev + `\n\n[${msg}]`)
        }
      }

      if (attachmentsCountRef.current + convertedFiles.length > MAX_ATTACHMENTS) {
        setInput(
          (prev) =>
            prev + `\n\n[Too many files: max ${MAX_ATTACHMENTS}, have ${attachmentsCountRef.current}]`,
        )
        return
      }

      const oversizedConverted = convertedFiles.filter((f) => f.size > MAX_FILE_SIZE)
      if (oversizedConverted.length > 0) {
        const names = oversizedConverted.map((f) => f.name).join(", ")
        setInput((prev) => prev + `\n\n[File(s) too large (max 20MB): ${names}]`)
        return
      }

      const newAttachments: Attachment[] = convertedFiles.map((file) => ({
        id: crypto.randomUUID(),
        file,
        status: "pending" as const,
        text: "",
      }))

      attachmentsCountRef.current += convertedFiles.length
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

      if (imageAttachments.length > 0 && onUploadImageRef.current) {
        let results: { id: string; url: string | null }[] = []
        setIsUploading(true)
        try {
          const uploads = imageAttachments.map(async (a) => {
            try {
              const url = await onUploadImageRef.current!(a.file, a.id)
              return { id: a.id, url }
            } catch {
              return { id: a.id, url: null }
            }
          })
          results = await Promise.all(uploads)
        } finally {
          setIsUploading(false)
        }
        const urlMap = new Map(results.map((r) => [r.id, r.url]))

        const attachmentTexts = doneAttachments
          .map((a) => {
            if (isImageFile(a.file)) {
              const preview = urlMap.get(a.id) ?? URL.createObjectURL(a.file)
              inputAttachments.push({ id: a.id, filename: a.file.name, preview, text: a.text })
              return `--- From: ${a.file.name} ---\n${a.text}\n--- Image: ${preview} ---`
            }
            inputAttachments.push({ id: a.id, filename: a.file.name, preview: "", text: a.text })
            return `--- From: ${a.file.name} ---\n${a.text}`
          })
          .join("\n\n")
        if (message) {
          message = `${message}\n\n${attachmentTexts}`
        } else {
          message = attachmentTexts
        }
      } else {
        const attachmentTexts = doneAttachments
          .map((a) => {
            if (isImageFile(a.file)) {
              const preview = URL.createObjectURL(a.file)
              inputAttachments.push({ id: a.id, filename: a.file.name, preview, text: a.text })
            } else {
              inputAttachments.push({ id: a.id, filename: a.file.name, preview: "", text: a.text })
            }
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

  useEffect(() => {
    if (isRecording) {
      const fullTranscript =
        transcript +
        (interimTranscript ? (transcript ? " " : "") + interimTranscript : "")
      if (fullTranscript) {
        setInput(fullTranscript.length <= MAX_CHARS ? fullTranscript : fullTranscript.slice(0, MAX_CHARS))
      }
    }
  }, [isRecording, transcript, interimTranscript])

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
        "p-3 shrink-0 transition-all bg-muted dark:bg-card rounded-xl mx-3 mb-3",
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
                  {att.status === "error"
                    ? att.error
                    : att.note
                      ? `${fileTypeLabel(att.file.name)} · ${formatFileSize(att.file.size)} · ${att.note}`
                      : `${fileTypeLabel(att.file.name)} · ${formatFileSize(att.file.size)}`}
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  aria-label={`Remove ${att.file.name}`}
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
              if (e.target.value.length <= MAX_CHARS) setInput(e.target.value)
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
          <div className="flex items-center">
            {modelName && (() => {
              // Premium users run a fixed advanced model with an adjustable
              // reasoning effort instead of a model picker.
              if (userPlan === "premium") {
                const premiumModel = MODEL_REGISTRY["deepseek-v4-flash"]
                const effortOptions = premiumModel.reasoningEffortOptions ?? []
                const effortLabel = reasoningEffort.charAt(0).toUpperCase() + reasoningEffort.slice(1)
                return (
                  <DropdownMenu>
                    <DropdownMenuTrigger className="h-7 border-none bg-transparent px-2 text-xs font-normal text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shadow-none gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50 flex items-center rounded-md">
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

              const encodeValue = (m: string, e: string) => m === "auto" ? "auto" : `${m}|${e}`
              const decodeValue = (v: string) => {
                const parts = v.split("|")
                return { model: parts[0] as ModelPreference, effort: parts[1] as ReasoningEffort | undefined }
              }
              const compositeValue = encodeValue(
                modelPreference ?? "auto",
                reasoningEffort,
              )
              const selectedInfo = modelPreference !== "auto" ? MODEL_REGISTRY[modelPreference as ModelId] : null
              const label = modelPreference === "auto"
                ? "Auto"
                : selectedInfo?.supportsReasoning
                  ? `${selectedInfo.name} · ${reasoningEffort.charAt(0).toUpperCase() + reasoningEffort.slice(1)}`
                  : selectedInfo?.name ?? modelPreference

              return (
                <DropdownMenu>
                  <DropdownMenuTrigger className="h-7 border-none bg-transparent px-2 text-xs font-normal text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shadow-none gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50 flex items-center rounded-md">
                    <span>{label}</span>
                    <CaretDownIcon className="size-3 text-muted-foreground shrink-0" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="top" sideOffset={4} align="start" className="w-60 max-w-xs">
                    <DropdownMenuRadioGroup value={compositeValue} onValueChange={(v) => {
                      if (!v) return
                      const { model, effort } = decodeValue(v)
                      onModelChange?.(model)
                      if (effort) onReasoningEffortChange?.(effort)
                    }}>
                      <DropdownMenuRadioItem value="auto">
                        <div className="flex flex-col gap-0.5 py-0.5">
                          <span className="font-medium text-xs">Auto</span>
                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">Automatically selects the optimal model for your plan</span>
                        </div>
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                    {(() => {
                       const available = getAvailableModels(userPlan ?? "anonymous")
                      const openAiModels = available.filter((m) => m.provider === "openai")
                      const googleModels = available.filter((m) => m.provider === "google")

                      return (
                        <>
                          {openAiModels.length > 0 && (
                            <>
                              <DropdownMenuSeparator />
                              {openAiModels.map((m) => {
                                return m.supportsReasoning ? (
                                  <DropdownMenuSub key={m.id}>
                                    <DropdownMenuSubTrigger>
                                      <div className="flex flex-col gap-0.5 py-0.5">
                                        <span className="font-medium text-xs">{m.name}</span>
                                        {m.description && (
                                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">{m.description}</span>
                                        )}
                                      </div>
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                      <DropdownMenuRadioGroup value={compositeValue} onValueChange={(v) => {
                                        if (!v) return
                                        const { model, effort } = decodeValue(v)
                                        onModelChange?.(model)
                                        if (effort) onReasoningEffortChange?.(effort)
                                      }}>
                                        {(m.reasoningEffortOptions ?? []).map((e) => (
                                          <DropdownMenuRadioItem key={e} value={`${m.id}|${e}`}>
                                            {e.charAt(0).toUpperCase() + e.slice(1)}
                                          </DropdownMenuRadioItem>
                                        ))}
                                      </DropdownMenuRadioGroup>
                                    </DropdownMenuSubContent>
                                  </DropdownMenuSub>
                                ) : (
                                  <DropdownMenuRadioGroup key={m.id} value={compositeValue} onValueChange={(v) => {
                                    if (!v) return
                                    const { model, effort } = decodeValue(v)
                                    onModelChange?.(model)
                                    if (effort) onReasoningEffortChange?.(effort)
                                  }}>
                                    <DropdownMenuRadioItem key={m.id} value={m.id}>
                                      <div className="flex flex-col gap-0.5 py-0.5">
                                        <span className="font-medium text-xs">{m.name}</span>
                                        {m.description && (
                                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">{m.description}</span>
                                        )}
                                      </div>
                                    </DropdownMenuRadioItem>
                                  </DropdownMenuRadioGroup>
                                )
                              })}
                            </>
                          )}
                          {googleModels.length > 0 && (
                            <>
                              <DropdownMenuSeparator />
                              {googleModels.map((m) => {
                                return m.supportsReasoning ? (
                                  <DropdownMenuSub key={m.id}>
                                    <DropdownMenuSubTrigger>
                                      <div className="flex flex-col gap-0.5 py-0.5">
                                        <span className="font-medium text-xs">{m.name}</span>
                                        {m.description && (
                                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">{m.description}</span>
                                        )}
                                      </div>
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                      <DropdownMenuRadioGroup value={compositeValue} onValueChange={(v) => {
                                        if (!v) return
                                        const { model, effort } = decodeValue(v)
                                        onModelChange?.(model)
                                        if (effort) onReasoningEffortChange?.(effort)
                                      }}>
                                        {(m.reasoningEffortOptions ?? []).map((e) => (
                                          <DropdownMenuRadioItem key={e} value={`${m.id}|${e}`}>
                                            {e.charAt(0).toUpperCase() + e.slice(1)}
                                          </DropdownMenuRadioItem>
                                        ))}
                                      </DropdownMenuRadioGroup>
                                    </DropdownMenuSubContent>
                                  </DropdownMenuSub>
                                ) : (
                                  <DropdownMenuRadioGroup key={m.id} value={compositeValue} onValueChange={(v) => {
                                    if (!v) return
                                    const { model, effort } = decodeValue(v)
                                    onModelChange?.(model)
                                    if (effort) onReasoningEffortChange?.(effort)
                                  }}>
                                    <DropdownMenuRadioItem key={m.id} value={m.id}>
                                      <div className="flex flex-col gap-0.5 py-0.5">
                                        <span className="font-medium text-xs">{m.name}</span>
                                        {m.description && (
                                          <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">{m.description}</span>
                                        )}
                                      </div>
                                    </DropdownMenuRadioItem>
                                  </DropdownMenuRadioGroup>
                                )
                              })}
                            </>
                          )}
                        </>
                      )
                    })()}

                  </DropdownMenuContent>
                </DropdownMenu>
              )
            })()}
          </div>
          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled}
                    className="flex items-center justify-center size-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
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
                      onClick={toggleRecording}
                      disabled={disabled && !isRecording}
                      className={cn(
                        "flex items-center justify-center size-7 rounded-md transition-colors",
                        isRecording
                          ? "text-red-500 hover:text-red-600"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted",
                        speechError === "not-allowed" && "text-destructive",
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
                {disabled ? (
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
