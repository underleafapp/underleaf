import { z } from "zod"
import type { AccountOverview, AccountServicePort } from "@underleaf/application-core/runtime-workflows"
import { ACCOUNT_OVERVIEW_SCHEMA } from "@underleaf/application-core/runtime-workflows"
import type { AuthService } from "../auth/service"

const accountIdentitySchema = z.object({
  user: z.object({
    id: z.string().trim().min(1).max(256),
    email: z.string().max(320),
    name: z.string().max(256).nullable(),
    plan: z.string().trim().min(1).max(80),
  }).passthrough(),
}).strict()

const usageHistorySchema = z.object({
  history: z.array(z.object({
    date: z.string(),
    total: z.number().finite().nonnegative(),
    free: z.number().finite().nonnegative(),
    user: z.number().finite().nonnegative(),
  }).strict()).max(31),
  today: z.object({
    totalUsed: z.number().finite().nonnegative(),
    totalLimit: z.number().finite().nonnegative(),
    totalRemaining: z.number().finite().nonnegative(),
    freeUsed: z.number().finite().nonnegative(),
    freeLimit: z.number().finite().nonnegative(),
    freeRemaining: z.number().finite().nonnegative(),
    userUsed: z.number().finite().nonnegative(),
    userLimit: z.number().finite().nonnegative(),
    userRemaining: z.number().finite().nonnegative(),
    userDailyUsed: z.number().finite().nonnegative().optional(),
    userDailyLimit: z.number().finite().nonnegative().optional(),
    userDailyRemaining: z.number().finite().nonnegative().optional(),
    userWeeklyUsed: z.number().finite().nonnegative().optional(),
    userWeeklyLimit: z.number().finite().nonnegative().optional(),
    userWeeklyRemaining: z.number().finite().nonnegative().optional(),
    period: z.enum(["day", "week"]).optional(),
    periodKey: z.string().max(32).optional(),
  }).strict(),
}).strict()

/** Reads the small, sanitized account view exposed to explicitly scoped agents. */
export class AccountService implements AccountServicePort {
  constructor(private readonly auth: AuthService) {}

  async overview(request: { profile: string }, signal?: AbortSignal): Promise<AccountOverview> {
    const [identity, usage, profile] = await Promise.all([
      this.auth.request(request.profile, "/api/auth/me", accountIdentitySchema, { signal }),
      this.auth.request(request.profile, "/api/usage/history", usageHistorySchema, { signal }),
      this.auth.profiles.get(request.profile),
    ])

    const settings = new URL("/settings", profile.apiUrl)
    const management = {
      settingsUrl: settings.href,
      usageUrl: sectionUrl(settings, "ai-usage"),
      billingUrl: sectionUrl(settings, "billing"),
      agentConnectionsUrl: sectionUrl(settings, "agents"),
    }
    return ACCOUNT_OVERVIEW_SCHEMA.parse({
      profile: request.profile,
      user: {
        id: identity.user.id,
        email: identity.user.email,
        name: identity.user.name,
        plan: identity.user.plan,
      },
      usage,
      management,
    })
  }
}

function sectionUrl(settings: URL, section: "ai-usage" | "billing" | "agents"): string {
  const url = new URL(settings)
  url.searchParams.set("section", section)
  return url.href
}
