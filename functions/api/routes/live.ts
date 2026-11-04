import {
  handleLiveDocumentConnect,
  handleLiveSessionConnect,
  handleLiveSessionDocument,
  handleLiveSessionEnd,
  handleLiveSessionStart,
  type LiveEnv,
} from "../live/routes"
import { createRouter, registerRoute, withDatabase } from "./route"

export const liveRouter = createRouter()

const documentConnect = withDatabase<LiveEnv>(({ request, env, param, sessionUser }) => handleLiveDocumentConnect(request, env, param("id"), sessionUser))
const sessionStart = withDatabase<LiveEnv>(({ request, env, sessionUser }) => handleLiveSessionStart(request, env, sessionUser))
const sessionDocument = withDatabase<LiveEnv>(({ request, env, param, sessionUser }) => handleLiveSessionDocument(request, env, param("id"), sessionUser))
const sessionEnd = withDatabase<LiveEnv>(({ request, env, param, sessionUser }) => handleLiveSessionEnd(request, env, param("id"), sessionUser))
const sessionConnect = withDatabase<LiveEnv>(({ request, env, param, sessionUser }) => handleLiveSessionConnect(request, env, param("id"), sessionUser))

registerRoute(liveRouter, "/live/documents/:id", { GET: documentConnect })
registerRoute(liveRouter, "/live/sessions", { POST: sessionStart })
registerRoute(liveRouter, "/live/sessions/:id", { GET: sessionDocument, DELETE: sessionEnd })
registerRoute(liveRouter, "/live/sessions/:id/connect", { GET: sessionConnect })
