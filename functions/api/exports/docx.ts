import { z } from "zod"
import { getSessionUser, type User } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import type { ApiEnv } from "../types/environment"
import type { Logger } from "../utils/logger"
import { errorResponse, noStore } from "../auth/agent-http"
import {
  DocxOperationIdReusedError,
  reserveDocxExport,
  reserveDocxExportForOperation,
} from "../_services/exports/docx/service"

type Env = ApiEnv
type SessionUser = { user: User } | null

const docxPermitRequestSchema = z.object({
  operationId: z.string().min(16).max(128).regex(/^[A-Za-z0-9._~-]+$/),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict()

function response(request: Request, result: { allowed: boolean; remaining: number }): Response {
  return noStore(json(result, 200, getCorsHeaders(request.headers.get("Origin"))))
}

function unavailable(request: Request, error: unknown, logger?: Logger): Response {
  logger?.error("Unable to reserve a DOCX export", { error })
  return errorResponse(request, 503, "QUOTA_UNAVAILABLE", "DOCX export quota is unavailable")
}

/** Reserve a DOCX export slot for the existing browser flow. */
export async function handleDocxExport(
  request: Request,
  env: Env,
  sessionUser: SessionUser,
  logger?: Logger,
): Promise<Response> {
  if (!sessionUser) return response(request, { allowed: false, remaining: 0 })
  try {
    const result = await reserveDocxExport(env.DB, sessionUser.user.id, sessionUser.user.plan)
    return response(request, result)
  } catch (error) {
    return unavailable(request, error, logger)
  }
}

/** Reserve once per stable operation ID so CLI retries cannot consume twice. */
export async function handleDocxPermit(
  request: Request,
  env: Env,
  sessionUser: SessionUser,
  logger?: Logger,
): Promise<Response> {
  if (!sessionUser) return response(request, { allowed: false, remaining: 0 })
  let body: unknown
  try { body = await request.json() } catch { body = null }
  const parsed = docxPermitRequestSchema.safeParse(body)
  if (!parsed.success) return errorResponse(request, 400, "INVALID_REQUEST", "A valid DOCX operation ID and request hash are required", { details: parsed.error.issues })
  try {
    const result = await reserveDocxExportForOperation(
      env.DB,
      sessionUser.user.id,
      sessionUser.user.plan,
      parsed.data.operationId,
      parsed.data.requestHash,
    )
    return response(request, result)
  } catch (error) {
    if (error instanceof DocxOperationIdReusedError) {
      return errorResponse(request, 409, "OPERATION_ID_REUSED", error.message)
    }
    return unavailable(request, error, logger)
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleDocxExport(context.request, context.env, sessionUser)
}
