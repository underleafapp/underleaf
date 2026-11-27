import { createClipboardPort } from "@/lib/browser-ports"

export async function copyText(text: string): Promise<boolean> {
  try {
    await createClipboardPort().writeText(text)
    return true
  } catch {
    return false
  }
}
