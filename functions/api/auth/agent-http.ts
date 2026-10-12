import { getCorsHeaders, isAllowedOrigin, json } from "../utils/response"

export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown"
}

export function errorResponse(
  request: Request,
  status: number,
  code: string,
  error: string,
  extra: Record<string, unknown> = {},
): Response {
  return noStore(json({ error, code, ...extra }, status, getCorsHeaders(request.headers.get("Origin"))))
}

export function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("Pragma", "no-cache")
  return response
}

export function trustedBrowserMutation(request: Request): boolean {
  const origin = request.headers.get("Origin")
  const fetchSite = request.headers.get("Sec-Fetch-Site")
  return Boolean(origin && origin !== "null" && isAllowedOrigin(origin) && fetchSite !== "cross-site")
}
