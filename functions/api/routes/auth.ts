import { handleCallback } from "../auth/callback"
import { handleDeleteAccount } from "../auth/delete-account"
import { handleDesktopExchange } from "../auth/desktop-exchange"
import { handleGoogle } from "../auth/google"
import {
  handleAgentGrantList,
  handleAgentGrantRevoke,
  handleDeviceAuthorizationCreate,
  handleDeviceAuthorizationDecision,
  handleDeviceAuthorizationDetails,
} from "../auth/agent-device"
import { handleDeviceToken } from "../auth/agent-tokens"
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

const deviceAuthorizationCreateHandler = withDatabase<Parameters<typeof handleDeviceAuthorizationCreate>[1]>(
  ({ request, env, logger }) => handleDeviceAuthorizationCreate(request, env, logger),
)

const deviceAuthorizationDetailsHandler = withDatabase<Parameters<typeof handleDeviceAuthorizationDetails>[1]>(
  ({ request, env, sessionUser }) => handleDeviceAuthorizationDetails(request, env, sessionUser),
)

const deviceAuthorizationDecisionHandler = withDatabase<Parameters<typeof handleDeviceAuthorizationDecision>[1]>(
  ({ request, env, sessionUser, logger }) => handleDeviceAuthorizationDecision(request, env, sessionUser, logger),
)

const deviceTokenHandler = withDatabase<Parameters<typeof handleDeviceToken>[1]>(
  ({ request, env, logger }) => handleDeviceToken(request, env, logger),
)

const agentGrantListHandler = withDatabase<Parameters<typeof handleAgentGrantList>[1]>(
  ({ request, env, sessionUser }) => handleAgentGrantList(request, env, sessionUser),
)

const agentGrantRevokeHandler = withDatabase<Parameters<typeof handleAgentGrantRevoke>[1]>(
  ({ request, env, param, sessionUser }) => handleAgentGrantRevoke(request, env, param("grantId"), sessionUser),
)

registerRoute(authRouter, "/auth/callback", { GET: callbackHandler })
registerRoute(authRouter, "/auth/google", { GET: googleHandler })
registerRoute(authRouter, "/auth/me", { GET: me })
registerRoute(authRouter, "/auth/delete-account", { POST: deleteAccountHandler })
registerRoute(authRouter, "/auth/desktop-exchange", { POST: desktopExchangeHandler })
registerRoute(authRouter, "/auth/device-authorizations/:userCode/decision", { POST: deviceAuthorizationDecisionHandler })
registerRoute(authRouter, "/auth/device-authorizations/:userCode", { GET: deviceAuthorizationDetailsHandler })
registerRoute(authRouter, "/auth/device-authorizations", { POST: deviceAuthorizationCreateHandler })
registerRoute(authRouter, "/auth/device-token", { POST: deviceTokenHandler })
registerRoute(authRouter, "/auth/agent-grants", { GET: agentGrantListHandler })
registerRoute(authRouter, "/auth/agent-grants/:grantId", { DELETE: agentGrantRevokeHandler })
registerRoute(authRouter, "/auth/onboarding-complete", { POST: onboardingComplete })
registerRoute(authRouter, "/auth/signout", { POST: signout })
