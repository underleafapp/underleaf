import { getApiUrl } from "@/lib/api-url"

export async function uploadChatImage(
  file: File,
  attachmentId: string,
  userId: string,
): Promise<string> {
  const res = await fetch(getApiUrl(`/api/chat-images/${attachmentId}`), {
    method: "PUT",
    headers: {
      "Content-Type": file.type,
      "x-user-id": userId,
    },
    body: file,
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as Record<string, unknown>).error as string || "Failed to upload image")
  }

  const { url } = await res.json() as { url: string }
  return url
}
