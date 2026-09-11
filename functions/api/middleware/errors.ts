import { HTTPException } from "hono/http-exception"
import type { ErrorHandler, NotFoundHandler } from "hono"
import { problem } from "../utils/response"
import type { ApiHonoEnv } from "../types/hono"
import { traceResponse } from "./observability"
import { withCors } from "./cors"

/** Convert expected HTTP exceptions and unknown failures at one API edge. */
export const onError: ErrorHandler<ApiHonoEnv> = (error, c) => {
  const logger = c.get("logger")
  const status = error instanceof HTTPException ? error.status : 500
  if (status >= 500) {
    logger.error("request error", { error, durationMs: Date.now() - c.get("requestStart") })
  } else {
    logger.warn("request rejected", { error, statusCode: status })
  }
  // The observability middleware resumes after Hono converts the exception
  // into this response and owns the single span completion. Ending it here as
  // well produces duplicate lifecycle calls and can flush the same span twice.
  const response = error instanceof HTTPException
    ? error.getResponse()
    : problem("Internal server error", 500, "INTERNAL_ERROR")
  return withCors(traceResponse(c, response), c.req.header("Origin") ?? null)
}

export const notFound: NotFoundHandler<ApiHonoEnv> = (c) => {
  return traceResponse(c, problem("Not Found", 404, "NOT_FOUND"))
}
