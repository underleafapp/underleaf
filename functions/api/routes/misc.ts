import { handleDocxExport, handleDocxPermit } from "../exports/docx"
import * as fixWithAi from "../fix-with-ai"
import * as inlineAi from "../inline-ai"
import * as ocr from "../ocr"
import * as title from "../title"
import { handleUploadGet, handleUploadPut } from "../uploads/[key]"
import * as cleanup from "../admin/cleanup-draft-versions"
import * as migrate from "../admin/migrate-v2-content"
import * as reindex from "../admin/reindex-v2"
import { createRouter, honoHandler, registerRoute, withDatabase } from "./route"

/** Routes that do not share one of the seven primary API domain contracts. */
export const miscRouter = createRouter()

const docx = withDatabase<Parameters<typeof handleDocxExport>[1]>(
  ({ request, env, sessionUser }) => handleDocxExport(request, env, sessionUser),
)
const docxPermit = withDatabase<Parameters<typeof handleDocxPermit>[1]>(
  ({ request, env, sessionUser, logger }) => handleDocxPermit(request, env, sessionUser, logger),
)

const uploadPut = withDatabase<Parameters<typeof handleUploadPut>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleUploadPut(request, env, param("key"), sessionUser, logger),
)

const uploadGet = withDatabase<Parameters<typeof handleUploadGet>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleUploadGet(request, env, param("key"), sessionUser, logger),
)

registerRoute(miscRouter, "/exports/docx", { POST: docx })
registerRoute(miscRouter, "/exports/check-docx", { POST: docxPermit })
registerRoute(miscRouter, "/fix-with-ai", { POST: honoHandler(fixWithAi.onRequest) })
registerRoute(miscRouter, "/inline-ai", { POST: honoHandler(inlineAi.onRequest) })
registerRoute(miscRouter, "/ocr", { POST: honoHandler(ocr.onRequest) })
registerRoute(miscRouter, "/title", { POST: honoHandler(title.onRequest) })
registerRoute(miscRouter, "/uploads/:key", {
  GET: uploadGet,
  PUT: uploadPut,
})
registerRoute(miscRouter, "/admin/cleanup-draft-versions", { POST: honoHandler(cleanup.onRequestPost) })
registerRoute(miscRouter, "/admin/migrate-v2-content", { POST: honoHandler(migrate.onRequestPost) })
registerRoute(miscRouter, "/admin/reindex-v2", { POST: honoHandler(reindex.onRequestPost) })
