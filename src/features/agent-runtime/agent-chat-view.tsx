import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { ChatInput } from "@/components/chat-input"
import { ChatMessage } from "@/components/chat-message"
import { AgentQueueTray } from "@/components/agent-queue-tray"
import { SignInDialog } from "@/components/sign-in-dialog"
import { SpinnerGapIcon, CursorIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { MODEL_REGISTRY, type ReasoningEffort } from "@/types/models"
import { uploadWithRetry } from "@/lib/upload-service"
import { toast } from "sonner"
import type { AgentChatMessage } from "@/components/agent-controller"
import type { UseAgentQueueReturn } from "@/hooks/use-agent-queue"
import type { AgentSkillId } from "@/contracts/agent/skills"
import { scopeAgentMessage, type AgentRuntimeResult } from "./runtime-types"
import { AgentSkillPicker, withAgentSkillInvocation } from "./agent-skill-picker"
import { friendlyAgentError } from "@/lib/agent-errors"

export interface AgentChatViewProps {
  runtime: AgentRuntimeResult
  queue: UseAgentQueueReturn
  user: { plan: string } | null
  reasoningEffort: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger: boolean
  embedded: boolean
  initialPrompt?: { id: string; blockIds: string[] } | null
}

export function AgentChatView({ runtime, queue, user, reasoningEffort, onReasoningEffortChange, open, onOpenChange, hideTrigger, embedded, initialPrompt }: AgentChatViewProps) {
  const { state, sessionId, authOpen, setAuthOpen, selectedModelPreference, setSelectedModelPreference, compileRetryNeeded, conflictState, requireAuth, retryTurn } = runtime
  const [newResponse, setNewResponse] = useState(false)
  const [selectedSkillId, setSelectedSkillId] = useState<AgentSkillId | "">("")
  const selectedSkillIdRef = useRef<AgentSkillId | "">("")
  const skillSelectionRevisionRef = useRef(0)
  const handleSkillChange = useCallback((skillId: AgentSkillId | "") => {
    skillSelectionRevisionRef.current += 1
    selectedSkillIdRef.current = skillId
    setSelectedSkillId(skillId)
  }, [])
  const clearSkillSelectionIfUnchanged = useCallback((submittedRevision: number) => {
    if (skillSelectionRevisionRef.current !== submittedRevision) return
    skillSelectionRevisionRef.current += 1
    selectedSkillIdRef.current = ""
    setSelectedSkillId("")
  }, [])
  const scrollRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)
  const handleScroll = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    isNearBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    if (isNearBottomRef.current) setNewResponse(false)
  }, [])
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    if (isNearBottomRef.current) element.scrollTop = element.scrollHeight
    else if (state.phase === "running") setNewResponse(true)
  }, [state.messages, state.phase])

  const selectedModelId = selectedModelPreference === "gpt-5.4-mini" ? "gpt-5.4-mini" : "gpt-5.6-luna"
  const scopedBlockIds = initialPrompt?.blockIds ?? []
  const scopedPlaceholder = scopedBlockIds.length === 1
    ? "Tell the agent what to change in this block…"
    : "Tell the agent what to change in these blocks…"
  const hasMessages = state.messages.length > 0
  const isTurnActive = state.phase === "queued" || state.phase === "running" || state.phase === "committing" || state.phase === "waiting_user" || state.phase === "waiting_compile" || state.phase === "waiting_continue"
  const feedback = (
    <div className="mx-auto w-full max-w-3xl space-y-2 px-4" aria-live="polite">
      {isTurnActive && <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><SpinnerGapIcon className="size-3 animate-spin text-primary" />{state.currentActivity?.message || state.currentStatusMessage || "Working on the document…"}</div>}
      {state.phase === "waiting_continue" && state.activeContinuation && <div className="flex items-center gap-2 rounded-md border border-border/80 bg-muted/40 p-2"><span className="text-xs text-muted-foreground">The agent can continue refining this document.</span><Button variant="default" size="xs" onClick={runtime.continueTurn}>Continue</Button></div>}
      {conflictState && <div className="flex flex-col gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200"><div className="flex items-center gap-2 font-medium"><WarningCircleIcon className="size-4 text-amber-600 dark:text-amber-400" />The document changed while the AI was working.</div><div className="flex items-center gap-2 pt-1"><Button variant="default" size="xs" onClick={runtime.handleApplyConflict}>Apply AI result anyway</Button><Button variant="outline" size="xs" onClick={runtime.handleDiscardConflict}>Discard AI result</Button></div></div>}
      {(compileRetryNeeded || state.error) && state.activeTurnId && sessionId && <Button variant="outline" size="xs" onClick={retryTurn}>{compileRetryNeeded ? "Retry PDF verification" : "Reload turn"}</Button>}
      {state.error && <p role="alert" className="text-xs text-destructive">{friendlyAgentError(state.error.code, state.error.message)}</p>}
    </div>
  )

  const panel = (
    <div className={hasMessages ? "flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col justify-center"}>
      {hasMessages && <div ref={scrollRef} onScroll={handleScroll} className="relative min-h-0 flex-1 overflow-y-auto"><div className="mx-auto w-full max-w-3xl space-y-3 p-4">
        {state.messages.map((message: AgentChatMessage) => <ChatMessage key={message.id} role={message.role} content={message.text} attachments={message.attachments} onInsertAttachment={runtime.handleInsertAttachment} kind={message.kind === "text" || message.kind === "activity" ? "normal" : message.kind} question={message.question} questionId={message.questionId} options={message.options} onAnswer={runtime.answerQuestion} />)}
        {feedback}
      </div>{newResponse && <Button variant="outline" size="sm" className="sticky bottom-2 left-1/2 -translate-x-1/2" onClick={() => { isNearBottomRef.current = true; setNewResponse(false); if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight }}>New response</Button>}</div>}
      {!hasMessages && feedback}
      <div className="mx-auto w-full max-w-3xl">
        {scopedBlockIds.length > 0 && (
          <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground" role="status">
            <CursorIcon className="size-3.5 shrink-0 text-primary" />
            <span>
              The agent will edit {scopedBlockIds.length === 1 ? "the selected block" : `${scopedBlockIds.length} selected blocks`} only.
            </span>
          </div>
        )}
        <AgentSkillPicker value={selectedSkillId} onChange={handleSkillChange} />
        <AgentQueueTray submissions={queue.submissions} pendingSteers={queue.pendingSteers} activeTurnId={state.activeTurnId} isBusy={isTurnActive} isDrainingPaused={queue.isDrainingPaused} pauseReason={queue.pauseReason} lastRemovedItem={queue.lastRemovedItem} onEdit={async (id, updates) => queue.editSubmission(id, updates)} onRemove={async (id) => queue.removeSubmission(id)} onRestore={async (id) => queue.restoreSubmission(id)} onReorder={async (ids) => queue.reorderSubmissions(ids)} onSteerNow={async (submission) => { const result = await queue.steerActiveTurn(submission.message, submission.attachments); if (result.ok) { await queue.removeSubmission(submission.id); toast.success("Steering instruction sent") } else if (result.rejectionReason === "TURN_ALREADY_TERMINAL") toast.error("Turn already finished. Message remains in queue."); else toast.error(result.error || "Failed to send steering instruction") }} onRunNext={async (id) => queue.promoteNext(id)} onResumeDraining={() => { queue.resumeDraining(); void queue.promoteNext() }} />
        <ChatInput
          onSend={async (text, attachments) => {
            const submittedRevision = skillSelectionRevisionRef.current
            const submittedSkillId = selectedSkillIdRef.current
            const accepted = await runtime.startTurn(withAgentSkillInvocation(text, submittedSkillId), attachments)
            if (accepted) clearSkillSelectionIfUnchanged(submittedRevision)
            return accepted
          }}
          onQueue={async (text, attachments) => {
            const submittedRevision = skillSelectionRevisionRef.current
            const submittedSkillId = selectedSkillIdRef.current
            const canonical = (attachments ?? []).map((attachment) => ({ url: attachment.preview, contentType: attachment.contentType, filename: attachment.filename }))
            const message = scopeAgentMessage(withAgentSkillInvocation(text, submittedSkillId), scopedBlockIds)
            const accepted = (await queue.enqueue(message, canonical, selectedModelPreference, reasoningEffort)).ok
            if (accepted) clearSkillSelectionIfUnchanged(submittedRevision)
            return accepted
          }}
          onSteer={async (text, attachments) => {
            const submittedRevision = skillSelectionRevisionRef.current
            const submittedSkillId = selectedSkillIdRef.current
            const canonical = (attachments ?? []).map((attachment) => ({ url: attachment.preview, contentType: attachment.contentType, filename: attachment.filename }))
            const message = withAgentSkillInvocation(text, submittedSkillId)
            const scopedMessage = scopeAgentMessage(message, scopedBlockIds)
            const result = await queue.steerActiveTurn(scopedMessage, canonical)
            if (!result.ok && result.rejectionReason === "TURN_ALREADY_TERMINAL") {
              toast.info("Turn already finished. Queueing message instead.")
              const accepted = (await queue.enqueue(scopedMessage, canonical, selectedModelPreference, reasoningEffort)).ok
              if (accepted) clearSkillSelectionIfUnchanged(submittedRevision)
              return accepted
            }
            if (result.ok) {
              toast.success("Steering instruction sent")
              clearSkillSelectionIfUnchanged(submittedRevision)
            }
            return result.ok
          }}
          followUpMode={queue.lastFollowUpMode}
          onFollowUpModeChange={queue.setLastFollowUpMode}
          onAbort={isTurnActive ? runtime.cancelTurn : undefined}
          requiresAuth={!user}
          onAuthRequired={requireAuth}
          blockSend={isTurnActive && state.phase !== "waiting_user"}
          modelName={user?.plan === "premium" ? MODEL_REGISTRY[selectedModelId].name : "GPT-5.4 Mini"}
          modelPreference={selectedModelPreference}
          onModelPreferenceChange={setSelectedModelPreference}
          reasoningEffort={reasoningEffort}
          onReasoningEffortChange={onReasoningEffortChange}
          onUploadAttachment={(file, attachmentId, onProgress) => uploadWithRetry(attachmentId, file, { type: file.type === "application/pdf" ? "chat-attachment" : "chat-image", compress: true, onProgress }).then((result) => ({ url: result.url, contentType: result.contentType }))}
          focusRequestId={initialPrompt?.id}
          placeholder={scopedBlockIds.length > 0 ? scopedPlaceholder : "Ask for document edits…"}
          userPlan={user?.plan ?? "anonymous"}
        />
      </div>
      <SignInDialog open={authOpen} onOpenChange={setAuthOpen} title="Sign in to use the AI agent" description="Sign in to chat with the document agent and keep your work synced." />
    </div>
  )
  if (embedded) return panel
  return <>{!hideTrigger && <Button variant="outline" size="icon-sm" onClick={() => onOpenChange?.(!open)} aria-label="Open AI agent"><CursorIcon className="size-4" /></Button>}{open && panel}</>
}
