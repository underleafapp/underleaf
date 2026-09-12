import * as callback from "../auth/callback"
import { handleDeleteAccount } from "../auth/delete-account"
import * as desktopExchange from "../auth/desktop-exchange"
import * as google from "../auth/google"
import { me, onboardingComplete, signout } from "../auth/native"
import { createRouter, honoHandler, registerRoute } from "./route"
import type { ApiHandler } from "../types/hono"
import { problem } from "../utils/response"

export const authRouter = createRouter()

const deleteAccountHandler: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleDeleteAccount(
    c.req.raw,
    c.env as Parameters<typeof handleDeleteAccount>[1],
    user ? { user } : null,
  )
}

registerRoute(authRouter, "/auth/callback", { GET: honoHandler(callback.onRequestGet) })
registerRoute(authRouter, "/auth/google", { GET: honoHandler(google.onRequestGet) })
registerRoute(authRouter, "/auth/me", { GET: me })
registerRoute(authRouter, "/auth/delete-account", { POST: deleteAccountHandler })
registerRoute(authRouter, "/auth/desktop-exchange", { POST: honoHandler(desktopExchange.onRequestPost) })
registerRoute(authRouter, "/auth/onboarding-complete", { POST: onboardingComplete })
registerRoute(authRouter, "/auth/signout", { POST: signout })
