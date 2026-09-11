import * as docx from "../exports/docx"
import * as fixWithAi from "../fix-with-ai"
import * as inlineAi from "../inline-ai"
import * as ocr from "../ocr"
import * as title from "../title"
import * as upload from "../uploads/[key]"
import * as cleanup from "../admin/cleanup-draft-versions"
import * as migrate from "../admin/migrate-v2-content"
import * as reindex from "../admin/reindex-v2"
import { createRouter, honoHandler, registerRoute } from "./route"

/** Routes that do not share one of the seven primary API domain contracts. */
export const miscRouter = createRouter()

registerRoute(miscRouter, "/exports/docx", { POST: honoHandler(docx.onRequestPost) })
registerRoute(miscRouter, "/fix-with-ai", { POST: honoHandler(fixWithAi.onRequest) })
registerRoute(miscRouter, "/inline-ai", { POST: honoHandler(inlineAi.onRequest) })
registerRoute(miscRouter, "/ocr", { POST: honoHandler(ocr.onRequest) })
registerRoute(miscRouter, "/title", { POST: honoHandler(title.onRequest) })
registerRoute(miscRouter, "/uploads/:key", {
  GET: honoHandler(upload.onRequestGet),
  PUT: honoHandler(upload.onRequestPut),
})
registerRoute(miscRouter, "/admin/cleanup-draft-versions", { POST: honoHandler(cleanup.onRequestPost) })
registerRoute(miscRouter, "/admin/migrate-v2-content", { POST: honoHandler(migrate.onRequestPost) })
registerRoute(miscRouter, "/admin/reindex-v2", { POST: honoHandler(reindex.onRequestPost) })

