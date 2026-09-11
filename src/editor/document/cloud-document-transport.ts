import { getApiUrl } from "@/lib/api-url"
import { DocumentStorageError } from "./document-storage-types"

export function apiHeaders(): Record<string, string> {
  return { "Content-Type": "application/json" }
}

/** Retries only transient save failures, preserving the request body and id. */
export async function fetchDocumentSave(url: string, init: RequestInit): Promise<Response> {
  let lastError: unknown
  const attempts = init.keepalive ? 1 : 3
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, init)
      if (response.status < 500 || attempt + 1 >= attempts) return response
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
    } catch (error) {
      lastError = error
      if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
    }
  }
  throw lastError instanceof Error ? lastError : new DocumentStorageError("Document save failed")
}

export { getApiUrl }

