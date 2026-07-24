import { getCorsHeaders, json } from "./utils/cors"
import { getSessionUser } from "./utils/auth"

interface Env {
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  DB: D1Database
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

const MAX_FILE_SIZE = 10 * 1024 * 1024

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (request.method === "OPTIONS") {
    return new Response(null, { headers: cors })
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405, cors)
  }

  const session = await getSessionUser(request, env)
  if (!session) {
    return json({ error: "Authentication required" }, 401, cors)
  }

  const contentType = request.headers.get("Content-Type") || ""

  let imageData: string
  let mimeType: string

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData()
    const file = formData.get("file") as File | null
    if (!file) {
      return json({ error: "No file provided" }, 400, cors)
    }
    if (file.size > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    const bytes = await file.arrayBuffer()
    mimeType = file.type
    imageData = arrayBufferToBase64(bytes)
  } else {
    if (!contentType.startsWith("image/")) {
      return json({ error: "Content-Type must be an image type" }, 400, cors)
    }
    const bytes = await request.arrayBuffer()
    if (bytes.byteLength > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    mimeType = contentType
    imageData = arrayBufferToBase64(bytes)
  }

  const apiKey = env.GEMINI_API_KEY || env.GEMINI_API_KEYS?.split(",")[0]
  if (!apiKey) {
    return json({ error: "Server configuration error" }, 500, cors)
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: "Extract all text from this image. Return only the extracted text, nothing else." },
                { inline_data: { mime_type: mimeType, data: imageData } },
              ],
            },
          ],
        }),
      },
    )

    if (!res.ok) {
      const text = await res.text()
      return json({ error: "OCR service error", detail: text }, 502, cors)
    }

    const data = await res.json() as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>
        }
      }>
    }

    const extracted = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? ""
    if (!extracted) {
      return json({ text: "" }, 200, cors)
    }

    return json({ text: extracted }, 200, cors)
  } catch (err) {
    return json({ error: "OCR failed", detail: err instanceof Error ? err.message : String(err) }, 500, cors)
  }
}
