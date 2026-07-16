export interface JobRecord {
  id: string
  status: "queued" | "processing" | "done" | "error"
  position?: number
  pdfPath?: string
  error?: string
}

export const jobs = new Map<string, JobRecord>()
