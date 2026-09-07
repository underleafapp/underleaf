import { useState, useRef, useEffect } from "react"
import prettyBytes from "pretty-bytes"
import { ArrowUpIcon, SpinnerGapIcon, MicrophoneIcon, PlusIcon, SquareIcon, XIcon, FileTextIcon, ImageIcon, CaretDownIcon, LightningIcon, ClockCounterClockwiseIcon } from "@phosphor-icons/react"
import type { ReasoningEffort } from "@/types/models"
import { MODEL_REGISTRY } from "@/types/models"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
import { isImageFile } from "@/lib/validation"
import { assertImageDecodable } from "@/lib/image-compression"
import { toast } from "sonner"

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

export interface UploadAttachmentResult {
  url: string
  contentType?: string
  size?: number
}

interface Attachment {
  id: string
  file: File
  status: "ready" | "uploading" | "error"
  uploadProgress?: number
  uploadedUrl?: string
  uploadedContentType?: string
  uploadedSize?: number
  uploadError?: string
}

const FILE_ACCEPT = ".pdf,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,image/bmp,image/tiff"

const MAX_ATTACHMENTS = 10
const MAX_FILE_SIZE = 8 * 1024 * 1024

export interface InputAttachment {
  id: string
  filename: string
  preview: string
  contentType: string
}

interface ChatInputProps {
  /** Return false (or reject) to keep the composer intact for retry. */
  onSend: (text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>
  /** When a turn is in flight, enqueue submission for subsequent turn. */
  onQueue?: (text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>
  /** When a turn is in flight, send a steering instruction to interrupt/guide the worker. */
  onSteer?: (text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>
  followUpMode?: "queue" | "steer"
  onFollowUpModeChange?: (mode: "queue" | "steer") => void
  onAbort?: () => void
  disabled?: boolean
  blockSend?: boolean
  placeholder?: string
  modelName?: string
  modelPreference?: string
  onModelPreferenceChange?: (model: string) => void
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  userPlan?: string
  onAuthRequired?: () => void
  /** Gate sends without making the host guess whether an anonymous id is real auth. */
  requiresAuth?: boolean
  onUploadAttachment?: (file: File, attachmentId: string, onProgress?: (pct: number) => void) => Promise<string | UploadAttachmentResult>
  /** @deprecated Use onUploadAttachment. */
  onUploadImage?: (file: File, attachmentId: string, onProgress?: (pct: number) => void) => Promise<string>
}

export function ChatInput({
  onSend,
  onQueue,
  onSteer,
  followUpMode = "queue",
  onFollowUpModeChange,
  onAbort,
  disabled,
  blockSend = false,
  placeholder = "Type a message...",
  modelName,
  modelPreference = "auto",
  onModelPreferenceChange,
  reasoningEffort = "medium",
  onReasoningEffortChange,
  userPlan,
  onAuthRequired,
  requiresAuth = false,
  onUploadAttachment,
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

  const [isDragging, setIsDragging] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const dragCounter = useRef(0)
  const submitInFlightRef = useRef(false)

  const removeAttachment = (id: string) => {
    attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1)
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }

  const uploadHandler = onUploadAttachment ?? onUploadImage
  const onUploadAttachmentRef = useRef(uploadHandler)
  useEffect(() => { onUploadAttachmentRef.current = uploadHandler }, [uploadHandler])

  const uploadAttachment = async (attachment: Attachment) => {
    if (!onUploadAttachmentRef.current) return
    setAttachments((prev) => prev.map((a) =>
      a.id === attachment.id ? { ...a, status: "uploading", uploadProgress: 0, uploadError: undefined } : a,
    ))
    try {
      const res = await onUploadAttachmentRef.current(attachment.file, attachment.id, (pct) => {
        setAttachments((prev) => prev.map((a) => a.id === attachment.id ? { ...a, uploadProgress: pct } : a))
      })
      const url = typeof res === "string" ? res : res.url
      const uploadedContentType = typeof res === "object" ? res.contentType : undefined
      const uploadedSize = typeof res === "object" ? res.size : undefined
      if (!url || url.startsWith("blob:")) throw new Error("The upload did not return a durable image URL")
      setAttachments((prev) => prev.map((a) => a.id === attachment.id
        ? { ...a, status: "ready", uploadProgress: undefined, uploadedUrl: url, uploadedContentType, uploadedSize }
        : a,
      ))
    } catch (error) {
      setAttachments((prev) => prev.map((a) => a.id === attachment.id
        ? { ...a, status: "error", uploadProgress: undefined, uploadError: `${error instanceof Error ? error.message : "Upload failed"}. Select it again to retry.` }
        : a,
      ))
    }
  }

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
        const msg = `File(s) too large (max 8MB): ${names}`
        setFileError(msg)
        toast.error(msg)
      }

      const validFiles = files.filter((f) => f.size <= MAX_FILE_SIZE)
      if (validFiles.length === 0) return

      const availableSlots = MAX_ATTACHMENTS - attachmentsCountRef.current
      if (availableSlots <= 0) {
        const msg = `Too many files: max ${MAX_ATTACHMENTS}, have ${attachmentsCountRef.current}`
        setFileError(msg)
        toast.error(msg)
        return
      }

      const filesToProcess = validFiles.slice(0, availableSlots)
      if (validFiles.length > availableSlots) {
        const msg = `Only ${availableSlots} file(s) could be added (max ${MAX_ATTACHMENTS})`
        setFileError(msg)
        toast.error(msg)
      }

      // Reserve slots synchronously before async decoding to prevent race conditions
      attachmentsCountRef.current += filesToProcess.length

      // Native HEIC support only: files the browser can't decode (e.g. HEIC
      // in non-Safari browsers) are rejected here with a clear message.
      const decodableFiles: File[] = []
      for (const file of filesToProcess) {
        try {
          if (isImageFile(file)) await assertImageDecodable(file)
          decodableFiles.push(file)
        } catch (err) {
          attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1)
          const msg = err instanceof Error && err.message
            ? err.message
            : "This file couldn't be opened in your browser."
          setFileError(msg)
          toast.error(msg)
        }
      }
      if (decodableFiles.length === 0) return

      const newAttachments: Attachment[] = decodableFiles.map((file) => ({
        // The attachment id is also the client upload key. Keep it as a bare
        // UUID because the upload endpoint uses it for idempotent retries.
        id: crypto.randomUUID(),
        file,
        status: "ready" as const,
      }))

      setAttachments((prev) => [...prev, ...newAttachments])

      for (const att of newAttachments) {
        void uploadAttachment(att)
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
        return (
          isImageFile(f) || f.name.toLowerCase().endsWith(".pdf")
        )
      })

