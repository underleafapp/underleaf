import { z } from "zod"

/**
 * JSON envelopes returned by the browser-facing API.  These schemas deliberately
 * live at the application boundary: callers should never have to cast an
 * untrusted response to a domain value.
 */
export const apiProblemSchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
  details: z.unknown().optional(),
}).passthrough()

export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  plan: z.string(),
  whitelisted: z.number().optional(),
  onboarding_completed_at: z.number().nullable().optional(),
}).passthrough()

export const authMeResponseSchema = z.object({ user: authUserSchema.nullable() }).passthrough()
export const apiAckSchema = z.object({ ok: z.boolean().optional(), success: z.boolean().optional() }).passthrough().optional()

export const checkoutResponseSchema = z.object({
  checkout_url: z.string(),
  session_id: z.string(),
}).passthrough()

export const portalResponseSchema = z.object({ portal_url: z.string() }).passthrough()
export const docxExportResponseSchema = z.object({ allowed: z.boolean(), remaining: z.number() }).passthrough()

export const subscriptionResponseSchema = z.object({
  subscription: z.object({
    id: z.string(),
    status: z.string(),
    plan: z.string(),
  }).nullable(),
}).passthrough()

export const sessionListItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.number(),
  draftId: z.string().optional(),
}).passthrough()
export const sessionListResponseSchema = z.array(sessionListItemSchema)

export const usageHistoryResponseSchema = z.object({
  history: z.array(z.object({
    date: z.string(),
    total: z.number(),
    free: z.number(),
    user: z.number(),
  }).passthrough()),
  today: z.object({
    totalUsed: z.number(),
    totalLimit: z.number(),
    totalRemaining: z.number(),
    freeUsed: z.number(),
    freeLimit: z.number(),
    freeRemaining: z.number(),
    userUsed: z.number(),
    userLimit: z.number(),
    userRemaining: z.number(),
    userDailyUsed: z.number().optional(),
    userDailyLimit: z.number().optional(),
    userDailyRemaining: z.number().optional(),
    userWeeklyUsed: z.number().optional(),
    userWeeklyLimit: z.number().optional(),
    userWeeklyRemaining: z.number().optional(),
    period: z.enum(["day", "week"]).optional(),
    periodKey: z.string().optional(),
  }).passthrough(),
}).passthrough()

/** Marketplace rows are snake_case because they come directly from D1. */
export const marketplaceTemplateRowSchema = z.record(z.string(), z.unknown())
export const marketplaceListResponseSchema = z.object({
  templates: z.array(marketplaceTemplateRowSchema),
  nextCursor: z.string().nullable(),
}).passthrough()
export const marketplaceTemplateResponseSchema = z.object({
  template: marketplaceTemplateRowSchema,
  hasUpvoted: z.boolean(),
}).passthrough()
export const marketplacePublishResponseSchema = z.object({
  template: marketplaceTemplateRowSchema.optional(),
}).passthrough().optional()
export const marketplaceUpvoteResponseSchema = z.object({
  upvoted: z.boolean(),
  upvotes: z.number(),
}).passthrough()

export const ocrResponseSchema = z.record(z.string(), z.unknown())

export type ApiProblem = z.infer<typeof apiProblemSchema>
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>
export type PortalResponse = z.infer<typeof portalResponseSchema>
export type DocxExportResponse = z.infer<typeof docxExportResponseSchema>
export type SubscriptionResponse = z.infer<typeof subscriptionResponseSchema>
export type SessionListItem = z.infer<typeof sessionListItemSchema>
export type UsageHistoryResponse = z.infer<typeof usageHistoryResponseSchema>
export type MarketplaceTemplateRow = z.infer<typeof marketplaceTemplateRowSchema>
export type MarketplaceListResponse = z.infer<typeof marketplaceListResponseSchema>
export type MarketplaceTemplateResponse = z.infer<typeof marketplaceTemplateResponseSchema>
export type MarketplacePublishResponse = z.infer<typeof marketplacePublishResponseSchema>
export type MarketplaceUpvoteResponse = z.infer<typeof marketplaceUpvoteResponseSchema>
