import { z } from "zod"

export const AGENT_SCOPES = [
  "documents:read", "documents:write", "documents:delete",
  "assets:read", "assets:write", "templates:read", "templates:write",
  "templates:publish", "history:read", "history:write", "ai:execute", "account:read",
] as const

export const agentScopeSchema = z.enum(AGENT_SCOPES)
export type AgentScope = z.infer<typeof agentScopeSchema>

export const deviceAuthorizationSchema = z.object({
  deviceCode: z.string().min(1),
  userCode: z.string().min(1),
  verificationUri: z.string().url(),
  verificationUriComplete: z.string().url(),
  expiresIn: z.number().int().positive(),
  interval: z.number().int().positive(),
})
export type DeviceAuthorization = z.infer<typeof deviceAuthorizationSchema>

export const deviceAuthorizationDetailsSchema = z.object({
  authorization: z.object({
    userCode: z.string(),
    clientName: z.string(),
    scopes: z.array(agentScopeSchema),
    expiresAt: z.number().int().positive(),
    status: z.enum(["pending", "approved", "denied"]),
  }),
})

export const agentCredentialSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number().int().positive(),
  refreshToken: z.string().min(1),
  scope: z.string(),
  grant: z.object({ id: z.string().min(1), name: z.string() }),
  user: z.object({ id: z.string().min(1), email: z.string(), name: z.string().nullable() }),
})
export type AgentCredential = z.infer<typeof agentCredentialSchema>

export const agentGrantSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  scopes: z.array(agentScopeSchema),
  createdAt: z.number().int(),
  lastUsedAt: z.number().int().nullable(),
  revokedAt: z.number().int().nullable(),
})
export type AgentGrant = z.infer<typeof agentGrantSchema>
export const agentGrantsSchema = z.object({ grants: z.array(agentGrantSchema) })
export const deviceDecisionSchema = z.object({ status: z.enum(["approved", "denied"]) })
export const agentRevokeSchema = z.object({ revoked: z.literal(true) })

export const AGENT_SCOPE_LABELS: Record<AgentScope, string> = {
  "documents:read": "Read your documents",
  "documents:write": "Create and edit your documents",
  "documents:delete": "Trash and delete documents",
  "assets:read": "Read document images and files",
  "assets:write": "Add document images and files",
  "templates:read": "Read templates",
  "templates:write": "Create and edit templates",
  "templates:publish": "Publish templates",
  "history:read": "Read document history",
  "history:write": "Save and restore document history",
  "ai:execute": "Run Underleaf AI using your account's allowance",
  "account:read": "Read your plan and AI usage",
}
