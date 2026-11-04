/**
 * Companion Worker for live rooms. Pages Functions cannot define Durable
 * Objects, so the room class lives here and the Pages project binds to it
 * by script name. All requests reach it through the authenticated /api/live
 * and /api/agent routes; it serves nothing directly.
 */
export { DocumentRoom } from "../../../functions/api/live/document-room"

export default {
  fetch(): Response {
    return new Response("Not found", { status: 404 })
  },
}
