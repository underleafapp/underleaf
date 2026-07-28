import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"
import type { DraftComment } from "@/types/comment"

function headers(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

export async function listComments(draftId: string, blockId?: string, since?: number): Promise<DraftComment[]> {
  try {
    const params = new URLSearchParams()
    if (blockId) params.set("block_id", blockId)
    if (since) params.set("since", String(since))
    const qs = params.toString()
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/comments${qs ? `?${qs}` : ""}`), {
      headers: headers(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { comments: DraftComment[] }
    return data.comments ?? []
  } catch (err) {
    console.warn("[comments] listComments network error:", err)
    return []
  }
}

export async function createComment(draftId: string, params: { blockId?: string; parentId?: string; content: string }): Promise<DraftComment | null> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/comments`), {
      method: "POST",
      headers: headers(),
      credentials: "same-origin",
      body: JSON.stringify(params),
    })
    if (!res.ok) return null
    const data = await res.json() as { comment: DraftComment }
    return data.comment ?? null
  } catch (err) {
    console.warn("[comments] createComment network error:", err)
    return null
  }
}

export async function updateComment(draftId: string, commentId: string, content: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/comments/${commentId}`), {
      method: "PATCH",
      headers: headers(),
      credentials: "same-origin",
      body: JSON.stringify({ content }),
    })
    return res.ok
  } catch (err) {
    console.warn("[comments] updateComment network error:", err)
    return false
  }
}

export async function deleteComment(draftId: string, commentId: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/comments/${commentId}`), {
      method: "DELETE",
      headers: headers(),
      credentials: "same-origin",
    })
    return res.ok
  } catch (err) {
    console.warn("[comments] deleteComment network error:", err)
    return false
  }
}

export async function deleteCommentsForBlock(draftId: string, blockId: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/comments/by-block/${blockId}`), {
      method: "DELETE",
      headers: headers(),
      credentials: "same-origin",
    })
    return res.ok
  } catch (err) {
    console.warn("[comments] deleteCommentsForBlock network error:", err)
    return false
  }
}

export async function resolveComment(draftId: string, commentId: string, resolved: boolean): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/comments/${commentId}`), {
      method: "PATCH",
      headers: headers(),
      credentials: "same-origin",
      body: JSON.stringify({ resolve: resolved }),
    })
    return res.ok
  } catch (err) {
    console.warn("[comments] resolveComment network error:", err)
    return false
  }
}
