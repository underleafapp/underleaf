import type { Block } from "@/types/block"

export interface CompileResponse {
  id: string
  status: "queued"
}

export interface StatusResponse {
  id: string
  status: "queued" | "processing" | "done" | "error"
  position?: number
  pdfUrl?: string
  error?: string
}

export async function submitCompile(title: string, blocks: Block[]): Promise<CompileResponse> {
  const res = await fetch("/api/compile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title,
      template: "btech",
      blocks: blocks.map((b) => ({
        id: b.id,
        type: b.type,
        data: sanitizeData(b),
      })),
    }),
  })
  if (!res.ok) throw new Error("Failed to submit compilation")
  return res.json()
}

export async function getStatus(id: string): Promise<StatusResponse> {
  const res = await fetch(`/api/status/${id}`)
  if (!res.ok) throw new Error("Failed to get status")
  return res.json()
}

function sanitizeData(block: Block): Record<string, unknown> {
  const { file, preview, ...rest } = block.data as any
  if (block.type === "image") {
    return { filename: preview ? "uploaded-image" : undefined, caption: rest.caption || "" }
  }
  return rest
}
