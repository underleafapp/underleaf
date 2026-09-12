import { handleCallback } from "../auth/callback"
import { handleDeleteAccount } from "../auth/delete-account"
import { handleDesktopExchange } from "../auth/desktop-exchange"
import { handleGoogle } from "../auth/google"
import { me, onboardingComplete, signout } from "../auth/native"
import { createRouter, registerRoute, withDatabase } from "./route"

export const authRouter = createRouter()

const deleteAccountHandler = withDatabase<Parameters<typeof handleDeleteAccount>[1]>(
  ({ request, env, sessionUser }) => handleDeleteAccount(request, env, sessionUser),
)

const callbackHandler = withDatabase<Parameters<typeof handleCallback>[1]>(
  ({ request, env, logger }) => handleCallback(request, env, logger),
)

const googleHandler = withDatabase<Parameters<typeof handleGoogle>[1]>(
  ({ request, env }) => handleGoogle(request, env),
)

const desktopExchangeHandler = withDatabase<Parameters<typeof handleDesktopExchange>[1]>(
  ({ request, env }) => handleDesktopExchange(request, env),
)

registerRoute(authRouter, "/auth/callback", { GET: callbackHandler })
registerRoute(authRouter, "/auth/google", { GET: googleHandler })
registerRoute(authRouter, "/auth/me", { GET: me })
registerRoute(authRouter, "/auth/delete-account", { POST: deleteAccountHandler })
registerRoute(authRouter, "/auth/desktop-exchange", { POST: desktopExchangeHandler })
registerRoute(authRouter, "/auth/onboarding-complete", { POST: onboardingComplete })
registerRoute(authRouter, "/auth/signout", { POST: signout })
