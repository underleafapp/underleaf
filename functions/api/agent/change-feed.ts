import { changeFeedPageSchema } from "@underleaf/contracts/agent/change-feed"
import type { AgentActor } from "../auth/agent-service"
import type { User } from "../utils/auth"
import type { Logger } from "../utils/logger"
import { readChangeFeed } from "../utils/change-feed"
import { getCorsHeaders, json, problem } from "../utils/response"
import type { ApiEnv } from "../types/environment"

type SessionUser = { user: User; actor?: AgentActor }

function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store")
  return response
}

function error(request: Request, status: number, code: string, message: string): Response {
  return noStore(problem(message, status, code, getCorsHeaders(request.headers.get("Origin"))))
}

export async function handleChangeFeed(
  request: Request,
  env: ApiEnv,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return error(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const url = new URL(request.url)
  const cursor = url.searchParams.get("cursor")
  const rawLimit = url.searchParams.get("limit")
  const limit = rawLimit === null ? 50 : /^\d{1,3}$/.test(rawLimit) ? Number(rawLimit) : NaN
  if (cursor !== null && (cursor.length > 1024 || !cursor)) {
    return error(request, 400, "INVALID_CURSOR", "The change feed cursor is invalid")
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    return error(request, 400, "INVALID_REQUEST", "Change feed limit must be between 1 and 100")
  }

  try {
    const result = await readChangeFeed(env.DB, sessionUser.user.id, cursor, limit)
    if ("invalidCursor" in result) return error(request, 400, "INVALID_CURSOR", "The change feed cursor is invalid")
    return noStore(json(changeFeedPageSchema.parse(result), 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (cause) {
    logger.error("Change feed request failed", { userId: sessionUser.user.id, error: cause })
    return error(request, 503, "STORAGE_UNAVAILABLE", "Changes are temporarily unavailable")
  }
}
