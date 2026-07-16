import { Hono } from "hono"
import { z } from "zod"
import { v4 as uuid } from "uuid"
import { existsSync } from "node:fs"
import { compileQueue, addJob } from "../queue/worker.js"
import { getPdfPath } from "../compiler/latex.js"
import { jobs } from "../lib/store.js"

export const compileRoute = new Hono()

const pdfOptionsSchema = z.object({
  pageNumbers: z.boolean().default(true),
  headerFooter: z.boolean().default(true),
  pageNumberOffset: z.number().int().min(0).default(0),
  syntaxHighlighting: z.boolean().default(true),
})

const compileSchema = z.object({
  title: z.string().min(1),
  template: z.string().default("btech"),
  blocks: z.array(z.object({
    id: z.string(),
    type: z.enum(["cover", "section", "code", "image", "problem", "table"]),
    data: z.record(z.any()),
  })),
  pdfOptions: pdfOptionsSchema.optional(),
})

compileRoute.post("/compile", async (c) => {
  const body = await c.req.json()
  const parsed = compileSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400)
  }

  const id = uuid()
  const pdfOptions = parsed.data.pdfOptions
  const job = await addJob({ id, ...parsed.data, pdfOptions })

  jobs.set(id, { id, status: "queued", position: 0 })

  return c.json({ id, status: "queued" })
})

compileRoute.get("/status/:id", async (c) => {
  const id = c.req.param("id")
  const job = jobs.get(id)
  if (!job) return c.json({ error: "not found" }, 404)

  const queueJob = await compileQueue.getJob(id)
  let position: number | undefined
  if (queueJob) {
    const state = await queueJob.getState()
    if (state === "waiting" || state === "delayed") {
      const count = await compileQueue.getWaitingCount()
      position = count
    }
    if (state === "active") {
      return c.json({ id, status: "processing" })
    }
    if (state === "completed") {
      const pdfPath = getPdfPath(id)
      if (pdfPath) {
        return c.json({ id, status: "done", pdfUrl: `/api/pdf/${id}` })
      }
      const jobRecord = jobs.get(id)
      if (jobRecord?.status === "error") {
        return c.json({ id, status: "error", error: jobRecord.error })
      }
      return c.json({ id, status: "error", error: "PDF was not generated" })
    }
    if (state === "failed") {
      return c.json({
        id,
        status: "error",
        error: queueJob.failedReason,
      })
    }
  }

  return c.json({
    id,
    status: job.status,
    position,
  })
})

compileRoute.get("/pdf/:id", async (c) => {
  const id = c.req.param("id")
  const pdfPath = getPdfPath(id)
  if (!pdfPath) return c.json({ error: "not found" }, 404)

  const file = Bun.file(pdfPath)
  return c.newResponse(file, 200, {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="assignment.pdf"`,
  })
})
