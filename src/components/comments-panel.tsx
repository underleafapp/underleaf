import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { InputBorderless } from "@/components/ui/input-borderless"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ChatCircleIcon, CheckCircleIcon, TrashIcon, ArrowBendUpLeftIcon, PaperPlaneTiltIcon, XIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { listComments, createComment, resolveComment, deleteComment } from "@/lib/comments"
import { useAuth } from "@/lib/auth"
import type { DraftComment } from "@/types/comment"
import type { Block } from "@/types/block"

function formatTimestamp(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return "just now"
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay}d ago`
  return date.toLocaleDateString()
}

interface CommentThreadProps {
  comment: DraftComment
  replies: DraftComment[]
  draftId: string
  canResolve: boolean
  onUpdate: () => void
}

function CommentThread({ comment, replies, draftId, canResolve, onUpdate }: CommentThreadProps) {
  const { user } = useAuth()
  const currentUserId = user?.id
  const isAuthor = currentUserId === comment.author.id
  const [showReplyInput, setShowReplyInput] = useState(false)
  const [replyText, setReplyText] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const handleReply = async () => {
    if (!replyText.trim()) return
    setSubmitting(true)
    try {
      await createComment(draftId, { parentId: comment.id, content: replyText.trim() })
      setReplyText("")
      setShowReplyInput(false)
      onUpdate()
    } catch {
      toast.error("Failed to add reply")
    } finally {
      setSubmitting(false)
    }
  }

  const handleResolve = async () => {
    await resolveComment(draftId, comment.id, !comment.resolvedAt)
    onUpdate()
  }

  const handleDelete = async () => {
    await deleteComment(draftId, comment.id)
    onUpdate()
  }

  return (
    <div className={`space-y-2 ${comment.parentId ? "ml-8 pl-3 border-l-2 border-muted" : ""}`}>
      <div className={`rounded-lg p-3 ${comment.resolvedAt ? "opacity-50" : "bg-muted/30"} transition-opacity`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Avatar className="size-5 shrink-0">
              {comment.author.avatarUrl ? (
                <AvatarImage src={comment.author.avatarUrl} alt={comment.author.name ?? comment.author.email} />
              ) : (
                <AvatarFallback className="text-[8px]">{comment.author.email.charAt(0).toUpperCase()}</AvatarFallback>
              )}
            </Avatar>
            <span className="text-xs font-medium truncate">{comment.author.name ?? comment.author.email}</span>
            <span className="text-[10px] text-muted-foreground shrink-0">{formatTimestamp(comment.createdAt)}</span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {canResolve && (
              <Tooltip>
                <TooltipTrigger render={
                  <Button variant="ghost" size="icon-xs" onClick={handleResolve}>
                    {comment.resolvedAt ? <XIcon className="size-3" /> : <CheckCircleIcon className="size-3" />}
                  </Button>
                } />
                <TooltipContent side="bottom">
                  {comment.resolvedAt ? "Unresolve" : "Resolve"}
                </TooltipContent>
              </Tooltip>
            )}
            {isAuthor && (
              <Tooltip>
                <TooltipTrigger render={
                  <Button variant="ghost" size="icon-xs" onClick={handleDelete}>
                    <TrashIcon className="size-3" />
                  </Button>
                } />
                <TooltipContent side="bottom">Delete</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
        <p className={`text-sm mt-1.5 ${comment.resolvedAt ? "line-through" : ""}`}>{comment.content}</p>
        {!comment.parentId && !comment.resolvedAt && (
          <button type="button"
            className="text-xs text-muted-foreground hover:text-foreground mt-2 flex items-center gap-1"
            onClick={() => setShowReplyInput(!showReplyInput)}
          >
            <ArrowBendUpLeftIcon className="size-3" />
            Reply
          </button>
        )}
      </div>

      {showReplyInput && (
        <div className="ml-8 flex items-center gap-2">
          <InputBorderless
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Write a reply..."
            className="h-8 text-xs"
            onKeyDown={(e) => { if (e.key === "Enter") handleReply() }}
          />
          <Button variant="default" size="icon-xs" onClick={handleReply} disabled={!replyText.trim() || submitting}>
            <PaperPlaneTiltIcon className="size-3" />
          </Button>
        </div>
      )}

      {replies.map((reply) => (
        <CommentThread
          key={reply.id}
          comment={reply}
          replies={[]}
          draftId={draftId}
          canResolve={canResolve}
          onUpdate={onUpdate}
        />
      ))}
    </div>
  )
}

interface CommentsPanelProps {
  open: boolean
  draftId: string
  blocks: Block[]
  selectedBlockId: string | null
  permission: string
}

export function CommentsPanel({ open, draftId, blocks, selectedBlockId, permission }: CommentsPanelProps) {
  useAuth()
  const [comments, setComments] = useState<DraftComment[]>([])
  const [loading, setLoading] = useState(false)
  const [newComment, setNewComment] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [filterBlockId, setFilterBlockId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const canComment = permission === "owner" || permission === "edit" || permission === "comment"
  const canResolve = canComment

  const loadComments = async () => {
    if (!draftId) return
    setLoading(true)
    try {
      const result = await listComments(draftId, filterBlockId ?? undefined)
      setComments(result)
    } catch {
      toast.error("Failed to load comments")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) loadComments()
  }, [open, loadComments])

  useEffect(() => {
    if (selectedBlockId && open) {
      setFilterBlockId(selectedBlockId)
    }
  }, [selectedBlockId, open])

  const handleAddComment = async () => {
    if (!newComment.trim() || !canComment) return
    setSubmitting(true)
    try {
      await createComment(draftId, {
        blockId: filterBlockId ?? undefined,
        content: newComment.trim(),
      })
      setNewComment("")
      await loadComments()
      inputRef.current?.focus()
    } catch {
      toast.error("Failed to add comment")
    } finally {
      setSubmitting(false)
    }
  }

  const topLevel = comments.filter(c => !c.parentId)
  const getReplies = (parentId: string) => comments.filter(c => c.parentId === parentId)

  const selectedBlock = blocks.find(b => b.id === filterBlockId)

  if (!open) return null

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-border/40">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <ChatCircleIcon className="size-4" />
            Comments
            {comments.length > 0 && (
              <span className="text-xs text-muted-foreground font-normal">({comments.length})</span>
            )}
          </h3>
          {filterBlockId && (
            <Button variant="ghost" size="icon-xs" onClick={() => setFilterBlockId(null)}>
              <XIcon className="size-3" />
            </Button>
          )}
        </div>
        {filterBlockId && selectedBlock && (
          <p className="text-xs text-muted-foreground mt-1 truncate">
            On: {selectedBlock.name ?? selectedBlock.type}
          </p>
        )}
        {!filterBlockId && selectedBlockId && (
          <button type="button"
            className="text-xs text-muted-foreground hover:text-foreground mt-1"
            onClick={() => setFilterBlockId(selectedBlockId)}
          >
            Show comments on selected block
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {loading ? (
          <p className="text-xs text-muted-foreground text-center py-8">Loading comments...</p>
        ) : topLevel.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center gap-2 px-4">
            <ChatCircleIcon className="size-8 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No comments yet</p>
            <p className="text-xs text-muted-foreground max-w-48">
              {canComment
                ? "Click the comment icon on any block to add a comment"
                : "Comments are not available in view mode"}
            </p>
          </div>
        ) : (
          topLevel.map((comment) => (
            <CommentThread
              key={comment.id}
              comment={comment}
              replies={getReplies(comment.id)}
              draftId={draftId}
              canResolve={canResolve}
              onUpdate={loadComments}
            />
          ))
        )}
      </div>

      {canComment && (
        <div className="p-3 border-t border-border/40">
          <div className="flex items-center gap-2">
            <InputBorderless
              ref={inputRef}
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Add a comment..."
              className="h-9 text-sm"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  handleAddComment()
                }
              }}
            />
            <Button
              variant="default"
              size="icon-sm"
              onClick={handleAddComment}
              disabled={!newComment.trim() || submitting}
            >
              <PaperPlaneTiltIcon className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
