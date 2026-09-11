/**
 * @deprecated Import from `response.ts` in new endpoints. This compatibility
 * module keeps existing Pages Functions and their tests source-compatible
 * while the route families migrate incrementally.
 */
export {
  corsHeaders,
  getCorsHeaders,
  isAllowedOrigin,
  json,
  methodNotAllowed,
  problem,
  rateLimited,
  unauthorized,
  type ApiErrorCode,
  type ProblemBody,
} from "./response"
