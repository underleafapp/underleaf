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

export async function acquireLock(draftId: string, blockId: string): Promise<{ success: boolean; lockedBy?: { id: string; name: string | null; email: string } }> {
  const res = await fetch(getApiUrl(`/api/drafts/${draftId}/blocks/${blockId}/lock`), {
    method: "POST",
    headers: headers(),
    credentials: "same-origin",
  })

  if (res.status === 409) {
    const body = await res.json() as { error: string; lockedBy: { id: string; name: string | null; email: string } }
    return { success: false, lockedBy: body.lockedBy }
  }

  return { success: res.ok }
}

export async function releaseLock(draftId: string, blockId: string): Promise<boolean> {
  const res = await fetch(getApiUrl(`/api/drafts/${draftId}/blocks/${blockId}/lock`), {
    method: "DELETE",
    headers: headers(),
    credentials: "same-origin",
  })
  return res.ok
}

export async function fetchLocks(draftId: string): Promise<BlockLock[]> {
  const res = await fetch(getApiUrl(`/api/drafts/${draftId}/locks`), {
    headers: headers(),
    credentials: "same-origin",
  })
  if (!res.ok) return []
  const data = await res.json() as { locks: BlockLock[] }
  return data.locks ?? []
}
