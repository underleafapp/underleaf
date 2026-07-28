import { getApiUrl } from "@/lib/api-url"

export async function uploadChatImage(
  file: File,
  attachmentId: string,
  userId: string,
): Promise<string> {
  const contentType = file.type || "application/octet-stream"

  let res: Response
  try {
    res = await fetch(getApiUrl(`/api/chat-images/${attachmentId}`), {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "x-user-id": userId,
      },
      body: file,
    })
  } catch (err) {
    throw new Error(`Network error uploading image: ${err instanceof Error ? err.message : "Unknown error"}`)
  }

  if (!res.ok) {
    let errorMessage = `Failed to upload image (${res.status})`
    try {
      const body = await res.json() as Record<string, unknown>
      if (body.error) errorMessage = String(body.error)
    } catch {}
    throw new Error(errorMessage)
  }

  let data: { url: string }
  try {
    data = await res.json() as { url: string }
  } catch {
    throw new Error("Invalid response from image upload")
  }

  if (!data.url || typeof data.url !== "string") {
    throw new Error("Invalid response: missing image URL")
  }

  return data.url
}
