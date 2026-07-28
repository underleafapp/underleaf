import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"

export interface BlockLock {
  blockId: string
  userId: string
  userName: string | null
  userEmail: string
  acquiredAt: number
}

function headers(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

export async function acquireLock(draftId: string, blockId: string): Promise<{ success: boolean; lockedBy?: { id: string; name: string | null; email: string }; error?: string }> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/blocks/${blockId}/lock`), {
      method: "POST",
      headers: headers(),
      credentials: "same-origin",
    })

    if (res.status === 409) {
      const body = await res.json() as { error: string; lockedBy: { id: string; name: string | null; email: string } }
      return { success: false, lockedBy: body.lockedBy, error: body.error }
    }

    return { success: res.ok }
  } catch (err) {
    console.warn("[locks] acquireLock network error:", err)
    return { success: false, error: "Network error acquiring lock" }
  }
}

export async function releaseLock(draftId: string, blockId: string): Promise<boolean> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/blocks/${blockId}/lock`), {
      method: "DELETE",
      headers: headers(),
      credentials: "same-origin",
    })
    return res.ok
  } catch (err) {
    console.warn("[locks] releaseLock network error:", err)
    return false
  }
}

export async function fetchLocks(draftId: string): Promise<BlockLock[]> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/locks`), {
      headers: headers(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { locks: BlockLock[] }
    return data.locks ?? []
  } catch (err) {
    console.warn("[locks] fetchLocks network error:", err)
    return []
  }
}
