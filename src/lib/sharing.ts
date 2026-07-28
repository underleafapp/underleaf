import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"
import type { DraftShare } from "@/types/share"

function headers(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

export async function listShares(draftId: string): Promise<DraftShare[]> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/shares`), {
      headers: headers(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { shares: DraftShare[] }
    return data.shares ?? []
  } catch (err) {
    console.warn("[sharing] listShares network error:", err)
    return []
  }
}

export async function addShare(draftId: string, email: string, permission: string): Promise<{ success: boolean; shareId?: string; error?: string }> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/shares`), {
      method: "POST",
      headers: headers(),
      credentials: "same-origin",
      body: JSON.stringify({ email, permission }),
    })
    const data = await res.json() as { success?: boolean; shareId?: string; error?: string }
    if (!res.ok) return { success: false, error: data.error ?? "Failed to add share" }
    return { success: data.success ?? true, shareId: data.shareId }
  } catch (err) {
    console.warn("[sharing] addShare network error:", err)
    return { success: false, error: "Network error adding share" }
  }
}

export async function updateShare(draftId: string, shareId: string, permission: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/shares/${shareId}`), {
      method: "PATCH",
      headers: headers(),
      credentials: "same-origin",
      body: JSON.stringify({ permission }),
    })
    return res.ok
  } catch (err) {
    console.warn("[sharing] updateShare network error:", err)
    return false
  }
}

export async function removeShare(draftId: string, shareId: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/shares/${shareId}`), {
      method: "DELETE",
      headers: headers(),
      credentials: "same-origin",
    })
    return res.ok
  } catch (err) {
    console.warn("[sharing] removeShare network error:", err)
    return false
  }
}

export async function createLinkShare(draftId: string, permission: string): Promise<{ success: boolean; token?: string; error?: string }> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/links`), {
      method: "POST",
      headers: headers(),
      credentials: "same-origin",
      body: JSON.stringify({ permission }),
    })
    const data = await res.json() as { success?: boolean; token?: string; error?: string }
    if (!res.ok) return { success: false, error: data.error ?? "Failed to create link" }
    return { success: data.success ?? true, token: data.token }
  } catch (err) {
    console.warn("[sharing] createLinkShare network error:", err)
    return { success: false, error: "Network error creating link" }
  }
}

export async function removeLinkShare(draftId: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/links`), {
      method: "DELETE",
      headers: headers(),
      credentials: "same-origin",
    })
    return res.ok
  } catch (err) {
    console.warn("[sharing] removeLinkShare network error:", err)
    return false
  }
}

export async function resolveShareToken(token: string): Promise<{ draftId: string; permission: string; owner: { id: string; name: string | null; email: string; avatarUrl: string | null } } | null> {
  try {
    const res = await fetch(getApiUrl(`/api/shared/${token}`), {
      headers: headers(),
      credentials: "same-origin",
    })
    if (!res.ok) return null
    return res.json() as Promise<any>
  } catch (err) {
    console.warn("[sharing] resolveShareToken network error:", err)
    return null
  }
}

export async function fetchSharedDraftContent(token: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(getApiUrl(`/api/shared/${token}/content`), {
      headers: headers(),
      credentials: "same-origin",
    })
    if (!res.ok) return null
    return res.json() as Promise<Record<string, unknown>>
  } catch (err) {
    console.warn("[sharing] fetchSharedDraftContent network error:", err)
    return null
  }
}
