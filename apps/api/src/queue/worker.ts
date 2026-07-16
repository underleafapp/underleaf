import { Queue, Worker } from "bullmq"
import IORedis from "ioredis"
import { compileTypst } from "../compiler/typst.js"
import { jobs } from "../lib/store.js"

const connection = new IORedis({
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379"),
  maxRetriesPerRequest: null,
})

export const compileQueue = new Queue("latex-compile", { connection })

export async function addJob(data: {
  id: string
  title: string
  template: string
  blocks: any[]
  pdfOptions?: any
}) {
  return compileQueue.add(data.id, data, {
    jobId: data.id,
    attempts: 2,
    backoff: { type: "exponential", delay: 2000 },
  })
}

const worker = new Worker(
  "latex-compile",
  async (job) => {
    const { id, title, template, blocks, pdfOptions } = job.data
    jobs.set(id, { id, status: "processing" })
    const result = await compileTypst(id, title, template, blocks, pdfOptions)
    return result
  },
  {
    connection,
    concurrency: 2,
  }
)

worker.on("completed", (job, result: any) => {
  const jid = job.id
  if (!jid) return
  if (result.success) {
    jobs.set(jid, { id: jid, status: "done", pdfPath: result.pdfPath })
  } else {
    jobs.set(jid, { id: jid, status: "error", error: result.error })
  }
  console.log(`job ${jid} completed`)
})

worker.on("failed", (job, err) => {
  const jid = job?.id
  if (jid) {
    jobs.set(jid, {
      id: jid,
      status: "error",
      error: err.message,
    })
  }
  console.error(`job ${jid} failed:`, err)
})

console.log("typst worker started")
