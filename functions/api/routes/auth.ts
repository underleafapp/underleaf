import * as callback from "../auth/callback"
import * as deleteAccount from "../auth/delete-account"
import * as desktopExchange from "../auth/desktop-exchange"
import * as google from "../auth/google"
import * as me from "../auth/me"
import * as onboarding from "../auth/onboarding-complete"
import * as signout from "../auth/signout"
import { createRouter, honoHandler, registerRoute } from "./route"

export const authRouter = createRouter()

registerRoute(authRouter, "/auth/callback", { GET: honoHandler(callback.onRequestGet) })
registerRoute(authRouter, "/auth/google", { GET: honoHandler(google.onRequestGet) })
registerRoute(authRouter, "/auth/me", { GET: honoHandler(me.onRequestGet) })
registerRoute(authRouter, "/auth/delete-account", { POST: honoHandler(deleteAccount.onRequestPost) })
registerRoute(authRouter, "/auth/desktop-exchange", { POST: honoHandler(desktopExchange.onRequestPost) })
registerRoute(authRouter, "/auth/onboarding-complete", { POST: honoHandler(onboarding.onRequestPost) })
registerRoute(authRouter, "/auth/signout", { POST: honoHandler(signout.onRequestPost) })

