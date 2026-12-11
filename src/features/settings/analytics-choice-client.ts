import { apiRequest } from "@/lib/api-client"

export interface AnalyticsChoice { enabled: boolean; locked: boolean }

/** The usage-analytics choice kept by the local server (the file `underleaf telemetry` writes). */
export const readAnalyticsChoice = (): Promise<AnalyticsChoice> => apiRequest("/api/local/telemetry", { relative: true })

export const saveAnalyticsChoice = (enabled: boolean): Promise<AnalyticsChoice> =>
  apiRequest("/api/local/telemetry", { relative: true, method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) })
