import * as session from "../sessions/[id]"
import * as queue from "../sessions/[id]/queue/index"
import * as queueItem from "../sessions/[id]/queue/[submissionId]"
import * as reorder from "../sessions/[id]/queue/reorder"
import * as turn from "../sessions/[id]/turns/[turnId]"
import * as index from "../sessions/index"
import * as migrate from "../sessions/migrate"
import { createRouter, honoHandler, registerRoute } from "./route"

export const sessionsRouter = createRouter()

registerRoute(sessionsRouter, "/sessions/migrate", { POST: honoHandler(migrate.onRequestPost) })
registerRoute(sessionsRouter, "/sessions", { GET: honoHandler(index.onRequestGet) })
registerRoute(sessionsRouter, "/sessions/:id/queue/reorder", { POST: honoHandler(reorder.onRequestPost) })
registerRoute(sessionsRouter, "/sessions/:id/queue/:submissionId", {
  PATCH: honoHandler(queueItem.onRequestPatch),
  DELETE: honoHandler(queueItem.onRequestDelete),
  POST: honoHandler(queueItem.onRequestPost),
})
registerRoute(sessionsRouter, "/sessions/:id/queue", {
  GET: honoHandler(queue.onRequestGet),
  POST: honoHandler(queue.onRequestPost),
})
registerRoute(sessionsRouter, "/sessions/:id/turns/:turnId", {
  GET: honoHandler(turn.onRequestGet),
  POST: honoHandler(turn.onRequestPost),
})
registerRoute(sessionsRouter, "/sessions/:id", {
  GET: honoHandler(session.onRequestGet),
  DELETE: honoHandler(session.onRequestDelete),
  PATCH: honoHandler(session.onRequestPatch),
})

