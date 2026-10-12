import {
  agentGrantsSchema,
  agentRevokeSchema,
  deviceAuthorizationDetailsSchema,
  deviceDecisionSchema,
} from "@underleaf/contracts/auth/agent"
import { apiRequestParsed } from "@/lib/api-client"
import { getApiUrl } from "@/lib/api-url"
import type { z } from "zod"

type AuthorizationDetails = z.infer<typeof deviceAuthorizationDetailsSchema>
type Decision = z.infer<typeof deviceDecisionSchema>
type Grants = z.infer<typeof agentGrantsSchema>

export const agentAccessClient = {
  signInUrl(code: string): string {
    const returnTo = `/auth/device?${new URLSearchParams({ code })}`
    return getApiUrl(`/api/auth/google?${new URLSearchParams({ returnTo })}`)
  },
  authorization(code: string, signal?: AbortSignal): Promise<AuthorizationDetails> {
    return apiRequestParsed(`/api/auth/device-authorizations/${encodeURIComponent(code)}`, deviceAuthorizationDetailsSchema, { signal })
  },
  decide(code: string, approved: boolean, signal?: AbortSignal): Promise<Decision> {
    return apiRequestParsed(`/api/auth/device-authorizations/${encodeURIComponent(code)}/decision`, deviceDecisionSchema, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved }), signal,
    })
  },
  grants(signal?: AbortSignal): Promise<Grants> {
    return apiRequestParsed("/api/auth/agent-grants", agentGrantsSchema, { signal })
  },
  revoke(id: string, signal?: AbortSignal): Promise<z.infer<typeof agentRevokeSchema>> {
    return apiRequestParsed(`/api/auth/agent-grants/${encodeURIComponent(id)}`, agentRevokeSchema, { method: "DELETE", signal })
  },
}
