import { useReducer, useState, useRef, useEffect } from "react"
import { ArrowUpIcon, SpinnerGapIcon, MicrophoneIcon, PlusIcon, SquareIcon, XIcon, CaretDownIcon, LightningIcon, ClockCounterClockwiseIcon } from "@phosphor-icons/react"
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
import { cn } from "@/lib/utils"
import { isImageFile } from "@/lib/validation"
import { AttachmentList } from "@/features/agent-composer/attachment-controls"
import { useComposerSpeechRecognition } from "@/features/speech/use-speech-recognition"
import {
  useAttachmentQueue,
  toInputAttachments,
  type InputAttachment,
  type UploadAttachmentResult,
} from "@/features/agent-composer/attachment-queue"
import {
  composeDictationPreview,
  composerReducer,
  createComposerState,
  createSubmissionCommand,
  MAX_COMPOSER_CHARS,
} from "@/features/agent-composer/composer-reducer"

const MAX_CHARS = MAX_COMPOSER_CHARS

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

export type { InputAttachment, UploadAttachmentResult }

const FILE_ACCEPT = ".pdf,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,image/bmp,image/tiff"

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
  /** Changes when the composer should become the active input after opening. */
  focusRequestId?: string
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
  focusRequestId,
  onUploadAttachment,
  onUploadImage,
}: ChatInputProps) {
  const [composer, dispatchComposer] = useReducer(composerReducer, undefined, createComposerState)
  const input = composer.input
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const {
    isSupported,
    isRecording,
    transcript,
    interimTranscript,
    error: speechError,
    toggle: toggleRecording,
    resetTranscript,
  } = useComposerSpeechRecognition()

  const inputLiveRef = useRef(input)
  inputLiveRef.current = input

  const [isDragging, setIsDragging] = useState(false)
  const dragCounter = useRef(0)
  const submitInFlightRef = useRef(false)
  const {
    attachments,
    isAddingFiles,
    fileError,
    reportFileError,
    clearFileError,
    addFiles,
    removeAttachment,
    uploadAttachment,
    reset: resetAttachments,
  } = useAttachmentQueue({ disabled, userPlan, onAuthRequired, onUploadAttachment, onUploadImage })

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
        reportFileError(msg)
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

    if (isAddingFiles || attachments.some((a) => a.status === "uploading")) return

    const uploadedAttachments = attachments.filter((a) => a.status === "ready" && a.uploadedUrl)

    const inputAttachments = toInputAttachments(uploadedAttachments)
    const submission = createSubmissionCommand(input, inputAttachments)
    if (!submission) return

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
      const accepted = await submit(submission.message, submission.attachments)
      if (accepted === false) return
      dispatchComposer({ type: "reset" })
      resetAttachments()
      resetTranscript()
      if (textareaRef.current) textareaRef.current.style.height = "auto"
    } catch {
      // The owner decides how to render a request error. Keeping the draft is
      // the important part here so a transient network failure is retryable.
    } finally {
      submitInFlightRef.current = false
    }
  }

  const handleDictationToggle = () => {
    if (isRecording) {
      dispatchComposer({ type: "stop-dictation" })
      toggleRecording()
      return
    }
    dispatchComposer({ type: "begin-dictation", base: inputLiveRef.current })
    resetTranscript()
    toggleRecording()
  }

  useEffect(() => {
    if (!isRecording || !composer.dictationActive || composer.dictationPaused) return
    const preview = composeDictationPreview(composer, transcript, interimTranscript)
    if (preview === inputLiveRef.current) return
    dispatchComposer({ type: "set-input", value: preview })
  }, [composer, isRecording, transcript, interimTranscript])

  useEffect(() => {
    if (!isRecording && composer.dictationActive) dispatchComposer({ type: "stop-dictation" })
  }, [isRecording])

  useEffect(() => {
    if (!focusRequestId) return
    const frame = window.requestAnimationFrame(() => textareaRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [focusRequestId])

  const charsRemaining = MAX_CHARS - input.length
  const isNearLimit = charsRemaining < 100
  const selectedPremiumModelId = modelPreference === "gpt-5.4-mini" ? "gpt-5.4-mini" : "gpt-5.6-luna"
  const selectedPremiumModel = MODEL_REGISTRY[selectedPremiumModelId]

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
        "p-3 shrink-0 transition-all rounded-2xl bg-muted shadow-xs mx-3 mb-3 dark:bg-card",
        isDragging && "ring-2 ring-primary/50 bg-primary/5",
      )}
    >
      {fileError && (
        <div role="status" className="text-xs text-destructive px-1 pb-1.5 flex items-center justify-between">
          <span>{fileError}</span>
          <button type="button" onClick={clearFileError} className="text-muted-foreground hover:text-foreground">
            <XIcon className="size-3" />
          </button>
        </div>
      )}
      <AttachmentList attachments={attachments} onRetry={(attachment) => { void uploadAttachment(attachment) }} onRemove={removeAttachment} />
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
              if (
                isRecording &&
                !composer.dictationPaused &&
                value !== inputLiveRef.current &&
                value !== composeDictationPreview(composer, transcript, interimTranscript)
              ) {
                dispatchComposer({ type: "pause-dictation" })
              }
              dispatchComposer({ type: "set-input", value })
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
                    isAddingFiles ||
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
                  isAddingFiles ||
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