      if (accepted.length === 0) {
        const msg = "Unsupported file type. The AI agent accepts images and PDFs."
        setFileError(msg)
        toast.error(msg)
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
          if (isImageFile(f) || f.name.toLowerCase().endsWith(".pdf")) {
            pastedFiles.push(f)
          }
        }
      }

      if (pastedFiles.length > 0) {
        e.preventDefault()
        await addFiles(pastedFiles)
        return
      }

      // If plain text is available and no files were pasted, let default textarea paste handle it
      const hasPlainText = Boolean(clipboardData.getData("text/plain")?.trim())
      if (hasPlainText) return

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

  const handleSubmit = async (modeOverride?: "send" | "queue" | "steer") => {
    if (disabled || submitInFlightRef.current) return

    if (requiresAuth || userPlan === "anonymous") {
      onAuthRequired?.()
      return
    }

    if (attachments.some((a) => a.status === "uploading")) return

    const uploadedAttachments = attachments.filter((a) => a.status === "ready" && a.uploadedUrl)

    let message = input.trim().slice(0, MAX_CHARS)
    const inputAttachments: InputAttachment[] = uploadedAttachments.map((attachment) => {
      const rawType = attachment.uploadedContentType || attachment.file.type
      const contentType = (rawType === "image/heic" || rawType === "image/heif") ? "image/jpeg" : rawType
      return {
        id: attachment.id,
        filename: attachment.file.name,
        preview: attachment.uploadedUrl!,
        contentType,
      }
    })

    if (!message && inputAttachments.length === 0) return

    if (!message) message = inputAttachments.every((attachment) => attachment.contentType.startsWith("image/"))
      ? "Please review the attached image."
      : "Please review the attached file."

    if (message.length > MAX_CHARS) {
      message = message.slice(0, MAX_CHARS)
    }

    if (isRecording) {
      toggleRecording()
    }

    let submit: ((text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>) | undefined
    if (blockSend) {
      const targetMode = modeOverride ?? followUpMode
      if (targetMode === "steer" && onSteer) {
        submit = onSteer
      } else if (targetMode === "queue" && onQueue) {
        submit = onQueue
      } else {
        submit = onQueue || onSteer || onSend
      }
    } else {
      submit = onSend
    }

    if (!submit) return
    submitInFlightRef.current = true
    try {
      const accepted = await submit(message, inputAttachments.length > 0 ? inputAttachments : undefined)
      if (accepted === false) return
      setInput("")
      attachmentsCountRef.current = 0
      setAttachments([])
      dictBaseRef.current = ""
      dictActiveRef.current = false
      dictPausedRef.current = false
      resetTranscript()
      if (textareaRef.current) textareaRef.current.style.height = "auto"
    } catch {
      // The owner decides how to render a request error. Keeping the draft is
      // the important part here so a transient network failure is retryable.
    } finally {
      submitInFlightRef.current = false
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
  const selectedPremiumModelId = modelPreference === "gpt-5.4-mini" ? "gpt-5.4-mini" : "gpt-5.6-luna"
  const selectedPremiumModel = MODEL_REGISTRY[selectedPremiumModelId]

  function statusToAttachmentState(status: Attachment["status"]): "idle" | "uploading" | "processing" | "error" | "done" {
    switch (status) {
      case "ready": return "done"
      case "uploading": return "uploading"
      case "error": return "error"
    }
  }

  function fileTypeIcon(file: File) {
    return file.type === "application/pdf" ? <FileTextIcon className="size-4" /> : <ImageIcon className="size-4" />
  }

  function fileTypeLabel(file: File): string { return file.type === "application/pdf" ? "PDF" : "Image" }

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
    >
      {fileError && (
        <div role="status" className="text-xs text-destructive px-1 pb-1.5 flex items-center justify-between">
          <span>{fileError}</span>
          <button type="button" onClick={() => setFileError(null)} className="text-muted-foreground hover:text-foreground">
            <XIcon className="size-3" />
          </button>
        </div>
      )}
      {attachments.length > 0 && (
        <AttachmentGroup className="mb-2">
          {attachments.map((att) => (
            <Attachment key={att.id} state={statusToAttachmentState(att.status)} size="sm">
              <AttachmentMedia>
                {fileTypeIcon(att.file)}
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{att.file.name}</AttachmentTitle>
                <AttachmentDescription>
                  {att.uploadError
                    ? att.uploadError
                    : att.status === "error"
                    ? att.uploadError
                    : att.uploadProgress != null
                      ? `Uploading ${att.uploadProgress}%`
                      : `Ready · ${fileTypeLabel(att.file)} · ${prettyBytes(att.file.size, { binary: true, maximumFractionDigits: 1 })}`}
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                {att.status === "error" && (
                  <AttachmentAction
                    aria-label={`Retry ${att.file.name}`}
                    onClick={() => { void uploadAttachment(att) }}
                  >
                    Retry
                  </AttachmentAction>
                )}
                <AttachmentAction
                  aria-label={`Remove ${att.file.name}`}
                  disabled={att.status === "uploading"}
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
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                e.preventDefault()
                if (blockSend && (e.metaKey || e.ctrlKey)) {
                  const altMode = followUpMode === "steer" ? "queue" : "steer"
                  void handleSubmit(altMode)
                } else {
                  void handleSubmit()
                }
              }
            }}
            placeholder={isRecording ? "Listening..." : placeholder}
            disabled={disabled}
            rows={2}
            aria-required="true"
            className={cn(
              "min-h-[56px] max-h-[300px] resize-none border-none shadow-none bg-transparent dark:bg-transparent hover:bg-transparent dark:hover:bg-transparent focus:bg-transparent dark:focus:bg-transparent focus-visible:ring-0",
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
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled}
                    aria-label="Add attachment"
                    className="flex items-center justify-center size-7 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.97]"
                  >
                    <PlusIcon weight="regular" className="size-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Attach image or PDF</TooltipContent>
            </Tooltip>
            {modelName && userPlan !== "anonymous" && (() => {
              // Premium users can choose between Luna and Mini. Luna also
              // exposes its adjustable reasoning effort.
              if (userPlan === "premium") {
                const effortOptions = selectedPremiumModel.reasoningEffortOptions ?? []
                const effortLabel = reasoningEffort.charAt(0).toUpperCase() + reasoningEffort.slice(1)
                return (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={disabled || blockSend}
                      className="h-7 border-none bg-transparent px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shadow-none gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50 flex items-center rounded-full"
                    >
                      <span>{modelName}{effortOptions.length > 0 ? ` · ${effortLabel}` : ""}</span>
                      <CaretDownIcon className="size-3 text-muted-foreground shrink-0" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" sideOffset={4} align="start" className="w-56 max-w-xs">
                      <div className="px-1.5 py-1 text-xs font-medium text-muted-foreground">Model</div>
                      <DropdownMenuRadioGroup value={selectedPremiumModelId} onValueChange={(v) => {
                        if (v) onModelPreferenceChange?.(v)
                      }}>
                        <DropdownMenuRadioItem value="gpt-5.6-luna">
                          <div className="flex flex-col gap-0.5 py-0.5">
                            <span className="font-medium text-xs">GPT-5.6 Luna</span>
                            <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">Precise document edits with reasoning</span>
                          </div>
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="gpt-5.4-mini">
                          <div className="flex flex-col gap-0.5 py-0.5">
                            <span className="font-medium text-xs">GPT-5.4 Mini</span>
                            <span className="text-[11px] text-muted-foreground font-normal leading-snug whitespace-normal">Fast, capable document edits</span>
                          </div>
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      {effortOptions.length > 0 && <>
                        <DropdownMenuSeparator />
                        <div className="px-1.5 py-1 text-xs font-medium text-muted-foreground">Reasoning effort</div>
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
                      </>}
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
          </div>
          <div className="flex items-center gap-0.5">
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
                        "flex items-center justify-center size-7 rounded-full transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.97]",
                        isRecording
                          ? "text-red-500 hover:text-red-600"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted",
                        speechError && "text-destructive",
                      )}
                    >
                      {isRecording ? (
                        <SquareIcon className="size-3.5 fill-current" />
                      ) : (
                        <MicrophoneIcon weight="regular" className="size-4" />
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
            {onAbort && (
              <button
                type="button"
                onClick={onAbort}
                className="flex items-center justify-center h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-foreground transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.97] rounded-full"
                title="Stop"
                aria-label="Stop agent"
              >
                <SquareIcon className="size-3.5 fill-current" />
              </button>
            )}
            {blockSend && (onQueue || onSteer) ? (
              <div className="flex items-center rounded-md bg-accent text-accent-foreground">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    attachments.some((a) => a.status === "uploading") ||
                    (!input.trim() && !attachments.some((a) => a.status === "ready" && a.uploadedUrl)) ||
                    disabled
                  }
                  className="h-7 px-2 py-0 gap-1.5 rounded-r-none bg-accent text-accent-foreground hover:bg-accent/80 text-xs font-medium"
                  aria-label={followUpMode === "steer" ? "Steer active turn" : "Queue message"}
                  title={
                    followUpMode === "steer"
                      ? "Steer active turn (Enter) · Cmd/Ctrl+Enter to Queue"
                      : "Queue message (Enter) · Cmd/Ctrl+Enter to Steer"
                  }
                >
                  {disabled ? (
                    <SpinnerGapIcon className="size-3 animate-spin" />
                  ) : followUpMode === "steer" ? (
                    <>
                      <LightningIcon className="size-3.5 text-amber-500 fill-amber-500" />
                      <span>Steer</span>
                    </>
                  ) : (
                    <>
                      <ClockCounterClockwiseIcon className="size-3.5" />
                      <span>Queue</span>
                    </>
                  )}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    type="button"
                    disabled={disabled}
                    className="h-7 px-1 rounded-r-md border-l border-accent-foreground/20 hover:bg-accent/80 flex items-center justify-center text-accent-foreground cursor-pointer"
                    title="Change follow-up mode"
                  >
                    <CaretDownIcon className="size-3" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="text-xs w-44">
                    <DropdownMenuRadioGroup
                      value={followUpMode}
                      onValueChange={(val) => onFollowUpModeChange?.(val as "queue" | "steer")}
                    >
                      <DropdownMenuRadioItem value="queue" className="flex items-center gap-2 cursor-pointer">
                        <ClockCounterClockwiseIcon className="size-3.5" />
                        <div className="flex flex-col">
                          <span>Queue for next turn</span>
                          <span className="text-[10px] text-muted-foreground">Runs after completion</span>
                        </div>
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="steer" className="flex items-center gap-2 cursor-pointer">
                        <LightningIcon className="size-3.5 text-amber-500" />
                        <div className="flex flex-col">
                          <span>Steer current turn</span>
                          <span className="text-[10px] text-muted-foreground">Guides running turn</span>
                        </div>
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : (
              <Button
                type="submit"
                size="sm"
                disabled={
                  (blockSend && !onQueue) ||
                  attachments.some((a) => a.status === "uploading") ||
                  (!input.trim() && !attachments.some((a) => a.status === "ready" && a.uploadedUrl)) ||
                  disabled
                }
                className="h-7 w-7 p-0 shrink-0 bg-accent text-accent-foreground hover:bg-accent/80"
                aria-label="Send message"
                title="Send message (Enter)"
              >
                {disabled ? (
                  <SpinnerGapIcon className="size-3 animate-spin" />
                ) : (
                  <ArrowUpIcon weight="regular" className="size-4" />
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  )
}
